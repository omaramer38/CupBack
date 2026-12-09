import { prisma } from '../../storage/runtime-store.js';
import { getRedisConnection } from '../../jobs/queue.js';
import { getCachedPlatformData, getPlatformCacheVersion, invalidatePlatformCache } from '../../storage/platform-cache.js';

export function invalidateOverviewCache() {
  return invalidatePlatformCache('overview:*');
}

const pulseWrites = new Map();
export async function recordCustomerPulse(customerId, redis = getRedisConnection(), nowMs = Date.now()) {
  const id = String(customerId || '').trim();
  if (!id || id.length > 200) return false;
  const lastWrite = pulseWrites.get(id) || 0;
  if (nowMs - lastWrite < 30_000) return false;
  try {
    await redis.eval(`
      redis.call('ZADD', KEYS[1], ARGV[1], ARGV[2])
      redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', tonumber(ARGV[1]) - 120000)
      redis.call('EXPIRE', KEYS[1], 180)
      return 1
    `, 1, 'cupback:pulse:global', nowMs, id);
    pulseWrites.set(id, nowMs);
    if (pulseWrites.size > 20_000) {
      for (const [key, timestamp] of pulseWrites) if (nowMs - timestamp > 120_000) pulseWrites.delete(key);
      while (pulseWrites.size > 20_000) pulseWrites.delete(pulseWrites.keys().next().value);
    }
    return true;
  } catch {
    return false;
  }
}

export async function getLiveActiveUsersCount(redis = getRedisConnection(), nowMs = Date.now()) {
  try {
    const count = await redis.zcount('cupback:pulse:global', nowMs - 120_000, '+inf');
    return Number(count) || 0;
  } catch {
    return 0;
  }
}

async function loadDashboardOverview() {
  const [activeUsers, totals, activeRentStats, cafeStats, invoiceStats, paymentStats, topProducts, topPerCafe] = await Promise.all([
    getLiveActiveUsersCount(),
    prisma.$queryRawUnsafe(`
      SELECT 
        COALESCE(SUM(orders_count), 0)::int AS "totalOrders",
        COALESCE(SUM(gross_sales_piasters), 0)::bigint AS "totalGmvPiasters",
        COALESCE(SUM(commission_piasters), 0)::bigint AS "totalCommissionPiasters",
        COALESCE(SUM(fixed_fees_piasters), 0)::bigint AS "totalFixedFeesPiasters",
        COALESCE(SUM(orders_count) FILTER (WHERE stat_date >= DATE_TRUNC('month', CURRENT_DATE)::date), 0)::int AS "currentMonthOrders",
        COALESCE(SUM(gross_sales_piasters) FILTER (WHERE stat_date >= DATE_TRUNC('month', CURRENT_DATE)::date), 0)::bigint AS "currentMonthGmvPiasters",
        COALESCE(SUM(commission_piasters + fixed_fees_piasters) FILTER (WHERE stat_date >= DATE_TRUNC('month', CURRENT_DATE)::date), 0)::bigint AS "currentMonthOrderFeesPiasters",
        COALESCE(SUM(orders_count) FILTER (
          WHERE stat_date >= (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '1 month')::date
            AND stat_date < (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '1 month')::date
              + LEAST(EXTRACT(DAY FROM CURRENT_DATE)::int,
                      EXTRACT(DAY FROM (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '1 day'))::int)
        ), 0)::int AS "prevMonthOrders",
        COALESCE(SUM(gross_sales_piasters) FILTER (
          WHERE stat_date >= (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '1 month')::date
            AND stat_date < (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '1 month')::date
              + LEAST(EXTRACT(DAY FROM CURRENT_DATE)::int,
                      EXTRACT(DAY FROM (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '1 day'))::int)
        ), 0)::bigint AS "prevMonthGmvPiasters"
      FROM cafe_daily_stats
    `),
    prisma.$queryRawUnsafe(`
      SELECT COALESCE(SUM(monthly_fee_piasters), 0)::bigint AS "activeMonthlyRentPiasters"
      FROM (
        SELECT DISTINCT ON (cafe_id) monthly_fee_piasters
        FROM cafe_billing_contracts
        WHERE effective_to IS NULL OR effective_to >= CURRENT_DATE
        ORDER BY cafe_id, updated_at DESC NULLS LAST, created_at DESC
      ) c
    `),
    prisma.$queryRawUnsafe(`
      SELECT 
        COUNT(*)::int AS "totalCafes",
        COUNT(*) FILTER (WHERE s.cafe_id IS NULL)::int AS "activeCafes",
        COUNT(*) FILTER (WHERE s.cafe_id IS NOT NULL)::int AS "suspendedCafes"
      FROM cafes c
      LEFT JOIN (
        SELECT DISTINCT cafe_id
        FROM cafe_suspensions
        WHERE lifted_at IS NULL
      ) s ON s.cafe_id = c.id
    `),
    prisma.$queryRawUnsafe(`
      SELECT 
        COALESCE(SUM(total_due_piasters), 0)::bigint AS "totalDuePiasters",
        COALESCE(SUM(paid_piasters), 0)::bigint AS "totalPaidPiasters",
        COUNT(*) FILTER (WHERE status = 'OVERDUE')::int AS "overdueCount"
      FROM platform_invoices
      WHERE status != 'VOID'
    `),
    prisma.$queryRawUnsafe(`
      SELECT 
        COALESCE(SUM(amount_piasters), 0)::bigint AS "totalCollectedPiasters"
      FROM platform_payments
      WHERE COALESCE(is_reversed, FALSE) = FALSE
    `),
    prisma.$queryRawUnsafe(`
      SELECT 
        p.product_id AS "productId",
        p.cafe_id AS "cafeId",
        c.name AS "cafeName",
        cp.name_ar AS "productName",
        cp.price_piasters::numeric / 100 AS "price",
        SUM(p.units_sold)::int AS "unitsSold",
        SUM(p.total_sales_piasters)::numeric / 100 AS "totalSales"
      FROM product_daily_stats p
      JOIN cafes c ON c.id = p.cafe_id
      JOIN catalog_products cp ON cp.id = p.product_id
      WHERE p.stat_date >= CURRENT_DATE - INTERVAL '90 days'
      GROUP BY p.product_id, p.cafe_id, c.name, cp.name_ar, cp.price_piasters
      ORDER BY "unitsSold" DESC
      LIMIT 5
    `),
    prisma.$queryRawUnsafe(`
      WITH product_totals AS (
        SELECT p.cafe_id, p.product_id, SUM(p.units_sold)::bigint AS units_sold,
               SUM(p.total_sales_piasters)::bigint AS total_sales_piasters
        FROM product_daily_stats p
        WHERE p.stat_date >= CURRENT_DATE - INTERVAL '90 days'
        GROUP BY p.cafe_id, p.product_id
      ), ranked_products AS (
        SELECT cafe_id, product_id, units_sold, total_sales_piasters,
               ROW_NUMBER() OVER (PARTITION BY cafe_id ORDER BY units_sold DESC, product_id) AS cafe_rank
        FROM product_totals
      )
      SELECT rp.cafe_id AS "cafeId", c.name AS "cafeName", rp.product_id AS "productId",
             cp.name_ar AS "productName", rp.units_sold::int AS "unitsSold",
             rp.total_sales_piasters::numeric / 100 AS "totalSales"
      FROM ranked_products rp
      JOIN cafes c ON c.id = rp.cafe_id
      JOIN catalog_products cp ON cp.id = rp.product_id
      WHERE rp.cafe_rank = 1
      ORDER BY rp.units_sold DESC, rp.cafe_id
      LIMIT 10
    `),
  ]);

  const t = totals[0] || {};
  const totalOrders = Number(t.totalOrders || 0);
  const totalGmv = Number(t.totalGmvPiasters || 0n) / 100;
  const totalCommission = Number(t.totalCommissionPiasters || 0n) / 100;
  const totalFixedFees = Number(t.totalFixedFeesPiasters || 0n) / 100;
  const totalPlatformEarnings = totalCommission + totalFixedFees;
  const averageOrderValue = totalOrders > 0 ? Math.round((totalGmv / totalOrders) * 100) / 100 : 0;

  const mc = t;
  const currentMonthOrders = Number(mc.currentMonthOrders || 0);
  const currentMonthGmv = Number(mc.currentMonthGmvPiasters || 0n) / 100;
  const currentMonthOrderFees = Number(mc.currentMonthOrderFeesPiasters || 0n) / 100;
  const prevMonthOrders = Number(mc.prevMonthOrders || 0);
  const prevMonthGmv = Number(mc.prevMonthGmvPiasters || 0n) / 100;
  const activeMonthlyRent = Number(activeRentStats[0]?.activeMonthlyRentPiasters || 0n) / 100;
  const currentMonthExpectedRevenue = currentMonthOrderFees + activeMonthlyRent;
  const momOrdersGrowthPct = prevMonthOrders > 0 ? Math.round(((currentMonthOrders - prevMonthOrders) / prevMonthOrders) * 100) : null;
  const momGmvGrowthPct = prevMonthGmv > 0 ? Math.round(((currentMonthGmv - prevMonthGmv) / prevMonthGmv) * 100) : null;

  const cs = cafeStats[0] || {};
  const is = invoiceStats[0] || {};
  const ps = paymentStats[0] || {};
  const totalInvoiced = Number(is.totalDuePiasters || 0n) / 100;
  const totalInvoicesPaid = Number(is.totalPaidPiasters || 0n) / 100;
  const totalCollected = Number(ps.totalCollectedPiasters || 0n) / 100;
  const totalOutstanding = Math.max(0, totalInvoiced - totalInvoicesPaid);

  const result = {
    activeUsersNow: activeUsers,
    totalCafes: cs.totalCafes || 0,
    activeCafes: cs.activeCafes || 0,
    suspendedCafes: cs.suspendedCafes || 0,
    totalOrders,
    totalGmv,
    averageOrderValue,
    totalPlatformEarnings,
    currentMonthOrders,
    currentMonthGmv,
    currentMonthOrderFees,
    activeMonthlyRent,
    currentMonthExpectedRevenue,
    momOrdersGrowthPct,
    momGmvGrowthPct,
    totalCollected,
    totalOutstanding,
    overdueInvoicesCount: is.overdueCount || 0,
    topGlobalProducts: topProducts,
    topPerCafe,
    topPerCafeLimit: 10
  };
  return result;
}

export async function getDashboardOverview() {
  const version = await getPlatformCacheVersion('overview');
  return getCachedPlatformData(`overview:${version}`, 30, loadDashboardOverview);
}

export function aggregateProductDailyStats(items = []) {
  const products = new Map();
  for (const item of items) {
    const productId = typeof item?.productId === 'string' ? item.productId.trim() : '';
    const quantity = Math.max(0, Math.floor(Number(item?.quantity) || 0));
    const unitPricePiasters = Math.max(0, Math.round(Number(item?.unitPrice) * 100));
    if (!productId || !quantity || !Number.isSafeInteger(unitPricePiasters)) continue;
    const prior = products.get(productId) || { productId, unitsSold: 0, totalSalesPiasters: 0n };
    prior.unitsSold += quantity;
    prior.totalSalesPiasters += BigInt(unitPricePiasters) * BigInt(quantity);
    products.set(productId, prior);
  }
  return [...products.values()].map((item) => ({
    ...item,
    totalSalesPiasters: item.totalSalesPiasters.toString(),
  }));
}
