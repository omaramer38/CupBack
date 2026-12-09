export const NET_ORDER_SQL = 'CASE WHEN COALESCE(total, 0) > 0 THEN total ELSE GREATEST(0, COALESCE(subtotal, 0) - COALESCE(discount, 0)) END';
export const GROSS_ORDER_SQL = `CASE WHEN COALESCE(subtotal, 0) > 0 THEN GREATEST(subtotal, ${NET_ORDER_SQL}) ELSE ${NET_ORDER_SQL} + COALESCE(discount, 0) END`;
export const IS_CASH_PAYMENT_SQL = `(LOWER(COALESCE("paymentMethod", 'cash')) IN ('cash', 'نقدي', 'كاش', 'كاش عند الاستلام') OR COALESCE("paymentMethod", '') LIKE '%كاش%' OR COALESCE("paymentMethod", '') LIKE '%نقد%' OR LOWER(COALESCE("paymentMethod", '')) LIKE '%cash%')`;
// Index-friendly status predicate: avoids wrapping `status` in LOWER/COALESCE so PostgreSQL can use partial/B-Tree indexes.
export const COMPLETED_ORDER_STATUS_VALUES = "('done', 'completed', 'Done', 'Completed', 'DONE', 'COMPLETED', 'مكتمل', 'تم الاستلام')";
export const COMPLETED_ORDER_STATUS_SQL = `status IN ${COMPLETED_ORDER_STATUS_VALUES}`;


/**
 * Idempotently ensures indexes on platform_invoices and cafe_billing_contracts
 * used by FinanceHub summary, invoice listing, and contract lookups.
 */
export async function ensureCafeFinanceIndexes(prisma) {
  // Indexes are applied by Prisma migrations before application startup.
  void prisma;
}

export function getTodayCairoDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function parseMonthRange(monthParam) {
  const fallback = getTodayCairoDate().slice(0, 7);
  const raw = typeof monthParam === 'string' && /^\d{4}-\d{2}$/.test(monthParam.trim())
    ? monthParam.trim()
    : fallback;
  const [yearStr, monthStr] = raw.split('-');
  let year = Number(yearStr);
  let month = Number(monthStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    const [fy, fm] = fallback.split('-').map(Number);
    year = fy;
    month = fm;
  }
  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  const monthStart = `${monthKey}-01`;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextMonthStart = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
  return { monthKey, monthStart, nextMonthStart };
}

async function getActiveBillingContract(prisma, cafeId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT commission_bps::int AS "commissionBps",
              fixed_fee_per_order_piasters::bigint AS "fixedFeePerOrderPiasters",
              monthly_fee_piasters::bigint AS "monthlyFeePiasters"
       FROM cafe_billing_contracts
       WHERE cafe_id = $1
         AND (effective_to IS NULL OR effective_to >= CURRENT_DATE)
       ORDER BY updated_at DESC NULLS LAST, created_at DESC
       LIMIT 1`,
      String(cafeId),
    );
    return rows[0] || { commissionBps: 0, fixedFeePerOrderPiasters: 0n, monthlyFeePiasters: 0n };
  } catch {
    return { commissionBps: 0, fixedFeePerOrderPiasters: 0n, monthlyFeePiasters: 0n };
  }
}

async function getOutstandingPlatformBalance(prisma, cafeId) {
  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT COALESCE(SUM(total_due_piasters - paid_piasters), 0)::bigint AS "outstandingPiasters"
       FROM platform_invoices
       WHERE cafe_id = $1 AND status <> 'VOID'`,
      String(cafeId),
    );
    return Number(BigInt(rows[0]?.outstandingPiasters ?? 0)) / 100;
  } catch {
    return 0;
  }
}

export async function getCafeFinanceSummary(prisma, cafeId, options = {}) {
  await ensureCafeFinanceIndexes(prisma);
  const { monthKey, monthStart, nextMonthStart } = parseMonthRange(options.month);

  const [orderRows, contract, outstandingPlatformDue] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS "ordersCount",
              COALESCE(SUM(${NET_ORDER_SQL}), 0)::float8 AS "netSales",
              COALESCE(SUM(COALESCE(discount, 0)), 0)::float8 AS "totalDiscounts",
              COALESCE(SUM(CASE WHEN ${IS_CASH_PAYMENT_SQL} THEN (${NET_ORDER_SQL}) ELSE 0 END), 0)::float8 AS "cashSales",
              COALESCE(SUM(CASE WHEN NOT ${IS_CASH_PAYMENT_SQL} THEN (${NET_ORDER_SQL}) ELSE 0 END), 0)::float8 AS "onlineSales"
       FROM orders
       WHERE "cafeId" = $1
         AND ${COMPLETED_ORDER_STATUS_SQL}
         AND "createdAt" >= $2::timestamptz
         AND "createdAt" < $3::timestamptz`,
      String(cafeId),
      `${monthStart}T00:00:00+02:00`,
      `${nextMonthStart}T00:00:00+02:00`,
    ),
    getActiveBillingContract(prisma, cafeId),
    getOutstandingPlatformBalance(prisma, cafeId),
  ]);

  const ord = orderRows[0] || {};
  const ordersCount = Number(ord.ordersCount || 0);
  const netSales = Number(ord.netSales || 0);
  const cashSales = Number(ord.cashSales || 0);
  const onlineSales = Number(ord.onlineSales || 0);
  const totalDiscounts = Number(ord.totalDiscounts || 0);

  const commissionBps = Number(contract.commissionBps || 0);
  const commissionRate = commissionBps / 100;
  const fixedFeePerOrder = Number(BigInt(contract.fixedFeePerOrderPiasters ?? 0)) / 100;
  const monthlySubscriptionFee = Number(BigInt(contract.monthlyFeePiasters ?? 0)) / 100;
  const platformCommission = Number(
    ((netSales * (commissionBps / 10000)) + (ordersCount * fixedFeePerOrder)).toFixed(2),
  );
  const cafeNetEarnings = Number((netSales - platformCommission).toFixed(2));

  return {
    month: monthKey,
    ordersCount,
    netSales,
    cashSales,
    onlineSales,
    totalDiscounts,
    commissionRate,
    fixedFeePerOrder,
    monthlySubscriptionFee,
    platformCommission,
    cafeNetEarnings,
    outstandingPlatformDue,
  };
}

export async function listCafeFinanceOrders(prisma, cafeId, options = {}) {
  const { monthKey, monthStart, nextMonthStart } = parseMonthRange(options.month);
  const page = Math.max(1, Math.min(1000, Number(options.page) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(options.pageSize) || 25));
  const offset = (page - 1) * pageSize;

  const [rows, countRows, contract] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT id,
              "customerName",
              (${GROSS_ORDER_SQL})::float8 AS subtotal,
              COALESCE(discount, 0)::float8 AS discount,
              (${NET_ORDER_SQL})::float8 AS total,
              CASE WHEN ${IS_CASH_PAYMENT_SQL} THEN 'cash' ELSE 'online' END AS "paymentMethod",
              status,
              TO_CHAR("createdAt" AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD HH24:MI') AS "createdAt"
       FROM orders
       WHERE "cafeId" = $1
         AND ${COMPLETED_ORDER_STATUS_SQL}
         AND "createdAt" >= $2::timestamptz
         AND "createdAt" < $3::timestamptz
       ORDER BY "createdAt" DESC
       LIMIT $4 OFFSET $5`,
      String(cafeId),
      `${monthStart}T00:00:00+02:00`,
      `${nextMonthStart}T00:00:00+02:00`,
      pageSize,
      offset,
    ),
    prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS total
       FROM orders
       WHERE "cafeId" = $1
         AND ${COMPLETED_ORDER_STATUS_SQL}
         AND "createdAt" >= $2::timestamptz
         AND "createdAt" < $3::timestamptz`,
      String(cafeId),
      `${monthStart}T00:00:00+02:00`,
      `${nextMonthStart}T00:00:00+02:00`,
    ),
    getActiveBillingContract(prisma, cafeId),
  ]);

  const commissionBps = Number(contract.commissionBps || 0);
  const fixedFeePerOrder = Number(BigInt(contract.fixedFeePerOrderPiasters ?? 0)) / 100;
  const total = countRows[0]?.total ?? rows.length;

  return {
    month: monthKey,
    items: rows.map((r) => {
      const orderTotal = Number(r.total || 0);
      const platformFee = Number(((orderTotal * (commissionBps / 10000)) + fixedFeePerOrder).toFixed(2));
      const cafeNet = Number((orderTotal - platformFee).toFixed(2));
      return {
        id: r.id,
        customerName: r.customerName || 'عميل',
        subtotal: Number(r.subtotal || 0),
        discount: Number(r.discount || 0),
        total: orderTotal,
        paymentMethod: String(r.paymentMethod || 'cash').toLowerCase(),
        platformFee,
        cafeNet,
        createdAt: r.createdAt,
      };
    }),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function listCafePlatformInvoices(prisma, cafeId, options = {}) {
  await ensureCafeFinanceIndexes(prisma);
  const page = Math.max(1, Math.min(1000, Number(options.page) || 1));
  const pageSize = Math.max(1, Math.min(50, Number(options.pageSize) || 20));
  const offset = (page - 1) * pageSize;

  try {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT id,
              invoice_number AS "invoiceNumber",
              TO_CHAR(period_start, 'YYYY-MM-DD') AS "periodStart",
              TO_CHAR(period_end, 'YYYY-MM-DD') AS "periodEnd",
              TO_CHAR(due_date, 'YYYY-MM-DD') AS "dueDate",
              orders_count::int AS "ordersCount",
              gross_orders_piasters::bigint AS "grossOrdersPiasters",
              total_due_piasters::bigint AS "totalDuePiasters",
              paid_piasters::bigint AS "paidPiasters",
              status
       FROM platform_invoices
       WHERE cafe_id = $1 AND status <> 'VOID'
       ORDER BY period_end DESC, created_at DESC
       LIMIT $2 OFFSET $3`,
      String(cafeId),
      pageSize,
      offset,
    );

    return {
      items: rows.map((r) => {
        const totalDue = Number(BigInt(r.totalDuePiasters ?? 0)) / 100;
        const paid = Number(BigInt(r.paidPiasters ?? 0)) / 100;
        return {
          id: r.id,
          invoiceNumber: r.invoiceNumber,
          periodStart: r.periodStart,
          periodEnd: r.periodEnd,
          dueDate: r.dueDate,
          ordersCount: Number(r.ordersCount || 0),
          grossOrders: Number(BigInt(r.grossOrdersPiasters ?? 0)) / 100,
          totalDue,
          paid,
          remaining: Math.max(0, Number((totalDue - paid).toFixed(2))),
          status: r.status,
        };
      }),
    };
  } catch {
    return { items: [] };
  }
}
