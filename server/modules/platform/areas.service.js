import { randomUUID } from 'node:crypto';
import { prisma } from '../../storage/runtime-store.js';
import { getCachedPlatformData, invalidatePlatformCache } from '../../storage/platform-cache.js';

export function buildAreaNormalizedKey(cityNameAr, nameAr) {
  const city = String(cityNameAr || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const area = String(nameAr || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${city}:${area}`;
}

export async function listAreas({ includeInactive = true } = {}) {
  const cacheKey = includeInactive ? 'areas:all' : 'areas:active';

  // Area analytics are expensive aggregates and do not need minute-level freshness.
  // Keep the lightweight active-area lookup shorter for public/config consumers.
  return getCachedPlatformData(cacheKey, includeInactive ? 600 : 180, async () => {
    if (!includeInactive) {
      return prisma.$queryRawUnsafe(`
        SELECT
          a.id,
          a.name_ar AS "nameAr",
          a.name_en AS "nameEn",
          a.city_name_ar AS "cityNameAr",
          a.city_name_en AS "cityNameEn",
          a.is_active AS "isActive",
          a.display_order AS "displayOrder"
        FROM platform_areas a
        WHERE a.is_active = TRUE
        ORDER BY a.display_order ASC, a.city_name_ar ASC, a.name_ar ASC
        LIMIT 500
      `);
    }

    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        a.id,
        a.name_ar AS "nameAr",
        a.name_en AS "nameEn",
        a.city_name_ar AS "cityNameAr",
        a.city_name_en AS "cityNameEn",
        a.is_active AS "isActive",
        a.display_order AS "displayOrder",
        COALESCE(cafe_stats."cafesCount", 0)::int AS "cafesCount",
        COALESCE(cafe_stats."customersCount", 0)::int AS "customersCount",
        COALESCE(pref_stats."subscribersCount", 0)::int AS "subscribersCount",
        COALESCE(sales_stats."totalSales", 0) AS "totalSales"
      FROM platform_areas a
      LEFT JOIN (
        SELECT area_id, COUNT(DISTINCT customer_id)::int AS "subscribersCount"
        FROM customer_preferred_areas
        GROUP BY area_id
      ) pref_stats ON pref_stats.area_id = a.id
      LEFT JOIN (
        SELECT
          c.area_id,
          COUNT(c.id)::int AS "cafesCount",
          COALESCE(SUM(cc.customers_count), 0)::int AS "customersCount"
        FROM cafes c
        LEFT JOIN cafe_customer_counters cc ON cc.cafe_id = c.id
        WHERE c.area_id IS NOT NULL
        GROUP BY c.area_id
      ) cafe_stats ON cafe_stats.area_id = a.id
      LEFT JOIN (
        SELECT
          c.area_id,
          COALESCE(SUM(s.gross_sales_piasters), 0)::numeric / 100 AS "totalSales"
        FROM cafe_daily_stats s
        JOIN cafes c ON c.id = s.cafe_id
        WHERE c.area_id IS NOT NULL
        GROUP BY c.area_id
      ) sales_stats ON sales_stats.area_id = a.id
      ORDER BY a.display_order ASC, a.city_name_ar ASC, a.name_ar ASC
    `);
    return rows;
  });
}

export async function createArea({ nameAr, nameEn = '', cityNameAr = 'كفر الشيخ', cityNameEn = '' } = {}) {
  const cleanName = String(nameAr || '').trim().slice(0, 100);
  const cleanCity = String(cityNameAr || '').trim().slice(0, 100);
  if (!cleanName || !cleanCity) {
    throw new Error('اسم المدينة واسم المنطقة مطلوبان.');
  }

  const normalizedKey = buildAreaNormalizedKey(cleanCity, cleanName);
  const existing = await prisma.$queryRawUnsafe(
    `SELECT id FROM platform_areas WHERE normalized_key = $1 LIMIT 1`,
    normalizedKey
  );
  if (existing && existing.length > 0) {
    throw new Error('هذه المنطقة مسجلة بالفعل في نفس المدينة.');
  }

  const id = `area_${randomUUID().slice(0, 12)}`;
  const rows = await prisma.$queryRawUnsafe(`
    INSERT INTO platform_areas (id, name_ar, name_en, city_name_ar, city_name_en, normalized_key, is_active, display_order)
    VALUES ($1, $2, $3, $4, $5, $6, TRUE, 10)
    RETURNING id, name_ar AS "nameAr", name_en AS "nameEn", city_name_ar AS "cityNameAr", city_name_en AS "cityNameEn", is_active AS "isActive"
  `, id, cleanName, String(nameEn || '').trim().slice(0, 100), cleanCity, String(cityNameEn || '').trim().slice(0, 100), normalizedKey);

  await invalidatePlatformCache('areas:all', 'areas:active');
  return rows[0];
}

export async function toggleAreaActive(areaId, isActive) {
  const rows = await prisma.$queryRawUnsafe(`
    UPDATE platform_areas
    SET is_active = $2, updated_at = NOW()
    WHERE id = $1
    RETURNING id, name_ar AS "nameAr", city_name_ar AS "cityNameAr", is_active AS "isActive"
  `, areaId, Boolean(isActive));

  if (!rows || rows.length === 0) throw new Error('المنطقة غير موجودة.');
  await invalidatePlatformCache('areas:all', 'areas:active');
  return rows[0];
}

export async function assignCafeArea(cafeId, areaId) {
  if (areaId) {
    const areaRows = await prisma.$queryRawUnsafe(`SELECT id FROM platform_areas WHERE id = $1 LIMIT 1`, areaId);
    if (!areaRows || areaRows.length === 0) throw new Error('المنطقة المختارة غير موجودة.');
  }

  const updated = await prisma.$queryRawUnsafe(`
    UPDATE cafes
    SET area_id = $2, "updatedAt" = NOW()
    WHERE id = $1
    RETURNING id, name AS "nameAr", area_id AS "areaId"
  `, cafeId, areaId || null);

  if (!updated || updated.length === 0) throw new Error('الكافيه غير موجود.');
  await invalidatePlatformCache('areas:all', 'areas:active', 'cafes:*');
  return updated[0];
}
