import { randomUUID } from 'node:crypto';
import {
  canonicalizeEgyptianPhone,
  customerPhoneLookupVariants,
} from './phone-normalization.service.js';

const CUSTOMER_PAGE_SIZE_DEFAULT = 25;
const CUSTOMER_PAGE_SIZE_MAX = 100;
const CUSTOMER_PAGE_MAX = 10000;
const EXPORT_MAX_ROWS = 2000;

const ALLOWED_SEGMENTS = new Set(['all', 'vip', 'returning', 'new', 'at_risk', 'discount']);
const ALLOWED_SORTS = {
  spent: 'c."totalSpent" DESC, c."ordersCount" DESC, c.id DESC',
  orders: 'c."ordersCount" DESC, c."totalSpent" DESC, c.id DESC',
  recent: 'COALESCE(c."lastOrderAt", c."updatedAt") DESC, c.id DESC',
  name: 'c.name ASC, c.id ASC',
};

const SEGMENT_SQL = `
  CASE
    WHEN COALESCE(c."lastOrderAt", c."updatedAt") < NOW() - INTERVAL '30 days' AND COALESCE(c."ordersCount", 0) >= 2 THEN 'at_risk'
    WHEN COALESCE(c."ordersCount", 0) >= 10 OR COALESCE(c."totalSpent", 0) >= 1000 THEN 'vip'
    WHEN COALESCE(c."ordersCount", 0) >= 3 THEN 'returning'
    ELSE 'new'
  END
`;

const SEGMENT_LABELS = {
  vip: { ar: '👑 عميل دائم (VIP)', en: 'VIP & Loyal' },
  returning: { ar: '🔄 عميل متكرر', en: 'Returning' },
  new: { ar: '🌱 عميل جديد', en: 'New' },
  at_risk: { ar: '💤 عميل غائب', en: 'Dormant' },
};

let schemaInitialized = false;

export async function ensureCafeCustomersSchema(prisma) {
  // Columns and indexes are installed by Prisma migrations before application startup.
  void prisma;
  schemaInitialized = true;
}

export function resetCafeCustomersSchemaCache() {
  schemaInitialized = false;
}

export function getTodayCairoDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function computeDiscountStatus(row, today = getTodayCairoDate()) {
  const discount = row?.discount && String(row.discount).trim();
  if (!discount || discount === 'لا يوجد' || discount === 'None') return 'none';
  const maxUsages = Number(row?.maxUsages ?? 1);
  const usedCount = Number(row?.usedCount ?? 0);
  if (maxUsages > 0 && usedCount >= maxUsages) return 'exhausted';
  const validFrom = String(row?.validFrom || '').trim();
  const validUntil = String(row?.validUntil || '').trim();
  if (validUntil && validUntil < today) return 'expired';
  if (validFrom && validFrom > today) return 'scheduled';
  return 'active';
}

export function isCustomerDiscountActiveOnDate(row, today = getTodayCairoDate()) {
  return computeDiscountStatus(row, today) === 'active';
}

export function parseCustomerQueryParams(searchParams) {
  const requestedPage = Number(searchParams.get('page'));
  const requestedPageSize = Number(searchParams.get('pageSize'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    ? Math.min(requestedPage, CUSTOMER_PAGE_MAX)
    : 1;
  const pageSize = Number.isSafeInteger(requestedPageSize) && requestedPageSize > 0
    ? Math.min(requestedPageSize, CUSTOMER_PAGE_SIZE_MAX)
    : CUSTOMER_PAGE_SIZE_DEFAULT;

  const rawSegment = String(searchParams.get('segment') || 'all').trim();
  const segment = ALLOWED_SEGMENTS.has(rawSegment) ? rawSegment : 'all';

  const rawSort = String(searchParams.get('sortBy') || 'spent').trim();
  const sortBy = Object.hasOwn(ALLOWED_SORTS, rawSort) ? rawSort : 'spent';

  const search = String(searchParams.get('search') || '').trim().slice(0, 80);

  return {
    page,
    pageSize,
    offset: (page - 1) * pageSize,
    segment,
    sortBy,
    search,
  };
}

function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function formatCustomerRow(row) {
  const segmentKey = row.segmentKey || 'new';
  const labels = SEGMENT_LABELS[segmentKey] || SEGMENT_LABELS.new;
  const totalSpent = Number(row.totalSpent || 0);
  const orders = Number(row.orders || 0);
  const stampsCount = Number(row.stampsCount || 0);
  const loyaltyPoints = Number(row.loyaltyPoints || Math.round(totalSpent * 0.1));
  const discount = row.discount && String(row.discount).trim() ? row.discount : 'لا يوجد';
  const discountEn = row.discountEn && String(row.discountEn).trim()
    ? row.discountEn
    : (discount === 'لا يوجد' ? 'None' : discount);

  return {
    id: row.id,
    cafeId: row.cafeId,
    name: row.name || 'عميل CupBack',
    nameEn: row.nameEn || row.name || 'CupBack Customer',
    phone: row.phone || '',
    email: row.email || '',
    orders,
    stampsCount,
    totalSpent,
    spent: totalSpent,
    loyaltyPoints,
    fav: row.fav || '',
    favoriteItem: row.fav || '',
    favoriteItemEn: row.favEn || row.fav || '',
    lastVisit: row.lastVisit || '',
    last: row.lastVisit || '',
    lastEn: row.lastVisit || '',
    lastOrderAt: row.lastOrderAt || null,
    segmentKey,
    segment: labels.ar,
    segmentEn: labels.en,
    discount,
    discountEn,
    discountTitle: row.discountTitle || '',
    minOrder: Number(row.minOrder || 0),
    maxCap: Number(row.maxCap || 0),
    validFrom: row.validFrom || '',
    validUntil: row.validUntil || '',
    maxUsages: Number(row.maxUsages ?? 1),
    usedCount: Number(row.usedCount ?? 0),
    discountStatus: computeDiscountStatus(row),
    memberSince: row.memberSince || '',
  };
}

export async function getCafeCustomersPage(prisma, cafeId, params) {
  await ensureCafeCustomersSchema(prisma);
  const { page, pageSize, offset, segment, sortBy, search } = params;
  const orderBySql = ALLOWED_SORTS[sortBy] || ALLOWED_SORTS.spent;
  const hasSearch = search.length > 0;
  const searchPattern = hasSearch ? `%${escapeLikePattern(search)}%` : '';

  const filterClauses = [];
  const queryParams = [cafeId];

  if (segment === 'discount') {
    filterClauses.push(`COALESCE(NULLIF(BTRIM(c.discount), ''), 'لا يوجد') NOT IN ('لا يوجد', 'None')`);
  } else if (segment !== 'all') {
    queryParams.push(segment);
    filterClauses.push(`c.segment_key = $${queryParams.length}`);
  }

  if (hasSearch) {
    queryParams.push(searchPattern);
    const idx = queryParams.length;
    filterClauses.push(`(
      c.name ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(c."nameEn", '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(c.phone, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(c.email, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(c.fav, '') ILIKE $${idx} ESCAPE '\\'
    )`);
  }

  const whereFiltered = filterClauses.length ? `WHERE ${filterClauses.join(' AND ')}` : '';
  const limitParamIdx = queryParams.length + 1;
  const offsetParamIdx = queryParams.length + 2;
  queryParams.push(pageSize, offset);
  const includeSummary = params.includeSummary !== false;
  const summaryCte = includeSummary
    ? `summary AS (
        SELECT
          COUNT(*)::int AS "totalCount",
          COUNT(*) FILTER (WHERE segment_key = 'vip')::int AS "vipCount",
          COUNT(*) FILTER (WHERE segment_key = 'returning')::int AS "returningCount",
          COUNT(*) FILTER (WHERE segment_key = 'new')::int AS "newCount",
          COUNT(*) FILTER (WHERE segment_key = 'at_risk')::int AS "atRiskCount",
          COUNT(*) FILTER (WHERE COALESCE(NULLIF(BTRIM(discount), ''), 'لا يوجد') NOT IN ('لا يوجد', 'None'))::int AS "withDiscountCount",
          COALESCE(ROUND(AVG("totalSpent")::numeric, 0), 0)::int AS "avgSpent",
          COALESCE(ROUND(SUM("totalSpent")::numeric, 0), 0)::int AS "totalRevenue",
          COALESCE(SUM("ordersCount"), 0)::int AS "totalOrders"
        FROM classified
      )`
    : `summary AS (
        SELECT 0::int AS "totalCount", 0::int AS "vipCount", 0::int AS "returningCount",
          0::int AS "newCount", 0::int AS "atRiskCount", 0::int AS "withDiscountCount",
          0::int AS "avgSpent", 0::int AS "totalRevenue", 0::int AS "totalOrders"
      )`;

  const sql = `
    WITH classified AS (
      SELECT
        c.id,
        c."cafeId",
        c.name,
        c."nameEn",
        c.phone,
        c.email,
        c."stampsCount",
        c."ordersCount",
        c."totalSpent",
        c."loyaltyPoints",
        c.fav,
        c."favEn",
        c.discount,
        c."discountEn",
        c."discountTitle",
        c."minOrder",
        c."maxCap",
        c."validFrom",
        c."validUntil",
        c."lastOrderAt",
        c."createdAt",
        c."updatedAt",
        (${SEGMENT_SQL}) AS segment_key
      FROM customers c
      WHERE c."cafeId" = $1
    ),
    ${summaryCte},
    filtered AS (
      SELECT c.*
      FROM classified c
      ${whereFiltered}
    ),
    filtered_meta AS (
      SELECT COUNT(*)::int AS "filteredCount" FROM filtered
    ),
    paged AS (
      SELECT
        c.id,
        c."cafeId",
        c.name,
        c."nameEn",
        c.phone,
        c.email,
        c."ordersCount" AS orders,
        c."stampsCount",
        c."totalSpent",
        c."loyaltyPoints",
        c.fav,
        c."favEn",
        c.discount,
        c."discountEn",
        c."discountTitle",
        c."minOrder",
        c."maxCap",
        c."validFrom",
        c."validUntil",
        c.segment_key AS "segmentKey",
        TO_CHAR(COALESCE(c."lastOrderAt", c."updatedAt"), 'YYYY-MM-DD') AS "lastVisit",
        c."lastOrderAt",
        TO_CHAR(c."createdAt", 'YYYY-MM') AS "memberSince"
      FROM filtered c
      ORDER BY ${orderBySql}
      LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx}
    )
    SELECT
      summary.*,
      filtered_meta."filteredCount",
      COALESCE((SELECT jsonb_agg(to_jsonb(paged.*)) FROM paged), '[]'::jsonb) AS items
    FROM summary, filtered_meta
  `;

  const rows = await prisma.$queryRawUnsafe(sql, ...queryParams);
  const row = rows[0] || {};
  const totalCount = Number(row.totalCount || 0);
  const vipCount = Number(row.vipCount || 0);
  const filteredCount = Number(row.filteredCount || 0);
  const rawItems = Array.isArray(row.items) ? row.items : [];

  return {
    items: rawItems.map(formatCustomerRow),
    summary: {
      totalCount,
      vipCount,
      returningCount: Number(row.returningCount || 0),
      newCount: Number(row.newCount || 0),
      atRiskCount: Number(row.atRiskCount || 0),
      withDiscountCount: Number(row.withDiscountCount || 0),
      avgSpent: Number(row.avgSpent || 0),
      totalRevenue: Number(row.totalRevenue || 0),
      totalOrders: Number(row.totalOrders || 0),
      vipSharePct: totalCount > 0 ? Math.round((vipCount / totalCount) * 1000) / 10 : 0,
    },
    pagination: {
      page,
      pageSize,
      filteredCount,
      totalPages: Math.max(1, Math.ceil(filteredCount / pageSize)),
    },
  };
}

export async function createCafeCustomer(prisma, cafeId, body) {
  await ensureCafeCustomersSchema(prisma);
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 120) : '';
  if (!name) {
    throw Object.assign(new Error('اسم العميل مطلوب.'), { statusCode: 400 });
  }
  const nameEn = typeof body?.nameEn === 'string' && body.nameEn.trim()
    ? body.nameEn.trim().slice(0, 120)
    : name;
  const rawPhone = typeof body?.phone === 'string' ? body.phone.trim().slice(0, 32) : '';
  const canonicalPhone = canonicalizeEgyptianPhone(rawPhone);
  const storedPhone = canonicalPhone ? `0${canonicalPhone.slice(2)}` : rawPhone;
  const email = typeof body?.email === 'string' ? body.email.trim().slice(0, 150) : '';
  const favoriteItem = typeof body?.favoriteItem === 'string' ? body.favoriteItem.trim().slice(0, 120) : '';
  const favoriteItemEn = typeof body?.favoriteItemEn === 'string' ? body.favoriteItemEn.trim().slice(0, 120) : favoriteItem;
  const parsedSpend = Number(body?.initialSpend ?? 0);
  const totalSpent = Number.isFinite(parsedSpend) && parsedSpend >= 0 && parsedSpend <= 100000
    ? Math.round(parsedSpend * 100) / 100
    : 0;
  const loyaltyPoints = Math.round(totalSpent * 0.1);

  if (storedPhone) {
    const variants = canonicalPhone ? customerPhoneLookupVariants(storedPhone) : [storedPhone];
    const existing = await prisma.$queryRawUnsafe(
      `SELECT id FROM customers WHERE "cafeId" = $1 AND phone = ANY($2::text[]) LIMIT 1`,
      cafeId,
      variants,
    );
    if (existing.length > 0) {
      throw Object.assign(new Error('يوجد عميل مسجل بنفس رقم الهاتف في هذا الكافيه.'), { statusCode: 409 });
    }
  }

  const id = `cust_${randomUUID()}`;
  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO customers (
      id, "cafeId", name, "nameEn", phone, email, "stampsCount", "ordersCount", "totalSpent",
      "loyaltyPoints", fav, "favEn", discount, "discountEn", "lastOrderAt", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5, $6, 1, 1, $7, $8, $9, $10, 'لا يوجد', 'None', NOW(), NOW(), NOW()
    )
    RETURNING
      id, "cafeId", name, "nameEn", phone, email, "ordersCount" AS orders, "stampsCount",
      "totalSpent", "loyaltyPoints", fav, "favEn", discount, "discountEn",
      'new' AS "segmentKey", TO_CHAR("lastOrderAt", 'YYYY-MM-DD') AS "lastVisit",
      "lastOrderAt", TO_CHAR("createdAt", 'YYYY-MM') AS "memberSince"`,
    id,
    cafeId,
    name,
    nameEn,
    storedPhone,
    email,
    totalSpent,
    loyaltyPoints,
    favoriteItem,
    favoriteItemEn,
  );

  return formatCustomerRow(inserted[0]);
}

function buildDiscountTexts(discountType, discountValue, customTitle) {
  if (discountType === 'free') {
    return {
      discountText: 'مشروب مجاني',
      discountTextEn: 'Free Drink',
      numericVal: 999999,
    };
  }
  if (discountType === 'fixed') {
    const val = Math.max(1, Math.min(10000, Math.round(Number(discountValue) || 0)));
    return {
      discountText: `خصم ${val} ج.م`,
      discountTextEn: `${val} EGP Off`,
      numericVal: val,
    };
  }
  const pct = Math.max(1, Math.min(100, Math.round(Number(discountValue) || 0)));
  return {
    discountText: `خصم ${pct}%`,
    discountTextEn: `${pct}% Off`,
    numericVal: pct,
    customTitle: customTitle || '',
  };
}

function parseNumericDiscount(discountStr) {
  if (!discountStr || discountStr === 'لا يوجد' || discountStr === 'None') return 0;
  if (discountStr === 'مشروب مجاني' || discountStr === 'Free Drink') return 999999;
  const parsed = parseInt(String(discountStr).replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function applyCafeCustomerDiscount(prisma, cafeId, body) {
  await ensureCafeCustomersSchema(prisma);
  const discountType = ['percentage', 'fixed', 'free'].includes(body?.discountType)
    ? body.discountType
    : 'percentage';
  const conflictPolicy = ['best_offer', 'exclude_existing', 'override'].includes(body?.conflictPolicy)
    ? body.conflictPolicy
    : 'best_offer';
  const targetMode = ['selected', 'segment', 'all'].includes(body?.targetMode)
    ? body.targetMode
    : 'selected';

  const discountVal = Number(body?.discountValue ?? 15);
  if (discountType !== 'free' && (!Number.isFinite(discountVal) || discountVal <= 0 || discountVal > 10000)) {
    throw Object.assign(new Error('قيمة الخصم غير صالحة.'), { statusCode: 400 });
  }
  if (discountType === 'percentage' && discountVal > 100) {
    throw Object.assign(new Error('نسبة الخصم يجب أن تكون بين 1 و 100%.'), { statusCode: 400 });
  }

  const customTitle = typeof body?.customTitle === 'string' ? body.customTitle.trim().slice(0, 120) : '';
  const minOrder = Math.max(0, Math.min(100000, Number(body?.minOrder) || 0));
  const maxCap = Math.max(0, Math.min(100000, Number(body?.maxCap) || 0));
  const maxUsages = Math.max(1, Math.min(50, parseInt(body?.maxUsages, 10) || 1));
  const validFrom = typeof body?.validFrom === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.validFrom)
    ? body.validFrom
    : '';
  const validUntil = typeof body?.validUntil === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.validUntil)
    ? body.validUntil
    : '';
  if (validFrom && validUntil && validFrom > validUntil) {
    throw Object.assign(new Error('تاريخ بداية الخصم يجب أن يكون قبل أو يساوي تاريخ الانتهاء.'), { statusCode: 400 });
  }

  const { discountText, discountTextEn, numericVal } = buildDiscountTexts(discountType, discountVal, customTitle);

  let targetRows = [];
  if (targetMode === 'selected') {
    const ids = Array.isArray(body?.customerIds)
      ? body.customerIds.filter((id) => typeof id === 'string' && id.trim()).slice(0, 500)
      : [];
    if (ids.length === 0) {
      throw Object.assign(new Error('اختر عميلاً واحداً على الأقل.'), { statusCode: 400 });
    }
    targetRows = await prisma.$queryRawUnsafe(
      `SELECT id, discount, "discountEn", "discountTitle" FROM customers WHERE "cafeId" = $1 AND id = ANY($2::text[])`,
      cafeId,
      ids,
    );
  } else if (targetMode === 'segment') {
    const seg = String(body?.segment || '').trim();
    if (!['vip', 'returning', 'new', 'at_risk', 'no_orders'].includes(seg)) {
      throw Object.assign(new Error('شريحة العملاء غير صالحة.'), { statusCode: 400 });
    }
    targetRows = await prisma.$queryRawUnsafe(
      `SELECT id, discount, "discountEn", "discountTitle"
       FROM (
         SELECT c.id, c.discount, c."discountEn", c."discountTitle",
           CASE WHEN COALESCE(c."ordersCount", 0) = 0 THEN 'no_orders' ELSE (${SEGMENT_SQL}) END AS segment_key
         FROM customers c
         WHERE c."cafeId" = $1
       ) t
       WHERE t.segment_key = $2
       LIMIT 2000`,
      cafeId,
      seg,
    );
  } else {
    targetRows = await prisma.$queryRawUnsafe(
      `SELECT id, discount, "discountEn", "discountTitle" FROM customers WHERE "cafeId" = $1 LIMIT 2000`,
      cafeId,
    );
  }

  let updatedCount = 0;
  let protectedCount = 0;
  let excludedCount = 0;
  const idsToUpdate = [];

  for (const row of targetRows) {
    const hasExisting = row.discount && row.discount !== 'لا يوجد' && row.discount !== 'None';
    if (hasExisting) {
      if (conflictPolicy === 'exclude_existing') {
        excludedCount++;
        continue;
      }
      if (conflictPolicy === 'best_offer') {
        const currentNum = parseNumericDiscount(row.discount);
        if (numericVal <= currentNum) {
          protectedCount++;
          continue;
        }
      }
    }
    updatedCount++;
    idsToUpdate.push(row.id);
  }

  if (idsToUpdate.length > 0) {
    await prisma.$executeRawUnsafe(
      `UPDATE customers
       SET discount = $3,
           "discountEn" = $4,
           "discountTitle" = CASE WHEN $5 <> '' THEN $5 ELSE "discountTitle" END,
           "minOrder" = $6,
           "maxCap" = $7,
           "validFrom" = $8,
           "validUntil" = $9,
           "maxUsages" = $10,
           "usedCount" = 0,
           "updatedAt" = NOW()
       WHERE "cafeId" = $1 AND id = ANY($2::text[])`,
      cafeId,
      idsToUpdate,
      discountText,
      discountTextEn,
      customTitle,
      minOrder,
      maxCap,
      validFrom,
      validUntil,
      maxUsages,
    );
  }

  return {
    updatedCount,
    protectedCount,
    excludedCount,
    discountText,
    discountTextEn,
  };
}

export async function upsertCafeCustomerFromOrder(prisma, {
  cafeId,
  customerName,
  customerPhone,
  totalAmount = 0,
  favoriteItem = '',
  earnStamps = 1,
}) {
  if (!prisma?.$queryRawUnsafe || !cafeId) return null;
  await ensureCafeCustomersSchema(prisma);

  const safeName = typeof customerName === 'string' && customerName.trim()
    ? customerName.trim().slice(0, 120)
    : 'عميل CupBack';
  const rawPhone = typeof customerPhone === 'string' ? customerPhone.trim().slice(0, 32) : '';
  const canonicalPhone = canonicalizeEgyptianPhone(rawPhone);
  const storedPhone = canonicalPhone ? `0${canonicalPhone.slice(2)}` : rawPhone;
  const amount = Number.isFinite(Number(totalAmount)) && Number(totalAmount) >= 0 ? Number(totalAmount) : 0;
  const pointsEarned = Math.round(amount * 0.1);
  const fav = typeof favoriteItem === 'string' ? favoriteItem.trim().slice(0, 120) : '';
  const safeEarnStamps = Number.isInteger(Number(earnStamps)) && Number(earnStamps) >= 0
    ? Math.min(20, Number(earnStamps))
    : 1;

  let existing = [];
  if (storedPhone) {
    const variants = canonicalPhone ? customerPhoneLookupVariants(storedPhone) : [storedPhone];
    existing = await prisma.$queryRawUnsafe(
      `SELECT id FROM customers WHERE "cafeId" = $1 AND phone = ANY($2::text[]) LIMIT 1`,
      cafeId,
      variants,
    );
  } else {
    existing = await prisma.$queryRawUnsafe(
      `SELECT id FROM customers WHERE "cafeId" = $1 AND name = $2 LIMIT 1`,
      cafeId,
      safeName,
    );
  }

  if (existing.length > 0) {
    const rows = await prisma.$queryRawUnsafe(
      `UPDATE customers
       SET "ordersCount" = COALESCE("ordersCount", 0) + 1,
           "stampsCount" = COALESCE("stampsCount", 0) + $6,
           "totalSpent" = COALESCE("totalSpent", 0) + $3,
           "loyaltyPoints" = COALESCE("loyaltyPoints", 0) + $4,
           fav = CASE WHEN $5 <> '' THEN $5 ELSE fav END,
           "lastOrderAt" = NOW(),
           "updatedAt" = NOW()
       WHERE id = $1 AND "cafeId" = $2
       RETURNING id, "cafeId", name, "nameEn", phone, email, "ordersCount" AS orders,
                 "stampsCount", "totalSpent", "loyaltyPoints", fav, "favEn",
                 discount, "discountEn", TO_CHAR("lastOrderAt", 'YYYY-MM-DD') AS "lastVisit"`,
      existing[0].id,
      cafeId,
      amount,
      pointsEarned,
      fav,
      safeEarnStamps,
    );
    return rows[0] ? formatCustomerRow(rows[0]) : null;
  }

  const id = `cust_${randomUUID()}`;
  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO customers (
      id, "cafeId", name, "nameEn", phone, "stampsCount", "ordersCount", "totalSpent",
      "loyaltyPoints", fav, "favEn", discount, "discountEn", "lastOrderAt", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $3, $4, $8, 1, $5, $6, $7, $7, 'لا يوجد', 'None', NOW(), NOW(), NOW()
    )
    RETURNING id, "cafeId", name, "nameEn", phone, email, "ordersCount" AS orders,
              "stampsCount", "totalSpent", "loyaltyPoints", fav, "favEn",
              discount, "discountEn", TO_CHAR("lastOrderAt", 'YYYY-MM-DD') AS "lastVisit"`,
    id,
    cafeId,
    safeName,
    storedPhone,
    amount,
    pointsEarned,
    fav,
    safeEarnStamps,
  );
  return inserted[0] ? formatCustomerRow(inserted[0]) : null;
}

export async function recordCafeStampInDb(prisma, cafeId, { phone, cups = 1, customerName = '' }) {
  await ensureCafeCustomersSchema(prisma);
  const rawPhone = typeof phone === 'string' ? phone.trim().slice(0, 32) : '';
  if (!rawPhone) {
    throw Object.assign(new Error('رقم هاتف العميل مطلوب.'), { statusCode: 400 });
  }
  const safeCups = Math.max(1, Math.min(50, parseInt(cups, 10) || 1));
  const canonicalPhone = canonicalizeEgyptianPhone(rawPhone);
  const storedPhone = canonicalPhone ? `0${canonicalPhone.slice(2)}` : rawPhone;
  const variants = canonicalPhone ? customerPhoneLookupVariants(storedPhone) : [storedPhone];

  const existing = await prisma.$queryRawUnsafe(
    `SELECT id FROM customers WHERE "cafeId" = $1 AND phone = ANY($2::text[]) LIMIT 1`,
    cafeId,
    variants,
  );

  if (existing.length > 0) {
    const updated = await prisma.$queryRawUnsafe(
      `UPDATE customers
       SET "stampsCount" = COALESCE("stampsCount", 0) + $3,
           "ordersCount" = COALESCE("ordersCount", 0) + 1,
           "lastOrderAt" = NOW(),
           "updatedAt" = NOW()
       WHERE id = $1 AND "cafeId" = $2
       RETURNING id, "cafeId", name, "nameEn", phone, email, "ordersCount" AS orders,
                 "stampsCount", "totalSpent", "loyaltyPoints", fav, "favEn",
                 discount, "discountEn", TO_CHAR("lastOrderAt", 'YYYY-MM-DD') AS "lastVisit"`,
      existing[0].id,
      cafeId,
      safeCups,
    );
    return formatCustomerRow(updated[0]);
  }

  const safeName = typeof customerName === 'string' && customerName.trim()
    ? customerName.trim().slice(0, 120)
    : `عميل (${storedPhone})`;
  const id = `cust_${randomUUID()}`;
  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO customers (
      id, "cafeId", name, "nameEn", phone, "stampsCount", "ordersCount", "totalSpent",
      "loyaltyPoints", fav, "favEn", discount, "discountEn", "lastOrderAt", "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $3, $4, $5, 1, 0, 0, '', '', 'لا يوجد', 'None', NOW(), NOW(), NOW()
    )
    RETURNING id, "cafeId", name, "nameEn", phone, email, "ordersCount" AS orders,
              "stampsCount", "totalSpent", "loyaltyPoints", fav, "favEn",
              discount, "discountEn", TO_CHAR("lastOrderAt", 'YYYY-MM-DD') AS "lastVisit"`,
    id,
    cafeId,
    safeName,
    storedPhone,
    safeCups,
  );
  return formatCustomerRow(inserted[0]);
}

export async function removeCafeCustomerDiscount(prisma, cafeId, customerId) {
  await ensureCafeCustomersSchema(prisma);
  if (typeof customerId !== 'string' || !customerId.trim()) {
    throw Object.assign(new Error('معرّف العميل غير صالح.'), { statusCode: 400 });
  }
  const rows = await prisma.$queryRawUnsafe(
    `UPDATE customers
     SET discount = 'لا يوجد',
         "discountEn" = 'None',
         "discountTitle" = '',
         "minOrder" = 0,
         "maxCap" = 0,
         "validFrom" = '',
         "validUntil" = '',
         "updatedAt" = NOW()
     WHERE "cafeId" = $1 AND id = $2
     RETURNING id, "cafeId", name, "nameEn", phone, email, "ordersCount" AS orders,
               "stampsCount", "totalSpent", "loyaltyPoints", fav, "favEn",
               discount, "discountEn", TO_CHAR(COALESCE("lastOrderAt", "updatedAt"), 'YYYY-MM-DD') AS "lastVisit"`,
    cafeId,
    customerId.trim(),
  );
  if (!rows.length) {
    throw Object.assign(new Error('العميل غير موجود في هذا الكافيه.'), { statusCode: 404 });
  }
  return formatCustomerRow(rows[0]);
}

export async function getCafeCustomerRecentOrders(prisma, cafeId, customerId, limit = 5) {
  await ensureCafeCustomersSchema(prisma);
  if (typeof customerId !== 'string' || !customerId.trim()) {
    throw Object.assign(new Error('معرّف العميل غير صالح.'), { statusCode: 400 });
  }
  const custRows = await prisma.$queryRawUnsafe(
    `SELECT id, name, phone FROM customers WHERE "cafeId" = $1 AND id = $2 LIMIT 1`,
    cafeId,
    customerId.trim(),
  );
  if (!custRows.length) {
    throw Object.assign(new Error('العميل غير موجود في هذا الكافيه.'), { statusCode: 404 });
  }
  const cust = custRows[0];
  const safeLimit = Math.max(1, Math.min(20, parseInt(limit, 10) || 5));
  const canonicalPhone = canonicalizeEgyptianPhone(String(cust.phone || ''));
  const phoneVariants = canonicalPhone
    ? customerPhoneLookupVariants(cust.phone)
    : (cust.phone ? [String(cust.phone).trim()] : []);

  if (phoneVariants.length > 0) {
    return prisma.$queryRawUnsafe(
      `SELECT id, "customerName", "customerPhone", total, subtotal, discount, "orderType", "paymentMethod", status,
              TO_CHAR("createdAt", 'YYYY-MM-DD HH24:MI') AS "createdAt"
       FROM orders
       WHERE "cafeId" = $1 AND "customerPhone" = ANY($2::text[])
       ORDER BY "createdAt" DESC
       LIMIT $3`,
      cafeId,
      phoneVariants,
      safeLimit,
    );
  }

  return prisma.$queryRawUnsafe(
    `SELECT id, "customerName", "customerPhone", total, subtotal, discount, "orderType", "paymentMethod", status,
            TO_CHAR("createdAt", 'YYYY-MM-DD HH24:MI') AS "createdAt"
     FROM orders
     WHERE "cafeId" = $1 AND "customerName" = $2
     ORDER BY "createdAt" DESC
     LIMIT $3`,
    cafeId,
    cust.name,
    safeLimit,
  );
}

export async function exportCafeCustomers(prisma, cafeId, params) {
  await ensureCafeCustomersSchema(prisma);
  const { segment, sortBy, search } = params;
  const orderBySql = ALLOWED_SORTS[sortBy] || ALLOWED_SORTS.spent;
  const hasSearch = search.length > 0;
  const searchPattern = hasSearch ? `%${escapeLikePattern(search)}%` : '';

  const filterClauses = [];
  const queryParams = [cafeId];

  if (segment === 'discount') {
    filterClauses.push(`COALESCE(NULLIF(BTRIM(c.discount), ''), 'لا يوجد') NOT IN ('لا يوجد', 'None')`);
  } else if (segment !== 'all') {
    queryParams.push(segment);
    filterClauses.push(`c.segment_key = $${queryParams.length}`);
  }

  if (hasSearch) {
    queryParams.push(searchPattern);
    const idx = queryParams.length;
    filterClauses.push(`(
      c.name ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(c."nameEn", '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(c.phone, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(c.email, '') ILIKE $${idx} ESCAPE '\\'
      OR COALESCE(c.fav, '') ILIKE $${idx} ESCAPE '\\'
    )`);
  }

  const whereFiltered = filterClauses.length ? `WHERE ${filterClauses.join(' AND ')}` : '';
  queryParams.push(EXPORT_MAX_ROWS);

  const sql = `
    WITH classified AS (
      SELECT
        c.id, c."cafeId", c.name, c."nameEn", c.phone, c.email,
        c."stampsCount", c."ordersCount", c."totalSpent", c."loyaltyPoints",
        c.fav, c."favEn", c.discount, c."discountEn", c."discountTitle",
        c."minOrder", c."maxCap", c."validUntil", c."lastOrderAt", c."createdAt", c."updatedAt",
        (${SEGMENT_SQL}) AS segment_key
      FROM customers c
      WHERE c."cafeId" = $1
    )
    SELECT
      c.id, c."cafeId", c.name, c."nameEn", c.phone, c.email,
      c."ordersCount" AS orders, c."stampsCount", c."totalSpent", c."loyaltyPoints",
      c.fav, c."favEn", c.discount, c."discountEn", c."discountTitle",
      c."minOrder", c."maxCap", c."validUntil", c.segment_key AS "segmentKey",
      TO_CHAR(COALESCE(c."lastOrderAt", c."updatedAt"), 'YYYY-MM-DD') AS "lastVisit",
      c."lastOrderAt", TO_CHAR(c."createdAt", 'YYYY-MM') AS "memberSince"
    FROM classified c
    ${whereFiltered}
    ORDER BY ${orderBySql}
    LIMIT $${queryParams.length}
  `;

  const rows = await prisma.$queryRawUnsafe(sql, ...queryParams);
  return rows.map(formatCustomerRow);
}

export async function getCustomerPersonalDiscountForCafe(prisma, cafeId, customerPhone) {
  if (!prisma?.$queryRawUnsafe || !cafeId || !customerPhone) return null;
  await ensureCafeCustomersSchema(prisma);
  const rawPhone = String(customerPhone).trim();
  const canonical = canonicalizeEgyptianPhone(rawPhone);
  const variants = canonical ? customerPhoneLookupVariants(rawPhone) : [rawPhone];
  if (!variants.length) return null;

  const rows = await prisma.$queryRawUnsafe(
    `SELECT id, "cafeId", discount, "discountEn", "discountTitle", "minOrder", "maxCap", "validFrom", "validUntil",
            COALESCE("maxUsages", 1) AS "maxUsages", COALESCE("usedCount", 0) AS "usedCount"
     FROM customers
     WHERE "cafeId" = $1 AND phone = ANY($2::text[])
     LIMIT 1`,
    cafeId,
    variants,
  );
  if (!rows.length) return null;
  const row = rows[0];
  const today = getTodayCairoDate();
  if (!isCustomerDiscountActiveOnDate(row, today)) return null;

  const discountStr = String(row.discount || '').trim();
  let discountType = 'percentage';
  let discountValue = 0;
  if (discountStr === 'مشروب مجاني' || row.discountEn === 'Free Drink') {
    discountType = 'free';
    discountValue = 0;
  } else if (discountStr.includes('ج.م') || String(row.discountEn || '').includes('EGP')) {
    discountType = 'fixed';
    discountValue = Number.parseFloat(discountStr.replace(/[^0-9.]/g, '')) || 0;
  } else {
    discountType = 'percentage';
    discountValue = Number.parseFloat(discountStr.replace(/[^0-9.]/g, '')) || 0;
  }

  return {
    id: row.id,
    cafeId: row.cafeId,
    discount: discountStr,
    discountEn: row.discountEn || discountStr,
    discountTitle: row.discountTitle || discountStr,
    discountType,
    discountValue,
    minOrder: Number(row.minOrder || 0),
    maxCap: Number(row.maxCap || 0),
    validFrom: row.validFrom || '',
    validUntil: row.validUntil || '',
  };
}

export async function consumeCustomerPersonalDiscount(prisma, cafeId, customerId) {
  if (!prisma?.$queryRawUnsafe || !cafeId || !customerId) return false;
  await ensureCafeCustomersSchema(prisma);
  const rows = await prisma.$queryRawUnsafe(
    `UPDATE customers
     SET "usedCount" = COALESCE("usedCount", 0) + 1,
         "updatedAt" = NOW()
     WHERE "cafeId" = $1 AND id = $2
       AND (COALESCE("maxUsages", 1) <= 0 OR COALESCE("usedCount", 0) < COALESCE("maxUsages", 1))
     RETURNING id`,
    cafeId,
    customerId,
  );
  return rows.length > 0;
}
