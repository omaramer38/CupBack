import { randomUUID } from 'node:crypto';

let loyaltySchemaInitialized = false;

export async function ensureCafeLoyaltySchema(prisma) {
  // Schema changes are applied by Prisma migrations before the application starts.
  void prisma;
  loyaltySchemaInitialized = true;
}

export function resetCafeLoyaltySchemaCache() {
  loyaltySchemaInitialized = false;
}

const ALLOWED_REWARD_TYPES = new Set(['free_item', 'percent_discount', 'fixed_discount']);
const ALLOWED_SCOPES = new Set(['entireMenu', 'specificCategory', 'specificProduct']);

function formatLoyaltyRow(row, stats = {}) {
  const requiredOrders = Math.max(2, Number(row.requiredOrders || 6));
  const totalCustomers = Number(stats.totalCustomers || 0);
  const returningCustomers = Number(stats.returningCustomers || 0);
  const activeMembers = Number(stats.activeMembers || 0);
  const retentionRate = totalCustomers > 0
    ? Math.round((returningCustomers / totalCustomers) * 100)
    : 0;
  const unlockedAvailable = Number(row.unlockedAvailable ?? 0);
  const redeemedCount = Number(row.redeemedCount ?? 0);

  return {
    id: row.id,
    cafeId: row.cafeId,
    title: row.title || '',
    titleEn: row.titleEn || row.title || '',
    description: row.description || '',
    descriptionEn: row.descriptionEn || row.description || '',
    requiredOrders,
    rewardType: row.rewardType || 'free_item',
    rewardValue: Number(row.rewardValue || 0),
    maxRewardCap: Number(row.maxRewardCap || 0),
    scope: row.scope || 'entireMenu',
    targetCategory: row.targetCategory || '',
    targetProduct: row.targetProduct || '',
    minSpend: Number(row.minSpend || 0),
    status: row.status === 'paused' ? 'paused' : 'active',
    isPrimary: Boolean(row.isPrimary),
    activeMembers,
    unlockedAvailable,
    redeemedCount,
    retentionRate,
    createdAt: row.createdAt || null,
  };
}

export async function listCafeLoyaltyProgramsWithStats(prisma, cafeId) {
  await ensureCafeLoyaltySchema(prisma);
  // P1 Performance: replace per-program correlated subqueries with single-pass CTEs / LEFT JOINs
  const rows = await prisma.$queryRawUnsafe(`
    WITH cust_stats AS (
      SELECT
        COUNT(*)::int AS "totalCustomers",
        COUNT(*) FILTER (WHERE COALESCE("ordersCount", 0) >= 2)::int AS "returningCustomers",
        COUNT(*) FILTER (WHERE COALESCE("stampsCount", 0) > 0 OR COALESCE("ordersCount", 0) > 0)::int AS "activeMembers"
      FROM customers
      WHERE "cafeId" = $1
    ),
    program_orders AS (
      SELECT "offerId", COUNT(*)::int AS "redeemedCount"
      FROM orders
      WHERE "cafeId" = $1 AND "offerId" IS NOT NULL
      GROUP BY "offerId"
    ),
    program_loyalty_orders AS (
      SELECT loyalty_program_id, COUNT(*)::int AS "loyaltyRedeemedCount"
      FROM orders
      WHERE "cafeId" = $1
        AND loyalty_program_id IS NOT NULL
        AND COALESCE(status, 'new') NOT IN ('cancelled', 'canceled', 'rejected')
      GROUP BY loyalty_program_id
    )
    SELECT
      p.*,
      cs."totalCustomers",
      cs."returningCustomers",
      cs."activeMembers",
      COALESCE(SUM(CASE WHEN c."stampsCount" >= p."requiredOrders" THEN 1 ELSE 0 END), 0)::int AS "unlockedAvailable",
      GREATEST(COALESCE(po."redeemedCount", 0), COALESCE(plo."loyaltyRedeemedCount", 0))::int AS "redeemedCount"
    FROM cafe_loyalty_programs p
    CROSS JOIN cust_stats cs
    LEFT JOIN customers c ON c."cafeId" = p."cafeId" AND c."stampsCount" >= p."requiredOrders"
    LEFT JOIN program_orders po ON po."offerId" = p.id
    LEFT JOIN program_loyalty_orders plo ON plo.loyalty_program_id = p.id
    WHERE p."cafeId" = $1
    GROUP BY p.id, cs."totalCustomers", cs."returningCustomers", cs."activeMembers", po."redeemedCount", plo."loyaltyRedeemedCount"
    ORDER BY p."isPrimary" DESC, p."createdAt" DESC, p.id DESC
  `, cafeId);

  return rows.map((row) => formatLoyaltyRow(row, {
    totalCustomers: row.totalCustomers,
    returningCustomers: row.returningCustomers,
    activeMembers: row.activeMembers,
  }));
}

export async function upsertCafeLoyaltyProgram(prisma, cafeId, body, existingId = null) {
  await ensureCafeLoyaltySchema(prisma);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(new Error('بيانات برنامج الولاء غير صالحة.'), { statusCode: 400 });
  }
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
  if (!title) {
    throw Object.assign(new Error('اسم برنامج الولاء مطلوب.'), { statusCode: 400 });
  }
  const titleEn = typeof body.titleEn === 'string' && body.titleEn.trim()
    ? body.titleEn.trim().slice(0, 120)
    : title;
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 500) : '';
  const descriptionEn = typeof body.descriptionEn === 'string' ? body.descriptionEn.trim().slice(0, 500) : description;

  const requiredOrders = parseInt(body.requiredOrders, 10);
  if (!Number.isSafeInteger(requiredOrders) || requiredOrders < 2 || requiredOrders > 30) {
    throw Object.assign(new Error('عدد الطلبات المطلوبة للمكافأة يجب أن يكون بين 2 و 30.'), { statusCode: 400 });
  }

  // L1 Logic Fix: normalize UI aliases ('percentage', 'fixed', 'free_order') to canonical DB reward types
  const REWARD_TYPE_ALIASES = {
    percentage: 'percent_discount',
    fixed: 'fixed_discount',
    free_order: 'free_item',
  };
  const normalizedRewardType = REWARD_TYPE_ALIASES[body.rewardType] || body.rewardType;
  const rewardType = ALLOWED_REWARD_TYPES.has(normalizedRewardType) ? normalizedRewardType : 'free_item';
  const rawVal = Number(body.rewardValue || 0);
  let rewardValue = 0;
  if (rewardType === 'percent_discount') {
    if (!Number.isFinite(rawVal) || rawVal <= 0 || rawVal > 100) {
      throw Object.assign(new Error('نسبة المكافأة يجب أن تكون بين 1 و 100%.'), { statusCode: 400 });
    }
    rewardValue = Math.round(rawVal * 100) / 100;
  } else if (rewardType === 'fixed_discount') {
    if (!Number.isFinite(rawVal) || rawVal <= 0 || rawVal > 10000) {
      throw Object.assign(new Error('قيمة المكافأة الثابتة يجب أن تكون بين 1 و 10,000 ج.م.'), { statusCode: 400 });
    }
    rewardValue = Math.round(rawVal * 100) / 100;
  }

  const maxRewardCap = Math.max(0, Math.min(100000, Number(body.maxRewardCap) || 0));
  const minSpend = Math.max(0, Math.min(100000, Number(body.minSpend) || 0));
  const scope = ALLOWED_SCOPES.has(body.scope) ? body.scope : 'entireMenu';
  const targetCategory = scope === 'specificCategory' && typeof body.targetCategory === 'string'
    ? body.targetCategory.trim().slice(0, 100)
    : '';
  const targetProduct = scope === 'specificProduct' && typeof body.targetProduct === 'string'
    ? body.targetProduct.trim().slice(0, 120)
    : '';
  const status = body.status === 'paused' ? 'paused' : 'active';
  const isPrimary = Boolean(body.isPrimary);
  const id = (existingId || body.id || `loy_${randomUUID()}`).trim().slice(0, 120);

  // L2 Logic Fix: wrap primary demotion and upsert in one transaction so a failed INSERT never leaves 0 primary programs
  const runUpsert = async (db) => {
    if (isPrimary) {
      await db.$executeRawUnsafe(
        `UPDATE cafe_loyalty_programs SET "isPrimary" = FALSE, "updatedAt" = NOW() WHERE "cafeId" = $1 AND id <> $2`,
        cafeId,
        id,
      );
    }

    return db.$queryRawUnsafe(`
      INSERT INTO cafe_loyalty_programs (
        id, "cafeId", title, "titleEn", description, "descriptionEn",
        "requiredOrders", "rewardType", "rewardValue", "maxRewardCap",
        scope, "targetCategory", "targetProduct", "minSpend", status, "isPrimary",
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16,
        NOW(), NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        "titleEn" = EXCLUDED."titleEn",
        description = EXCLUDED.description,
        "descriptionEn" = EXCLUDED."descriptionEn",
        "requiredOrders" = EXCLUDED."requiredOrders",
        "rewardType" = EXCLUDED."rewardType",
        "rewardValue" = EXCLUDED."rewardValue",
        "maxRewardCap" = EXCLUDED."maxRewardCap",
        scope = EXCLUDED.scope,
        "targetCategory" = EXCLUDED."targetCategory",
        "targetProduct" = EXCLUDED."targetProduct",
        "minSpend" = EXCLUDED."minSpend",
        status = EXCLUDED.status,
        "isPrimary" = EXCLUDED."isPrimary",
        "updatedAt" = NOW()
      WHERE cafe_loyalty_programs."cafeId" = $2
      RETURNING *
    `,
      id, cafeId, title, titleEn, description, descriptionEn,
      requiredOrders, rewardType, rewardValue, maxRewardCap,
      scope, targetCategory, targetProduct, minSpend, status, isPrimary,
    );
  };

  const saved = typeof prisma.$transaction === 'function'
    ? await prisma.$transaction((tx) => runUpsert(tx))
    : await runUpsert(prisma);

  if (!saved.length) {
    throw Object.assign(new Error('برنامج الولاء غير موجود في هذا الكافيه.'), { statusCode: 404 });
  }
  const formatted = formatLoyaltyRow(saved[0]);
  if (formatted.isPrimary) {
    await prisma.$executeRawUnsafe(
      `UPDATE cafes SET "requiredOrdersForReward" = $2, "updatedAt" = NOW() WHERE id = $1`,
      cafeId,
      formatted.requiredOrders,
    ).catch(() => {});
  }
  return formatted;
}

export async function toggleCafeLoyaltyProgram(prisma, cafeId, programId) {
  await ensureCafeLoyaltySchema(prisma);
  const rows = await prisma.$queryRawUnsafe(
    `UPDATE cafe_loyalty_programs
     SET status = CASE WHEN status = 'active' THEN 'paused' ELSE 'active' END,
         "updatedAt" = NOW()
     WHERE "cafeId" = $1 AND id = $2
     RETURNING *`,
    cafeId,
    String(programId || '').trim(),
  );
  if (!rows.length) {
    throw Object.assign(new Error('برنامج الولاء غير موجود.'), { statusCode: 404 });
  }
  return formatLoyaltyRow(rows[0]);
}

export async function setPrimaryCafeLoyaltyProgram(prisma, cafeId, programId) {
  await ensureCafeLoyaltySchema(prisma);
  const cleanId = String(programId || '').trim();
  const target = await prisma.$queryRawUnsafe(
    `SELECT id, "requiredOrders" FROM cafe_loyalty_programs WHERE "cafeId" = $1 AND id = $2 LIMIT 1`,
    cafeId,
    cleanId,
  );
  if (!target.length) {
    throw Object.assign(new Error('برنامج الولاء غير موجود.'), { statusCode: 404 });
  }
  await prisma.$executeRawUnsafe(
    `UPDATE cafe_loyalty_programs SET "isPrimary" = (id = $2), "updatedAt" = NOW() WHERE "cafeId" = $1`,
    cafeId,
    cleanId,
  );
  const updated = await prisma.$queryRawUnsafe(
    `SELECT * FROM cafe_loyalty_programs WHERE "cafeId" = $1 AND id = $2 LIMIT 1`,
    cafeId,
    cleanId,
  );
  const formatted = formatLoyaltyRow(updated[0]);
  await prisma.$executeRawUnsafe(
    `UPDATE cafes SET "requiredOrdersForReward" = $2, "updatedAt" = NOW() WHERE id = $1`,
    cafeId,
    formatted.requiredOrders,
  ).catch(() => {});
  return formatted;
}

export async function deleteCafeLoyaltyProgram(prisma, cafeId, programId) {
  await ensureCafeLoyaltySchema(prisma);
  const rows = await prisma.$queryRawUnsafe(
    `DELETE FROM cafe_loyalty_programs WHERE "cafeId" = $1 AND id = $2 RETURNING id`,
    cafeId,
    String(programId || '').trim(),
  );
  if (!rows.length) {
    throw Object.assign(new Error('برنامج الولاء غير موجود.'), { statusCode: 404 });
  }
  return { deletedId: rows[0].id };
}

/**
 * Pure helper computing customer card state without the `modulo = 0` unlock bug:
 * when stampsCount >= requiredOrders, progress equals requiredOrders (all cups filled)
 * and remaining is 0 (reward unlocked until redeemed).
 */
export function computeCustomerLoyaltyState({ stampsCount = 0, requiredOrders = 6 } = {}) {
  const safeRequired = Math.max(2, Math.min(30, Number.parseInt(requiredOrders, 10) || 6));
  const safeStamps = Math.max(0, Number.parseInt(stampsCount, 10) || 0);
  const isRewardUnlocked = safeStamps >= safeRequired;
  const progressCups = isRewardUnlocked ? safeRequired : safeStamps;
  const remainingCups = isRewardUnlocked ? 0 : (safeRequired - safeStamps);
  return {
    currentStamps: safeStamps,
    requiredOrders: safeRequired,
    progressCups,
    remainingCups,
    isRewardUnlocked,
  };
}

export async function getPrimaryLoyaltyProgramForCafe(prisma, cafeId, { programId = null } = {}) {
  if (!cafeId) return null;
  const cleanProgramId = typeof programId === 'string' && programId.trim() ? programId.trim() : null;
  const rows = await prisma.$queryRawUnsafe(`
    SELECT p.*, c."requiredOrdersForReward" AS "cafeFallbackRequired"
    FROM cafes c
    LEFT JOIN cafe_loyalty_programs p
      ON p."cafeId" = c.id
     AND p.status = 'active'
     AND ($2::text IS NULL OR p.id = $2::text)
    WHERE c.id = $1
    ORDER BY p."isPrimary" DESC NULLS LAST, p."createdAt" DESC NULLS LAST
    LIMIT 1
  `, String(cafeId), cleanProgramId);

  const row = rows[0];
  if (!row) return null;
  if (!row.id) {
    if (cleanProgramId) return null;
    const req = Math.max(2, Math.min(30, Number(row.cafeFallbackRequired || 6)));
    return {
      id: `loy_default_${cafeId}`,
      cafeId,
      title: 'مشروبك القادم مجاناً',
      titleEn: 'Next Drink Free',
      description: 'اجمع الأختام المطلوبة واحصل على مشروبك القادم مجاناً',
      descriptionEn: 'Collect the required stamps and enjoy your next drink free',
      requiredOrders: req,
      rewardType: 'free_item',
      rewardValue: 0,
      maxRewardCap: 0,
      scope: 'entireMenu',
      targetCategory: '',
      targetProduct: '',
      minSpend: 0,
      status: 'active',
      isPrimary: true,
    };
  }
  return formatLoyaltyRow(row);
}

export function validateAndPriceLoyaltyReward(
  program,
  { nonDiscountedItems = [], afterProductDiscount = 0, customerStampsCount = 0 } = {},
) {
  if (!program || program.status !== 'active') {
    throw Object.assign(new Error('برنامج الولاء غير متاح حالياً لهذا الكافيه.'), { statusCode: 400 });
  }
  const required = Math.max(2, Math.min(30, Number(program.requiredOrders || 6)));
  if (Number(customerStampsCount || 0) < required) {
    throw Object.assign(
      new Error(`تحتاج إلى ${required} أختام للاستفادة من هذه المكافأة (رصيدك الحالي ${Number(customerStampsCount || 0)}).`),
      { statusCode: 400 },
    );
  }
  const minSpend = Number(program.minSpend || 0);
  if (minSpend > 0 && Number(afterProductDiscount || 0) < minSpend) {
    throw Object.assign(
      new Error(`الحد الأدنى للطلب لاستبدال مكافأة الولاء هو ${minSpend} ج.م.`),
      { statusCode: 400 },
    );
  }

  let scopeItems = Array.isArray(nonDiscountedItems) ? nonDiscountedItems : [];
  if (program.scope === 'specificCategory' && program.targetCategory) {
    scopeItems = scopeItems.filter((it) => it.category === program.targetCategory);
    if (!scopeItems.length) {
      throw Object.assign(
        new Error(`مكافأة الولاء مخصصة لتصنيف "${program.targetCategory}" (الأصناف غير المخفضة) فقط.`),
        { statusCode: 400 },
      );
    }
  } else if (program.scope === 'specificProduct' && program.targetProduct) {
    scopeItems = scopeItems.filter((it) =>
      it.productId === program.targetProduct || it.name === program.targetProduct,
    );
    if (!scopeItems.length) {
      throw Object.assign(
        new Error(`مكافأة الولاء مخصصة لصنف "${program.targetProduct}" فقط.`),
        { statusCode: 400 },
      );
    }
  } else if (!scopeItems.length) {
    throw Object.assign(
      new Error('الأصناف في السلة عليها خصم بالفعل ولا يمكن جمع مكافأة الولاء مع خصم منتج آخر.'),
      { statusCode: 400 },
    );
  }

  const eligibleSubtotal = scopeItems.reduce((sum, it) => sum + (Number(it.unitPrice || 0) * Number(it.quantity || 1)), 0);
  let discount = 0;
  if (program.rewardType === 'percent_discount') {
    const pct = Math.max(0, Math.min(100, Number(program.rewardValue || 0)));
    discount = Math.round(eligibleSubtotal * (pct / 100) * 100) / 100;
  } else if (program.rewardType === 'fixed_discount') {
    discount = Math.min(eligibleSubtotal, Math.max(0, Number(program.rewardValue || 0)));
  } else {
    // free_item
    const minPrice = scopeItems.reduce(
      (acc, it) => Math.min(acc, Number(it.unitPrice || 0)),
      Number(scopeItems[0]?.unitPrice || 0),
    );
    discount = Math.min(eligibleSubtotal, minPrice);
  }

  const maxCap = Number(program.maxRewardCap || 0);
  if (maxCap > 0) {
    discount = Math.min(discount, maxCap);
  }
  return Math.round(Math.min(eligibleSubtotal, Math.max(0, discount)) * 100) / 100;
}

export async function listCustomerLoyaltyCards(
  prisma,
  { phoneVariants = [], includeAllPartners = false } = {},
) {
  const cleanPhones = Array.isArray(phoneVariants)
    ? phoneVariants.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  const expandedPhones = new Set(cleanPhones);
  for (const p of cleanPhones) {
    const digits = p.replace(/[^0-9]/g, '');
    const last9 = digits.slice(-9);
    if (last9.length >= 7) {
      expandedPhones.add(last9);
      expandedPhones.add(`0${last9}`);
      expandedPhones.add(`20${last9}`);
      expandedPhones.add(`+20${last9}`);
    }
  }
  const lookupPhones = [...expandedPhones];

  // Cost & privacy optimization: when showAllPartnerCafes is off (default), do not scan
  // all partner cafés for customers with zero phone identity / zero started cards.
  if (!includeAllPartners && lookupPhones.length === 0) {
    return {
      cards: [],
      summary: { totalStamps: 0, unlockedCount: 0, activeCardsCount: 0 },
    };
  }

  const joinClause = includeAllPartners
    ? 'LEFT JOIN customer_balances cb ON cb."cafeId" = c.id'
    : 'JOIN customer_balances cb ON cb."cafeId" = c.id\n    WHERE COALESCE(cb."stampsCount", 0) > 0 OR COALESCE(cb."ordersCount", 0) > 0';

  const rows = await prisma.$queryRawUnsafe(`
    WITH active_cafes AS (
      SELECT
        c.id,
        c.name,
        c."nameEn",
        c.location,
        c."requiredOrdersForReward",
        c.rating
      FROM cafes c
      WHERE COALESCE(c.is_listed, TRUE) = TRUE
        AND COALESCE(c.is_test, FALSE) = FALSE
        AND NOT EXISTS (
          SELECT 1 FROM cafe_suspensions cs
          WHERE cs.cafe_id = c.id AND cs.lifted_at IS NULL
        )
    ),
    primary_programs AS (
      SELECT DISTINCT ON ("cafeId")
        id,
        "cafeId",
        title,
        "titleEn",
        description,
        "descriptionEn",
        "requiredOrders",
        "rewardType",
        "rewardValue",
        "maxRewardCap",
        scope,
        "targetCategory",
        "targetProduct",
        "minSpend"
      FROM cafe_loyalty_programs
      WHERE status = 'active'
      ORDER BY "cafeId", "isPrimary" DESC, "createdAt" DESC, id DESC
    ),
    customer_balances AS (
      SELECT
        cu."cafeId",
        MAX(COALESCE(cu."stampsCount", 0))::int AS "stampsCount",
        MAX(COALESCE(cu."ordersCount", 0))::int AS "ordersCount",
        MAX(COALESCE(cu."loyaltyPoints", 0))::int AS "loyaltyPoints"
      FROM customers cu
      WHERE cardinality($1::text[]) > 0
        AND cu.phone = ANY($1::text[])
      GROUP BY cu."cafeId"
    )
    SELECT
      c.id AS "cafeId",
      c.name AS "cafeName",
      c."nameEn" AS "cafeNameEn",
      c.location,
      COALESCE(p.id, 'loy_default_' || c.id) AS "programId",
      COALESCE(p.title, 'مشروبك القادم مجاناً') AS title,
      COALESCE(NULLIF(p."titleEn", ''), p.title, 'Next Drink Free') AS "titleEn",
      COALESCE(p.description, '') AS description,
      COALESCE(NULLIF(p."descriptionEn", ''), p.description, '') AS "descriptionEn",
      COALESCE(p."requiredOrders", c."requiredOrdersForReward", 6)::int AS "requiredOrders",
      COALESCE(p."rewardType", 'free_item') AS "rewardType",
      COALESCE(p."rewardValue", 0)::float AS "rewardValue",
      COALESCE(p."maxRewardCap", 0)::float AS "maxRewardCap",
      COALESCE(p.scope, 'entireMenu') AS scope,
      COALESCE(p."targetCategory", '') AS "targetCategory",
      COALESCE(p."targetProduct", '') AS "targetProduct",
      COALESCE(p."minSpend", 0)::float AS "minSpend",
      COALESCE(cb."stampsCount", 0)::int AS "currentStamps",
      COALESCE(cb."ordersCount", 0)::int AS "ordersCount",
      COALESCE(cb."loyaltyPoints", 0)::int AS "loyaltyPoints"
    FROM active_cafes c
    LEFT JOIN primary_programs p ON p."cafeId" = c.id
    ${joinClause}
    ORDER BY c.id ASC
  `, lookupPhones);

  let totalStamps = 0;
  let unlockedCount = 0;
  let activeCardsCount = 0;

  const cards = rows.map((row) => {
    const state = computeCustomerLoyaltyState({
      stampsCount: row.currentStamps,
      requiredOrders: row.requiredOrders,
    });
    totalStamps += state.currentStamps;
    if (state.isRewardUnlocked) unlockedCount += 1;
    if (state.currentStamps > 0 || Number(row.ordersCount || 0) > 0) activeCardsCount += 1;
    return {
      cafeId: row.cafeId,
      cafeName: row.cafeName,
      cafeNameEn: row.cafeNameEn || row.cafeName,
      location: row.location || '',
      programId: row.programId,
      title: row.title,
      titleEn: row.titleEn,
      description: row.description,
      descriptionEn: row.descriptionEn,
      rewardType: row.rewardType,
      rewardValue: Number(row.rewardValue || 0),
      maxRewardCap: Number(row.maxRewardCap || 0),
      scope: row.scope,
      targetCategory: row.targetCategory,
      targetProduct: row.targetProduct,
      minSpend: Number(row.minSpend || 0),
      ordersCount: Number(row.ordersCount || 0),
      loyaltyPoints: Number(row.loyaltyPoints || 0),
      ...state,
    };
  });

  return {
    cards,
    summary: {
      totalStamps,
      unlockedCount,
      activeCardsCount,
    },
  };
}

/**
 * Atomically verifies & zeroes customer stamps when a loyalty reward is consumed at checkout,
 * recording an immutable idempotent entry in loyalty_stamp_ledger.
 */
export async function redeemLoyaltyRewardAtomically(
  tx,
  { cafeId, phoneVariants = [], program, orderId },
) {
  const cleanPhones = Array.isArray(phoneVariants)
    ? phoneVariants.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  const required = Math.max(2, Math.min(30, Number(program?.requiredOrders || 6)));
  if (!cleanPhones.length) {
    throw Object.assign(new Error('رقم هاتف العميل مطلوب لاستبدال مكافأة الولاء.'), { statusCode: 400 });
  }

  const custRows = await tx.$queryRawUnsafe(`
    SELECT id, COALESCE("stampsCount", 0)::int AS "stampsCount"
    FROM customers
    WHERE "cafeId" = $1 AND phone = ANY($2::text[])
    ORDER BY COALESCE("stampsCount", 0) DESC, "updatedAt" DESC NULLS LAST
    LIMIT 1
    FOR UPDATE
  `, cafeId, cleanPhones);

  const cust = custRows[0];
  if (!cust || Number(cust.stampsCount || 0) < required) {
    throw Object.assign(
      new Error(`تحتاج إلى ${required} أختام على الأقل للاستفادة من مكافأة الولاء.`),
      { statusCode: 400 },
    );
  }

  const previousStamps = Number(cust.stampsCount || 0);
  // Reset stamps to 0 immediately upon redemption so the customer begins a fresh cycle
  await tx.$executeRawUnsafe(`
    UPDATE customers
    SET "stampsCount" = 0, "updatedAt" = NOW()
    WHERE id = $1 AND "cafeId" = $2
  `, cust.id, cafeId);

  const resolvedProgramId = program?.id && !String(program.id).startsWith('loy_default_')
    ? String(program.id)
    : null;
  await tx.$executeRawUnsafe(`
    INSERT INTO loyalty_stamp_ledger (
      id, cafe_id, customer_id, program_id, order_id, event_type, delta_stamps, note, created_at
    ) VALUES ($1, $2, $3, $4, $5, 'redeem_reward', $6, $7, NOW())
    ON CONFLICT (cafe_id, order_id, event_type) WHERE order_id IS NOT NULL DO NOTHING
  `,
    `loy_led_${randomUUID()}`,
    cafeId,
    cust.id,
    resolvedProgramId,
    orderId ? String(orderId) : null,
    -previousStamps,
    `Redeemed loyalty reward: ${program?.title || 'Reward'}`,
  );

  return {
    customerId: cust.id,
    redeemedStamps: previousStamps,
    newStampsCount: 0,
  };
}

export async function recordLoyaltyLedgerEntry(
  tx,
  { cafeId, customerId, orderId = null, programId = null, eventType = 'earn_order', deltaStamps = 1, note = '' },
) {
  if (!cafeId || !customerId || !Number.isInteger(deltaStamps) || deltaStamps === 0) return null;
  const resolvedProgramId = programId && !String(programId).startsWith('loy_default_')
    ? String(programId)
    : null;
  return tx.$queryRawUnsafe(`
    INSERT INTO loyalty_stamp_ledger (
      id, cafe_id, customer_id, program_id, order_id, event_type, delta_stamps, note, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
    ON CONFLICT (cafe_id, order_id, event_type) WHERE order_id IS NOT NULL DO NOTHING
    RETURNING id
  `,
    `loy_led_${randomUUID()}`,
    String(cafeId),
    String(customerId),
    resolvedProgramId,
    orderId ? String(orderId) : null,
    String(eventType),
    deltaStamps,
    String(note || '').slice(0, 300),
  );
}

/**
 * Reverts either an earned order stamp or a redeemed reward's stamps when an order is rejected/cancelled,
 * strictly guarded by loyalty_stamp_ledger idempotency so a double-rejection can never corrupt balances.
 */
export async function revertLoyaltyOrderEffects(tx, { cafeId, orderId, customerId = null, phoneVariants = [] }) {
  if (!cafeId || !orderId) return { reverted: false };
  const cleanOrderId = String(orderId);
  const ledgerRows = await tx.$queryRawUnsafe(`
    SELECT id, customer_id AS "customerId", event_type AS "eventType", delta_stamps AS "deltaStamps", program_id AS "programId"
    FROM loyalty_stamp_ledger
    WHERE cafe_id = $1 AND order_id = $2
  `, cafeId, cleanOrderId);

  if (ledgerRows.length > 0) {
    let adjusted = 0;
    for (const entry of ledgerRows) {
      if (entry.eventType === 'earn_order') {
        const ins = await recordLoyaltyLedgerEntry(tx, {
          cafeId,
          customerId: entry.customerId,
          orderId: cleanOrderId,
          programId: entry.programId,
          eventType: 'revert_order',
          deltaStamps: -Math.abs(Number(entry.deltaStamps || 1)),
          note: 'Reverted earned stamp on rejected/cancelled order',
        });
        if (ins?.length) {
          await tx.$executeRawUnsafe(
            `UPDATE customers SET "stampsCount" = GREATEST(0, COALESCE("stampsCount", 0) - $3), "updatedAt" = NOW() WHERE "cafeId" = $1 AND id = $2`,
            cafeId, entry.customerId, Math.abs(Number(entry.deltaStamps || 1)),
          );
          adjusted -= Math.abs(Number(entry.deltaStamps || 1));
        }
      } else if (entry.eventType === 'redeem_reward') {
        const restore = Math.abs(Number(entry.deltaStamps || 0));
        if (restore > 0) {
          const ins = await recordLoyaltyLedgerEntry(tx, {
            cafeId,
            customerId: entry.customerId,
            orderId: cleanOrderId,
            programId: entry.programId,
            eventType: 'redeem_revert',
            deltaStamps: restore,
            note: 'Restored redeemed loyalty stamps on rejected/cancelled order',
          });
          if (ins?.length) {
            await tx.$executeRawUnsafe(
              `UPDATE customers SET "stampsCount" = COALESCE("stampsCount", 0) + $3, "updatedAt" = NOW() WHERE "cafeId" = $1 AND id = $2`,
              cafeId, entry.customerId, restore,
            );
            adjusted += restore;
          }
        }
      }
    }
    return { reverted: true, delta: adjusted };
  }

  // Fallback for legacy pre-ledger orders without a ledger row
  const cleanPhones = Array.isArray(phoneVariants)
    ? phoneVariants.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  if (customerId) {
    await tx.$executeRawUnsafe(
      `UPDATE customers SET "stampsCount" = GREATEST(0, COALESCE("stampsCount", 0) - 1), "updatedAt" = NOW() WHERE "cafeId" = $1 AND id = $2`,
      cafeId, String(customerId),
    );
  } else if (cleanPhones.length) {
    await tx.$executeRawUnsafe(
      `UPDATE customers SET "stampsCount" = GREATEST(0, COALESCE("stampsCount", 0) - 1), "updatedAt" = NOW() WHERE "cafeId" = $1 AND phone = ANY($2::text[])`,
      cafeId, cleanPhones,
    );
  }
  return { reverted: true, legacy: true };
}
