import { randomUUID } from 'node:crypto';
import { prisma as defaultPrisma } from '../storage/runtime-store.js';
import { getCachedPlatformData } from '../storage/platform-cache.js';

export function createCustomerMarketingService({ prisma = defaultPrisma, now = () => new Date() } = {}) {
  const withAreasCache = prisma === defaultPrisma
    ? getCachedPlatformData
    : (_key, _ttlSeconds, loader) => loader();
  async function listFavoriteCafes(customerId) {
    const rows = await prisma.$queryRawUnsafe('SELECT cafe_id AS "cafeId" FROM customer_favorite_cafes WHERE customer_id=$1 ORDER BY cafe_id LIMIT 200', customerId);
    return rows.map((row) => row.cafeId);
  }

  async function setFavoriteCafe(customerId, cafeId, favorite) {
    if (typeof favorite !== 'boolean') throw new TypeError('favorite must be a boolean.');
    if (typeof cafeId !== 'string' || !cafeId.trim() || cafeId.length > 128) throw new TypeError('cafeId is invalid.');
    if (favorite) {
      const cafes = await prisma.$queryRawUnsafe('SELECT id FROM cafes WHERE id=$1 LIMIT 1', cafeId);
      if (!cafes.length) throw Object.assign(new Error('Cafe not found.'), { statusCode: 404 });
      await prisma.$executeRawUnsafe('INSERT INTO customer_favorite_cafes(customer_id,cafe_id,created_at) VALUES($1,$2,$3) ON CONFLICT(customer_id,cafe_id) DO NOTHING', customerId, cafeId, now());
    } else {
      await prisma.$executeRawUnsafe('DELETE FROM customer_favorite_cafes WHERE customer_id=$1 AND cafe_id=$2', customerId, cafeId);
    }
    return { cafeId, favorite };
  }

  async function getPreferences(customerId) {
    const preferences = await prisma.$queryRawUnsafe(`
      SELECT COALESCE(marketing_consent, false) AS "marketingConsent",
             disclosure_version AS "disclosureVersion",
             consent_source AS "consentSource",
             consented_at AS "consentedAt",
             revoked_at AS "revokedAt",
             updated_at AS "updatedAt"
      FROM customer_marketing_preferences WHERE customer_id = $1
    `, customerId);
    return {
      marketingConsent: Boolean(preferences[0]?.marketingConsent),
      disclosureVersion: preferences[0]?.disclosureVersion || null,
      consentedAt: preferences[0]?.consentedAt || null,
      revokedAt: preferences[0]?.revokedAt || null,
      cafeMutes: [],
    };
  }

  async function updateConsent(customerId, { enabled, disclosureVersion = null, source = 'in_app_settings' } = {}) {
    if (typeof enabled !== 'boolean') throw new TypeError('enabled must be a boolean.');
    if (enabled && (typeof disclosureVersion !== 'string' || !disclosureVersion.trim())) {
      throw new TypeError('disclosureVersion is required when granting marketing consent.');
    }
    if (disclosureVersion != null && (typeof disclosureVersion !== 'string' || disclosureVersion.length > 80)) {
      throw new TypeError('disclosureVersion must be at most 80 characters.');
    }
    if (typeof source !== 'string' || source.length > 40) throw new TypeError('source must be at most 40 characters.');

    const changedAt = now();
    return prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO customer_marketing_state(customer_id, updated_at)
        VALUES($1, $2)
        ON CONFLICT(customer_id) DO NOTHING
      `, customerId, changedAt);
      await tx.$queryRawUnsafe(`
        SELECT customer_id FROM customer_marketing_state
        WHERE customer_id = $1 FOR UPDATE
      `, customerId);
      const rows = await tx.$queryRawUnsafe(`
        INSERT INTO customer_marketing_preferences(
          customer_id, marketing_consent, disclosure_version, consent_source,
          consented_at, revoked_at, updated_at
        ) VALUES($1, $2, $3, $4, CASE WHEN $2 THEN $5 ELSE NULL END,
                 CASE WHEN $2 THEN NULL ELSE $5 END, $5)
        ON CONFLICT(customer_id) DO UPDATE SET
          marketing_consent = EXCLUDED.marketing_consent,
          disclosure_version = COALESCE(EXCLUDED.disclosure_version, customer_marketing_preferences.disclosure_version),
          consent_source = EXCLUDED.consent_source,
          consented_at = CASE WHEN EXCLUDED.marketing_consent THEN EXCLUDED.updated_at ELSE customer_marketing_preferences.consented_at END,
          revoked_at = CASE WHEN EXCLUDED.marketing_consent THEN NULL ELSE EXCLUDED.updated_at END,
          updated_at = EXCLUDED.updated_at
        RETURNING marketing_consent AS "marketingConsent", consented_at AS "consentedAt", revoked_at AS "revokedAt"
      `, customerId, enabled, disclosureVersion?.trim() || null, source, changedAt);
      await tx.$executeRawUnsafe(`
        INSERT INTO customer_marketing_preference_history(
          id, customer_id, marketing_consent, disclosure_version, consent_source, changed_at
        ) VALUES($1, $2, $3, $4, $5, $6)
      `, randomUUID(), customerId, enabled, disclosureVersion?.trim() || null, source, changedAt);
      return rows[0] || { marketingConsent: enabled, consentedAt: enabled ? changedAt : null, revokedAt: enabled ? null : changedAt };
    });
  }

  async function setCafeMute(customerId, cafeId, muted) {
    if (typeof muted !== 'boolean') throw new TypeError('muted must be a boolean.');
    if (typeof cafeId !== 'string' || !cafeId.trim() || cafeId.length > 128) throw new TypeError('cafeId is invalid.');
    const changedAt = now();
    const rows = await prisma.$queryRawUnsafe(`
      INSERT INTO customer_cafe_marketing_preferences(customer_id, cafe_id, muted, updated_at)
      VALUES($1, $2, $3, $4)
      ON CONFLICT(customer_id, cafe_id) DO UPDATE SET muted = EXCLUDED.muted, updated_at = EXCLUDED.updated_at
      RETURNING cafe_id AS "cafeId", muted, updated_at AS "updatedAt"
    `, customerId, cafeId, muted, changedAt);
    return rows[0] || { cafeId, muted, updatedAt: changedAt };
  }

  async function listActiveAreas() {
    return withAreasCache('areas:active', 180, () => prisma.$queryRawUnsafe(`
      SELECT id, name_ar AS "nameAr", name_en AS "nameEn",
             city_name_ar AS "cityNameAr", city_name_en AS "cityNameEn",
             display_order AS "displayOrder"
      FROM platform_areas
      WHERE is_active = TRUE
      ORDER BY display_order ASC, city_name_ar ASC, name_ar ASC
      LIMIT 500
    `));
  }

  async function getPreferredAreas(customerId) {
    const [areas, selectedRows, prefRows] = await Promise.all([
      listActiveAreas(),
      prisma.$queryRawUnsafe(`
        SELECT cpa.area_id AS "areaId"
        FROM customer_preferred_areas cpa
        JOIN platform_areas pa ON pa.id = cpa.area_id
        WHERE cpa.customer_id = $1 AND pa.is_active = TRUE
        ORDER BY pa.display_order ASC, pa.name_ar ASC
        LIMIT 50
      `, customerId),
      prisma.$queryRawUnsafe(`
        SELECT COALESCE(marketing_consent, FALSE) AS "marketingConsent"
        FROM customer_marketing_preferences WHERE customer_id = $1
        LIMIT 1
      `, customerId),
    ]);
    return {
      areas,
      selectedAreaIds: selectedRows.map((r) => r.areaId),
      marketingConsent: Boolean(prefRows[0]?.marketingConsent),
    };
  }

  async function updatePreferredAreas(customerId, areaIds) {
    if (!Array.isArray(areaIds)) throw new TypeError('areaIds must be an array.');
    const uniqueIds = [...new Set(areaIds.map((id) => String(id || '').trim()).filter(Boolean))];
    if (uniqueIds.length > 20) throw new RangeError('You can select at most 20 preferred areas.');

    if (uniqueIds.length > 0) {
      const validRows = await prisma.$queryRawUnsafe(`
        SELECT id FROM platform_areas
        WHERE id = ANY($1::text[]) AND is_active = TRUE
      `, uniqueIds);
      if (validRows.length !== uniqueIds.length) {
        throw Object.assign(new TypeError('One or more selected areas are invalid or inactive.'), { statusCode: 400 });
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('DELETE FROM customer_preferred_areas WHERE customer_id = $1', customerId);
      if (uniqueIds.length > 0) {
        await tx.$executeRawUnsafe(`
          INSERT INTO customer_preferred_areas (customer_id, area_id, created_at)
          SELECT $1, unnest($2::text[]), NOW()
          ON CONFLICT (customer_id, area_id) DO NOTHING
        `, customerId, uniqueIds);
      }
    });
    return getPreferredAreas(customerId);
  }

  async function getPreferredAreaOffers(customerId, { campaignId = null } = {}) {
    const cleanCampaignId = typeof campaignId === 'string' && campaignId.trim() ? campaignId.trim() : null;
    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        pa.id AS "areaId",
        pa.name_ar AS "areaNameAr",
        pa.name_en AS "areaNameEn",
        pa.city_name_ar AS "cityNameAr",
        pa.city_name_en AS "cityNameEn",
        c.id AS "cafeId",
        c.name AS "cafeName",
        c."nameEn" AS "cafeNameEn",
        o.id AS "offerId",
        o.code,
        o.title,
        o."titleEn" AS "titleEn",
        o.description,
        o."descriptionEn" AS "descriptionEn",
        o."discountType",
        o."discountValue",
        o."requiredCups",
        o.scope,
        o."targetProductName",
        o."createdAt",
        CASE WHEN cao.id IS NOT NULL THEN TRUE ELSE FALSE END AS "fromCampaign"
      FROM customer_preferred_areas cpa
      JOIN platform_areas pa ON pa.id = cpa.area_id AND pa.is_active = TRUE
      JOIN cafes c ON c.area_id = pa.id
      JOIN cafe_offers o ON o."cafeId" = c.id
        AND o."isActive" = TRUE
        AND COALESCE(o.status, 'active') = 'active'
        AND COALESCE(o."targetAudience", 'allCustomers') IN ('all', 'allCustomers', 'all_customers', 'unspecified', '')
      LEFT JOIN campaign_area_offers cao ON cao.campaign_id = $2 AND cao.area_id = pa.id AND cao.offer_id = o.id
      WHERE cpa.customer_id = $1
        AND NOT EXISTS (SELECT 1 FROM cafe_suspensions s WHERE s.cafe_id = c.id AND s.lifted_at IS NULL)
      ORDER BY pa.display_order ASC, (cao.id IS NOT NULL) DESC, COALESCE(cao.selection_rank, 999) ASC, o."createdAt" DESC
      LIMIT 100
    `, customerId, cleanCampaignId);

    const grouped = new Map();
    for (const row of rows) {
      if (!grouped.has(row.areaId)) {
        grouped.set(row.areaId, {
          areaId: row.areaId,
          areaNameAr: row.areaNameAr,
          areaNameEn: row.areaNameEn,
          cityNameAr: row.cityNameAr,
          cityNameEn: row.cityNameEn,
          offers: [],
        });
      }
      grouped.get(row.areaId).offers.push({
        offerId: row.offerId,
        cafeId: row.cafeId,
        cafeName: row.cafeName,
        cafeNameEn: row.cafeNameEn,
        code: row.code,
        title: row.title,
        titleEn: row.titleEn,
        description: row.description,
        descriptionEn: row.descriptionEn,
        discountType: row.discountType,
        discountValue: row.discountValue,
        requiredCups: row.requiredCups,
        scope: row.scope,
        targetProductName: row.targetProductName,
        fromCampaign: row.fromCampaign,
      });
    }
    return [...grouped.values()];
  }

  return {
    getPreferences, updateConsent, setCafeMute, listFavoriteCafes, setFavoriteCafe,
    listActiveAreas, getPreferredAreas, updatePreferredAreas, getPreferredAreaOffers,
  };
}
