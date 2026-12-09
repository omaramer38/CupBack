import { randomUUID } from 'node:crypto';
import { prisma } from '../../storage/runtime-store.js';
import { hashPassword, normalizeOwnerPhone } from '../../auth/security.js';
import { getCachedPlatformData, getPlatformCacheVersion, invalidatePlatformCache } from '../../storage/platform-cache.js';
export { getCafeDeepDive, listCafeCustomersPage, invalidateCafeDeepDiveCache } from './cafe-deep-dive.service.js';

const money = (egp) => BigInt(Math.round(Number(egp || 0) * 100));

export function invalidateCafesListCache() {
  return invalidatePlatformCache('cafes:*');
}

export async function listAllCafes({ areaId = null, search = null, status = null, limit = 100, offset = 0, compact = false } = {}) {
  const cleanAreaId = (areaId && areaId !== 'ALL' && areaId !== 'undefined' && areaId !== 'null') ? String(areaId).trim() : null;
  const cleanSearch = typeof search === 'string' && search.trim() ? `%${search.trim().slice(0, 80).replace(/[\\%_]/g, '\\$&')}%` : null;
  const cleanStatus = status === 'ACTIVE' || status === 'SUSPENDED' ? status : null;
  const safeLimit = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 100));
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
  const isCompact = Boolean(compact);
  const cacheKey = `${isCompact ? 'compact' : 'full'}|${cleanAreaId || 'ALL'}|${cleanStatus || 'ALL'}|${cleanSearch || ''}|${safeLimit}|${safeOffset}`;
  const version = await getPlatformCacheVersion('cafes');
  return getCachedPlatformData(`cafes:${version}:${cacheKey}`, isCompact ? 120 : 30, async () => {
  if (isCompact) {
    return prisma.$queryRawUnsafe(`
      SELECT
        c.id,
        c.name AS "nameAr",
        c."nameEn" AS "nameEn",
        c.area_id AS "areaId"
      FROM cafes c
      WHERE ($1::text IS NULL OR c.area_id = $1)
      ORDER BY c.name ASC
      LIMIT $2 OFFSET $3
    `, cleanAreaId, safeLimit, safeOffset);
  }

  // Paginate cafes first in a CTE, then aggregate each table once for only the returned page.
  const rows = await prisma.$queryRawUnsafe(`
    WITH paged_cafes AS (
      SELECT
        c.id, c.name, c."nameEn", c.category, c.location, c.phone, c.area_id,
        c."brandColorHex", c."brandFont",
        COALESCE(c.is_listed, TRUE) AS is_listed,
        COALESCE(c.is_test, FALSE) AS is_test,
        COUNT(*) OVER()::int AS "_totalCount"
      FROM cafes c
      WHERE ($1::text IS NULL OR c.area_id = $1)
        AND ($2::text IS NULL OR c.name ILIKE $2 OR c."nameEn" ILIKE $2 OR c.location ILIKE $2 OR c.phone ILIKE $2 OR c.id ILIKE $2)
        AND (
          $3::text IS NULL
          OR ($3 = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM cafe_suspensions s WHERE s.cafe_id = c.id AND s.lifted_at IS NULL))
          OR ($3 = 'SUSPENDED' AND EXISTS (SELECT 1 FROM cafe_suspensions s WHERE s.cafe_id = c.id AND s.lifted_at IS NULL))
        )
      ORDER BY c.id ASC
      LIMIT $4 OFFSET $5
    ),
    active_susp AS (
      SELECT DISTINCT cafe_id
      FROM cafe_suspensions
      WHERE lifted_at IS NULL AND cafe_id IN (SELECT id FROM paged_cafes)
    ),
    prod_agg AS (
      SELECT cafe_id, COUNT(*)::int AS cnt
      FROM catalog_products
      WHERE cafe_id IN (SELECT id FROM paged_cafes)
      GROUP BY cafe_id
    ),
    daily_agg AS (
      SELECT
        cafe_id,
        COALESCE(SUM(gross_sales_piasters), 0)::numeric / 100 AS "totalSales",
        COALESCE(SUM(commission_piasters + fixed_fees_piasters), 0)::numeric / 100 AS "platformRevenue",
        COALESCE(SUM(orders_count), 0)::int AS "ordersCount"
      FROM cafe_daily_stats
      WHERE cafe_id IN (SELECT id FROM paged_cafes)
      GROUP BY cafe_id
    ),
    inv_agg AS (
      SELECT
        cafe_id,
        COALESCE(SUM(total_due_piasters - paid_piasters), 0)::numeric / 100 AS "outstandingBalance"
      FROM platform_invoices
      WHERE status != 'VOID'
        AND cafe_id IN (SELECT id FROM paged_cafes)
      GROUP BY cafe_id
    ),
    contract_agg AS (
      SELECT DISTINCT ON (cafe_id)
        cafe_id,
        jsonb_build_object(
          'id', id,
          'monthlyFee', monthly_fee_piasters::numeric / 100,
          'commissionRate', TRIM(TRAILING '.' FROM TRIM(TRAILING '0' FROM ROUND((commission_bps::numeric / 100), 2)::text)) || '%',
          'commissionBps', commission_bps,
          'fixedFeePerOrder', fixed_fee_per_order_piasters::numeric / 100,
          'billingCycleDay', billing_cycle_day,
          'effectiveFrom', TO_CHAR(effective_from, 'YYYY-MM-DD'),
          'effectiveTo', TO_CHAR(effective_to, 'YYYY-MM-DD'),
          'notes', notes
        ) AS contract
      FROM cafe_billing_contracts
      WHERE (effective_to IS NULL OR effective_to >= CURRENT_DATE)
        AND cafe_id IN (SELECT id FROM paged_cafes)
      ORDER BY cafe_id, updated_at DESC NULLS LAST, created_at DESC
    ),
    review_agg AS (
      SELECT
        cafe_id,
        COALESCE(ROUND(AVG(rating)::numeric, 2), 0) AS rating,
        COUNT(*)::int AS "reviewsCount"
      FROM cafe_customer_reviews
      WHERE cafe_id IN (SELECT id FROM paged_cafes)
      GROUP BY cafe_id
    ),
    order_health_agg AS (
      SELECT
        "cafeId" AS cafe_id,
        COUNT(*)::int AS "totalLoggedOrders",
        COUNT(*) FILTER (WHERE status IN ('rejected', 'REJECTED'))::int AS "rejectedOrdersCount"
      FROM orders
      WHERE "cafeId" IN (SELECT id FROM paged_cafes)
        AND "updatedAt" >= NOW() - INTERVAL '90 days'
      GROUP BY "cafeId"
    )
    SELECT 
      c.id,
      c.name AS "nameAr",
      c."nameEn" AS "nameEn",
      c.category,
      c.location,
      c.phone,
      c.area_id AS "areaId",
      a.name_ar AS "areaName",
      a.city_name_ar AS "cityName",
      COALESCE(ra.rating, 0) AS rating,
      COALESCE(ra."reviewsCount", 0) AS "reviewsCount",
      c."brandColorHex" AS "brandColor",
      c."brandFont" AS "brandFont",
      COALESCE(c.is_listed, TRUE) AS "isListed",
      COALESCE(c.is_test, FALSE) AS "isTest",
      (susp.cafe_id IS NOT NULL) AS "isSuspended",
      COALESCE(pa.cnt, 0) AS "productsCount",
      COALESCE(cc.customers_count, 0)::int AS "customersCount",
      COALESCE(da."totalSales", 0) AS "totalSales",
      COALESCE(da."platformRevenue", 0) AS "platformRevenue",
      COALESCE(da."ordersCount", 0) AS "ordersCount",
      CASE WHEN COALESCE(da."ordersCount", 0) > 0 THEN ROUND((da."totalSales" / da."ordersCount")::numeric, 2) ELSE 0 END AS "aov",
      CASE WHEN COALESCE(oh."totalLoggedOrders", 0) > 0 THEN ROUND((oh."rejectedOrdersCount"::numeric / oh."totalLoggedOrders") * 100, 1) ELSE 0 END AS "rejectionRate",
      COALESCE(ia."outstandingBalance", 0) AS "outstandingBalance",
      c."_totalCount",
      ct.contract
    FROM paged_cafes c
    LEFT JOIN platform_areas a ON a.id = c.area_id
    LEFT JOIN active_susp susp ON susp.cafe_id = c.id
    LEFT JOIN prod_agg pa ON pa.cafe_id = c.id
    LEFT JOIN cafe_customer_counters cc ON cc.cafe_id = c.id
    LEFT JOIN daily_agg da ON da.cafe_id = c.id
    LEFT JOIN inv_agg ia ON ia.cafe_id = c.id
    LEFT JOIN contract_agg ct ON ct.cafe_id = c.id
    LEFT JOIN review_agg ra ON ra.cafe_id = c.id
    LEFT JOIN order_health_agg oh ON oh.cafe_id = c.id
    ORDER BY c.id ASC
  `, cleanAreaId, cleanSearch, cleanStatus, safeLimit, safeOffset);

  return rows;
  });
}

export async function updateCafeProfile(cafeId, { nameAr, nameEn, category, location, phone, requiredOrdersForReward } = {}) {
  const cleanNameAr = String(nameAr || '').trim();
  if (!cleanNameAr) throw new Error('اسم الكافيه بالعربي مطلوب.');
  const cleanNameEn = nameEn !== undefined ? String(nameEn || '').trim() : null;
  const cleanCategory = String(category || 'مقهى مختص').trim();
  const cleanLocation = String(location || 'كفر الشيخ').trim();
  const cleanPhone = phone !== undefined ? String(phone || '').trim() : null;
  const rewardOrders = Math.max(1, Math.min(30, Number(requiredOrdersForReward) || 5));

  const updated = await prisma.$queryRawUnsafe(`
    UPDATE cafes
    SET
      name = $2,
      "nameEn" = $3,
      category = $4,
      location = $5,
      phone = $6,
      "requiredOrdersForReward" = $7,
      "updatedAt" = NOW()
    WHERE id = $1
    RETURNING id, name AS "nameAr", "nameEn", category, location, phone, "requiredOrdersForReward"
  `, cafeId, cleanNameAr, cleanNameEn || cleanNameAr, cleanCategory, cleanLocation, cleanPhone, rewardOrders);

  if (!updated || updated.length === 0) throw new Error(`كود الكافيه غير موجود: ${cafeId}`);
  return updated[0];
}

export async function setCafeDirectoryVisibility(cafeId, { isListed, isTest } = {}) {
  const cleanCafeId = String(cafeId || '').trim();
  if (!cleanCafeId) {
    throw Object.assign(new Error('معرف الكافيه مطلوب.'), { statusCode: 400 });
  }
  const listedArg = typeof isListed === 'boolean' ? isListed : null;
  const testArg = typeof isTest === 'boolean' ? isTest : null;
  if (listedArg === null && testArg === null) {
    throw Object.assign(new Error('يجب تحديد حالة الظهور في الدليل.'), { statusCode: 400 });
  }
  const rows = await prisma.$queryRawUnsafe(`
    UPDATE cafes
    SET
      is_listed = COALESCE($2, is_listed),
      is_test = COALESCE($3, is_test),
      "updatedAt" = NOW()
    WHERE id = $1
    RETURNING id, name AS "nameAr", COALESCE(is_listed, TRUE) AS "isListed", COALESCE(is_test, FALSE) AS "isTest"
  `, cleanCafeId, listedArg, testArg);
  if (!rows.length) {
    throw Object.assign(new Error(`الكافيه غير موجود: ${cleanCafeId}`), { statusCode: 404 });
  }
  return rows[0];
}

export async function updateCafeOwnerAccount(cafeId, { displayName, isActive, newPassword } = {}) {
  const existing = await prisma.$queryRawUnsafe(`
    SELECT id FROM cafe_owner_accounts WHERE cafe_id = $1 LIMIT 1
  `, cafeId);
  if (!existing || existing.length === 0) {
    throw new Error('لا يوجد حساب مالك مسجل لهذا الكافيه.');
  }

  const cleanDisplayName = displayName !== undefined ? String(displayName || '').trim() : null;
  const activeFlag = typeof isActive === 'boolean' ? isActive : null;

  if (newPassword !== undefined && newPassword !== null && String(newPassword).trim() !== '') {
    const pwd = String(newPassword);
    if (pwd.length < 6) throw new Error('كلمة المرور يجب أن لا تقل عن 6 أحرف.');
    const passwordHash = await hashPassword(pwd);
    const rows = await prisma.$queryRawUnsafe(`
      UPDATE cafe_owner_accounts
      SET
        display_name = COALESCE($2, display_name),
        is_active = COALESCE($3, is_active),
        password_hash = $4,
        updated_at = NOW()
      WHERE cafe_id = $1
      RETURNING id, phone, display_name AS "displayName", role, is_active AS "isActive"
    `, cafeId, cleanDisplayName || null, activeFlag, passwordHash);
    return rows[0];
  }

  const rows = await prisma.$queryRawUnsafe(`
    UPDATE cafe_owner_accounts
    SET
      display_name = COALESCE($2, display_name),
      is_active = COALESCE($3, is_active),
      updated_at = NOW()
    WHERE cafe_id = $1
    RETURNING id, phone, display_name AS "displayName", role, is_active AS "isActive"
  `, cafeId, cleanDisplayName || null, activeFlag);
  return rows[0];
}

export async function suspendCafe(cafeId, reason, adminId = null) {
  const existing = await prisma.$queryRawUnsafe(`
    SELECT id FROM cafe_suspensions WHERE cafe_id = $1 AND lifted_at IS NULL LIMIT 1
  `, cafeId);
  if (existing.length > 0) throw new Error('الكافيه موقوف بالفعل.');

  const suspensionId = `susp_${randomUUID()}`;
  await prisma.$executeRawUnsafe(`
    INSERT INTO cafe_suspensions (id, cafe_id, imposed_by_id, reason, suspended_at)
    VALUES ($1, $2, $3, $4, NOW())
  `, suspensionId, cafeId, adminId, reason || 'إيقاف إداري بواسطة مالك المنصة');

  return { success: true, cafeId, isSuspended: true, reason };
}

export async function reactivateCafe(cafeId, adminId = null) {
  await prisma.$executeRawUnsafe(`
    UPDATE cafe_suspensions 
    SET lifted_at = NOW(), lifted_by_id = $2
    WHERE cafe_id = $1 AND lifted_at IS NULL
  `, cafeId, adminId);

  return { success: true, cafeId, isSuspended: false };
}

export async function createCafeOnboarding({
  nameAr,
  nameEn,
  phone,
  ownerPhone,
  ownerPassword,
  durationMonths = 1,
  periodPrice,
  monthlyFee,
  commissionBps,
  commissionPercent,
  fixedFee = 2,
  notes
}, { prismaClient = prisma } = {}) {
  const cleanNameAr = String(nameAr || '').trim();
  const cleanNameEn = String(nameEn || cleanNameAr).trim();
  const normalizedOwnerPhone = ownerPhone ? normalizeOwnerPhone(ownerPhone) : null;
  const months = Number(durationMonths);
  const actualPeriodPrice = Number(periodPrice !== undefined && periodPrice !== '' ? periodPrice : (Number(monthlyFee || 1500) * months));
  const bps = commissionBps !== undefined && commissionBps !== ''
    ? Number(commissionBps)
    : Math.round(Number(commissionPercent !== undefined ? commissionPercent : 3) * 100);
  const orderFee = Number(fixedFee !== undefined && fixedFee !== '' ? fixedFee : 2);
  const hasOwnerCredentials = Boolean(ownerPhone || ownerPassword);
  const failValidation = (message) => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  if (!cleanNameAr || cleanNameAr.length > 150 || cleanNameEn.length > 150) failValidation('اسم الكافيه غير صالح.');
  if (!Number.isInteger(months) || months < 1 || months > 60) failValidation('مدة العقد يجب أن تكون من شهر إلى 60 شهرًا.');
  if (!Number.isFinite(actualPeriodPrice) || actualPeriodPrice < 0 || actualPeriodPrice > 100_000_000) failValidation('قيمة العقد غير صالحة.');
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) failValidation('العمولة يجب أن تكون بين 0% و100%.');
  if (!Number.isFinite(orderFee) || orderFee < 0 || orderFee > 100_000) failValidation('رسوم الطلب غير صالحة.');
  if (hasOwnerCredentials && (!normalizedOwnerPhone || typeof ownerPassword !== 'string' || ownerPassword.length < 12 || ownerPassword.length > 256)) {
    failValidation('رقم هاتف المالك أو كلمة المرور غير صالحين.');
  }
  const cafeId = `cafe_${randomUUID().slice(0, 8)}`;

  // 1. Calculate duration and pricing
  const calcMonthlyFee = months > 0 ? (actualPeriodPrice / months) : actualPeriodPrice;

  // 2. Calculate commission basis points and order fee
  // 3. Compute effectiveTo date
  const effectiveToDate = new Date();
  effectiveToDate.setMonth(effectiveToDate.getMonth() + months);
  const effectiveToStr = effectiveToDate.toISOString().slice(0, 10);

  const durationName = months === 1 ? 'شهر واحد' : months === 3 ? '3 شهور' : months === 6 ? '6 شهور' : months === 12 ? 'سنة كاملة' : `${months} شهر`;
  const contractNote = notes || `عقد ${durationName} بقيمة ${actualPeriodPrice} ج.م (عمولة: ${bps / 100}% + ${orderFee} ج.م/طلب)`;

  const passwordHash = hasOwnerCredentials ? await hashPassword(ownerPassword) : null;
  await prismaClient.$transaction(async (tx) => {
    // 1. Create Cafe in cafes table
    await tx.$executeRawUnsafe(`
    INSERT INTO cafes (id, name, "nameEn", category, location, phone, rating, "brandColorHex", "brandFont", "updatedAt")
    VALUES ($1, $2, $3, 'مقهى مختص', 'كفر الشيخ', $4, 5.0, '#b96d3c', 'Cairo', NOW())
    `, cafeId, cleanNameAr, cleanNameEn, phone || normalizedOwnerPhone);

    // 2. Create Owner Account
    if (hasOwnerCredentials) {
      await tx.$executeRawUnsafe(`
      INSERT INTO cafe_owner_accounts (id, phone, display_name, cafe_id, password_hash, role, is_active, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, 'cafe_owner', TRUE, NOW(), NOW())
      `, randomUUID(), normalizedOwnerPhone, `مالك ${cleanNameAr}`, cafeId, passwordHash);
    }

    // 3. Create Billing Contract
    await tx.$executeRawUnsafe(`
    INSERT INTO cafe_billing_contracts (
      id, cafe_id, monthly_fee_piasters, commission_bps, fixed_fee_per_order_piasters,
      billing_cycle_day, effective_from, effective_to, grace_days, notes, created_at
    )
    VALUES ($1, $2, $3, $4, $5, 1, CURRENT_DATE, $6::date, 5, $7, NOW())
    `, `contract_${cafeId}`, cafeId, money(calcMonthlyFee), bps, money(orderFee), effectiveToStr, contractNote);

  // 4. Create Initial Category
  const catId = `cat_${cafeId}_main`;
    await tx.$executeRawUnsafe(`
    INSERT INTO catalog_categories (id, cafe_id, name_ar, name_en, normalized_key, display_order)
    VALUES ($1, $2, 'المشروبات الساخنة', 'Hot Drinks', 'hot_drinks', 0)
    `, catId, cafeId);

  // 5. Create Credit Balance
    await tx.$executeRawUnsafe(`
    INSERT INTO cafe_credit_balances (cafe_id, balance_piasters, updated_at)
    VALUES ($1, 0, NOW())
    ON CONFLICT (cafe_id) DO NOTHING
    `, cafeId);
  });

  return { success: true, cafeId, nameAr: cleanNameAr };
}

export async function deleteCafe(cafeId, adminId = null) {
  // Cascaded cleanup of cafe-specific enterprise tables
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`DELETE FROM cafe_suspensions WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM platform_payment_allocations WHERE invoice_id IN (SELECT id FROM platform_invoices WHERE cafe_id = $1)`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM platform_invoice_lines WHERE invoice_id IN (SELECT id FROM platform_invoices WHERE cafe_id = $1)`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM platform_invoices WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM platform_payment_allocations WHERE payment_id IN (SELECT id FROM platform_payments WHERE cafe_id = $1)`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM platform_payments WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM cafe_credit_ledger_entries WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM cafe_credit_balances WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM cafe_billing_contracts WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM cafe_daily_stats WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM product_daily_stats WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM cafe_screen_section_overrides WHERE cafe_id = $1`, cafeId);
    
    // Catalog relations
    await tx.$executeRawUnsafe(`DELETE FROM catalog_options WHERE group_id IN (SELECT id FROM catalog_option_groups WHERE cafe_id = $1)`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM catalog_product_option_groups WHERE group_id IN (SELECT id FROM catalog_option_groups WHERE cafe_id = $1)`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM catalog_option_groups WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM catalog_variants WHERE product_id IN (SELECT id FROM catalog_products WHERE cafe_id = $1)`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM catalog_products WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM catalog_categories WHERE cafe_id = $1`, cafeId);
    
    await tx.$executeRawUnsafe(`DELETE FROM cafe_owner_accounts WHERE cafe_id = $1`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM runtime_records WHERE collection = 'customers' AND record_id LIKE $1 || ':%'`, cafeId);
    await tx.$executeRawUnsafe(`DELETE FROM cafes WHERE id = $1`, cafeId);
  });

  return { success: true, cafeId };
}
