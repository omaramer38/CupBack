import { prisma } from '../../storage/runtime-store.js';
import { getCachedPlatformData, getPlatformCacheVersion, invalidatePlatformCache } from '../../storage/platform-cache.js';
import { summarizeProductDiscountLines } from './discount-analytics.service.js';

export function invalidateCafeDeepDiveCache() {
  return Promise.all([
    invalidatePlatformCache('cafe_deep_dive:*'),
    invalidatePlatformCache('cafe_customers:*'),
  ]);
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function formatCommissionPercent(bps) {
  const pct = Number(bps || 0) / 100;
  return `${Number.isInteger(pct) ? pct : Number(pct.toFixed(2))}%`;
}

export function normalizeDateRange(from, to) {
  const validFrom = from && ISO_DATE_RE.test(String(from)) ? String(from) : null;
  const validTo = to && ISO_DATE_RE.test(String(to)) ? String(to) : null;
  if (validFrom && validTo && validFrom > validTo) {
    return { from: validTo, to: validFrom };
  }
  return { from: validFrom, to: validTo };
}

export function isCompletedOrder(order) {
  if (!order) return false;
  return (
    ['done', 'completed'].includes(order.state) ||
    ['مكتمل', 'تم الاستلام'].includes(order.status)
  );
}

/**
 * Pure helper that derives recent orders, real offer redemptions,
 * customer favorite items, and product discount analytics from a single
 * batch of order records — zero extra DB queries.
 */
export function buildOrderDerivedInsights(orderRecords = [], activeContract = null, { from = null, to = null } = {}) {
  const commissionBps = Number(activeContract?.commissionBps ?? 0);
  const fixedFeePerOrder = Number(activeContract?.fixedFeePerOrder ?? 0);

  const recentOrders = [];
  const offerStatsMap = new Map();
  const customerProductCounts = new Map();
  const discountLines = [];

  for (const record of orderRecords) {
    const order = record?.payload?.value;
    if (!order || typeof order !== 'object') continue;

    const rawDate = order.createdAt || order.updatedAt || record.updatedAt || '';
    const dateStr = rawDate ? String(rawDate).slice(0, 10) : '';
    if (from && dateStr && dateStr < from) continue;
    if (to && dateStr && dateStr > to) continue;

    const orderId = String(order.id || String(record.recordId || '').split(':').slice(1).join(':') || '');
    const total = Number(order.total || 0);
    const subtotal = Number(order.subtotal ?? total);
    const discount = Number(order.discount || 0);
    const completed = isCompletedOrder(order);
    const platformFee = completed
      ? Number(((total * commissionBps) / 10000 + fixedFeePerOrder).toFixed(2))
      : 0;

    const itemsDetails = Array.isArray(order.itemsDetails) ? order.itemsDetails : [];
    const itemsCount = itemsDetails.reduce((acc, item) => acc + (Number(item.quantity) || 1), 0) || Number(order.itemsCount || 0);
    const offerCode = order.offerCode || order.appliedOfferCode || order.couponCode || null;

    if (recentOrders.length < 100) {
      recentOrders.push({
        id: orderId,
        customerName: order.customerName || 'عميل',
        customerPhone: order.customerPhone || '',
        state: order.state || 'pending',
        status: order.status || 'قيد المراجعة',
        orderType: order.orderType || 'pickup',
        paymentMethod: order.paymentMethod || 'cash',
        subtotal,
        discount,
        total,
        itemsCount,
        offerCode,
        platformFee,
        createdAt: rawDate ? String(rawDate).slice(0, 16).replace('T', ' ') : ''
      });
    }

    if (completed) {
      if (offerCode) {
        const key = String(offerCode).trim().toUpperCase();
        const prev = offerStatsMap.get(key) || { redemptionsCount: 0, totalSavings: 0 };
        prev.redemptionsCount += 1;
        prev.totalSavings = Number((prev.totalSavings + discount).toFixed(2));
        offerStatsMap.set(key, prev);
      }

      const custKey = String(order.customerPhone || order.customerName || '').trim();
      for (const item of itemsDetails) {
        discountLines.push(item);
        if (custKey && (item.name || item.nameAr)) {
          const itemName = String(item.nameAr || item.name);
          const counts = customerProductCounts.get(custKey) || new Map();
          counts.set(itemName, (counts.get(itemName) || 0) + (Number(item.quantity) || 1));
          customerProductCounts.set(custKey, counts);
        }
      }
    }
  }

  const customerFavMap = new Map();
  for (const [custKey, counts] of customerProductCounts.entries()) {
    let topName = null;
    let topQty = 0;
    for (const [name, qty] of counts.entries()) {
      if (qty > topQty) {
        topQty = qty;
        topName = name;
      }
    }
    if (topName) customerFavMap.set(custKey, topName);
  }

  return {
    recentOrders,
    offerStatsMap,
    customerFavMap,
    productDiscounts: summarizeProductDiscountLines(discountLines)
  };
}

export function computeProductPricing(product, offers = []) {
  const basePrice = Number(product.price || 0);
  const meta = product.metadata && typeof product.metadata === 'object' ? product.metadata : {};
  const hasProductDiscount = Boolean(meta.productDiscountActive) && Number(meta.productDiscountValue || 0) > 0;

  let currentPrice = basePrice;
  let discountBadge = null;
  let discountSource = null;

  if (hasProductDiscount) {
    const val = Number(meta.productDiscountValue || 0);
    if (meta.productDiscountType === 'percentage') {
      currentPrice = Math.max(0, Number((basePrice - (basePrice * val) / 100).toFixed(2)));
      discountBadge = `-${val}%`;
    } else {
      currentPrice = Math.max(0, Number((basePrice - val).toFixed(2)));
      discountBadge = `-${val} ج.م`;
    }
    discountSource = 'خصم مباشر على الصنف';
  } else {
    const legacyId = String(meta.legacyId || product.id || '');
    const matchingOffer = offers.find((o) => {
      if (o.isActive === false) return false;
      if (o.discountType !== 'percentage' && o.discountType !== 'fixed') return false;
      if (o.scope === 'specificProduct') {
        return String(o.targetProductId || '') === String(product.id) || String(o.targetProductId || '') === legacyId;
      }
      if (o.scope === 'specificCategory') {
        return String(o.targetCategory || '').trim() === String(product.category || '').trim();
      }
      return false;
    });

    if (matchingOffer) {
      const val = Number(matchingOffer.discountValue || 0);
      if (val > 0) {
        if (matchingOffer.discountType === 'percentage') {
          currentPrice = Math.max(0, Number((basePrice - (basePrice * val) / 100).toFixed(2)));
          discountBadge = `-${val}%`;
        } else {
          currentPrice = Math.max(0, Number((basePrice - val).toFixed(2)));
          discountBadge = `-${val} ج.م`;
        }
        discountSource = `عرض ${matchingOffer.code}`;
      }
    }
  }

  return {
    originalPrice: basePrice,
    currentPrice,
    hasDiscount: currentPrice < basePrice,
    discountBadge,
    discountSource
  };
}

function buildCustomerSegmentCase() {
  return `
    CASE 
      WHEN "ordersCount" >= 10 OR "totalSpent" >= 1000 THEN '👑 عميل دائم (VIP)'
      WHEN "ordersCount" >= 5 THEN '⭐ عميل منتظم'
      ELSE '✨ عميل جديد'
    END
  `;
}

export async function listCafeCustomersPage(cafeId, { filter = 'top', search = null, limit = 10, offset = 0 } = {}) {
  const cleanCafeId = String(cafeId || '').trim();
  const allowedFilters = new Set(['top', 'newest', 'recent_3h']);
  const safeFilter = allowedFilters.has(filter) ? filter : 'top';
  const cleanSearch = typeof search === 'string' && search.trim()
    ? `%${search.trim().slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`
    : null;
  const safeLimit = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 10));
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
  const version = await getPlatformCacheVersion('cafe_customers');
  const cacheKey = `cafe_customers:${version}:${cleanCafeId}:${safeFilter}:${cleanSearch || ''}:${safeLimit}:${safeOffset}`;

  return getCachedPlatformData(cacheKey, 30, async () => {
    const orderSql = safeFilter === 'newest'
      ? `"createdAt" DESC, "ordersCount" DESC`
      : safeFilter === 'recent_3h'
        ? `"updatedAt" DESC, "ordersCount" DESC`
        : `"ordersCount" DESC, "totalSpent" DESC, "updatedAt" DESC`;

    const recentClause = safeFilter === 'recent_3h'
      ? `AND "updatedAt" >= NOW() - INTERVAL '3 hours'`
      : '';
    const needsWindowCount = safeFilter === 'recent_3h' || cleanSearch !== null;

    const [rows, counterRows] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT 
          id,
          name,
          phone,
          "stampsCount",
          "ordersCount" AS "orders",
          "totalSpent",
          ${buildCustomerSegmentCase()} AS "segment",
          TO_CHAR("updatedAt", 'YYYY-MM-DD HH24:MI') AS "lastVisit",
          TO_CHAR("createdAt", 'YYYY-MM-DD') AS "joinedAt"${needsWindowCount ? ',\n          COUNT(*) OVER()::int AS "_totalCount"' : ''}
        FROM customers
        WHERE "cafeId" = $1
          ${recentClause}
          AND ($2::text IS NULL OR name ILIKE $2 ESCAPE '\\' OR phone ILIKE $2 ESCAPE '\\')
        ORDER BY ${orderSql}
        LIMIT $3 OFFSET $4
      `, cleanCafeId, cleanSearch, safeLimit, safeOffset),
      needsWindowCount
        ? Promise.resolve(null)
        : prisma.$queryRawUnsafe(`
            SELECT customers_count AS "customersCount"
            FROM cafe_customer_counters
            WHERE cafe_id = $1
            LIMIT 1
          `, cleanCafeId),
    ]);

    const totalCount = needsWindowCount
      ? (rows[0]?._totalCount ?? 0)
      : Number(counterRows?.[0]?.customersCount ?? rows.length);

    return {
      items: rows,
      totalCount,
      limit: safeLimit,
      offset: safeOffset,
      filter: safeFilter,
    };
  });
}

export async function getCafeDeepDive(cafeId, { from = null, to = null } = {}) {
  const dateRange = normalizeDateRange(from, to);
  const version = await getPlatformCacheVersion('cafe_deep_dive');
  const cacheKey = `cafe_deep_dive:${version}:${String(cafeId)}:${dateRange.from || 'all'}:${dateRange.to || 'all'}`;
  return getCachedPlatformData(cacheKey, 30, () => loadCafeDeepDive(cafeId, dateRange));
}

async function loadCafeDeepDive(cafeId, dateRange) {
  const escapedCafePrefix = `${String(cafeId || '').replace(/[\\%_]/g, '\\$&')}:%`;

  // 1. Cafe profile & lifetime/filtered sales summary from PostgreSQL (single LATERAL scan per table)
  const cafes = await prisma.$queryRawUnsafe(`
    SELECT 
      c.id,
      c.name AS "nameAr",
      c."nameEn" AS "nameEn",
      c.category,
      c.location,
      c.phone,
      c."requiredOrdersForReward",
      review_stats.rating,
      review_stats."reviewsCount",
      c."brandColorHex" AS "brandColor",
      c."brandFont" AS "brandFont",
      COALESCE(cb.balance_piasters::numeric / 100, 0) AS "creditBalance",
      EXISTS(SELECT 1 FROM cafe_suspensions s WHERE s.cafe_id = c.id AND s.lifted_at IS NULL) AS "isSuspended",
      COALESCE(ds."totalSales", 0) AS "totalSales",
      COALESCE(ds."platformRevenue", 0) AS "platformRevenue",
      COALESCE(ds."commissionRevenue", 0) AS "commissionRevenue",
      COALESCE(ds."fixedFeesRevenue", 0) AS "fixedFeesRevenue",
      COALESCE(ds."ordersCount", 0) AS "ordersCount",
      COALESCE(cc.customers_count, 0)::int AS "customersCount",
      COALESCE(cc.vip_customers_count, 0)::int AS "vipCustomersCount"
    FROM cafes c
    LEFT JOIN cafe_credit_balances cb ON cb.cafe_id = c.id
    LEFT JOIN cafe_customer_counters cc ON cc.cafe_id = c.id
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(ROUND(AVG(r.rating)::numeric, 2), 0) AS rating,
        COUNT(*)::int AS "reviewsCount"
      FROM cafe_customer_reviews r
      WHERE r.cafe_id = c.id
    ) review_stats ON TRUE
    LEFT JOIN LATERAL (
      SELECT
        SUM(s.gross_sales_piasters)::numeric / 100 AS "totalSales",
        SUM(s.commission_piasters + s.fixed_fees_piasters)::numeric / 100 AS "platformRevenue",
        SUM(s.commission_piasters)::numeric / 100 AS "commissionRevenue",
        SUM(s.fixed_fees_piasters)::numeric / 100 AS "fixedFeesRevenue",
        SUM(s.orders_count)::int AS "ordersCount"
      FROM cafe_daily_stats s
      WHERE s.cafe_id = c.id
        AND ($2::date IS NULL OR s.stat_date >= $2::date)
        AND ($3::date IS NULL OR s.stat_date <= $3::date)
    ) ds ON TRUE
    WHERE c.id = $1
    LIMIT 1
  `, cafeId, dateRange.from, dateRange.to);

  const cafe = cafes[0];
  if (!cafe) throw Object.assign(new Error(`كود الكافيه غير موجود: ${cafeId}`), { statusCode: 404 });

  // 2. Fetch all independent cafe datasets in parallel (Zero N+1, bounded lists)
  const [
    products,
    contracts,
    invoices,
    owners,
    payments,
    offersRaw,
    reviews,
    appearanceRows,
    monthlyStats,
    suspensions,
    orderRecords
  ] = await Promise.all([
    prisma.$queryRawUnsafe(`
      SELECT 
        p.id,
        p.name_ar AS "nameAr",
        p.name_en AS "nameEn",
        c.name_ar AS "category",
        p.price_piasters::numeric / 100 AS "price",
        p.cost_piasters::numeric / 100 AS "costPrice",
        p.is_available AS "isAvailable",
        p.image_url AS "imageUrl",
        p.metadata,
        COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', v.id,
              'name', v.name_ar,
              'nameEn', v.name_en,
              'price', v.price_piasters::numeric / 100,
              'isDefault', v.is_default
            ) ORDER BY v.display_order
          )
          FROM catalog_variants v
          WHERE v.product_id = p.id
        ), '[]'::jsonb) AS sizes,
        COALESCE((
          SELECT jsonb_object_agg(g.kind, g.options)
          FROM (
            SELECT
              g.kind,
              jsonb_agg(
                jsonb_build_object(
                  'id', o.id,
                  'name', o.name_ar,
                  'nameEn', o.name_en,
                  'extraPrice', o.price_piasters::numeric / 100
                ) ORDER BY o.display_order
              ) AS options
            FROM catalog_product_option_groups pg
            JOIN catalog_option_groups g ON g.id = pg.group_id
            JOIN catalog_options o ON o.group_id = g.id
            WHERE pg.product_id = p.id
            GROUP BY g.kind
          ) g
        ), '{}'::jsonb) AS "configuredOptions",
        COALESCE(v_stats."variantsCount", 0)::int AS "variantsCount",
        v_stats."minPrice",
        v_stats."maxPrice",
        COALESCE(p_stats."unitsSold", 0)::int AS "unitsSold",
        COALESCE(p_stats."totalRevenue", 0) AS "totalRevenue"
      FROM catalog_products p
      JOIN catalog_categories c ON c.id = p.category_id
      LEFT JOIN LATERAL (
        SELECT
          COUNT(*)::int AS "variantsCount",
          MIN(v.price_piasters)::numeric / 100 AS "minPrice",
          MAX(v.price_piasters)::numeric / 100 AS "maxPrice"
        FROM catalog_variants v
        WHERE v.product_id = p.id
      ) v_stats ON TRUE
      LEFT JOIN LATERAL (
        SELECT
          SUM(s.units_sold)::int AS "unitsSold",
          SUM(s.total_sales_piasters)::numeric / 100 AS "totalRevenue"
        FROM product_daily_stats s
        WHERE s.product_id = p.id
          AND ($2::date IS NULL OR s.stat_date >= $2::date)
          AND ($3::date IS NULL OR s.stat_date <= $3::date)
      ) p_stats ON TRUE
      WHERE p.cafe_id = $1
      ORDER BY "unitsSold" DESC, p.display_order ASC
    `, cafeId, dateRange.from, dateRange.to),

    prisma.$queryRawUnsafe(`
      SELECT 
        id,
        monthly_fee_piasters::numeric / 100 AS "monthlyFee",
        commission_bps::integer AS "commissionBps",
        fixed_fee_per_order_piasters::numeric / 100 AS "fixedFeePerOrder",
        billing_cycle_day AS "billingCycleDay",
        TO_CHAR(effective_from, 'YYYY-MM-DD') AS "effectiveFrom",
        TO_CHAR(effective_to, 'YYYY-MM-DD') AS "effectiveTo",
        notes
      FROM cafe_billing_contracts
      WHERE cafe_id = $1
      ORDER BY updated_at DESC NULLS LAST, created_at DESC
    `, cafeId),

    prisma.$queryRawUnsafe(`
      SELECT 
        id, invoice_number AS "invoiceNumber",
        TO_CHAR(period_start, 'YYYY-MM-DD') AS "periodStart",
        TO_CHAR(period_end, 'YYYY-MM-DD') AS "periodEnd",
        TO_CHAR(due_date, 'YYYY-MM-DD') AS "dueDate",
        orders_count AS "ordersCount",
        gross_orders_piasters::numeric / 100 AS "grossOrders",
        total_due_piasters::numeric / 100 AS "totalDue",
        paid_piasters::numeric / 100 AS "paid",
        status
      FROM platform_invoices
      WHERE cafe_id = $1
      ORDER BY period_start DESC
      LIMIT 50
    `, cafeId),

    prisma.$queryRawUnsafe(`
      SELECT id, phone, display_name AS "displayName", role, is_active AS "isActive"
      FROM cafe_owner_accounts
      WHERE cafe_id = $1
      LIMIT 1
    `, cafeId),

    prisma.$queryRawUnsafe(`
      SELECT 
        id,
        receipt_number AS "receiptNumber",
        amount_piasters::numeric / 100 AS "amount",
        payment_method AS "paymentMethod",
        intended_allocation_type AS "allocationType",
        transaction_reference AS "transactionRef",
        notes,
        TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS "collectedAt"
      FROM platform_payments
      WHERE cafe_id = $1
      ORDER BY created_at DESC
      LIMIT 50
    `, cafeId),

    prisma.$queryRawUnsafe(`
      SELECT 
        id,
        code,
        title,
        description AS "desc",
        "discountType",
        "discountValue",
        "isActive",
        "requiredCups",
        scope,
        "targetCategory",
        "targetProductId",
        "targetProductName",
        "targetAudience"
      FROM cafe_offers
      WHERE "cafeId" = $1
      ORDER BY "createdAt" DESC
    `, cafeId),

    prisma.$queryRawUnsafe(`
      SELECT 
        id,
        order_id AS "orderId",
        customer_name AS "customerName",
        rating,
        comment,
        tags,
        COALESCE(owner_reply, '') AS "ownerReply",
        COALESCE(is_hidden, FALSE) AS "isHidden",
        likes_count AS "likes",
        TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS "date"
      FROM cafe_customer_reviews
      WHERE cafe_id = $1
      ORDER BY created_at DESC
      LIMIT 100
    `, cafeId),

    prisma.$queryRawUnsafe(`
      SELECT config FROM cafe_appearance WHERE cafe_id = $1 LIMIT 1
    `, cafeId),

    prisma.$queryRawUnsafe(`
      SELECT 
        TO_CHAR(stat_date, 'YYYY-MM') AS "month",
        SUM(gross_sales_piasters)::numeric / 100 AS "sales",
        SUM(commission_piasters + fixed_fees_piasters)::numeric / 100 AS "commission",
        SUM(orders_count)::int AS "ordersCount"
      FROM cafe_daily_stats
      WHERE cafe_id = $1
      GROUP BY TO_CHAR(stat_date, 'YYYY-MM')
      ORDER BY "month" DESC
      LIMIT 12
    `, cafeId),

    prisma.$queryRawUnsafe(`
      SELECT
        id,
        reason,
        TO_CHAR(suspended_at, 'YYYY-MM-DD HH24:MI') AS "suspendedAt",
        TO_CHAR(lifted_at, 'YYYY-MM-DD HH24:MI') AS "liftedAt"
      FROM cafe_suspensions
      WHERE cafe_id = $1
      ORDER BY suspended_at DESC
      LIMIT 20
    `, cafeId),

    prisma.$queryRawUnsafe(`
      SELECT record_id AS "recordId", payload, updated_at AS "updatedAt"
      FROM runtime_records
      WHERE collection = 'orders' AND record_id LIKE $1 ESCAPE '\\'
      ORDER BY updated_at DESC
      LIMIT 100
    `, escapedCafePrefix)
  ]);

  // Format contract commission cleanly (no 0.0000000000000000%)
  const formattedContracts = contracts.map((c) => ({
    ...c,
    monthlyFee: Number(c.monthlyFee ?? 0),
    commissionBps: Number(c.commissionBps ?? 0),
    commissionPercent: formatCommissionPercent(c.commissionBps),
    fixedFeePerOrder: Number(c.fixedFeePerOrder ?? 0)
  }));
  const activeContract = formattedContracts[0] || null;

  // Derive orders, real offer redemptions, customer favorites, and product discounts
  const {
    recentOrders,
    offerStatsMap,
    customerFavMap,
    productDiscounts
  } = buildOrderDerivedInsights(orderRecords, activeContract, dateRange);

  const offers = offersRaw.map((offer) => {
    const codeKey = String(offer.code || '').trim().toUpperCase();
    const stats = offerStatsMap.get(codeKey) || { redemptionsCount: 0, totalSavings: 0 };
    return {
      ...offer,
      redemptionsCount: stats.redemptionsCount,
      totalSavings: stats.totalSavings
    };
  });

  // Honest storage asset estimate (counts only actual non-empty media assets)
  const appearance = appearanceRows[0]?.config || {};
  const productImagesCount = products.filter((p) => p.imageUrl && String(p.imageUrl).trim().length > 0).length;
  const galleryList = Array.isArray(appearance.ambienceGallery)
    ? appearance.ambienceGallery
    : Array.isArray(appearance.gallery)
      ? appearance.gallery
      : [];
  const galleryCount = galleryList.filter(Boolean).length;
  const brandingImagesCount =
    (appearance.logoImage && String(appearance.logoImage).trim() ? 1 : 0) +
    (appearance.coverImage && String(appearance.coverImage).trim() ? 1 : 0);
  const totalFiles = productImagesCount + galleryCount + brandingImagesCount;
  const totalBytes =
    productImagesCount * 450 * 1024 +
    galleryCount * 850 * 1024 +
    brandingImagesCount * 380 * 1024;
  const totalMb = parseFloat((totalBytes / (1024 * 1024)).toFixed(2));
  const quotaMb = 100;
  const storageUsage = {
    totalMb,
    totalFiles,
    productImagesCount,
    galleryCount,
    brandingImagesCount,
    quotaMb,
    quotaPercent: Math.min(100, Math.round((totalMb / quotaMb) * 100)),
    isEstimated: true
  };

  // Real month-over-month trend (no fake 0.82 multiplier)
  const totalGrossSales = Number(cafe.totalSales || 0);
  const currSales = Number(monthlyStats[0]?.sales || 0);
  const hasPreviousPeriod = monthlyStats.length >= 2 && Number(monthlyStats[1]?.sales || 0) > 0;
  let growthPercent = null;
  let isUp = null;
  let prevSales = null;
  if (hasPreviousPeriod) {
    prevSales = Number(monthlyStats[1].sales);
    const diff = currSales - prevSales;
    growthPercent = Math.round((diff / prevSales) * 1000) / 10;
    isUp = growthPercent >= 0;
  }

  return {
    cafe: {
      ...cafe,
      appearance,
      rating: Number(cafe.rating || 0),
      reviewsCount: Number(cafe.reviewsCount || 0),
      requiredOrdersForReward: Number(cafe.requiredOrdersForReward ?? 5),
      totalSales: totalGrossSales,
      platformRevenue: Number(cafe.platformRevenue || 0),
      commissionRevenue: Number(cafe.commissionRevenue || 0),
      fixedFeesRevenue: Number(cafe.fixedFeesRevenue || 0),
      ordersCount: Number(cafe.ordersCount || 0),
      customersCount: Number(cafe.customersCount || 0),
      vipCustomersCount: Number(cafe.vipCustomersCount || 0)
    },
    customersTotalCount: Number(cafe.customersCount || 0),
    dateRange,
    products: products.map((p) => {
      const pricing = computeProductPricing(p, offers);
      const configured = p.configuredOptions && typeof p.configuredOptions === 'object' ? p.configuredOptions : {};
      const meta = p.metadata && typeof p.metadata === 'object' ? p.metadata : {};
      return {
        id: p.id,
        legacyId: meta.legacyId ? String(meta.legacyId) : null,
        nameAr: p.nameAr,
        nameEn: p.nameEn,
        category: p.category,
        price: Number(p.price || 0),
        originalPrice: pricing.originalPrice,
        currentPrice: pricing.currentPrice,
        hasDiscount: pricing.hasDiscount,
        discountBadge: pricing.discountBadge,
        discountSource: pricing.discountSource,
        costPrice: Number(p.costPrice || 0),
        isAvailable: p.isAvailable,
        imageUrl: p.imageUrl,
        variantsCount: p.variantsCount,
        minPrice: p.minPrice != null ? Number(p.minPrice) : null,
        maxPrice: p.maxPrice != null ? Number(p.maxPrice) : null,
        sizes: Array.isArray(p.sizes) ? p.sizes : [],
        extras: meta.hasExtras === false ? [] : (Array.isArray(configured.extras) ? configured.extras : []),
        milkOptions: meta.hasMilkOptions === false ? [] : (Array.isArray(configured.milk) ? configured.milk : []),
        sugarOptions: meta.hasSugarOptions === false ? [] : (Array.isArray(configured.sugar) ? configured.sugar : []),
        unitsSold: Number(p.unitsSold || 0),
        totalRevenue: Number(p.totalRevenue || 0)
      };
    }),
    contracts: formattedContracts,
    invoices,
    payments,
    customers: [],
    offers,
    orders: recentOrders,
    productDiscounts,
    suspensions,
    storageUsage,
    monthlyEarnings: monthlyStats,
    trend: {
      hasPreviousPeriod,
      isUp,
      growthPercent: growthPercent !== null ? Math.abs(growthPercent) : null,
      currSales,
      prevSales
    },
    reviews,
    owner: owners[0] || null
  };
}
