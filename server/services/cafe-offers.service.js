import { randomUUID } from 'node:crypto';

let offersSchemaInitialized = false;

export async function ensureCafeOffersSchema(prisma) {
  // Schema changes are applied by Prisma migrations before the application starts.
  void prisma;
  offersSchemaInitialized = true;
}

export function resetCafeOffersSchemaCache() {
  offersSchemaInitialized = false;
}

export function getTodayCairoDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const ALLOWED_DISCOUNT_TYPES = new Set(['percentage', 'fixed', 'freeItem']);
const ALLOWED_SCOPES = new Set(['entireMenu', 'specificCategory', 'specificProduct', 'unspecified']);
const ALLOWED_AUDIENCES = new Set(['allCustomers', 'loyalOnly', 'newCustomersOnly', 'vipCustomers', 'at_risk', 'unspecified']);
const PUBLIC_OFFER_AUDIENCES = new Set(['all', 'allCustomers', 'all_customers', 'unspecified', '']);

export function isPublicOfferAudience(audience) {
  if (audience === undefined || audience === null) return true;
  return PUBLIC_OFFER_AUDIENCES.has(String(audience).trim());
}
const ALLOWED_POLICIES = new Set(['best_offer', 'exclude_existing', 'override']);
const ALLOWED_STATUSES = new Set(['active', 'paused', 'draft']);

function mapFrontendOfferType(raw) {
  if (raw === 'free_drink' || raw === 'freeItem' || raw === 'free') return 'freeItem';
  if (raw === 'fixed') return 'fixed';
  return 'percentage';
}

function mapFrontendAudience(raw) {
  if (!raw || raw === 'all' || raw === 'allCustomers') return 'allCustomers';
  if (raw === 'new' || raw === 'newCustomersOnly') return 'newCustomersOnly';
  if (raw === 'vip' || raw === 'vipCustomers' || raw === 'loyalOnly') return 'vipCustomers';
  if (raw === 'at_risk') return 'at_risk';
  return ALLOWED_AUDIENCES.has(raw) ? raw : 'allCustomers';
}

function formatOfferRow(row) {
  const isActive = row.isActive !== false && (row.status || 'active') === 'active';
  const status = row.status && ALLOWED_STATUSES.has(row.status)
    ? row.status
    : (isActive ? 'active' : 'paused');
  const discountType = row.discountType || 'percentage';
  const discountValue = Number(row.discountValue || 0);
  const offerType = discountType === 'freeItem' ? 'free_drink' : discountType === 'fixed' ? 'fixed' : 'percent';
  const valueLabel = discountType === 'freeItem'
    ? 'مكافأة ولاء · مجاني'
    : discountType === 'fixed'
    ? `خصم ${discountValue} ج.م`
    : `خصم ${discountValue}٪`;
  const valueLabelEn = discountType === 'freeItem'
    ? 'Loyalty · Free Drink'
    : discountType === 'fixed'
    ? `${discountValue} EGP OFF`
    : `${discountValue}% OFF`;

  const validUntil = row.validUntil || '';
  const endsLabel = validUntil ? `ينتهي ${validUntil}` : 'بدون تاريخ انتهاء';
  const endsLabelEn = validUntil ? `Ends ${validUntil}` : 'No Expiry Date';

  const audience = row.targetAudience || 'allCustomers';
  const segmentKey = audience === 'newCustomersOnly'
    ? 'new'
    : (audience === 'vipCustomers' || audience === 'loyalOnly')
    ? 'vip'
    : audience === 'at_risk'
    ? 'at_risk'
    : 'all';

  return {
    id: row.id,
    cafeId: row.cafeId,
    code: row.code || '',
    title: row.title || '',
    titleEn: row.titleEn || row.title || '',
    desc: row.description || row.desc || '',
    detail: row.description || row.desc || '',
    detailEn: row.descriptionEn || row.description || '',
    discountType,
    discountValue,
    offerType,
    valueNum: discountValue,
    valueLabel,
    valueLabelEn,
    requiredCups: Number(row.requiredCups || 0),
    scope: row.scope || 'entireMenu',
    targetCategory: row.targetCategory || null,
    targetProductId: row.targetProductId || null,
    targetProductName: row.targetProductName || null,
    targetAudience: audience,
    segmentKey,
    minOrder: Number(row.minOrder || 0),
    maxCap: Number(row.maxCap || 0),
    validFrom: row.validFrom || '',
    validUntil,
    endsLabel,
    endsLabelEn,
    maxPerUser: Number(row.maxPerUser || 1),
    maxUses: row.max_uses != null ? Number(row.max_uses) : (row.maxUses != null ? Number(row.maxUses) : 0),
    conflictPolicy: row.conflictPolicy || 'best_offer',
    channel: row.channel || 'تطبيق + QR',
    isActive,
    status,
    uses: Number(row.uses || 0),
    revenue: Number(row.revenue || 0),
    savings: Number(row.savings || 0),
    createdAt: row.createdAt || null,
  };
}

export async function listCafeOffersWithStats(prisma, cafeId, { includeInactive = true } = {}) {
  await ensureCafeOffersSchema(prisma);
  const activeClause = includeInactive ? '' : 'AND o."isActive" = TRUE AND COALESCE(o.status, \'active\') = \'active\'';
  const rows = await prisma.$queryRawUnsafe(`
    SELECT
      o.id,
      o."cafeId",
      o.code,
      o.title,
      o."titleEn",
      o.description,
      o."descriptionEn",
      o."discountType",
      o."discountValue",
      o."requiredCups",
      o.scope,
      o."targetCategory",
      o."targetProductId",
      o."targetProductName",
      o."targetAudience",
      o."minOrder",
      o."maxCap",
      o."validFrom",
      o."validUntil",
      COALESCE(o."maxPerUser", 1) AS "maxPerUser",
      o.max_uses,
      COALESCE(o."conflictPolicy", 'best_offer') AS "conflictPolicy",
      COALESCE(o.status, CASE WHEN o."isActive" THEN 'active' ELSE 'paused' END) AS status,
      COALESCE(o.channel, 'تطبيق + QR') AS channel,
      o."isActive",
      o."createdAt",
      COALESCE(stats.uses, 0)::int AS uses,
      COALESCE(stats.revenue, 0)::float AS revenue,
      COALESCE(stats.savings, 0)::float AS savings
    FROM cafe_offers o
    LEFT JOIN (
      SELECT
        "offerId",
        COUNT(*)::int AS uses,
        COALESCE(SUM(total), 0) AS revenue,
        COALESCE(SUM(discount), 0) AS savings
      FROM orders
      WHERE "cafeId" = $1 AND COALESCE("offerId", '') <> ''
      GROUP BY "offerId"
    ) stats ON stats."offerId" = o.id
    WHERE o."cafeId" = $1 ${activeClause}
    ORDER BY o."createdAt" DESC, o.id DESC
  `, cafeId);

  return rows.map(formatOfferRow);
}

export async function upsertCafeOffer(prisma, cafeId, body, existingId = null) {
  await ensureCafeOffersSchema(prisma);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(new Error('بيانات العرض غير صالحة.'), { statusCode: 400 });
  }

  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
  if (!title) {
    throw Object.assign(new Error('عنوان العرض مطلوب.'), { statusCode: 400 });
  }
  const titleEn = typeof body.titleEn === 'string' && body.titleEn.trim()
    ? body.titleEn.trim().slice(0, 120)
    : title;
  const description = typeof (body.detail ?? body.description ?? body.desc) === 'string'
    ? String(body.detail ?? body.description ?? body.desc).trim().slice(0, 500)
    : '';
  const descriptionEn = typeof (body.detailEn ?? body.descriptionEn ?? body.descEn) === 'string'
    ? String(body.detailEn ?? body.descriptionEn ?? body.descEn).trim().slice(0, 500)
    : description;

  const rawCode = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
  const code = rawCode || `CUP${Math.floor(100 + Math.random() * 900)}`;
  if (!/^[A-Z0-9_-]{2,32}$/.test(code)) {
    throw Object.assign(new Error('كود الخصم يجب أن يتكون من أحرف إنجليزية وأرقام فقط (2 إلى 32 حرفاً).'), { statusCode: 400 });
  }

  const discountType = body.discountType && ALLOWED_DISCOUNT_TYPES.has(body.discountType)
    ? body.discountType
    : mapFrontendOfferType(body.offerType);
  const rawValue = Number(body.discountValue ?? body.valueNum ?? 0);
  let discountValue = 0;
  if (discountType === 'percentage') {
    if (!Number.isFinite(rawValue) || rawValue <= 0 || rawValue > 100) {
      throw Object.assign(new Error('نسبة الخصم يجب أن تكون بين 1 و 100%.'), { statusCode: 400 });
    }
    discountValue = Math.round(rawValue * 100) / 100;
  } else if (discountType === 'fixed') {
    if (!Number.isFinite(rawValue) || rawValue <= 0 || rawValue > 10000) {
      throw Object.assign(new Error('مبلغ الخصم الثابت يجب أن يكون بين 1 و 10,000 ج.م.'), { statusCode: 400 });
    }
    discountValue = Math.round(rawValue * 100) / 100;
  }

  const requiredCups = Math.max(0, Math.min(50, parseInt(body.requiredCups, 10) || 0));
  const scope = ALLOWED_SCOPES.has(body.scope) ? body.scope : 'entireMenu';
  const targetCategory = scope === 'specificCategory' && typeof body.targetCategory === 'string'
    ? body.targetCategory.trim().slice(0, 100)
    : null;
  const targetProductId = scope === 'specificProduct' && typeof body.targetProductId === 'string'
    ? body.targetProductId.trim().slice(0, 120)
    : null;
  const targetProductName = scope === 'specificProduct' && typeof body.targetProductName === 'string'
    ? body.targetProductName.trim().slice(0, 120)
    : null;
  const targetAudience = mapFrontendAudience(body.targetAudience || body.segmentKey);
  const minOrder = Math.max(0, Math.min(100000, Number(body.minOrder) || 0));
  const maxCap = Math.max(0, Math.min(100000, Number(body.maxCap) || 0));
  const maxPerUser = Math.max(1, Math.min(50, parseInt(body.maxPerUser, 10) || 1));
  const rawMaxUses = parseInt(body.maxUses, 10);
  const maxUses = Number.isFinite(rawMaxUses) && rawMaxUses > 0 ? Math.min(1000000, rawMaxUses) : null;
  const conflictPolicy = ALLOWED_POLICIES.has(body.conflictPolicy) ? body.conflictPolicy : 'best_offer';
  const channel = typeof body.channel === 'string' ? body.channel.trim().slice(0, 60) : 'تطبيق + QR';

  const validFrom = typeof body.validFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.validFrom)
    ? body.validFrom
    : '';
  const validUntil = typeof body.validUntil === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.validUntil)
    ? body.validUntil
    : '';
  if (validFrom && validUntil && validFrom > validUntil) {
    throw Object.assign(new Error('تاريخ بداية العرض يجب أن يكون قبل أو يساوي تاريخ الانتهاء.'), { statusCode: 400 });
  }

  const status = ALLOWED_STATUSES.has(body.status)
    ? body.status
    : (body.isActive === false ? 'paused' : 'active');
  const isActive = status === 'active';
  const offerId = (existingId || body.id || `offer_${randomUUID()}`).trim().slice(0, 120);

  // Prevent duplicate active promo codes within the same cafe
  const dupRows = await prisma.$queryRawUnsafe(
    `SELECT id FROM cafe_offers WHERE "cafeId" = $1 AND UPPER(code) = $2 AND id <> $3 LIMIT 1`,
    cafeId,
    code,
    offerId,
  );
  if (dupRows.length > 0) {
    throw Object.assign(new Error(`كود الخصم "${code}" مستخدم بالفعل في عرض آخر لهذا الكافيه.`), { statusCode: 409 });
  }

  const saved = await prisma.$queryRawUnsafe(`
    INSERT INTO cafe_offers (
      id, "cafeId", code, title, "titleEn", description, "descriptionEn",
      "discountType", "discountValue", "requiredCups", scope,
      "targetCategory", "targetProductId", "targetProductName", "targetAudience",
      "minOrder", "maxCap", "validFrom", "validUntil", "maxPerUser", "max_uses",
      "conflictPolicy", status, channel, "isActive", "createdAt"
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11,
      $12, $13, $14, $15,
      $16, $17, $18, $19, $20, $21,
      $22, $23, $24, $25, NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
      code = EXCLUDED.code,
      title = EXCLUDED.title,
      "titleEn" = EXCLUDED."titleEn",
      description = EXCLUDED.description,
      "descriptionEn" = EXCLUDED."descriptionEn",
      "discountType" = EXCLUDED."discountType",
      "discountValue" = EXCLUDED."discountValue",
      "requiredCups" = EXCLUDED."requiredCups",
      scope = EXCLUDED.scope,
      "targetCategory" = EXCLUDED."targetCategory",
      "targetProductId" = EXCLUDED."targetProductId",
      "targetProductName" = EXCLUDED."targetProductName",
      "targetAudience" = EXCLUDED."targetAudience",
      "minOrder" = EXCLUDED."minOrder",
      "maxCap" = EXCLUDED."maxCap",
      "validFrom" = EXCLUDED."validFrom",
      "validUntil" = EXCLUDED."validUntil",
      "maxPerUser" = EXCLUDED."maxPerUser",
      "max_uses" = EXCLUDED."max_uses",
      "conflictPolicy" = EXCLUDED."conflictPolicy",
      status = EXCLUDED.status,
      channel = EXCLUDED.channel,
      "isActive" = EXCLUDED."isActive"
    WHERE cafe_offers."cafeId" = $2
    RETURNING *
  `,
    offerId, cafeId, code, title, titleEn, description, descriptionEn,
    discountType, discountValue, requiredCups, scope,
    targetCategory, targetProductId, targetProductName, targetAudience,
    minOrder, maxCap, validFrom, validUntil, maxPerUser, maxUses,
    conflictPolicy, status, channel, isActive,
  );

  if (!saved.length) {
    throw Object.assign(new Error('العرض غير موجود في هذا الكافيه.'), { statusCode: 404 });
  }
  return formatOfferRow(saved[0]);
}

export async function toggleCafeOffer(prisma, cafeId, offerId) {
  await ensureCafeOffersSchema(prisma);
  const rows = await prisma.$queryRawUnsafe(
    `UPDATE cafe_offers
     SET "isActive" = NOT "isActive",
         status = CASE WHEN NOT "isActive" THEN 'active' ELSE 'paused' END
     WHERE "cafeId" = $1 AND id = $2
     RETURNING *`,
    cafeId,
    String(offerId || '').trim(),
  );
  if (!rows.length) {
    throw Object.assign(new Error('العرض غير موجود.'), { statusCode: 404 });
  }
  return formatOfferRow(rows[0]);
}

export async function deleteCafeOffer(prisma, cafeId, offerId) {
  await ensureCafeOffersSchema(prisma);
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM cafe_offers WHERE "cafeId" = $1 AND id = $2 RETURNING id`,
    cafeId,
    String(offerId || '').trim(),
  );
  if (!rows.length) {
    throw Object.assign(new Error('العرض غير موجود.'), { statusCode: 404 });
  }
  return { deletedId: rows[0].id };
}

export function assertCustomerOfferAudienceEligibility(offer, customerStats = null) {
  if (!offer) return;

  const maxUses = Number(offer.maxUses || 0);
  if (maxUses > 0 && Number(offer.uses || 0) >= maxUses) {
    throw Object.assign(new Error('تم الوصول للحد الأقصى لاستخدام هذا العرض.'), { statusCode: 400 });
  }

  const maxPerUser = Number(offer.maxPerUser || 0);
  if (maxPerUser > 0 && customerStats && Number(customerStats.offerUsageCount || 0) >= maxPerUser) {
    throw Object.assign(new Error('لقد وصلت للحد الأقصى المسموح به لاستخدام هذا العرض.'), { statusCode: 400 });
  }

  const audience = offer.targetAudience ? String(offer.targetAudience).trim() : '';
  if (isPublicOfferAudience(audience)) return;

  if (!customerStats) {
    throw Object.assign(new Error('هذا العرض مخصص لفئة محددة من العملاء ولا يمكن تطبيقه بدون بيانات العميل.'), { statusCode: 400 });
  }

  const ordersCount = Number(customerStats.ordersCount || 0);
  const totalSpent = Number(customerStats.totalSpent || 0);

  if (audience === 'newCustomersOnly' || audience === 'new') {
    if (ordersCount > 0) {
      throw Object.assign(new Error('هذا العرض الترحيبي مخصص للعملاء الجدد في هذا الكافيه فقط.'), { statusCode: 403 });
    }
    return;
  }

  if (audience === 'vipCustomers' || audience === 'loyalOnly' || audience === 'vip') {
    if (ordersCount < 3 && totalSpent < 1000) {
      throw Object.assign(new Error('هذا العرض مخصص لعملاء الكافيه الدائمين (VIP) فقط.'), { statusCode: 403 });
    }
    return;
  }

  if (audience === 'at_risk') {
    const lastMs = customerStats.lastOrderAt ? new Date(customerStats.lastOrderAt).getTime() : NaN;
    const thirtyDaysAgoMs = Date.now() - (30 * 24 * 60 * 60 * 1000);
    if (ordersCount < 2 || !Number.isFinite(lastMs) || lastMs >= thirtyDaysAgoMs) {
      throw Object.assign(new Error('هذا العرض مخصص للعملاء العائدين بعد فترة غياب فقط.'), { statusCode: 403 });
    }
  }
}

export async function getCustomerCafeOfferEligibilityStats(prisma, { cafeId, phoneVariants = [], offerId = null } = {}) {
  const cleanPhones = Array.isArray(phoneVariants)
    ? phoneVariants.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  if (!cafeId || !cleanPhones.length) {
    return null;
  }

  const [orderAggRows, usageRows] = await Promise.all([
    prisma.$queryRawUnsafe(`
      SELECT
        COUNT(*)::int AS "ordersCount",
        COALESCE(SUM(total), 0)::float AS "totalSpent",
        MAX("createdAt") AS "lastOrderAt"
      FROM orders
      WHERE "cafeId" = $1
        AND "customerPhone" = ANY($2::text[])
        AND COALESCE(status, 'new') NOT IN ('cancelled', 'canceled', 'rejected')
    `, cafeId, cleanPhones),
    offerId
      ? prisma.$queryRawUnsafe(`
          SELECT COUNT(*)::int AS "offerUsageCount"
          FROM orders
          WHERE "cafeId" = $1
            AND "offerId" = $2
            AND "customerPhone" = ANY($3::text[])
            AND COALESCE(status, 'new') NOT IN ('cancelled', 'canceled', 'rejected')
        `, cafeId, offerId, cleanPhones)
      : Promise.resolve([{ offerUsageCount: 0 }]),
  ]);

  return {
    ordersCount: Number(orderAggRows[0]?.ordersCount || 0),
    totalSpent: Number(orderAggRows[0]?.totalSpent || 0),
    lastOrderAt: orderAggRows[0]?.lastOrderAt || null,
    offerUsageCount: Number(usageRows[0]?.offerUsageCount || 0),
  };
}

export function validateAndPriceCafeOffer(matched, { nonDiscountedItems, afterProductDiscount, todayCairo = getTodayCairoDate(), customerStats = null }) {
  if (!matched || matched.isActive === false || (matched.status && matched.status !== 'active')) {
    throw Object.assign(new Error('كود الخصم غير نشط حالياً.'), { statusCode: 400 });
  }
  if (matched.validFrom && matched.validFrom > todayCairo) {
    throw Object.assign(new Error('هذا العرض لم يبدأ بعد.'), { statusCode: 400 });
  }
  if (matched.validUntil && matched.validUntil < todayCairo) {
    throw Object.assign(new Error('انتهت صلاحية هذا العرض.'), { statusCode: 400 });
  }
  assertCustomerOfferAudienceEligibility(matched, customerStats);

  const minOrder = Number(matched.minOrder || 0);
  if (minOrder > 0 && afterProductDiscount < minOrder) {
    throw Object.assign(new Error(`الحد الأدنى للطلب للاستفادة من هذا العرض هو ${minOrder} ج.م.`), { statusCode: 400 });
  }

  let scopeItems = nonDiscountedItems;
  if ((matched.scope === 'specificCategory' || matched.scope === 'category') && matched.targetCategory) {
    scopeItems = nonDiscountedItems.filter((it) => it.category === matched.targetCategory);
    if (!scopeItems.length) {
      throw Object.assign(new Error(`هذا العرض مخصص لتصنيف "${matched.targetCategory}" (الأصناف غير المخفضة) فقط.`), { statusCode: 400 });
    }
  } else if ((matched.scope === 'specificProduct' || matched.scope === 'product') && (matched.targetProductId || matched.targetProductName)) {
    scopeItems = nonDiscountedItems.filter((it) =>
      (matched.targetProductId && it.productId === matched.targetProductId) ||
      (matched.targetProductName && it.name === matched.targetProductName)
    );
    if (!scopeItems.length) {
      throw Object.assign(new Error(`هذا العرض مخصص لصنف "${matched.targetProductName || 'محدد'}" فقط.`), { statusCode: 400 });
    }
  } else if (!scopeItems.length) {
    throw Object.assign(new Error('الأصناف في السلة عليها خصم بالفعل ولا يمكن جمع خصمين على نفس الصنف.'), { statusCode: 400 });
  }

  const eligibleSubtotal = scopeItems.reduce((sum, it) => sum + (it.unitPrice * it.quantity), 0);
  let discount = 0;
  if (matched.discountType === 'percentage') {
    const pct = Math.max(0, Math.min(100, Number(matched.discountValue) || 0));
    discount = Math.round((eligibleSubtotal * (pct / 100)) * 100) / 100;
  } else if (matched.discountType === 'fixed') {
    discount = Math.min(eligibleSubtotal, Math.max(0, Number(matched.discountValue) || 0));
  } else if (matched.discountType === 'freeItem') {
    const minPrice = scopeItems.reduce((acc, it) => Math.min(acc, it.unitPrice), scopeItems[0]?.unitPrice || 0);
    discount = Math.min(eligibleSubtotal, minPrice);
  }

  const maxCap = Number(matched.maxCap || 0);
  if (maxCap > 0) {
    discount = Math.min(discount, maxCap);
  }
  return Math.round(Math.min(eligibleSubtotal, Math.max(0, discount)) * 100) / 100;
}
