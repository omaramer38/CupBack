const ALLOWED_PAYMENT_TYPES = new Set(['all', 'cash', 'card']);
const ALLOWED_FULFILMENT_TYPES = new Set(['all', 'delivery', 'in_cafe']);

function parseIsoBoundary(raw, endOfDay = false) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return endOfDay ? `${trimmed}T23:59:59.999Z` : `${trimmed}T00:00:00.000Z`;
  }
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

export function parseAnalyticsFilters(raw = {}) {
  const paymentType = String(raw.paymentType || 'all').trim().toLowerCase();
  const fulfilmentType = String(raw.fulfilmentType || 'all').trim().toLowerCase();
  const cafeId = typeof raw.cafeId === 'string' && raw.cafeId.trim() ? raw.cafeId.trim() : null;
  if (!ALLOWED_PAYMENT_TYPES.has(paymentType)) {
    throw Object.assign(new Error('Invalid paymentType filter; expected all, cash, or card.'), { statusCode: 400 });
  }
  if (!ALLOWED_FULFILMENT_TYPES.has(fulfilmentType)) {
    throw Object.assign(new Error('Invalid fulfilmentType filter; expected all, delivery, or in_cafe.'), { statusCode: 400 });
  }
  const from = parseIsoBoundary(raw.from, false);
  const to = parseIsoBoundary(raw.to, true);
  if (raw.from && !from) {
    throw Object.assign(new Error('Invalid from date filter.'), { statusCode: 400 });
  }
  if (raw.to && !to) {
    throw Object.assign(new Error('Invalid to date filter.'), { statusCode: 400 });
  }
  return { from, to, paymentType, fulfilmentType, cafeId };
}

function buildOrderWhereSql(filters, alias = 'o') {
  const clauses = ['1=1'];
  const params = [];
  if (filters.cafeId) {
    params.push(filters.cafeId);
    clauses.push(`${alias}."cafeId" = $${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from);
    clauses.push(`${alias}."createdAt" >= $${params.length}::timestamptz`);
  }
  if (filters.to) {
    params.push(filters.to);
    clauses.push(`${alias}."createdAt" <= $${params.length}::timestamptz`);
  }
  if (filters.paymentType !== 'all') {
    params.push(filters.paymentType);
    clauses.push(`${alias}.payment_type = $${params.length}`);
  }
  if (filters.fulfilmentType !== 'all') {
    params.push(filters.fulfilmentType);
    clauses.push(`${alias}.fulfilment_type = $${params.length}`);
  }
  return { whereSql: clauses.join(' AND '), params };
}

function formatSummary(orderRow = {}, reasonRows = [], ledgerRow = {}) {
  const cashCommissionReceivablePiasters = Number(ledgerRow.cashCommissionReceivablePiasters || 0);
  const cardCafePayablePiasters = Number(ledgerRow.cardCafePayablePiasters || 0);
  const commissionOwedToCupbackPiasters = Number(ledgerRow.commissionOwedToCupbackPiasters || 0);
  const netPayableToCafePiasters = cardCafePayablePiasters - cashCommissionReceivablePiasters;

  return {
    totalOrders: Number(orderRow.totalOrders || 0),
    acceptedOrders: Number(orderRow.acceptedOrders || 0),
    rejectedOrders: Number(orderRow.rejectedOrders || 0),
    unpaidOrAbandonedOrders: Number(orderRow.unpaidOrAbandonedOrders || 0),
    rejectedReasons: reasonRows.map((r) => ({
      reason: r.reason,
      count: Number(r.count || 0),
    })),
    byPaymentType: {
      cash: {
        count: Number(orderRow.cashCount || 0),
        totalPiasters: Number(orderRow.cashTotalPiasters || 0),
      },
      card: {
        count: Number(orderRow.cardCount || 0),
        totalPiasters: Number(orderRow.cardTotalPiasters || 0),
      },
    },
    byFulfilmentType: {
      delivery: {
        count: Number(orderRow.deliveryCount || 0),
        totalPiasters: Number(orderRow.deliveryTotalPiasters || 0),
      },
      in_cafe: {
        count: Number(orderRow.inCafeCount || 0),
        totalPiasters: Number(orderRow.inCafeTotalPiasters || 0),
        selfCollectCount: Number(orderRow.inCafeSelfCollectCount || 0),
        selfCollectTotalPiasters: Number(orderRow.inCafeSelfCollectTotalPiasters || 0),
        assistedCount: Number(orderRow.inCafeAssistedCount || 0),
        assistedTotalPiasters: Number(orderRow.inCafeAssistedTotalPiasters || 0),
      },
    },
    ledger: {
      commissionOwedToCupbackPiasters,
      cashCommissionReceivablePiasters,
      cardCafePayablePiasters,
      netPayableToCafePiasters,
    },
  };
}

async function queryAggregateStats(prisma, filters) {
  const { whereSql, params } = buildOrderWhereSql(filters, 'o');
  const [orderAggRows, reasonRows, ledgerAggRows] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT
         COUNT(*)::int AS "totalOrders",
         COUNT(*) FILTER (WHERE o.status IN ('preparing', 'ready', 'done'))::int AS "acceptedOrders",
         COUNT(*) FILTER (WHERE o.status = 'rejected')::int AS "rejectedOrders",
         COUNT(*) FILTER (WHERE o.status IN ('pending_payment', 'abandoned'))::int AS "unpaidOrAbandonedOrders",
         COUNT(*) FILTER (WHERE o.payment_type = 'cash')::int AS "cashCount",
         COALESCE(SUM(ROUND(o.total * 100)) FILTER (WHERE o.payment_type = 'cash'), 0)::bigint AS "cashTotalPiasters",
         COUNT(*) FILTER (WHERE o.payment_type = 'card')::int AS "cardCount",
         COALESCE(SUM(ROUND(o.total * 100)) FILTER (WHERE o.payment_type = 'card'), 0)::bigint AS "cardTotalPiasters",
         COUNT(*) FILTER (WHERE o.fulfilment_type = 'delivery')::int AS "deliveryCount",
         COALESCE(SUM(ROUND(o.total * 100)) FILTER (WHERE o.fulfilment_type = 'delivery'), 0)::bigint AS "deliveryTotalPiasters",
         COUNT(*) FILTER (WHERE o.fulfilment_type = 'in_cafe')::int AS "inCafeCount",
         COALESCE(SUM(ROUND(o.total * 100)) FILTER (WHERE o.fulfilment_type = 'in_cafe'), 0)::bigint AS "inCafeTotalPiasters",
         COUNT(*) FILTER (WHERE o.fulfilment_type = 'in_cafe' AND o.self_collect = TRUE)::int AS "inCafeSelfCollectCount",
         COALESCE(SUM(ROUND(o.total * 100)) FILTER (WHERE o.fulfilment_type = 'in_cafe' AND o.self_collect = TRUE), 0)::bigint AS "inCafeSelfCollectTotalPiasters",
         COUNT(*) FILTER (WHERE o.fulfilment_type = 'in_cafe' AND o.self_collect = FALSE)::int AS "inCafeAssistedCount",
         COALESCE(SUM(ROUND(o.total * 100)) FILTER (WHERE o.fulfilment_type = 'in_cafe' AND o.self_collect = FALSE), 0)::bigint AS "inCafeAssistedTotalPiasters"
       FROM orders o
       WHERE ${whereSql}`,
      ...params,
    ),
    prisma.$queryRawUnsafe(
      `SELECT
         COALESCE(NULLIF(TRIM(o.rejection_reason), ''), 'unspecified') AS reason,
         COUNT(*)::int AS count
       FROM orders o
       WHERE ${whereSql} AND o.status = 'rejected'
       GROUP BY 1
       ORDER BY count DESC, reason ASC
       LIMIT 50`,
      ...params,
    ),
    prisma.$queryRawUnsafe(
      `SELECT
         COALESCE(SUM(-le.amount_piasters) FILTER (WHERE le.account = 'cupback_revenue'), 0)::bigint AS "commissionOwedToCupbackPiasters",
         COALESCE(SUM(le.amount_piasters) FILTER (WHERE le.account = 'cafe_receivable'), 0)::bigint AS "cashCommissionReceivablePiasters",
         COALESCE(SUM(-le.amount_piasters) FILTER (WHERE le.account = 'cafe_payable'), 0)::bigint AS "cardCafePayablePiasters"
       FROM ledger_entries le
       JOIN orders o ON o.id = le.order_id
       WHERE ${whereSql}`,
      ...params,
    ),
  ]);

  return formatSummary(orderAggRows[0], reasonRows, ledgerAggRows[0]);
}

export async function getCafeOrderAnalytics(prisma, cafeId, rawFilters = {}) {
  const filters = parseAnalyticsFilters({ ...rawFilters, cafeId });
  const summary = await queryAggregateStats(prisma, filters);
  return {
    cafeId,
    filters: {
      from: filters.from,
      to: filters.to,
      paymentType: filters.paymentType,
      fulfilmentType: filters.fulfilmentType,
    },
    ...summary,
  };
}

export async function getPlatformOrderAnalytics(prisma, rawFilters = {}) {
  const filters = parseAnalyticsFilters(rawFilters);
  const { whereSql, params } = buildOrderWhereSql(filters, 'o');
  const limitParam = params.length + 1;

  const [summary, perCafeRows, problemOrderRows] = await Promise.all([
    queryAggregateStats(prisma, filters),
    prisma.$queryRawUnsafe(
      `WITH order_agg AS (
         SELECT
           o."cafeId" AS cafe_id,
           COUNT(*)::int AS "totalOrders",
           COUNT(*) FILTER (WHERE o.status IN ('preparing', 'ready', 'done'))::int AS "acceptedOrders",
           COUNT(*) FILTER (WHERE o.status = 'rejected')::int AS "rejectedOrders",
           COUNT(*) FILTER (WHERE o.status IN ('pending_payment', 'abandoned'))::int AS "unpaidOrAbandonedOrders",
           COUNT(*) FILTER (WHERE o.payment_type = 'cash')::int AS "cashCount",
           COALESCE(SUM(ROUND(o.total * 100)) FILTER (WHERE o.payment_type = 'cash'), 0)::bigint AS "cashTotalPiasters",
           COUNT(*) FILTER (WHERE o.payment_type = 'card')::int AS "cardCount",
           COALESCE(SUM(ROUND(o.total * 100)) FILTER (WHERE o.payment_type = 'card'), 0)::bigint AS "cardTotalPiasters",
           COUNT(*) FILTER (WHERE o.fulfilment_type = 'delivery')::int AS "deliveryCount",
           COALESCE(SUM(ROUND(o.total * 100)) FILTER (WHERE o.fulfilment_type = 'delivery'), 0)::bigint AS "deliveryTotalPiasters",
           COUNT(*) FILTER (WHERE o.fulfilment_type = 'in_cafe')::int AS "inCafeCount",
           COALESCE(SUM(ROUND(o.total * 100)) FILTER (WHERE o.fulfilment_type = 'in_cafe'), 0)::bigint AS "inCafeTotalPiasters"
         FROM orders o
         WHERE ${whereSql}
         GROUP BY o."cafeId"
       ),
       ledger_agg AS (
         SELECT
           o."cafeId" AS cafe_id,
           COALESCE(SUM(-le.amount_piasters) FILTER (WHERE le.account = 'cupback_revenue'), 0)::bigint AS "commissionOwedToCupbackPiasters",
           COALESCE(SUM(le.amount_piasters) FILTER (WHERE le.account = 'cafe_receivable'), 0)::bigint AS "cashCommissionReceivablePiasters",
           COALESCE(SUM(-le.amount_piasters) FILTER (WHERE le.account = 'cafe_payable'), 0)::bigint AS "cardCafePayablePiasters"
         FROM ledger_entries le
         JOIN orders o ON o.id = le.order_id
         WHERE ${whereSql}
         GROUP BY o."cafeId"
       )
       SELECT
         c.id AS "cafeId",
         c.name_ar AS "nameAr",
         c.name_en AS "nameEn",
         oa."totalOrders",
         oa."acceptedOrders",
         oa."rejectedOrders",
         oa."unpaidOrAbandonedOrders",
         oa."cashCount",
         oa."cashTotalPiasters",
         oa."cardCount",
         oa."cardTotalPiasters",
         oa."deliveryCount",
         oa."deliveryTotalPiasters",
         oa."inCafeCount",
         oa."inCafeTotalPiasters",
         COALESCE(la."commissionOwedToCupbackPiasters", 0)::bigint AS "commissionOwedToCupbackPiasters",
         COALESCE(la."cashCommissionReceivablePiasters", 0)::bigint AS "cashCommissionReceivablePiasters",
         COALESCE(la."cardCafePayablePiasters", 0)::bigint AS "cardCafePayablePiasters"
       FROM order_agg oa
       JOIN cafes c ON c.id = oa.cafe_id
       LEFT JOIN ledger_agg la ON la.cafe_id = oa.cafe_id
       ORDER BY oa."totalOrders" DESC, c.id ASC
       LIMIT $${limitParam}`,
      ...params,
      100,
    ),
    prisma.$queryRawUnsafe(
      `SELECT
         o.id AS "orderId",
         o."cafeId",
         o.status,
         o."customerName",
         o."customerPhone",
         ROUND(o.total * 100)::int AS "totalPiasters",
         o.payment_type AS "paymentType",
         o.fulfilment_type AS "fulfilmentType",
         o.rejection_reason AS "rejectionReason",
         o.rejected_by_user_id AS "rejectedByUserId",
         o.rejected_by_role AS "rejectedByRole",
         o.rejected_at AS "rejectedAt",
         o."createdAt"
       FROM orders o
       WHERE ${whereSql}
         AND o.status IN ('rejected', 'pending_payment', 'abandoned')
       ORDER BY o."createdAt" DESC
       LIMIT $${limitParam}`,
      ...params,
      100,
    ),
  ]);

  const cafes = perCafeRows.map((row) => {
    const cashCommissionReceivablePiasters = Number(row.cashCommissionReceivablePiasters || 0);
    const cardCafePayablePiasters = Number(row.cardCafePayablePiasters || 0);
    return {
      cafeId: row.cafeId,
      nameAr: row.nameAr,
      nameEn: row.nameEn,
      totalOrders: Number(row.totalOrders || 0),
      acceptedOrders: Number(row.acceptedOrders || 0),
      rejectedOrders: Number(row.rejectedOrders || 0),
      unpaidOrAbandonedOrders: Number(row.unpaidOrAbandonedOrders || 0),
      byPaymentType: {
        cash: { count: Number(row.cashCount || 0), totalPiasters: Number(row.cashTotalPiasters || 0) },
        card: { count: Number(row.cardCount || 0), totalPiasters: Number(row.cardTotalPiasters || 0) },
      },
      byFulfilmentType: {
        delivery: { count: Number(row.deliveryCount || 0), totalPiasters: Number(row.deliveryTotalPiasters || 0) },
        in_cafe: { count: Number(row.inCafeCount || 0), totalPiasters: Number(row.inCafeTotalPiasters || 0) },
      },
      ledger: {
        commissionOwedToCupbackPiasters: Number(row.commissionOwedToCupbackPiasters || 0),
        cashCommissionReceivablePiasters,
        cardCafePayablePiasters,
        netPayableToCafePiasters: cardCafePayablePiasters - cashCommissionReceivablePiasters,
      },
    };
  });

  const rejectedOrders = [];
  const unpaidOrders = [];
  for (const row of problemOrderRows) {
    const item = {
      orderId: row.orderId,
      cafeId: row.cafeId,
      status: row.status,
      customerName: row.customerName,
      customerPhone: row.customerPhone,
      totalPiasters: Number(row.totalPiasters || 0),
      paymentType: row.paymentType,
      fulfilmentType: row.fulfilmentType,
      rejectionReason: row.rejectionReason || null,
      rejectedByUserId: row.rejectedByUserId || null,
      rejectedByRole: row.rejectedByRole || null,
      rejectedAt: row.rejectedAt || null,
      createdAt: row.createdAt,
    };
    if (row.status === 'rejected') rejectedOrders.push(item);
    else unpaidOrders.push(item);
  }

  return {
    filters: {
      from: filters.from,
      to: filters.to,
      paymentType: filters.paymentType,
      fulfilmentType: filters.fulfilmentType,
      cafeId: filters.cafeId,
    },
    ...summary,
    cafes,
    rejectedOrders,
    unpaidOrders,
  };
}

export async function getCashLedgerReconciliation(prisma, { cafeId = null, limit = 100 } = {}) {
  const safeLimit = Math.max(1, Math.min(500, Number.parseInt(limit, 10) || 100));
  const cleanCafeId = typeof cafeId === 'string' && cafeId.trim() ? cafeId.trim() : null;
  const orderParams = cleanCafeId ? [cleanCafeId, safeLimit] : [safeLimit];
  const orderCafeClause = cleanCafeId ? 'AND o."cafeId" = $1' : '';
  const orderLimitParam = cleanCafeId ? '$2' : '$1';

  const ledgerParams = cleanCafeId ? [cleanCafeId, safeLimit] : [safeLimit];
  const ledgerCafeClause = cleanCafeId ? 'AND le.cafe_id = $1' : '';
  const ledgerLimitParam = cleanCafeId ? '$2' : '$1';

  const [missingLedgerOrders, orphanLedgerEntries] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT
         o.id AS "orderId",
         o."cafeId",
         o.status,
         o.payment_type AS "paymentType",
         ROUND(o.total * 100)::int AS "totalPiasters",
         o.commission_bps AS "commissionBps",
         o."createdAt",
         o."updatedAt"
       FROM orders o
       WHERE o.status = 'done'
         AND o.payment_type = 'cash'
         ${orderCafeClause}
         AND NOT EXISTS (
           SELECT 1
           FROM ledger_entries le
           WHERE le.order_id = o.id
             AND le.gateway_name = 'cash'
             AND le.entry_type = 'cash_commission_receivable'
         )
       ORDER BY o."updatedAt" DESC, o.id ASC
       LIMIT ${orderLimitParam}`,
      ...orderParams,
    ),
    prisma.$queryRawUnsafe(
      `SELECT
         le.id AS "ledgerEntryId",
         le.order_id AS "orderId",
         le.cafe_id AS "cafeId",
         le.entry_type AS "entryType",
         le.account,
         le.amount_piasters::int AS "amountPiasters",
         le.gateway_name AS "gatewayName",
         o.status AS "orderStatus",
         o.payment_type AS "orderPaymentType",
         le.created_at AS "createdAt"
       FROM ledger_entries le
       LEFT JOIN orders o ON o.id = le.order_id
       WHERE le.gateway_name = 'cash'
         ${ledgerCafeClause}
         AND (o.id IS NULL OR o.status <> 'done' OR o.payment_type <> 'cash')
       ORDER BY le.created_at DESC, le.id ASC
       LIMIT ${ledgerLimitParam}`,
      ...ledgerParams,
    ),
  ]);

  return {
    ok: missingLedgerOrders.length === 0 && orphanLedgerEntries.length === 0,
    missingLedgerOrders: missingLedgerOrders.map((r) => ({
      orderId: r.orderId,
      cafeId: r.cafeId,
      status: r.status,
      paymentType: r.paymentType,
      totalPiasters: Number(r.totalPiasters || 0),
      commissionBps: Number(r.commissionBps ?? 800),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
    orphanLedgerEntries: orphanLedgerEntries.map((r) => ({
      ledgerEntryId: r.ledgerEntryId,
      orderId: r.orderId,
      cafeId: r.cafeId,
      entryType: r.entryType,
      account: r.account,
      amountPiasters: Number(r.amountPiasters || 0),
      gatewayName: r.gatewayName,
      orderStatus: r.orderStatus || null,
      orderPaymentType: r.orderPaymentType || null,
      createdAt: r.createdAt,
    })),
  };
}
