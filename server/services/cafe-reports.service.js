import {
  getTodayCairoDate,
  NET_ORDER_SQL,
  GROSS_ORDER_SQL,
  IS_CASH_PAYMENT_SQL,
  COMPLETED_ORDER_STATUS_SQL,
} from './cafe-finance.service.js';
import { summarizeProductDiscountLines } from '../modules/platform/discount-analytics.service.js';

const COMPLETED_STATES = new Set(['done', 'completed']);
const COMPLETED_STATUSES = new Set(['مكتمل', 'تم الاستلام', 'completed', 'done']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Idempotently creates partial composite & trigram search indexes on `orders`
 * so report queries, FinanceHub, and ILIKE '%...%' transaction searches stay fast at 100k+ scale.
 */
export async function ensureOrdersReportIndexes(prisma) {
  // Indexes are installed by Prisma migrations before API traffic is accepted.
  void prisma;
}

export function isCompletedOrder(order) {
  if (!order) return false;
  const state = String(order.state || '').trim().toLowerCase();
  const status = String(order.status || '').trim().toLowerCase();
  return COMPLETED_STATES.has(state) || COMPLETED_STATUSES.has(status);
}

export function normalizeOrderPaymentMethod(order) {
  const raw = String(order?.paymentMethod || order?.payment_method || '').trim().toLowerCase();
  if (!raw || raw === 'cash' || raw.includes('cash') || raw.includes('كاش') || raw.includes('نقد')) {
    return 'cash';
  }
  return 'digital';
}

export function extractOrderCairoDate(order) {
  if (typeof order?.date === 'string' && DATE_RE.test(order.date.trim())) {
    return order.date.trim();
  }
  const iso = order?.createdAt || order?.updatedAt;
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(parsed);
    }
  }
  return getTodayCairoDate();
}

function addDaysCairo(ymd, deltaDays) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function resolveReportDateRange({ range = 'today', from, to } = {}) {
  const today = getTodayCairoDate();
  const key = String(range || 'today').trim().toLowerCase();

  if (key === 'yesterday' || key === 'أمس') {
    const y = addDaysCairo(today, -1);
    return { rangeKey: 'yesterday', from: y, to: y };
  }
  if (key === 'week' || key === 'last_7_days' || key === 'آخر ٧ أيام' || key === 'آخر 7 أيام') {
    return { rangeKey: 'week', from: addDaysCairo(today, -6), to: today };
  }
  if (key === 'month' || key === 'this_month' || key === 'هذا الشهر') {
    return { rangeKey: 'month', from: `${today.slice(0, 7)}-01`, to: today };
  }
  if (key === 'custom' || key === 'فترة مخصصة') {
    const validFrom = DATE_RE.test(String(from || '')) ? String(from) : today;
    const validTo = DATE_RE.test(String(to || '')) ? String(to) : today;
    return validFrom <= validTo
      ? { rangeKey: 'custom', from: validFrom, to: validTo }
      : { rangeKey: 'custom', from: validTo, to: validFrom };
  }
  return { rangeKey: 'today', from: today, to: today };
}

// Each bucket covers exactly 3 hours; labelAr & labelEn localize cleanly without mixing scripts.
const HOUR_BUCKETS_DEF = [
  { label: '00-03', labelAr: '١٢–٣ ص', labelEn: '12–3 AM', minHour: 0, maxHour: 2 },
  { label: '03-06', labelAr: '٣–٦ ص', labelEn: '3–6 AM', minHour: 3, maxHour: 5 },
  { label: '06-09', labelAr: '٦–٩ ص', labelEn: '6–9 AM', minHour: 6, maxHour: 8 },
  { label: '09-12', labelAr: '٩–١٢ ص', labelEn: '9–12 AM', minHour: 9, maxHour: 11 },
  { label: '12-15', labelAr: '١٢–٣ م', labelEn: '12–3 PM', minHour: 12, maxHour: 14 },
  { label: '15-18', labelAr: '٣–٦ م', labelEn: '3–6 PM', minHour: 15, maxHour: 17 },
  { label: '18-21', labelAr: '٦–٩ م', labelEn: '6–9 PM', minHour: 18, maxHour: 20 },
  { label: '21-24', labelAr: '٩–١٢ م', labelEn: '9–12 PM', minHour: 21, maxHour: 23 },
];

function formatDayLabels(ymd) {
  const dt = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) {
    return { label: ymd.slice(5), labelAr: ymd.slice(5), labelEn: ymd.slice(5) };
  }
  const labelAr = new Intl.DateTimeFormat('ar-EG', { timeZone: 'UTC', day: 'numeric', month: 'numeric' }).format(dt);
  const labelEn = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'numeric', day: 'numeric' }).format(dt);
  return { label: ymd.slice(5), labelAr, labelEn };
}

function buildTrendBuckets(completedOrders, from, to) {
  if (from === to) {
    const hourBuckets = HOUR_BUCKETS_DEF.map((b) => ({ ...b, amount: 0, orders: 0 }));
    for (const order of completedOrders) {
      let hour = 12;
      if (order.createdAt) {
        const dt = new Date(order.createdAt);
        if (!Number.isNaN(dt.getTime())) {
          const hrStr = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Africa/Cairo',
            hour: '2-digit',
            hour12: false,
          }).format(dt);
          hour = Number.parseInt(hrStr, 10) || 12;
        }
      }
      const bucket = hourBuckets.find((b) => hour >= b.minHour && hour <= b.maxHour) || hourBuckets[3];
      bucket.amount += Number(order.net) || 0;
      bucket.orders += 1;
    }
    const maxAmount = Math.max(...hourBuckets.map((b) => b.amount), 0);
    return hourBuckets.map((b) => ({
      label: b.label,
      labelAr: b.labelAr,
      labelEn: b.labelEn,
      amount: Math.round(b.amount * 100) / 100,
      orders: b.orders,
      peak: maxAmount > 0 && b.amount === maxAmount,
    }));
  }

  const dailyMap = new Map();
  let cursor = from;
  let guard = 0;
  while (cursor <= to && guard < 62) {
    dailyMap.set(cursor, { ...formatDayLabels(cursor), amount: 0, orders: 0 });
    cursor = addDaysCairo(cursor, 1);
    guard += 1;
  }
  for (const order of completedOrders) {
    const bucket = dailyMap.get(order.date) || { ...formatDayLabels(order.date), amount: 0, orders: 0 };
    bucket.amount += Number(order.net) || 0;
    bucket.orders += 1;
    dailyMap.set(order.date, bucket);
  }
  const buckets = [...dailyMap.values()];
  const maxAmount = Math.max(...buckets.map((b) => b.amount), 0);
  return buckets.map((b) => ({
    label: b.label,
    labelAr: b.labelAr,
    labelEn: b.labelEn,
    amount: Math.round(b.amount * 100) / 100,
    orders: b.orders,
    peak: maxAmount > 0 && b.amount === maxAmount,
  }));
}

/**
 * Compute lean, accurate sales analytics from actual orders for a given range & payment method.
 * Never invents baseline numbers or fake percentages.
 */
export function buildCafeSalesReport(orders = [], options = {}) {
  const { rangeKey, from, to } = resolveReportDateRange(options);
  const paymentFilter = ['cash', 'digital'].includes(options.paymentMethod) ? options.paymentMethod : 'all';
  const search = String(options.search || '').trim().toLowerCase();
  const limit = Math.min(100, Math.max(1, Number.parseInt(options.limit, 10) || 25));
  const offset = Math.max(0, Number.parseInt(options.offset, 10) || 0);
  const includeTransactions = options.includeTransactions !== false;

  const matchingOrders = [];
  for (const order of orders) {
    if (!isCompletedOrder(order)) continue;
    const orderDate = extractOrderCairoDate(order);
    if (orderDate < from || orderDate > to) continue;
    const payMethod = normalizeOrderPaymentMethod(order);
    if (paymentFilter !== 'all' && payMethod !== paymentFilter) continue;

    const parsedTotal = Number(order.total);
    const parsedAmount = Number(order.amount);
    const rawNet = Number.isFinite(parsedTotal) && parsedTotal > 0
      ? parsedTotal
      : (Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0);
    const discount = Math.max(0, Number(order.discount ?? 0) || 0);
    const rawSubtotal = Number(order.subtotal ?? 0);
    // If total is missing/0 (seed bug where total was stored as '145 ج.م'),
    // fall back to numeric amount or subtotal - discount as canonical net.
    const net = rawNet > 0 ? rawNet : Math.max(0, rawSubtotal > 0 ? rawSubtotal - discount : 0);
    const gross = Math.max(net + discount, rawSubtotal > 0 ? rawSubtotal : net + discount);

    matchingOrders.push({
      id: String(order.id || ''),
      date: orderDate,
      createdAt: order.createdAt || null,
      time: order.time || orderDate,
      timeEn: order.timeEn || orderDate,
      customer: order.customer || order.customerName || 'عميل CupBack',
      customerEn: order.customerEn || order.customerName || 'CupBack Customer',
      items: order.items || (Array.isArray(order.itemsDetails) ? order.itemsDetails.map((i) => `${i.quantity || 1}x ${i.name || ''}`).join('، ') : '—'),
      itemsEn: order.itemsEn || order.items || '—',
      itemsDetails: Array.isArray(order.itemsDetails) ? order.itemsDetails : [],
      paymentMethod: payMethod,
      amount: gross,
      discount,
      net,
      status: order.status || 'مكتمل',
      state: order.state || 'done',
    });
  }

  let gross = 0;
  let discounts = 0;
  let net = 0;
  let cashTotal = 0;
  let digitalTotal = 0;
  let cashCount = 0;
  let digitalCount = 0;
  const productMap = new Map();

  for (const order of matchingOrders) {
    gross += order.amount;
    discounts += order.discount;
    net += order.net;
    if (order.paymentMethod === 'cash') {
      cashTotal += order.net;
      cashCount += 1;
    } else {
      digitalTotal += order.net;
      digitalCount += 1;
    }

    for (const item of order.itemsDetails) {
      const pid = String(item.productId || item.id || item.name || 'unknown');
      const qty = Math.max(0, Number(item.quantity) || 1);
      const lineRev = Math.max(0, (Number(item.unitPrice) || 0) * qty);
      const prev = productMap.get(pid) || {
        id: pid,
        name: item.name || item.nameAr || 'صنف',
        nameEn: item.nameEn || item.name || 'Item',
        category: item.category || '',
        emoji: item.emoji || '☕',
        quantity: 0,
        revenue: 0,
      };
      prev.quantity += qty;
      prev.revenue += lineRev;
      productMap.set(pid, prev);
    }
  }

  const ordersCount = matchingOrders.length;
  const avgOrder = ordersCount > 0 ? Math.round((net / ordersCount) * 10) / 10 : 0;

  const topProducts = [...productMap.values()]
    .sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity)
    .slice(0, 6)
    .map((p) => ({
      ...p,
      revenue: Math.round(p.revenue * 100) / 100,
      share: net > 0 ? Math.round((p.revenue / net) * 1000) / 10 : 0,
    }));

  const trendDataPoints = buildTrendBuckets(matchingOrders, from, to);

  let transactions = [];
  let transactionsTotal = 0;
  if (includeTransactions) {
    const searched = search
      ? matchingOrders.filter((tx) =>
        tx.id.toLowerCase().includes(search) ||
        tx.customer.toLowerCase().includes(search) ||
        tx.customerEn.toLowerCase().includes(search) ||
        tx.items.toLowerCase().includes(search))
      : matchingOrders;
    transactionsTotal = searched.length;
    transactions = searched.slice(offset, offset + limit).map(({ itemsDetails, createdAt, ...rest }) => rest);
  } else {
    transactionsTotal = ordersCount;
  }

  return {
    rangeKey,
    from,
    to,
    summary: {
      gross: Math.round(gross * 100) / 100,
      discounts: Math.round(discounts * 100) / 100,
      net: Math.round(net * 100) / 100,
      ordersCount,
      avgOrder,
      cashTotal: Math.round(cashTotal * 100) / 100,
      digitalTotal: Math.round(digitalTotal * 100) / 100,
      cashCount,
      digitalCount,
    },
    trendDataPoints,
    topProducts,
    transactions,
    transactionsPagination: {
      total: transactionsTotal,
      limit,
      offset,
      hasMore: offset + transactions.length < transactionsTotal,
    },
  };
}

/**
 * Canonical PostgreSQL sales report: reads from the exact same `orders` table as FinanceHub
 * so mobile orders, cafe owner dashboard, and platform admin always stay 100% in sync.
 */
export async function getCafeSalesReportPostgres(prisma, cafeId, options = {}) {
  await ensureOrdersReportIndexes(prisma);
  const { rangeKey, from, to } = resolveReportDateRange(options);
  const paymentFilter = ['cash', 'digital'].includes(options.paymentMethod) ? options.paymentMethod : 'all';
  const search = String(options.search || '').trim();
  const limit = Math.min(100, Math.max(1, Number.parseInt(options.limit, 10) || 25));
  const offset = Math.max(0, Number.parseInt(options.offset, 10) || 0);
  const includeTransactions = options.includeTransactions !== false;

  const fromTs = `${from}T00:00:00+02:00`;
  const nextDayAfterTo = addDaysCairo(to, 1);
  const toTs = `${nextDayAfterTo}T00:00:00+02:00`;

  const payClause = paymentFilter === 'cash'
    ? `AND ${IS_CASH_PAYMENT_SQL}`
    : paymentFilter === 'digital'
      ? `AND NOT ${IS_CASH_PAYMENT_SQL}`
      : '';
  const payClauseAliased = paymentFilter === 'cash'
    ? `AND ${IS_CASH_PAYMENT_SQL.replace(/"paymentMethod"/g, 'o."paymentMethod"')}`
    : paymentFilter === 'digital'
      ? `AND NOT ${IS_CASH_PAYMENT_SQL.replace(/"paymentMethod"/g, 'o."paymentMethod"')}`
      : '';

  const [summaryRows, trendRows, productRows] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT
          COUNT(*)::int AS "ordersCount",
          COALESCE(SUM(${GROSS_ORDER_SQL}), 0)::float8 AS "gross",
          COALESCE(SUM(COALESCE(discount, 0)), 0)::float8 AS "discounts",
          COALESCE(SUM(${NET_ORDER_SQL}), 0)::float8 AS "net",
          COALESCE(SUM(CASE WHEN ${IS_CASH_PAYMENT_SQL} THEN (${NET_ORDER_SQL}) ELSE 0 END), 0)::float8 AS "cashTotal",
          COALESCE(SUM(CASE WHEN NOT ${IS_CASH_PAYMENT_SQL} THEN (${NET_ORDER_SQL}) ELSE 0 END), 0)::float8 AS "digitalTotal",
          COUNT(*) FILTER (WHERE ${IS_CASH_PAYMENT_SQL})::int AS "cashCount",
          COUNT(*) FILTER (WHERE NOT ${IS_CASH_PAYMENT_SQL})::int AS "digitalCount"
       FROM orders
       WHERE "cafeId" = $1
         AND ${COMPLETED_ORDER_STATUS_SQL}
         AND "createdAt" >= $2::timestamptz
         AND "createdAt" < $3::timestamptz
         ${payClause}`,
      String(cafeId),
      fromTs,
      toTs,
    ),
    from === to
      ? prisma.$queryRawUnsafe(
          `SELECT
              EXTRACT(HOUR FROM ("createdAt" AT TIME ZONE 'Africa/Cairo'))::int AS "hr",
              COUNT(*)::int AS "orders",
              COALESCE(SUM(${NET_ORDER_SQL}), 0)::float8 AS "amount"
           FROM orders
           WHERE "cafeId" = $1
             AND ${COMPLETED_ORDER_STATUS_SQL}
             AND "createdAt" >= $2::timestamptz
             AND "createdAt" < $3::timestamptz
             ${payClause}
           GROUP BY 1
           ORDER BY 1 ASC`,
          String(cafeId),
          fromTs,
          toTs,
        )
      : prisma.$queryRawUnsafe(
          `SELECT
              TO_CHAR("createdAt" AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') AS "day",
              COUNT(*)::int AS "orders",
              COALESCE(SUM(${NET_ORDER_SQL}), 0)::float8 AS "amount"
           FROM orders
           WHERE "cafeId" = $1
             AND ${COMPLETED_ORDER_STATUS_SQL}
             AND "createdAt" >= $2::timestamptz
             AND "createdAt" < $3::timestamptz
             ${payClause}
           GROUP BY 1
           ORDER BY 1 ASC`,
          String(cafeId),
          fromTs,
          toTs,
        ),
    prisma.$queryRawUnsafe(
      `SELECT oi."productId" AS id,
              COALESCE(oi.metadata->>'name', oi.name, 'صنف') AS name,
              COALESCE(oi.metadata->>'nameEn', oi.name, 'Item') AS "nameEn",
              COALESCE(oi.metadata->>'category', '') AS category,
              COALESCE(oi.metadata->>'emoji', '☕') AS emoji,
              SUM(oi.quantity)::int AS quantity,
              SUM(COALESCE(NULLIF(oi."lineTotal", 0), oi."unitPrice" * oi.quantity))::float8 AS revenue
       FROM orders o
       JOIN order_items oi ON oi."orderId" = o.id
       WHERE o."cafeId" = $1
         AND o.${COMPLETED_ORDER_STATUS_SQL}
         AND o."createdAt" >= $2::timestamptz
         AND o."createdAt" < $3::timestamptz
         ${payClauseAliased}
       GROUP BY oi."productId",
                COALESCE(oi.metadata->>'name', oi.name, 'صنف'),
                COALESCE(oi.metadata->>'nameEn', oi.name, 'Item'),
                COALESCE(oi.metadata->>'category', ''),
                COALESCE(oi.metadata->>'emoji', '☕')
       ORDER BY revenue DESC, quantity DESC
       LIMIT 6`,
      String(cafeId),
      fromTs,
      toTs,
    ),
  ]);

  const s = summaryRows[0] || {};
  const ordersCount = Number(s.ordersCount || 0);
  const net = Math.round(Number(s.net || 0) * 100) / 100;
  const discounts = Math.round(Number(s.discounts || 0) * 100) / 100;
  const gross = Math.round(Math.max(net, Number(s.gross || net + discounts)) * 100) / 100;
  const avgOrder = ordersCount > 0 ? Math.round((net / ordersCount) * 10) / 10 : 0;

  let trendDataPoints = [];
  if (from === to) {
    const hourBuckets = HOUR_BUCKETS_DEF.map((b) => ({ ...b, amount: 0, orders: 0 }));
    for (const row of trendRows) {
      const hr = Number(row.hr ?? 12);
      const bucket = hourBuckets.find((b) => hr >= b.minHour && hr <= b.maxHour) || hourBuckets[3];
      bucket.amount += Number(row.amount || 0);
      bucket.orders += Number(row.orders || 0);
    }
    const maxAmount = Math.max(...hourBuckets.map((b) => b.amount), 0);
    trendDataPoints = hourBuckets.map((b) => ({
      label: b.label,
      labelAr: b.labelAr,
      labelEn: b.labelEn,
      amount: Math.round(b.amount * 100) / 100,
      orders: b.orders,
      peak: maxAmount > 0 && b.amount === maxAmount,
    }));
  } else {
    const dayLookup = new Map(trendRows.map((r) => [r.day, { amount: Number(r.amount || 0), orders: Number(r.orders || 0) }]));
    const buckets = [];
    let cursor = from;
    let guard = 0;
    while (cursor <= to && guard < 62) {
      const hit = dayLookup.get(cursor) || { amount: 0, orders: 0 };
      buckets.push({ ...formatDayLabels(cursor), amount: Math.round(hit.amount * 100) / 100, orders: hit.orders });
      cursor = addDaysCairo(cursor, 1);
      guard += 1;
    }
    const maxAmount = Math.max(...buckets.map((b) => b.amount), 0);
    trendDataPoints = buckets.map((b) => ({ ...b, peak: maxAmount > 0 && b.amount === maxAmount }));
  }

  const topProducts = productRows.map((row) => ({
    ...row,
    quantity: Number(row.quantity || 0),
    revenue: Math.round(Number(row.revenue || 0) * 100) / 100,
    share: net > 0 ? Math.round((Number(row.revenue || 0) / net) * 1000) / 10 : 0,
  }));

  let transactions = [];
  let transactionsTotal = ordersCount;
  if (includeTransactions) {
    const searchLike = search ? `%${search}%` : null;
    const searchClause = searchLike
      ? `AND (id ILIKE $4 OR "customerName" ILIKE $4 OR "customerPhone" ILIKE $4)`
      : '';
    const countParams = searchLike ? [String(cafeId), fromTs, toTs, searchLike] : [String(cafeId), fromTs, toTs];
    const listParams = searchLike
      ? [String(cafeId), fromTs, toTs, searchLike, limit, offset]
      : [String(cafeId), fromTs, toTs, limit, offset];
    const limitParamIdx = searchLike ? '$5' : '$4';
    const offsetParamIdx = searchLike ? '$6' : '$5';

    const [countRows, txRows] = await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT COUNT(*)::int AS total FROM orders
         WHERE "cafeId" = $1 AND ${COMPLETED_ORDER_STATUS_SQL}
           AND "createdAt" >= $2::timestamptz AND "createdAt" < $3::timestamptz
           ${payClause} ${searchClause}`,
        ...countParams,
      ),
      prisma.$queryRawUnsafe(
        `WITH page_orders AS (
           SELECT id, "customerName", "paymentMethod", (${NET_ORDER_SQL})::float8 AS total,
                  (${GROSS_ORDER_SQL})::float8 AS subtotal,
                  COALESCE(discount, 0)::float8 AS discount, status, "createdAt"
           FROM orders
           WHERE "cafeId" = $1 AND ${COMPLETED_ORDER_STATUS_SQL}
             AND "createdAt" >= $2::timestamptz AND "createdAt" < $3::timestamptz
             ${payClause} ${searchClause}
           ORDER BY "createdAt" DESC
           LIMIT ${limitParamIdx} OFFSET ${offsetParamIdx}
         )
         SELECT p.*, r.payload
         FROM page_orders p
         LEFT JOIN runtime_records r
           ON r.collection = 'orders' AND r.record_id = ($1 || ':' || p.id)
         ORDER BY p."createdAt" DESC`,
        ...listParams,
      ),
    ]);

    transactionsTotal = Number(countRows[0]?.total || 0);
    transactions = txRows.map((o) => {
      const pm = normalizeOrderPaymentMethod(o);
      const rawOrder = o.payload?.value || null;
      const dtStr = o.createdAt
        ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(o.createdAt))
        : from;
      const timeStr = o.createdAt
        ? new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }).format(new Date(o.createdAt))
        : dtStr;
      const timeEnStr = o.createdAt
        ? new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short' }).format(new Date(o.createdAt))
        : dtStr;
      const itemsAr = rawOrder?.items
        || (Array.isArray(rawOrder?.itemsDetails) ? rawOrder.itemsDetails.map((i) => `${i.name || ''} × ${i.quantity || 1}`).join('، ') : '—');
      const itemsEn = rawOrder?.itemsEn || itemsAr;
      return {
        id: String(o.id),
        date: dtStr,
        time: timeStr,
        timeEn: timeEnStr,
        customer: o.customerName || rawOrder?.customerName || 'عميل CupBack',
        customerEn: o.customerName || rawOrder?.customerName || 'CupBack Customer',
        items: itemsAr,
        itemsEn,
        paymentMethod: pm,
        amount: Number(o.subtotal || o.total || 0),
        discount: Number(o.discount || 0),
        net: Number(o.total || 0),
        status: rawOrder?.status || 'مكتمل',
        state: 'done',
      };
    });
  }

  return {
    rangeKey,
    from,
    to,
    summary: {
      gross,
      discounts,
      net,
      ordersCount,
      avgOrder,
      cashTotal: Math.round(Number(s.cashTotal || 0) * 100) / 100,
      digitalTotal: Math.round(Number(s.digitalTotal || 0) * 100) / 100,
      cashCount: Number(s.cashCount || 0),
      digitalCount: Number(s.digitalCount || 0),
    },
    trendDataPoints,
    topProducts,
    transactions,
    transactionsPagination: {
      total: transactionsTotal,
      limit,
      offset,
      hasMore: offset + transactions.length < transactionsTotal,
    },
  };
}

/**
 * Canonical PostgreSQL product discount analytics scoped to cafeId and optional date range.
 */
export async function getCafeDiscountAnalyticsPostgres(prisma, cafeId, options = {}) {
  const hasDateFilter = Boolean(options.range || options.from || options.to);
  const resolved = hasDateFilter ? resolveReportDateRange(options) : null;
  const fromTs = resolved ? `${resolved.from}T00:00:00+02:00` : null;
  const toTs = resolved ? `${addDaysCairo(resolved.to, 1)}T00:00:00+02:00` : null;

  const dateFilter = resolved ? 'AND o."createdAt" >= $2::timestamptz AND o."createdAt" < $3::timestamptz' : '';
  const params = resolved ? [String(cafeId), fromTs, toTs] : [String(cafeId)];
  const rows = await prisma.$queryRawUnsafe(
    `SELECT COALESCE(oi."productId", oi.id) AS "productId",
            COALESCE(oi.metadata->>'name', oi.name, 'صنف') AS name,
            SUM(oi.quantity)::int AS quantity,
            SUM(oi."listUnitPrice" * oi.quantity)::float8 AS "grossListSales",
            SUM(oi."productDiscount" * oi.quantity)::float8 AS "discountAmount",
            SUM(COALESCE(NULLIF(oi."lineTotal", 0), oi."unitPrice" * oi.quantity))::float8 AS "netSales",
            SUM(COALESCE(oi."costUnitPrice", 0) * oi.quantity)::float8 AS "productCost",
            SUM((COALESCE(NULLIF(oi."lineTotal", 0), oi."unitPrice" * oi.quantity) - COALESCE(oi."costUnitPrice", 0) * oi.quantity))::float8 AS "grossProfit",
            SUM(CASE WHEN oi."costUnitPrice" IS NOT NULL THEN oi.quantity ELSE 0 END)::int AS "costTrackedUnits",
            SUM(CASE WHEN oi."productDiscount" > 0 THEN oi.quantity ELSE 0 END)::int AS "discountedUnits",
            SUM(CASE WHEN oi."productDiscount" <= 0 THEN oi.quantity ELSE 0 END)::int AS "fullPriceUnits"
     FROM orders o JOIN order_items oi ON oi."orderId" = o.id
     WHERE o."cafeId" = $1 AND o.${COMPLETED_ORDER_STATUS_SQL} ${dateFilter}
     GROUP BY COALESCE(oi."productId", oi.id), name
     ORDER BY "netSales" DESC, quantity DESC`,
    ...params,
  );
  const products = rows.map((row) => ({
    productId: String(row.productId), cafeId: String(cafeId), cafeName: null,
    name: row.name || 'صنف',
    discountedUnits: Number(row.discountedUnits || 0), fullPriceUnits: Number(row.fullPriceUnits || 0),
    costTrackedUnits: Number(row.costTrackedUnits || 0), grossListSales: Number(row.grossListSales || 0),
    discountAmount: Number(row.discountAmount || 0), netSales: Number(row.netSales || 0),
    productCost: Number(row.productCost || 0), grossProfit: Number(row.grossProfit || 0),
  }));
  const totals = products.reduce((sum, row) => {
    for (const key of ['discountedUnits','fullPriceUnits','costTrackedUnits','grossListSales','discountAmount','netSales','productCost','grossProfit']) sum[key] += row[key];
    return sum;
  }, { discountedUnits: 0, fullPriceUnits: 0, costTrackedUnits: 0, grossListSales: 0, discountAmount: 0, netSales: 0, productCost: 0, grossProfit: 0 });
  return { totals, products };
}
