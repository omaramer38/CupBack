import { randomUUID } from 'node:crypto';
import { prisma } from '../../storage/runtime-store.js';
import { invalidateCafesListCache } from './cafes.service.js';
import { invalidateOverviewCache } from './analytics.service.js';
import { invalidateCafeReportsCache } from '../../storage/reports-cache.js';
import { getCachedPlatformData, getPlatformCacheVersion, invalidatePlatformCache } from '../../storage/platform-cache.js';

const money = (egp) => BigInt(Math.round(Number(egp || 0) * 100));

const ALLOWED_PAYMENT_METHODS = new Set(['CASH', 'INSTAPAY', 'BANK_TRANSFER']);
const ALLOWED_ALLOCATION_TYPES = new Set(['MONTHLY_RENT', 'ORDER_FEES', 'FULL_SETTLEMENT', 'GENERAL_SETTLEMENT', 'CUSTOM']);

export async function invalidateTreasurySummaryCache() {
  await Promise.all([
    invalidatePlatformCache('treasury:*', 'earnings:*'),
    invalidateCafesListCache(),
    invalidateOverviewCache(),
  ]);
}

export async function ensureFinanceIndexes() {
  // Indexes and schema columns belong in Prisma migrations; no runtime DDL/DELETE here.
  return;
}

export async function dedupContracts() {
  await prisma.$executeRawUnsafe(`
    DELETE FROM cafe_billing_contracts
    WHERE id NOT IN (
      SELECT DISTINCT ON (cafe_id) id
      FROM cafe_billing_contracts
      ORDER BY cafe_id, created_at DESC, effective_from DESC
    );
  `);
  return { success: true, message: 'تم إزالة العقود المكررة بنجاح' };
}

export async function listContracts({ search, cafeId, limit = 20, offset = 0 } = {}) {
  let whereClauses = [];
  let params = [];

  if (cafeId && cafeId !== 'ALL') {
    params.push(cafeId);
    whereClauses.push(`b.cafe_id = $${params.length}`);
  }
  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    whereClauses.push(`(c.name ILIKE $${params.length} OR b.notes ILIKE $${params.length})`);
  }

  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
  params.push(safeLimit, safeOffset);
  const limitParam = `$${params.length - 1}`;
  const offsetParam = `$${params.length}`;

  const rows = await prisma.$queryRawUnsafe(`
    WITH latest_contracts AS (
      SELECT DISTINCT ON (b.cafe_id)
        b.id,
        b.cafe_id AS "cafeId",
        c.name AS "cafeName",
        b.monthly_fee_piasters::numeric / 100 AS "monthlyFee",
        b.commission_bps::integer AS "commissionBps",
        (b.commission_bps::numeric / 100)::numeric AS "commissionRate",
        (b.commission_bps::numeric / 100)::text || '%' AS "commissionPercent",
        b.fixed_fee_per_order_piasters::numeric / 100 AS "fixedFeePerOrder",
        b.billing_cycle_day AS "billingCycleDay",
        TO_CHAR(b.effective_from, 'YYYY-MM-DD') AS "effectiveFrom",
        TO_CHAR(b.effective_to, 'YYYY-MM-DD') AS "effectiveTo",
        b.grace_days AS "graceDays",
        b.notes,
        b.created_at,
        CASE 
          WHEN b.effective_to IS NULL OR b.effective_to >= CURRENT_DATE THEN TRUE 
          ELSE FALSE 
        END AS "isActive"
      FROM cafe_billing_contracts b
      JOIN cafes c ON c.id = b.cafe_id
      ${whereSql}
      ORDER BY b.cafe_id, b.updated_at DESC NULLS LAST, b.created_at DESC
    ),
    paged_contracts AS (
      SELECT *, COUNT(*) OVER()::int AS "_totalCount"
      FROM latest_contracts
      ORDER BY "cafeName" ASC
      LIMIT ${limitParam} OFFSET ${offsetParam}
    ),
    outstanding_agg AS (
      SELECT
        cafe_id,
        COALESCE(SUM(total_due_piasters - paid_piasters), 0)::numeric / 100 AS "outstandingBalance"
      FROM platform_invoices
      WHERE status != 'VOID'
        AND cafe_id IN (SELECT "cafeId" FROM paged_contracts)
      GROUP BY cafe_id
    )
    SELECT
      pc.*,
      COALESCE(oa."outstandingBalance", 0) AS "outstandingBalance"
    FROM paged_contracts pc
    LEFT JOIN outstanding_agg oa ON oa.cafe_id = pc."cafeId"
    ORDER BY pc."cafeName" ASC
  `, ...params);
  return rows;
}

export async function createOrUpdateContract({ id, cafeId, cafe_id, monthlyFee, commissionBps, fixedFee, billingCycleDay, notes }) {
  await ensureFinanceIndexes();

  // If cafeId was not passed but id was, resolve cafeId from the existing contract
  let resolvedCafeId = cafeId || cafe_id;
  if (!resolvedCafeId && id) {
    const r = await prisma.$queryRawUnsafe(`SELECT cafe_id FROM cafe_billing_contracts WHERE id = $1 LIMIT 1`, id);
    if (r && r.length > 0) resolvedCafeId = r[0].cafe_id;
  }

  // Safe numeric conversions & strict bounds validation
  const numMonthlyFee = Number(monthlyFee || 0);
  if (!Number.isFinite(numMonthlyFee) || numMonthlyFee < 0 || numMonthlyFee > 10_000_000) {
    throw Object.assign(new RangeError('Monthly fee must be between 0 and 10,000,000.'), { statusCode: 400 });
  }
  const safeMonthlyFee = money(numMonthlyFee);
  const safeCommissionBps = (commissionBps !== null && commissionBps !== undefined && commissionBps !== '')
    ? Number(commissionBps)
    : 0;
  if (!Number.isInteger(safeCommissionBps) || safeCommissionBps < 0 || safeCommissionBps > 10000) {
    throw Object.assign(new RangeError('Commission bps must be an integer between 0 and 10000 (0% - 100%).'), { statusCode: 400 });
  }
  const numFixedFee = Number(fixedFee ?? 2);
  if (!Number.isFinite(numFixedFee) || numFixedFee < 0 || numFixedFee > 100_000) {
    throw Object.assign(new RangeError('Fixed fee must be between 0 and 100,000.'), { statusCode: 400 });
  }
  const safeFixedFee = money(numFixedFee);
  const safeBillingDay = Number(billingCycleDay || 1);
  if (!Number.isInteger(safeBillingDay) || safeBillingDay < 1 || safeBillingDay > 28) {
    throw Object.assign(new RangeError('Billing cycle day must be an integer between 1 and 28.'), { statusCode: 400 });
  }
  const safeNotes = String(notes || '').slice(0, 1000);

  // 1. Try to find existing contract ID
  let existingId = id;
  if (existingId) {
    const exists = await prisma.$queryRawUnsafe(`SELECT id, cafe_id FROM cafe_billing_contracts WHERE id = $1 LIMIT 1`, existingId);
    if (exists && exists.length > 0) {
      if (!resolvedCafeId) resolvedCafeId = exists[0].cafe_id;
    } else {
      existingId = null;
    }
  }

  if (!existingId && resolvedCafeId) {
    const byCafe = await prisma.$queryRawUnsafe(
      `SELECT id FROM cafe_billing_contracts WHERE cafe_id = $1 ORDER BY updated_at DESC NULLS LAST, created_at DESC LIMIT 1`,
      resolvedCafeId
    );
    if (byCafe && byCafe.length > 0) existingId = byCafe[0].id;
  }

  // 2. If a contract exists or cafeId is known, UPDATE in-place for this cafe!
  if (resolvedCafeId || existingId) {
    const targetClause = resolvedCafeId ? `cafe_id = $6` : `id = $6`;
    const targetParam = resolvedCafeId || existingId;

    // Update ALL records for this cafe so 0% commission is 100% applied everywhere
    await prisma.$executeRawUnsafe(`
      UPDATE cafe_billing_contracts
      SET monthly_fee_piasters = $1,
          commission_bps = $2,
          fixed_fee_per_order_piasters = $3,
          billing_cycle_day = $4,
          notes = $5,
          updated_at = NOW()
      WHERE ${targetClause}
    `, safeMonthlyFee, safeCommissionBps, safeFixedFee, safeBillingDay, safeNotes, targetParam);

    // Clean up duplicate historical rows for this cafe, keeping only the single latest record
    if (resolvedCafeId) {
      await prisma.$executeRawUnsafe(`
        DELETE FROM cafe_billing_contracts
        WHERE cafe_id = $1
          AND id NOT IN (
            SELECT id FROM cafe_billing_contracts
            WHERE cafe_id = $1
            ORDER BY updated_at DESC NULLS LAST, created_at DESC
            LIMIT 1
          )
      `, resolvedCafeId).catch(() => {});
    }

    await invalidateTreasurySummaryCache();
    await invalidateCafeReportsCache(resolvedCafeId);
    return { success: true, contractId: existingId || `contract_${resolvedCafeId}`, cafeId: resolvedCafeId, updated: true };
  }

  // 3. Only if no contract exists at all for this cafe, insert ONE
  const contractId = `contract_${resolvedCafeId || Date.now()}`;
  await prisma.$executeRawUnsafe(`
    INSERT INTO cafe_billing_contracts (id, cafe_id, monthly_fee_piasters, commission_bps, fixed_fee_per_order_piasters, billing_cycle_day, effective_from, grace_days, notes, created_at, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE, 5, $7, NOW(), NOW())
  `, contractId, resolvedCafeId, safeMonthlyFee, safeCommissionBps, safeFixedFee, safeBillingDay, safeNotes);

  await invalidateTreasurySummaryCache();
  await invalidateCafeReportsCache(resolvedCafeId);
  return { success: true, contractId, cafeId: resolvedCafeId, created: true };
}

export async function listInvoices({ cafeId, status, month, search, limit = 20, offset = 0, includeLines = true, includeTotalCount = true } = {}) {
  let whereClauses = [];
  let params = [];

  if (cafeId && cafeId !== 'ALL') {
    params.push(cafeId);
    whereClauses.push(`i.cafe_id = $${params.length}`);
  }
  if (status && status !== 'ALL') {
    params.push(status);
    whereClauses.push(`i.status = $${params.length}`);
  } else {
    whereClauses.push(`i.status != 'VOID'`);
  }
  if (month && month !== 'undefined' && month !== 'null' && /^\d{4}-\d{2}$/.test(month)) {
    params.push(`${month}-01`);
    whereClauses.push(`i.period_start = $${params.length}::date`);
  }
  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    whereClauses.push(`(i.invoice_number ILIKE $${params.length} OR c.name ILIKE $${params.length})`);
  }

  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
  params.push(safeLimit, safeOffset);
  const limitParam = `$${params.length - 1}`;
  const offsetParam = `$${params.length}`;

  const rows = await prisma.$queryRawUnsafe(`
    WITH paged_invoices AS (
      SELECT
        i.id,
        i.invoice_number,
        i.cafe_id,
        c.name AS cafe_name,
        i.period_start,
        i.period_end,
        i.due_date,
        i.orders_count,
        i.gross_orders_piasters,
        i.total_due_piasters,
        i.paid_piasters,
        i.status,
        ${includeTotalCount ? 'COUNT(*) OVER()::int' : 'NULL::int'} AS total_count
      FROM platform_invoices i
      JOIN cafes c ON c.id = i.cafe_id
      ${whereSql}
      ORDER BY i.period_start DESC, i.invoice_number DESC
      LIMIT ${limitParam} OFFSET ${offsetParam}
    )${includeLines ? `,
    lines_agg AS (
      SELECT
        l.invoice_id,
        jsonb_agg(jsonb_build_object(
          'id', l.id,
          'type', l.line_type,
          'description', l.description,
          'amount', l.total_amount_piasters::numeric / 100
        )) AS lines
      FROM platform_invoice_lines l
      WHERE l.invoice_id IN (SELECT id FROM paged_invoices)
      GROUP BY l.invoice_id
    )` : ''}
    SELECT 
      p.id,
      p.invoice_number AS "invoiceNumber",
      p.cafe_id AS "cafeId",
      p.cafe_name AS "cafeName",
      TO_CHAR(p.period_start, 'YYYY-MM-DD') AS "periodStart",
      TO_CHAR(p.period_end, 'YYYY-MM-DD') AS "periodEnd",
      TO_CHAR(p.due_date, 'YYYY-MM-DD') AS "dueDate",
      p.orders_count AS "ordersCount",
      p.gross_orders_piasters::numeric / 100 AS "grossOrders",
      p.total_due_piasters::numeric / 100 AS "totalDue",
      p.paid_piasters::numeric / 100 AS "paid",
      (p.total_due_piasters - p.paid_piasters)::numeric / 100 AS "remaining",
      p.status,
      p.total_count AS "_totalCount",
      ${includeLines ? "COALESCE(la.lines, '[]'::jsonb)" : "'[]'::jsonb"} AS "lines"
    FROM paged_invoices p
    ${includeLines ? 'LEFT JOIN lines_agg la ON la.invoice_id = p.id' : ''}
    ORDER BY p.period_start DESC, p.invoice_number DESC
  `, ...params);

  return rows;
}

export function calculateCollectionRate(invoicesPaid, totalBilled) {
  const billed = Number(totalBilled || 0);
  if (billed <= 0) return 100;
  const paid = Math.max(0, Number(invoicesPaid || 0));
  return Math.min(100, Math.round((paid / billed) * 100));
}

export async function listPayments({ cafeId, paymentMethod, allocationType, dateFrom, dateTo, search, limit = 20, offset = 0 } = {}) {
  await ensureFinanceIndexes();
  let whereClauses = [];
  let params = [];

  if (cafeId && cafeId !== 'ALL') {
    params.push(cafeId);
    whereClauses.push(`p.cafe_id = $${params.length}`);
  }
  if (paymentMethod && paymentMethod !== 'ALL') {
    params.push(paymentMethod);
    whereClauses.push(`p.payment_method = $${params.length}`);
  }
  if (allocationType && allocationType !== 'ALL') {
    params.push(allocationType);
    whereClauses.push(`p.intended_allocation_type = $${params.length}`);
  }
  if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(String(dateFrom))) {
    params.push(String(dateFrom));
    whereClauses.push(`p.collected_at >= $${params.length}::date`);
  }
  if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(String(dateTo))) {
    params.push(String(dateTo));
    whereClauses.push(`p.collected_at < ($${params.length}::date + INTERVAL '1 day')`);
  }
  if (search && search.trim()) {
    params.push(`%${search.trim()}%`);
    whereClauses.push(`(p.receipt_number ILIKE $${params.length} OR c.name ILIKE $${params.length} OR p.transaction_reference ILIKE $${params.length} OR p.notes ILIKE $${params.length})`);
  }

  const whereSql = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
  params.push(safeLimit, safeOffset);
  const limitPlaceholder = `$${params.length - 1}`;
  const offsetPlaceholder = `$${params.length}`;

  const rows = await prisma.$queryRawUnsafe(`
    WITH paged_payments AS (
      SELECT
        p.id,
        p.receipt_number,
        p.cafe_id,
        c.name AS cafe_name,
        p.amount_piasters,
        p.intended_allocation_type,
        p.months_covered,
        p.payment_method,
        p.transaction_reference,
        p.collected_at,
        p.notes,
        p.is_reversed,
        p.reversed_at,
        p.reversal_reason,
        a_usr.display_name AS collected_by_name,
        COUNT(*) OVER()::int AS total_count
      FROM platform_payments p
      JOIN cafes c ON c.id = p.cafe_id
      LEFT JOIN platform_admin_accounts a_usr ON a_usr.id = p.collected_by_admin_id
      ${whereSql}
      ORDER BY p.collected_at DESC
      LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}
    ),
    allocations_agg AS (
      SELECT
        a.payment_id,
        jsonb_agg(jsonb_build_object(
          'invoiceNumber', inv.invoice_number,
          'amount', a.amount_piasters::numeric / 100
        )) AS allocations
      FROM platform_payment_allocations a
      JOIN platform_invoices inv ON inv.id = a.invoice_id
      WHERE a.payment_id IN (SELECT id FROM paged_payments)
      GROUP BY a.payment_id
    )
    SELECT 
      p.id,
      p.receipt_number AS "receiptNumber",
      p.cafe_id AS "cafeId",
      p.cafe_name AS "cafeName",
      p.amount_piasters::numeric / 100 AS "amount",
      p.intended_allocation_type AS "intendedAllocationType",
      p.months_covered AS "monthsCovered",
      p.payment_method AS "paymentMethod",
      p.transaction_reference AS "transactionReference",
      TO_CHAR(p.collected_at, 'YYYY-MM-DD HH24:MI') AS "collectedAt",
      p.notes,
      COALESCE(p.is_reversed, FALSE) AS "isReversed",
      TO_CHAR(p.reversed_at, 'YYYY-MM-DD HH24:MI') AS "reversedAt",
      p.reversal_reason AS "reversalReason",
      p.collected_by_name AS "collectedByName",
      p.total_count AS "_totalCount",
      COALESCE(aa.allocations, '[]'::jsonb) AS "allocations"
    FROM paged_payments p
    LEFT JOIN allocations_agg aa ON aa.payment_id = p.id
    ORDER BY p.collected_at DESC
  `, ...params);

  return rows;
}

export async function getTreasurySummary() {
  try {
    const version = await getPlatformCacheVersion('treasury');
    return await getCachedPlatformData(`treasury:${version}:summary`, 300, async () => {
      const rows = await prisma.$queryRawUnsafe(`
        WITH payment_stats AS (
          SELECT 
            COALESCE(SUM(amount_piasters), 0)::numeric / 100 AS "totalCollected",
            COALESCE(SUM(CASE WHEN payment_method = 'CASH' THEN amount_piasters ELSE 0 END), 0)::numeric / 100 AS "cashCollected",
            COALESCE(SUM(CASE WHEN payment_method = 'INSTAPAY' THEN amount_piasters ELSE 0 END), 0)::numeric / 100 AS "instapayCollected",
            COALESCE(SUM(CASE WHEN payment_method = 'BANK_TRANSFER' THEN amount_piasters ELSE 0 END), 0)::numeric / 100 AS "bankCollected",
            COUNT(*)::int AS "paymentsCount"
          FROM platform_payments
          WHERE COALESCE(is_reversed, FALSE) = FALSE
        ),
        invoice_stats AS (
          SELECT 
            COALESCE(SUM(total_due_piasters), 0)::numeric / 100 AS "totalBilled",
            COALESCE(SUM(paid_piasters), 0)::numeric / 100 AS "invoicesPaid",
            COALESCE(SUM(total_due_piasters - paid_piasters), 0)::numeric / 100 AS "totalOutstanding",
            COALESCE(SUM(orders_count), 0)::int AS "totalOrders",
            COUNT(*)::int AS "invoicesCount",
            COUNT(CASE WHEN status IN ('ISSUED', 'PARTIALLY_PAID', 'OVERDUE') THEN 1 END)::int AS "unpaidInvoicesCount",
            COUNT(CASE WHEN status = 'ISSUED' THEN 1 END)::int AS "issuedInvoicesCount",
            COUNT(CASE WHEN status = 'PARTIALLY_PAID' THEN 1 END)::int AS "partiallyPaidInvoicesCount",
            COUNT(CASE WHEN status = 'OVERDUE' THEN 1 END)::int AS "overdueInvoicesCount",
            COUNT(CASE WHEN status = 'PAID' THEN 1 END)::int AS "paidInvoicesCount"
          FROM platform_invoices
          WHERE status != 'VOID'
        ),
        contract_stats AS (
          SELECT 
            COUNT(*)::int AS "activeContractsCount",
            COALESCE(SUM(monthly_fee_piasters), 0)::numeric / 100 AS "monthlyCommittedRent"
          FROM cafe_billing_contracts
          WHERE effective_to IS NULL OR effective_to >= CURRENT_DATE
        ),
        credit_stats AS (
          SELECT COALESCE(SUM(balance_piasters), 0)::numeric / 100 AS "totalAdvanceCredit"
          FROM cafe_credit_balances
        )
        SELECT 
          p."totalCollected",
          p."cashCollected",
          p."instapayCollected",
          p."bankCollected",
          p."paymentsCount",
          i."totalBilled",
          i."invoicesPaid",
          i."totalOutstanding",
          i."totalOrders",
          i."invoicesCount",
          i."unpaidInvoicesCount",
          i."issuedInvoicesCount",
          i."partiallyPaidInvoicesCount",
          i."overdueInvoicesCount",
          i."paidInvoicesCount",
          c."activeContractsCount",
          c."monthlyCommittedRent",
          cr."totalAdvanceCredit"
        FROM payment_stats p, invoice_stats i, contract_stats c, credit_stats cr
      `);

      const stat = rows[0] || {};
      const totalBilled = Number(stat.totalBilled || 0);
      const invoicesPaid = Number(stat.invoicesPaid || 0);
      const collectionRate = calculateCollectionRate(invoicesPaid, totalBilled);

      return {
        ...stat,
        collectionRate
      };
    });
  } catch (err) {
    return {
      totalCollected: 0,
      cashCollected: 0,
      instapayCollected: 0,
      bankCollected: 0,
      paymentsCount: 0,
      totalBilled: 0,
      invoicesPaid: 0,
      totalOutstanding: 0,
      totalOrders: 0,
      invoicesCount: 0,
      unpaidInvoicesCount: 0,
      paidInvoicesCount: 0,
      activeContractsCount: 0,
      monthlyCommittedRent: 0,
      totalAdvanceCredit: 0,
      collectionRate: 0
    };
  }
}

export async function collectPayment({ cafeId, amount, paymentMethod, allocationType, monthsCovered, transactionRef, notes, adminId, settleOrdersCount, invoiceId }) {
  if (typeof cafeId !== 'string' || !cafeId.trim()) {
    throw Object.assign(new TypeError('معرف الكافيه مطلوب.'), { statusCode: 400 });
  }
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0 || numAmount > 10_000_000) {
    throw Object.assign(new RangeError('المبلغ المحصل يجب أن يكون أكبر من الصفر وأقل من 10,000,000.'), { statusCode: 400 });
  }
  const safeMethod = paymentMethod || 'CASH';
  if (!ALLOWED_PAYMENT_METHODS.has(safeMethod)) {
    throw Object.assign(new TypeError('طريقة الدفع غير مدعومة.'), { statusCode: 400 });
  }
  const safeAllocationType = allocationType || 'MONTHLY_RENT';
  if (!ALLOWED_ALLOCATION_TYPES.has(safeAllocationType)) {
    throw Object.assign(new TypeError('نوع التوجيه المالي غير مدعوم.'), { statusCode: 400 });
  }

  const paymentAmountPiasters = money(numAmount);
  if (paymentAmountPiasters <= 0n) throw new Error('المبلغ المحصل يجب أن يكون أكبر من الصفر.');

  const result = await prisma.$transaction(async (tx) => {
    // 0. Prevent accidental double-submit of identical payment within 90 seconds
    const recentDuplicates = await tx.$queryRawUnsafe(`
      SELECT id, receipt_number AS "receiptNumber"
      FROM platform_payments
      WHERE cafe_id = $1
        AND amount_piasters = $2
        AND payment_method = $3
        AND COALESCE(is_reversed, FALSE) = FALSE
        AND collected_at >= NOW() - INTERVAL '90 seconds'
      LIMIT 1
    `, cafeId, paymentAmountPiasters, safeMethod);
    if (recentDuplicates && recentDuplicates.length > 0) {
      throw new Error(`تم تسجيل تحصيل مطابق لنفس الكافيه والمبلغ منذ لحظات (إيصال: ${recentDuplicates[0].receiptNumber}). يرجى مراجعة سجل الخزينة لمنع التكرار.`);
    }

    // 1. Generate receipt number from sequence or fallback safely
    let receiptNumber;
    try {
      const seqRow = await tx.$queryRawUnsafe(`SELECT NEXTVAL('platform_receipt_seq') AS seq`);
      const seq = String(seqRow[0].seq).padStart(6, '0');
      const yyyymm = new Date().toISOString().slice(0, 7).replace('-', '');
      receiptNumber = `REC-${yyyymm}-${seq}`;
    } catch {
      const yyyymm = new Date().toISOString().slice(0, 7).replace('-', '');
      const randSeq = String(Math.floor(10000 + Math.random() * 90000));
      receiptNumber = `REC-${yyyymm}-${randSeq}`;
    }

    const paymentId = `pay_${randomUUID()}`;
    const idempotencyKey = `idem_${Date.now()}_${randomUUID().slice(0, 8)}`;

    // 2. Insert Payment Record
    await tx.$executeRawUnsafe(`
      INSERT INTO platform_payments 
        (id, receipt_number, idempotency_key, cafe_id, amount_piasters, intended_allocation_type, months_covered, payment_method, transaction_reference, collected_by_admin_id, notes, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
    `, paymentId, receiptNumber, idempotencyKey, cafeId, paymentAmountPiasters, allocationType || 'MONTHLY_RENT', Number(monthsCovered || 1), paymentMethod || 'CASH', transactionRef || '', adminId, notes || '');

    // 3. Reset and Settle Orders if allocation includes order commission
    let settledCount = 0;
    const isOrdersSettlement = allocationType === 'ORDER_FEES' || allocationType === 'FULL_SETTLEMENT' || allocationType === 'GENERAL_SETTLEMENT';
    if (isOrdersSettlement) {
      const statsRows = await tx.$queryRawUnsafe(`
        SELECT COALESCE(SUM(orders_count), 0)::int as "ordersCount"
        FROM cafe_daily_stats
        WHERE cafe_id = $1
      `, cafeId);
      settledCount = settleOrdersCount !== undefined && settleOrdersCount !== null
        ? Number(settleOrdersCount)
        : (statsRows[0]?.ordersCount || 0);

      // Log settlement entry (never wipe historical cafe_daily_stats used by earnings reports)
      const settlementId = `settle_${randomUUID()}`;
      await tx.$executeRawUnsafe(`
        INSERT INTO cafe_order_settlements (id, cafe_id, payment_id, settled_orders_count, settled_amount_piasters, settled_at, notes)
        VALUES ($1, $2, $3, $4, $5, NOW(), $6)
      `, settlementId, cafeId, paymentId, settledCount, paymentAmountPiasters, notes || `تسوية ${settledCount} أوردر`);
    }

    // 4. Find invoices to allocate against
    let unpaidInvoices = [];
    if (invoiceId) {
      unpaidInvoices = await tx.$queryRawUnsafe(`
        SELECT id, total_due_piasters, paid_piasters 
        FROM platform_invoices 
        WHERE id = $1 OR invoice_number = $1
        FOR UPDATE
      `, invoiceId);
    }

    if (!unpaidInvoices.length) {
      unpaidInvoices = await tx.$queryRawUnsafe(`
        SELECT id, total_due_piasters, paid_piasters 
        FROM platform_invoices 
        WHERE cafe_id = $1 AND status IN ('ISSUED', 'PARTIALLY_PAID', 'OVERDUE')
        ORDER BY period_start ASC, due_date ASC
        FOR UPDATE
      `, cafeId);
    }

    let remainingPayment = paymentAmountPiasters;
    const allocationsMade = [];

    for (const inv of unpaidInvoices) {
      if (remainingPayment <= 0n) break;
      const unpaidAmount = BigInt(inv.total_due_piasters) - BigInt(inv.paid_piasters);
      if (unpaidAmount <= 0n) continue;

      const allocation = remainingPayment >= unpaidAmount ? unpaidAmount : remainingPayment;
      remainingPayment -= allocation;

      const newPaid = BigInt(inv.paid_piasters) + allocation;
      const newStatus = newPaid >= BigInt(inv.total_due_piasters) ? 'PAID' : 'PARTIALLY_PAID';

      await tx.$executeRawUnsafe(`
        UPDATE platform_invoices 
        SET paid_piasters = $1, status = $2, updated_at = NOW()
        WHERE id = $3
      `, newPaid, newStatus, inv.id);

      await tx.$executeRawUnsafe(`
        INSERT INTO platform_payment_allocations (id, payment_id, invoice_id, amount_piasters, created_at)
        VALUES ($1, $2, $3, $4, NOW())
      `, `alloc_${randomUUID()}`, paymentId, inv.id, allocation);

      allocationsMade.push({ invoiceId: inv.id, allocatedAmount: Number(allocation) / 100, status: newStatus });
    }

    // 5. If no unpaid invoice existed for this cafe to allocate against, auto-create/settle this cycle's invoice
    if (allocationsMade.length === 0 && paymentAmountPiasters > 0n) {
      const now = new Date();
      const yyyymm = now.toISOString().slice(0, 7).replace('-', '');
      const invNum = `INV-${yyyymm}-${String(Math.floor(1000 + Math.random() * 9000))}`;
      const invId = `inv_${cafeId}_${Date.now()}`;
      const firstDay = `${now.toISOString().slice(0, 7)}-01`;
      const lastDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);

      await tx.$executeRawUnsafe(`
        INSERT INTO platform_invoices 
          (id, invoice_number, cafe_id, period_start, period_end, due_date, gross_orders_piasters, orders_count, subtotal_piasters, total_due_piasters, paid_piasters, status, created_at, updated_at)
        VALUES ($1, $2, $3, $4::date, $5::date, $5::date, $6, $7, $8, $8, $8, 'PAID', NOW(), NOW())
      `, invId, invNum, cafeId, firstDay, lastDay, 0n, settledCount, paymentAmountPiasters);

      await tx.$executeRawUnsafe(`
        INSERT INTO platform_invoice_lines (id, invoice_id, line_type, description, quantity, unit_amount_piasters, total_amount_piasters)
        VALUES ($1, $2, $3, $4, 1, $5, $5)
      `, `line_${invId}_1`, invId, allocationType || 'SETTLEMENT', notes || (allocationType === 'FULL_SETTLEMENT' ? 'تسوية شاملة (إيجار + عمولة أوردرات)' : 'تحصيل منصة'), paymentAmountPiasters);

      await tx.$executeRawUnsafe(`
        INSERT INTO platform_payment_allocations (id, payment_id, invoice_id, amount_piasters, created_at)
        VALUES ($1, $2, $3, $4, NOW())
      `, `alloc_${randomUUID()}`, paymentId, invId, paymentAmountPiasters);

      allocationsMade.push({ invoiceId: invId, allocatedAmount: Number(paymentAmountPiasters) / 100, status: 'PAID' });
      remainingPayment = 0n;
    }

    // 6. If there is excess advance payment, deposit it into credit balance
    if (remainingPayment > 0n) {
      await tx.$executeRawUnsafe(`
        INSERT INTO cafe_credit_balances (cafe_id, balance_piasters, updated_at)
        VALUES ($1, $2, NOW())
        ON CONFLICT (cafe_id) DO UPDATE SET
          balance_piasters = cafe_credit_balances.balance_piasters + $2,
          updated_at = NOW()
      `, cafeId, remainingPayment);

      await tx.$executeRawUnsafe(`
        INSERT INTO cafe_credit_ledger_entries (id, cafe_id, entry_type, amount_piasters, related_payment_id, notes, created_at)
        VALUES ($1, $2, 'ADVANCE_PAYMENT_DEPOSIT', $3, $4, $5, NOW())
      `, `crd_${randomUUID()}`, cafeId, remainingPayment, paymentId, `سداد مقدم (${monthsCovered || 1} شهور)`);
    }

    return {
      success: true,
      paymentId,
      receiptNumber,
      amount: Number(paymentAmountPiasters) / 100,
      allocationType: safeAllocationType,
      settledOrdersCount: settledCount,
      isOrdersReset: Boolean(isOrdersSettlement),
      allocatedToInvoices: allocationsMade,
      creditedAdvance: Number(remainingPayment) / 100
    };
  });
  await invalidateTreasurySummaryCache();
  await invalidateCafeReportsCache(cafeId);
  return result;
}

export async function getEarningsReport({ year, month, cafeId, areaId, limit = 25, offset = 0 } = {}) {
  const cleanCafeId = (cafeId && cafeId !== 'ALL' && cafeId !== 'undefined' && cafeId !== 'null') ? String(cafeId).trim() : null;
  const cleanAreaId = (areaId && areaId !== 'ALL' && areaId !== 'undefined' && areaId !== 'null') ? String(areaId).trim() : null;
  const rawYear = (year && year !== 'undefined' && year !== 'null') ? String(year).trim() : '2026';
  const cleanYear = Number(rawYear) || 2026;
  const rawMonth = (month && month !== 'undefined' && month !== 'null' && String(month).trim() !== '') ? Number(month) : null;
  const cleanMonth = (rawMonth && !Number.isNaN(rawMonth) && rawMonth >= 1 && rawMonth <= 12) ? rawMonth : null;
  const safeLimit = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 25));
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);

  const cacheKey = `${cleanYear}|${cleanMonth || 'ALL'}|${cleanCafeId || 'ALL'}|${cleanAreaId || 'ALL'}|${safeLimit}|${safeOffset}`;
  const version = await getPlatformCacheVersion('earnings');
  return getCachedPlatformData(`earnings:${version}:${cacheKey}`, 300, async () => {

  const periodStart = cleanMonth
    ? `${cleanYear}-${String(cleanMonth).padStart(2, '0')}-01`
    : `${cleanYear}-01-01`;
  const periodEnd = cleanMonth
    ? new Date(Date.UTC(cleanYear, cleanMonth, 0)).toISOString().slice(0, 10)
    : `${cleanYear}-12-31`;
  const yearStart = `${cleanYear}-01-01`;
  const yearEnd = `${cleanYear}-12-31`;

  const [report, totalsRows, monthlyTrend, paymentBreakdownRows] = await Promise.all([
    prisma.$queryRawUnsafe(`
      WITH filtered_cafes AS (
        SELECT c.id, c.name, c.area_id
        FROM cafes c
        WHERE ($3::text IS NULL OR c.id = $3)
          AND ($4::text IS NULL OR c.area_id = $4)
      ),
      inv_stats AS (
        SELECT
          i.cafe_id,
          COUNT(*)::int AS "invoicesCount",
          COALESCE(SUM(i.total_due_piasters), 0)::numeric / 100 AS "totalBilled",
          COALESCE(SUM(i.total_due_piasters - i.paid_piasters), 0)::numeric / 100 AS "totalOutstanding"
        FROM platform_invoices i
        WHERE i.cafe_id IN (SELECT id FROM filtered_cafes)
          AND i.status != 'VOID'
          AND i.period_start BETWEEN $1::date AND $2::date
        GROUP BY i.cafe_id
      ),
      daily_stats AS (
        SELECT
          s.cafe_id,
          COALESCE(SUM(s.orders_count), 0)::int AS "ordersCount",
          COALESCE(SUM(s.gross_sales_piasters), 0)::numeric / 100 AS "grossSales",
          COALESCE(SUM(s.commission_piasters + s.fixed_fees_piasters), 0)::numeric / 100 AS "platformOrderFees"
        FROM cafe_daily_stats s
        WHERE s.cafe_id IN (SELECT id FROM filtered_cafes)
          AND s.stat_date BETWEEN $1::date AND $2::date
        GROUP BY s.cafe_id
      ),
      pay_stats AS (
        SELECT
          p.cafe_id,
          COALESCE(SUM(p.amount_piasters), 0)::numeric / 100 AS "totalCollected"
        FROM platform_payments p
        WHERE p.cafe_id IN (SELECT id FROM filtered_cafes)
          AND COALESCE(p.is_reversed, FALSE) = FALSE
          AND p.collected_at >= $1::date
          AND p.collected_at < ($2::date + INTERVAL '1 day')
        GROUP BY p.cafe_id
      ),
      contract_info AS (
        SELECT DISTINCT ON (b.cafe_id)
          b.cafe_id,
          b.monthly_fee_piasters::numeric / 100 AS "monthlyFee",
          TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM ROUND((b.commission_bps::numeric / 100), 2)::text)) || '%' AS "commissionRate",
          b.fixed_fee_per_order_piasters::numeric / 100 AS "fixedFeePerOrder"
        FROM cafe_billing_contracts b
        WHERE b.cafe_id IN (SELECT id FROM filtered_cafes)
        ORDER BY b.cafe_id, b.updated_at DESC NULLS LAST, b.created_at DESC
      )
      SELECT 
        c.id AS "cafeId",
        c.name AS "cafeName",
        c.area_id AS "areaId",
        COALESCE(inv."invoicesCount", 0)::int AS "invoicesCount",
        COALESCE(ds."ordersCount", 0)::int AS "ordersCount",
        COALESCE(ds."grossSales", 0) AS "grossOrders",
        COALESCE(ds."platformOrderFees", 0) AS "platformOrderFees",
        COALESCE(inv."totalBilled", 0) AS "totalBilled",
        COALESCE(ps."totalCollected", 0) AS "totalCollected",
        COALESCE(inv."totalOutstanding", 0) AS "totalOutstanding",
        COALESCE(ci."monthlyFee", 0) AS "contractMonthlyFee",
        COALESCE(ci."commissionRate", '0%') AS "contractCommission",
        COALESCE(ci."fixedFeePerOrder", 0) AS "contractFixedFee",
        COUNT(*) OVER()::int AS "_totalCount"
      FROM filtered_cafes c
      LEFT JOIN inv_stats inv ON inv.cafe_id = c.id
      LEFT JOIN daily_stats ds ON ds.cafe_id = c.id
      LEFT JOIN pay_stats ps ON ps.cafe_id = c.id
      LEFT JOIN contract_info ci ON ci.cafe_id = c.id
      ORDER BY "totalCollected" DESC, "grossOrders" DESC, c.id ASC
      LIMIT $5 OFFSET $6
    `, periodStart, periodEnd, cleanCafeId, cleanAreaId, safeLimit, safeOffset),

    prisma.$queryRawUnsafe(`
      WITH filtered_cafes AS (
        SELECT c.id
        FROM cafes c
        WHERE ($3::text IS NULL OR c.id = $3)
          AND ($4::text IS NULL OR c.area_id = $4)
      ),
      daily_tot AS (
        SELECT
          COALESCE(SUM(orders_count), 0)::int AS "ordersCount",
          COALESCE(SUM(gross_sales_piasters), 0)::numeric / 100 AS "grossOrders",
          COALESCE(SUM(commission_piasters + fixed_fees_piasters), 0)::numeric / 100 AS "platformOrderFees"
        FROM cafe_daily_stats
        WHERE cafe_id IN (SELECT id FROM filtered_cafes)
          AND stat_date BETWEEN $1::date AND $2::date
      ),
      inv_tot AS (
        SELECT
          COALESCE(SUM(total_due_piasters), 0)::numeric / 100 AS "totalBilled",
          COALESCE(SUM(total_due_piasters - paid_piasters), 0)::numeric / 100 AS "totalOutstanding"
        FROM platform_invoices
        WHERE cafe_id IN (SELECT id FROM filtered_cafes)
          AND status != 'VOID'
          AND period_start BETWEEN $1::date AND $2::date
      ),
      pay_tot AS (
        SELECT COALESCE(SUM(amount_piasters), 0)::numeric / 100 AS "totalCollected"
        FROM platform_payments
        WHERE cafe_id IN (SELECT id FROM filtered_cafes)
          AND COALESCE(is_reversed, FALSE) = FALSE
          AND collected_at >= $1::date
          AND collected_at < ($2::date + INTERVAL '1 day')
      ),
      rent_tot AS (
        SELECT COALESCE(SUM("monthlyFee"), 0) AS "monthlyCommittedRent"
        FROM (
          SELECT DISTINCT ON (cafe_id) monthly_fee_piasters::numeric / 100 AS "monthlyFee"
          FROM cafe_billing_contracts
          WHERE cafe_id IN (SELECT id FROM filtered_cafes)
          ORDER BY cafe_id, updated_at DESC NULLS LAST, created_at DESC
        ) latest
      )
      SELECT
        d."grossOrders", d."ordersCount", d."platformOrderFees",
        i."totalBilled", i."totalOutstanding",
        p."totalCollected", r."monthlyCommittedRent"
      FROM daily_tot d, inv_tot i, pay_tot p, rent_tot r
    `, periodStart, periodEnd, cleanCafeId, cleanAreaId),

    prisma.$queryRawUnsafe(`
      WITH filtered_cafes AS (
        SELECT id FROM cafes
        WHERE ($3::text IS NULL OR id = $3)
          AND ($4::text IS NULL OR area_id = $4)
      )
      SELECT
        m.month,
        COALESCE(d."grossSales", 0) AS "grossSales",
        COALESCE(d."orderFees", 0) AS "orderFees",
        COALESCE(d."ordersCount", 0)::int AS "ordersCount",
        COALESCE(p."collected", 0) AS "collected"
      FROM (
        SELECT TO_CHAR(gs, 'YYYY-MM') AS month
        FROM generate_series($1::date, $2::date, '1 month'::interval) AS gs
      ) m
      LEFT JOIN (
        SELECT
          TO_CHAR(stat_date, 'YYYY-MM') AS month,
          SUM(gross_sales_piasters)::numeric / 100 AS "grossSales",
          SUM(commission_piasters + fixed_fees_piasters)::numeric / 100 AS "orderFees",
          SUM(orders_count)::int AS "ordersCount"
        FROM cafe_daily_stats
        WHERE stat_date BETWEEN $1::date AND $2::date
          AND cafe_id IN (SELECT id FROM filtered_cafes)
        GROUP BY TO_CHAR(stat_date, 'YYYY-MM')
      ) d ON d.month = m.month
      LEFT JOIN (
        SELECT
          TO_CHAR(collected_at, 'YYYY-MM') AS month,
          SUM(amount_piasters)::numeric / 100 AS "collected"
        FROM platform_payments
        WHERE COALESCE(is_reversed, FALSE) = FALSE
          AND collected_at >= $1::date
          AND collected_at < ($2::date + INTERVAL '1 day')
          AND cafe_id IN (SELECT id FROM filtered_cafes)
        GROUP BY TO_CHAR(collected_at, 'YYYY-MM')
      ) p ON p.month = m.month
      ORDER BY m.month ASC
    `, yearStart, yearEnd, cleanCafeId, cleanAreaId),

    prisma.$queryRawUnsafe(`
      SELECT
        COALESCE(SUM(CASE WHEN intended_allocation_type = 'MONTHLY_RENT' THEN amount_piasters ELSE 0 END), 0)::numeric / 100 AS "subscriptionsCollected",
        COALESCE(SUM(CASE WHEN intended_allocation_type = 'ORDER_FEES' THEN amount_piasters ELSE 0 END), 0)::numeric / 100 AS "orderFeesCollected",
        COALESCE(SUM(CASE WHEN COALESCE(intended_allocation_type, '') NOT IN ('MONTHLY_RENT', 'ORDER_FEES') THEN amount_piasters ELSE 0 END), 0)::numeric / 100 AS "settlementsCollected"
      FROM platform_payments
      WHERE COALESCE(is_reversed, FALSE) = FALSE
        AND collected_at >= $1::date
        AND collected_at < ($2::date + INTERVAL '1 day')
        AND ($3::text IS NULL OR cafe_id = $3)
        AND ($4::text IS NULL OR cafe_id IN (SELECT id FROM cafes WHERE area_id = $4))
    `, periodStart, periodEnd, cleanCafeId, cleanAreaId)
  ]);

  const breakdown = paymentBreakdownRows[0] || {
    subscriptionsCollected: 0,
    orderFeesCollected: 0,
    settlementsCollected: 0
  };

  const tRow = totalsRows[0] || {};
  const totals = {
    grossOrders: Number(tRow.grossOrders || 0),
    ordersCount: Number(tRow.ordersCount || 0),
    platformOrderFees: Number(tRow.platformOrderFees || 0),
    totalBilled: Number(tRow.totalBilled || 0),
    totalCollected: Number(tRow.totalCollected || 0),
    totalOutstanding: Number(tRow.totalOutstanding || 0),
    monthlyCommittedRent: Number(tRow.monthlyCommittedRent || 0)
  };

  const result = {
    period: { year: cleanYear, month: cleanMonth, from: periodStart, to: periodEnd },
    report,
    totalCount: report[0]?._totalCount ?? report.length,
    limit: safeLimit,
    offset: safeOffset,
    totals,
    breakdown: {
      subscriptionsCollected: Number(breakdown.subscriptionsCollected || 0),
      orderFeesCollected: Number(breakdown.orderFeesCollected || 0),
      settlementsCollected: Number(breakdown.settlementsCollected || 0)
    },
    monthlyTrend
  };
  return result;
  });
}

export async function reversePayment(paymentId, reason = '', adminId = null) {
  const cleanReason = String(reason || '').trim().slice(0, 500) || 'عكس قيد تحصيل بواسطة مالك المنصة';

  const result = await prisma.$transaction(async (tx) => {
    const payments = await tx.$queryRawUnsafe(`
      SELECT id, receipt_number AS "receiptNumber", cafe_id AS "cafeId", amount_piasters AS "amountPiasters", COALESCE(is_reversed, FALSE) AS "isReversed"
      FROM platform_payments
      WHERE id = $1
      FOR UPDATE
    `, paymentId);
    if (!payments || payments.length === 0) {
      throw new Error('سند التحصيل غير موجود.');
    }
    const payment = payments[0];
    if (payment.isReversed) {
      throw new Error('تم عكس هذا السند بالفعل.');
    }

    // Reverse any invoice allocations tied to this payment
    const allocations = await tx.$queryRawUnsafe(`
      SELECT invoice_id AS "invoiceId", amount_piasters AS "amountPiasters"
      FROM platform_payment_allocations
      WHERE payment_id = $1
    `, paymentId);

    for (const alloc of allocations) {
      await tx.$executeRawUnsafe(`
        UPDATE platform_invoices
        SET
          paid_piasters = GREATEST(0, paid_piasters - $2),
          status = CASE
            WHEN GREATEST(0, paid_piasters - $2) = 0 THEN 'ISSUED'
            WHEN GREATEST(0, paid_piasters - $2) < total_due_piasters THEN 'PARTIALLY_PAID'
            ELSE status
          END
        WHERE id = $1
      `, alloc.invoiceId, alloc.amountPiasters);
    }

    // Reverse any advance credit deposited by this payment
    const advanceEntries = await tx.$queryRawUnsafe(`
      SELECT COALESCE(SUM(amount_piasters), 0) AS total_advance
      FROM cafe_credit_ledger_entries
      WHERE related_payment_id = $1 AND entry_type = 'ADVANCE_PAYMENT_DEPOSIT'
    `, paymentId);
    const totalAdvance = BigInt(advanceEntries[0]?.total_advance || 0);
    if (totalAdvance > 0n) {
      await tx.$executeRawUnsafe(`
        UPDATE cafe_credit_balances
        SET balance_piasters = GREATEST(0, balance_piasters - $2), updated_at = NOW()
        WHERE cafe_id = $1
      `, payment.cafeId, totalAdvance);
      await tx.$executeRawUnsafe(`
        INSERT INTO cafe_credit_ledger_entries (id, cafe_id, entry_type, amount_piasters, related_payment_id, notes, created_at)
        VALUES ($1, $2, 'ADVANCE_PAYMENT_REVERSAL', $3, $4, $5, NOW())
      `, `crd_${randomUUID()}`, payment.cafeId, -totalAdvance, paymentId, `عكس رصيد مقدم: ${cleanReason}`);
    }

    // Mark payment reversed
    await tx.$executeRawUnsafe(`
      UPDATE platform_payments
      SET is_reversed = TRUE, reversed_at = NOW(), reversal_reason = $2
      WHERE id = $1
    `, paymentId, cleanReason);

    // Clean up order settlement if linked
    await tx.$executeRawUnsafe(`
      DELETE FROM cafe_order_settlements WHERE payment_id = $1
    `, paymentId).catch(() => {});

    return {
      success: true,
      cafeId: payment.cafeId,
      paymentId,
      receiptNumber: payment.receiptNumber,
      reversedBy: adminId
    };
  });
  await invalidateTreasurySummaryCache();
  await invalidateCafeReportsCache(result.cafeId);
  return result;
}

export async function generateMonthlyInvoices({ month } = {}) {
  const now = new Date();
  const targetMonth = (month && /^\d{4}-\d{2}$/.test(String(month)))
    ? String(month)
    : `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const [y, m] = targetMonth.split('-').map(Number);
  const periodStart = `${targetMonth}-01`;
  const periodEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const yyyymm = targetMonth.replace('-', '');

  const result = await prisma.$transaction(async (tx) => {
    // 1. Fetch active contracts + monthly stats in one set-based query, excluding cafes that already have an invoice for this month
    const candidates = await tx.$queryRawUnsafe(`
      WITH active_contracts AS (
        SELECT DISTINCT ON (b.cafe_id)
          b.cafe_id,
          b.monthly_fee_piasters,
          b.commission_bps,
          b.fixed_fee_per_order_piasters,
          b.billing_cycle_day,
          b.grace_days
        FROM cafe_billing_contracts b
        JOIN cafes c ON c.id = b.cafe_id
        WHERE b.effective_to IS NULL OR b.effective_to >= $1::date
        ORDER BY b.cafe_id, b.updated_at DESC NULLS LAST, b.created_at DESC
      ),
      month_stats AS (
        SELECT
          cafe_id,
          COALESCE(SUM(orders_count), 0)::int AS orders_count,
          COALESCE(SUM(gross_sales_piasters), 0)::bigint AS gross_sales_piasters,
          COALESCE(SUM(commission_piasters), 0)::bigint AS commission_piasters,
          COALESCE(SUM(fixed_fees_piasters), 0)::bigint AS fixed_fees_piasters
        FROM cafe_daily_stats
        WHERE stat_date BETWEEN $1::date AND $2::date
        GROUP BY cafe_id
      )
      SELECT
        ac.cafe_id AS "cafeId",
        ac.monthly_fee_piasters::bigint AS "monthlyFeePiasters",
        COALESCE(ms.orders_count, 0)::int AS "ordersCount",
        COALESCE(ms.gross_sales_piasters, 0)::bigint AS "grossSalesPiasters",
        COALESCE(ms.commission_piasters, 0)::bigint AS "commissionPiasters",
        COALESCE(ms.fixed_fees_piasters, 0)::bigint AS "fixedFeesPiasters",
        COALESCE(ac.grace_days, 5)::int AS "graceDays"
      FROM active_contracts ac
      LEFT JOIN month_stats ms ON ms.cafe_id = ac.cafe_id
      WHERE NOT EXISTS (
        SELECT 1 FROM platform_invoices pi
        WHERE pi.cafe_id = ac.cafe_id
          AND pi.period_start = $1::date
          AND pi.status != 'VOID'
      )
    `, periodStart, periodEnd);

    if (!candidates.length) {
      return { generatedCount: 0, month: targetMonth };
    }

    const invoiceRows = [];
    const lineRows = [];
    let seqOffset = 1;

    for (const c of candidates) {
      const monthlyFee = BigInt(c.monthlyFeePiasters || 0);
      const orderFees = BigInt(c.commissionPiasters || 0) + BigInt(c.fixedFeesPiasters || 0);
      const totalDue = monthlyFee + orderFees;
      if (totalDue <= 0n) continue;

      const invId = `inv_${c.cafeId}_${yyyymm}_${randomUUID().slice(0, 6)}`;
      const invNum = `INV-${yyyymm}-${String(seqOffset++).padStart(4, '0')}-${randomUUID().slice(0, 3).toUpperCase()}`;
      const dueDateObj = new Date(Date.UTC(y, m, 0));
      dueDateObj.setUTCDate(dueDateObj.getUTCDate() + Number(c.graceDays || 5));
      const dueDate = dueDateObj.toISOString().slice(0, 10);

      invoiceRows.push({
        id: invId,
        invoice_number: invNum,
        cafe_id: c.cafeId,
        period_start: periodStart,
        period_end: periodEnd,
        due_date: dueDate,
        gross_orders_piasters: c.grossSalesPiasters.toString(),
        orders_count: c.ordersCount,
        subtotal_piasters: totalDue.toString(),
        total_due_piasters: totalDue.toString(),
      });

      if (monthlyFee > 0n) {
        lineRows.push({
          id: `line_${invId}_rent`,
          invoice_id: invId,
          line_type: 'MONTHLY_RENT',
          description: `اشتراك شهري (${targetMonth})`,
          quantity: 1,
          unit_amount_piasters: monthlyFee.toString(),
          total_amount_piasters: monthlyFee.toString(),
        });
      }
      if (orderFees > 0n) {
        lineRows.push({
          id: `line_${invId}_orders`,
          invoice_id: invId,
          line_type: 'ORDER_FEES',
          description: `عمولة ورسوم ${c.ordersCount} أوردر (${targetMonth})`,
          quantity: Math.max(1, c.ordersCount),
          unit_amount_piasters: orderFees.toString(),
          total_amount_piasters: orderFees.toString(),
        });
      }
    }

    if (!invoiceRows.length) {
      return { generatedCount: 0, month: targetMonth };
    }

    await tx.$executeRawUnsafe(`
      INSERT INTO platform_invoices
        (id, invoice_number, cafe_id, period_start, period_end, due_date, gross_orders_piasters, orders_count, subtotal_piasters, total_due_piasters, paid_piasters, status, created_at, updated_at)
      SELECT
        r.id, r.invoice_number, r.cafe_id, r.period_start::date, r.period_end::date, r.due_date::date,
        r.gross_orders_piasters::bigint, r.orders_count, r.subtotal_piasters::bigint, r.total_due_piasters::bigint,
        0, 'ISSUED', NOW(), NOW()
      FROM jsonb_to_recordset($1::jsonb) AS r(
        id text, invoice_number text, cafe_id text, period_start text, period_end text, due_date text,
        gross_orders_piasters text, orders_count int, subtotal_piasters text, total_due_piasters text
      )
    `, JSON.stringify(invoiceRows));

    if (lineRows.length) {
      await tx.$executeRawUnsafe(`
        INSERT INTO platform_invoice_lines
          (id, invoice_id, line_type, description, quantity, unit_amount_piasters, total_amount_piasters)
        SELECT
          r.id, r.invoice_id, r.line_type, r.description, r.quantity, r.unit_amount_piasters::bigint, r.total_amount_piasters::bigint
        FROM jsonb_to_recordset($1::jsonb) AS r(
          id text, invoice_id text, line_type text, description text, quantity int, unit_amount_piasters text, total_amount_piasters text
        )
      `, JSON.stringify(lineRows));
    }

    return { generatedCount: invoiceRows.length, month: targetMonth, cafeIds: invoiceRows.map((r) => r.cafe_id) };
  });

  await invalidateTreasurySummaryCache();
  if (Array.isArray(result.cafeIds) && result.cafeIds.length > 0) {
    await Promise.all(result.cafeIds.map((cId) => invalidateCafeReportsCache(cId)));
  }
  const { cafeIds: _ignored, ...publicResult } = result;
  return publicResult;
}
