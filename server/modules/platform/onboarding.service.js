import { randomUUID } from 'node:crypto';
import { prisma } from '../../storage/runtime-store.js';
import { hashPassword, normalizeOwnerPhone } from '../../auth/security.js';
import { invalidatePlatformCache } from '../../storage/platform-cache.js';

const money = (egp) => BigInt(Math.max(0, Math.round(Number(egp || 0) * 100)));

export async function submitCafeApplication({
  cafeNameAr,
  cafeNameEn = '',
  category = 'مقهى مختص',
  areaId = null,
  addressDetails = '',
  cafePhone,
  ownerName,
  ownerPhone,
  ownerPassword,
  commercialRegNo = '',
  taxCardNo = ''
} = {}) {

  const cleanCafeName = String(cafeNameAr || '').trim().slice(0, 150);
  const cleanOwnerName = String(ownerName || '').trim().slice(0, 150);
  const normalizedPhone = normalizeOwnerPhone(ownerPhone || cafePhone || '');
  const cleanCafePhone = String(cafePhone || normalizedPhone).trim().slice(0, 25);
  const pwd = String(ownerPassword || '');

  if (!cleanCafeName) throw new Error('اسم الكافيه مطلوب.');
  if (!cleanOwnerName) throw new Error('اسم مالك الكافيه مطلوب.');
  if (!normalizedPhone || normalizedPhone.length < 8) throw new Error('رقم هاتف المالك غير صالح.');
  if (pwd.length < 6) throw new Error('كلمة المرور يجب أن لا تقل عن 6 أحرف.');

  // Check if owner phone already belongs to an active cafe owner or active application
  const [existingOwner, existingApp] = await Promise.all([
    prisma.$queryRawUnsafe(`SELECT id FROM cafe_owner_accounts WHERE phone = $1 LIMIT 1`, normalizedPhone),
    prisma.$queryRawUnsafe(
      `SELECT id FROM cafe_onboarding_applications WHERE owner_phone = $1 AND status IN ('pending', 'under_review') LIMIT 1`,
      normalizedPhone
    )
  ]);

  if (existingOwner.length > 0) {
    throw new Error('رقم الهاتف مسجل بالفعل لحساب كافيه حالي.');
  }
  if (existingApp.length > 0) {
    throw new Error('يوجد طلب انضمام قيد المراجعة بنفس رقم الهاتف بالفعل.');
  }

  let resolvedAreaId = null;
  if (areaId) {
    const areaRows = await prisma.$queryRawUnsafe(
      `SELECT id FROM platform_areas WHERE id = $1 AND is_active = TRUE LIMIT 1`,
      areaId
    );
    if (areaRows.length > 0) resolvedAreaId = areaRows[0].id;
  }

  const passwordHash = await hashPassword(pwd);
  const appId = `app_${randomUUID().slice(0, 14)}`;

  const rows = await prisma.$queryRawUnsafe(`
    INSERT INTO cafe_onboarding_applications (
      id, cafe_name_ar, cafe_name_en, category, area_id, address_details,
      cafe_phone, owner_name, owner_phone, owner_password_hash,
      commercial_reg_no, tax_card_no, status
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending')
    RETURNING id, cafe_name_ar AS "cafeNameAr", status, TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS "createdAt"
  `,
    appId,
    cleanCafeName,
    String(cafeNameEn || cleanCafeName).trim().slice(0, 150),
    String(category || 'مقهى مختص').trim().slice(0, 80),
    resolvedAreaId,
    String(addressDetails || '').trim().slice(0, 255),
    cleanCafePhone,
    cleanOwnerName,
    normalizedPhone,
    passwordHash,
    String(commercialRegNo || '').trim().slice(0, 80) || null,
    String(taxCardNo || '').trim().slice(0, 80) || null
  );

  await invalidatePlatformCache('alerts:v1');
  return rows[0];
}

export async function listApplications({ status = 'ALL', limit = 50, offset = 0 } = {}) {
  const cleanStatus = status && status !== 'ALL' ? String(status).trim() : null;
  const safeLimit = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 50));
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);

  const rows = await prisma.$queryRawUnsafe(`
    SELECT
      app.id,
      app.cafe_name_ar AS "cafeNameAr",
      app.cafe_name_en AS "cafeNameEn",
      app.category,
      app.area_id AS "areaId",
      COALESCE(a.city_name_ar || ' - ' || a.name_ar, 'غير محدد') AS "areaLabel",
      app.address_details AS "addressDetails",
      app.cafe_phone AS "cafePhone",
      app.owner_name AS "ownerName",
      app.owner_phone AS "ownerPhone",
      app.commercial_reg_no AS "commercialRegNo",
      app.tax_card_no AS "taxCardNo",
      app.proposed_monthly_fee_piasters::numeric / 100 AS "proposedMonthlyFee",
      app.proposed_commission_bps AS "proposedCommissionBps",
      app.proposed_fixed_fee_piasters::numeric / 100 AS "proposedFixedFee",
      app.status,
      app.review_notes AS "reviewNotes",
      app.created_cafe_id AS "createdCafeId",
      TO_CHAR(app.reviewed_at, 'YYYY-MM-DD HH24:MI') AS "reviewedAt",
      TO_CHAR(app.created_at, 'YYYY-MM-DD HH24:MI') AS "createdAt"
    FROM cafe_onboarding_applications app
    LEFT JOIN platform_areas a ON a.id = app.area_id
    WHERE ($1::text IS NULL OR app.status = $1)
    ORDER BY
      CASE app.status WHEN 'pending' THEN 0 WHEN 'under_review' THEN 1 ELSE 2 END ASC,
      app.created_at DESC
    LIMIT $2 OFFSET $3
  `, cleanStatus, safeLimit, safeOffset);

  return rows;
}

export async function reviewApplication(
  appId,
  { action, reviewNotes = '', monthlyFee = 1500, commissionBps = 300, fixedFee = 2, durationMonths = 12 } = {},
  adminId = null
) {
  if (!['under_review', 'approved', 'rejected'].includes(action)) {
    throw new Error('إجراء المراجعة غير صالح.');
  }

  const result = await prisma.$transaction(async (tx) => {
    const apps = await tx.$queryRawUnsafe(`
      SELECT * FROM cafe_onboarding_applications WHERE id = $1 FOR UPDATE
    `, appId);
    if (!apps || apps.length === 0) throw new Error('طلب الانضمام غير موجود.');
    const app = apps[0];

    if (app.status === 'approved') {
      throw new Error('تمت الموافقة على هذا الطلب وتفعيل الكافيه بالفعل.');
    }

    if (action === 'under_review' || action === 'rejected') {
      await tx.$executeRawUnsafe(`
        UPDATE cafe_onboarding_applications
        SET status = $2, review_notes = $3, reviewed_by_id = $4, reviewed_at = NOW(), updated_at = NOW()
        WHERE id = $1
      `, appId, action, String(reviewNotes || '').trim() || null, adminId);

      return { id: appId, status: action, createdCafeId: null };
    }

    // action === 'approved': Atomically provision cafe + owner account + contract + category + credit balance
    const cafeId = `cafe_${Date.now()}`;
    const months = Math.max(1, Number(durationMonths) || 12);
    const effectiveTo = new Date();
    effectiveTo.setMonth(effectiveTo.getMonth() + months);
    const effectiveToStr = effectiveTo.toISOString().slice(0, 10);

    const areaRows = app.area_id
      ? await tx.$queryRawUnsafe(`SELECT city_name_ar, name_ar FROM platform_areas WHERE id = $1 LIMIT 1`, app.area_id)
      : [];
    const locationText = app.address_details
      || (areaRows[0] ? `${areaRows[0].name_ar}، ${areaRows[0].city_name_ar}` : 'كفر الشيخ');

    await tx.$executeRawUnsafe(`
      INSERT INTO cafes (id, name, "nameEn", category, location, phone, area_id, rating, "brandColorHex", "brandFont", "updatedAt")
      VALUES ($1, $2, $3, $4, $5, $6, $7, 5.0, '#b96d3c', 'Cairo', NOW())
    `, cafeId, app.cafe_name_ar, app.cafe_name_en || app.cafe_name_ar, app.category || 'مقهى مختص', locationText, app.cafe_phone, app.area_id || null);

    await tx.$executeRawUnsafe(`
      INSERT INTO cafe_owner_accounts (id, phone, display_name, cafe_id, password_hash, role, is_active, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, 'cafe_owner', TRUE, NOW(), NOW())
    `, randomUUID(), app.owner_phone, app.owner_name, cafeId, app.owner_password_hash);

    const contractNote = `عقد تأسيس من طلب انضمام (${months} شهر)`;
    await tx.$executeRawUnsafe(`
      INSERT INTO cafe_billing_contracts (
        id, cafe_id, monthly_fee_piasters, commission_bps, fixed_fee_per_order_piasters,
        billing_cycle_day, effective_from, effective_to, grace_days, notes, created_at
      )
      VALUES ($1, $2, $3, $4, $5, 1, CURRENT_DATE, $6::date, 5, $7, NOW())
    `, `contract_${cafeId}`, cafeId, money(monthlyFee), Number(commissionBps ?? 300), money(fixedFee), effectiveToStr, contractNote);

    await tx.$executeRawUnsafe(`
      INSERT INTO catalog_categories (id, cafe_id, name_ar, name_en, normalized_key, display_order)
      VALUES ($1, $2, 'المشروبات الساخنة', 'Hot Drinks', 'hot_drinks', 0)
    `, `cat_${cafeId}_main`, cafeId);

    await tx.$executeRawUnsafe(`
      INSERT INTO cafe_credit_balances (cafe_id, balance_piasters, updated_at)
      VALUES ($1, 0, NOW())
      ON CONFLICT (cafe_id) DO NOTHING
    `, cafeId);

    await tx.$executeRawUnsafe(`
      UPDATE cafe_onboarding_applications
      SET status = 'approved', review_notes = $2, reviewed_by_id = $3, reviewed_at = NOW(), created_cafe_id = $4, updated_at = NOW()
      WHERE id = $1
    `, appId, String(reviewNotes || '').trim() || 'تمت الموافقة وتفعيل العقد', adminId, cafeId);

    return { id: appId, status: 'approved', createdCafeId: cafeId, cafeNameAr: app.cafe_name_ar };
  });

  await invalidatePlatformCache('alerts:v1', 'areas:all', 'areas:active', 'cafes:*');
  return result;
}
