import { randomUUID } from 'node:crypto';
import { prisma as defaultPrisma } from '../../storage/runtime-store.js';
import { getCachedCafeReport } from '../../storage/reports-cache.js';
import { invalidatePlatformCache } from '../../storage/platform-cache.js';
import { enqueueNearbyExposureJob } from '../../jobs/queue.js';
import { getTodayCairoDate } from '../../services/cafe-offers.service.js';
import { DEFAULT_MARKETING_POLICY, normalizeMarketingPolicy } from './marketing-policy.js';

export function createPlatformMarketingService({ prisma = defaultPrisma, now = () => new Date() } = {}) {
  let telemetryCache = { data: null, expiresAt: 0 };
  async function getPolicy() {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT timezone, push_daily_limit AS "pushDailyLimit", cafe_daily_push_limit AS "cafeDailyPushLimit", min_gap_hours AS "minGapHours",
             cafe_cooldown_hours AS "cafeCooldownHours", cohort_windows_per_day AS "cohortWindowsPerDay",
             in_app_cooldown_hours AS "inAppCooldownHours", nearby_radius_meters AS "nearbyRadiusMeters",
             enabled, version, updated_at AS "updatedAt"
      FROM marketing_policy WHERE id = 'global' LIMIT 1
    `);
    return normalizeMarketingPolicy(rows[0] || DEFAULT_MARKETING_POLICY);
  }

  async function updatePolicy(input) {
    const policy = normalizeMarketingPolicy(input);
    const rows = await prisma.$queryRawUnsafe(`
      UPDATE marketing_policy SET
        push_daily_limit = $1, cafe_daily_push_limit = $2, min_gap_hours = $3, cafe_cooldown_hours = $4,
        cohort_windows_per_day = $5, in_app_cooldown_hours = $6,
        nearby_radius_meters = $7, enabled = $8, version = version + 1,
        updated_at = $9
      WHERE id = 'global'
      RETURNING timezone, push_daily_limit AS "pushDailyLimit", cafe_daily_push_limit AS "cafeDailyPushLimit", min_gap_hours AS "minGapHours",
        cafe_cooldown_hours AS "cafeCooldownHours", cohort_windows_per_day AS "cohortWindowsPerDay",
        in_app_cooldown_hours AS "inAppCooldownHours", nearby_radius_meters AS "nearbyRadiusMeters",
        enabled, version, updated_at AS "updatedAt"
    `, policy.pushDailyLimit, policy.cafeDailyPushLimit, policy.minGapHours, policy.cafeCooldownHours,
      policy.cohortWindowsPerDay, policy.inAppCooldownHours, policy.nearbyRadiusMeters,
      policy.enabled, now());
    if (!rows.length) throw new Error('Marketing policy is not initialized. Apply the marketing migration.');
    await invalidatePlatformCache('marketing:cafe_coords:v1');
    return normalizeMarketingPolicy(rows[0]);
  }

  async function listCafeCoordinates({ configuredOnly = false } = {}) {
    return prisma.$queryRawUnsafe(`
      SELECT c.id AS "cafeId", c.name AS "nameAr", c."nameEn" AS "nameEn",
             c.latitude::double precision AS latitude, c.longitude::double precision AS longitude,
             c.nearby_radius_meters AS "nearbyRadiusMeters",
             COALESCE(c.nearby_radius_meters, mp.nearby_radius_meters, 200)::int AS "effectiveRadiusMeters"
      FROM cafes c
      LEFT JOIN marketing_policy mp ON mp.id = 'global'
      WHERE ($1::boolean = false OR (c.latitude IS NOT NULL AND c.longitude IS NOT NULL))
        AND COALESCE(c.is_listed, TRUE) = TRUE
        AND COALESCE(c.is_test, FALSE) = FALSE
        AND NOT EXISTS (
          SELECT 1 FROM cafe_suspensions cs
          WHERE cs.cafe_id = c.id AND cs.lifted_at IS NULL
        )
      ORDER BY c.name
    `, configuredOnly);
  }

  async function updateCafeLocation(cafeId, { latitude, longitude, nearbyRadiusMeters = null } = {}) {
    if (typeof cafeId !== 'string' || !cafeId.trim() || cafeId.length > 128) throw new TypeError('cafeId is invalid.');
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) throw new RangeError('latitude must be between -90 and 90.');
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) throw new RangeError('longitude must be between -180 and 180.');
    if (nearbyRadiusMeters !== null && (!Number.isInteger(nearbyRadiusMeters) || nearbyRadiusMeters < 50 || nearbyRadiusMeters > 50000)) {
      throw new RangeError('nearbyRadiusMeters must be between 50 and 50000.');
    }
    const rows = await prisma.$queryRawUnsafe(`
      UPDATE cafes SET latitude = $2, longitude = $3, nearby_radius_meters = $4
      WHERE id = $1
      RETURNING id AS "cafeId", latitude::double precision AS latitude,
                longitude::double precision AS longitude, nearby_radius_meters AS "nearbyRadiusMeters"
    `, cafeId, latitude, longitude, nearbyRadiusMeters);
    if (!rows.length) throw Object.assign(new Error('الكافيه غير موجود.'), { statusCode: 404 });
    await invalidatePlatformCache('marketing:cafe_coords:v1');
    return rows[0];
  }

  async function serveNearbyOffer(customerId, cafeId) {
    if (typeof cafeId !== 'string' || !cafeId.trim() || cafeId.length > 128) throw new TypeError('cafe_id غير صالح.');
    const policy = await getPolicy();
    if (!policy.enabled) return null;
    const todayCairo = getTodayCairoDate();
    const [consentRows, muteRows, offerRows] = await Promise.all([
      prisma.$queryRawUnsafe('SELECT marketing_consent FROM customer_marketing_preferences WHERE customer_id = $1', customerId),
      prisma.$queryRawUnsafe('SELECT muted FROM customer_cafe_marketing_preferences WHERE customer_id = $1 AND cafe_id = $2', customerId, cafeId),
      prisma.$queryRawUnsafe(`
        SELECT o.id AS "offerId", o.code, o.title, o."titleEn" AS "titleEn",
               o.description, o."descriptionEn" AS "descriptionEn",
               o."discountType" AS "discountType", o."discountValue" AS "discountValue",
               o."cafeId" AS "cafeId", c.name AS "cafeName", c."nameEn" AS "cafeNameEn",
               COALESCE(c.nearby_radius_meters, $2)::int AS "nearbyRadiusMeters"
        FROM cafe_offers o JOIN cafes c ON c.id = o."cafeId"
        WHERE o."cafeId" = $1
          AND o."isActive" = TRUE
          AND COALESCE(o.status, 'active') = 'active'
          AND COALESCE(o."targetAudience", 'allCustomers') IN ('all', 'allCustomers', 'all_customers', 'unspecified', '')
          AND (o."validFrom" IS NULL OR o."validFrom" = '' OR o."validFrom" <= $3)
          AND (o."validUntil" IS NULL OR o."validUntil" = '' OR o."validUntil" >= $3)
          AND NOT EXISTS (
            SELECT 1 FROM cafe_suspensions cs
            WHERE cs.cafe_id = c.id AND cs.lifted_at IS NULL
          )
        ORDER BY o."createdAt" DESC LIMIT 1
      `, cafeId, policy.nearbyRadiusMeters, todayCairo),
    ]);
    if (!consentRows[0]?.marketing_consent || muteRows[0]?.muted || !offerRows.length) return null;

    const instant = now();
    return prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO customer_marketing_state(customer_id, updated_at) VALUES($1, $2)
        ON CONFLICT(customer_id) DO NOTHING
      `, customerId, instant);
      await tx.$queryRawUnsafe('SELECT customer_id FROM customer_marketing_state WHERE customer_id = $1 FOR UPDATE', customerId);
      const currentConsent = await tx.$queryRawUnsafe(`
        SELECT marketing_consent FROM customer_marketing_preferences
        WHERE customer_id=$1 AND marketing_consent=TRUE
      `, customerId);
      const currentMute = await tx.$queryRawUnsafe(`
        SELECT muted FROM customer_cafe_marketing_preferences
        WHERE customer_id=$1 AND cafe_id=$2 AND muted=TRUE
      `, customerId, cafeId);
      if (!currentConsent.length || currentMute.length) return null;
      const recent = await tx.$queryRawUnsafe(`
        SELECT id FROM marketing_exposures
        WHERE customer_id = $1 AND cafe_id = $2 AND channel = 'in_app'
          AND served_at >= $3::timestamptz - ($4::int * INTERVAL '1 hour')
        ORDER BY served_at DESC LIMIT 1
      `, customerId, cafeId, instant, policy.inAppCooldownHours);
      if (recent.length) return null;
      const exposureId = randomUUID();
      await enqueueNearbyExposureJob(
        {
          id: exposureId,
          customerId,
          cafeId,
          channel: 'in_app',
          servedAt: instant,
          outcome: 'served',
        },
        {
          fallbackRunner: async (payload) => {
            await tx.$executeRawUnsafe(`
              INSERT INTO marketing_exposures(id, customer_id, cafe_id, channel, served_at, outcome)
              VALUES($1, $2, $3, 'in_app', $4, 'served')
              ON CONFLICT (id) DO NOTHING
            `, payload.id, payload.customerId, payload.cafeId, instant);
          },
        },
      );
      return offerRows[0];
    });
  }

  async function listCafeOffers(cafeId) {
    if (typeof cafeId !== 'string' || !cafeId.trim() || cafeId.length > 128) throw new TypeError('cafeId is invalid.');
    try {
      return await prisma.$queryRawUnsafe(`
        SELECT id, code, title, description,
               "discountType" AS "discountType", "discountValue" AS "discountValue",
               "isActive" AS "isActive"
        FROM cafe_offers
        WHERE "cafeId" = $1
        ORDER BY "createdAt" DESC
      `, cafeId);
    } catch {
      return [];
    }
  }

  async function listCafeMediaAssets(cafeId) {
    if (typeof cafeId !== 'string' || !cafeId.trim() || cafeId.length > 128) throw new TypeError('cafeId is invalid.');
    const assets = [];
    try {
      const appRows = await prisma.$queryRawUnsafe('SELECT config FROM cafe_appearance WHERE cafe_id = $1', cafeId);
      if (appRows.length && appRows[0].config) {
        const conf = appRows[0].config;
        if (conf.logoImage) {
          assets.push({ type: 'logo', title: 'شعار الكافيه (Logo)', url: conf.logoImage });
        }
        if (conf.coverImage) {
          assets.push({ type: 'cover', title: 'صورة الغلاف (Cover)', url: conf.coverImage });
        }
        if (Array.isArray(conf.ambienceGallery)) {
          conf.ambienceGallery.forEach((url, i) => {
            if (url) assets.push({ type: 'gallery', title: `صورة من الكافيه ${i + 1}`, url });
          });
        }
      }
    } catch (_) {}

    try {
      const prodRows = await prisma.$queryRawUnsafe(`
        SELECT image, name FROM products WHERE "cafeId" = $1 AND image IS NOT NULL AND image <> '' LIMIT 6
      `, cafeId);
      prodRows.forEach((p) => {
        if (p.image) assets.push({ type: 'product', title: p.name || 'منتج', url: p.image });
      });
    } catch (_) {}

    return assets;
  }

  async function getMarketingTelemetry() {
    const loadTelemetry = async () => {
      try {
        const [statusCounts, exposureCounts, recentAttempts, attemptStatsRows, queueRows, liveRows, policy] = await Promise.all([
          prisma.$queryRawUnsafe(`
            SELECT status, COUNT(*)::int AS count
            FROM marketing_campaigns
            GROUP BY status
          `).catch(() => []),
          prisma.$queryRawUnsafe(`
            SELECT channel, outcome, COUNT(*)::int AS count
            FROM marketing_exposures
            WHERE created_at >= CURRENT_DATE
            GROUP BY channel, outcome
          `).catch(() => []),
          prisma.$queryRawUnsafe(`
            SELECT da.id, da.provider_status AS "providerStatus", da.error_code AS "errorCode",
                   da.provider_message_id AS "providerMessageId", da.attempted_at AS "attemptedAt",
                   c.title AS "campaignTitle", cafe.name AS "cafeName"
            FROM delivery_attempts da
            JOIN campaign_recipients cr ON cr.id = da.recipient_id
            JOIN marketing_campaigns c ON c.id = cr.campaign_id
            JOIN cafes cafe ON cafe.id = c.cafe_id
            ORDER BY da.attempted_at DESC
            LIMIT 25
          `).catch(() => []),
          prisma.$queryRawUnsafe(`
            SELECT
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE provider_status = 'accepted')::int AS accepted,
              COUNT(*) FILTER (WHERE provider_status = 'rejected')::int AS rejected,
              COUNT(*) FILTER (WHERE provider_status = 'failed')::int AS failed
            FROM delivery_attempts
            WHERE attempted_at >= NOW() - INTERVAL '30 days'
          `).catch(() => []),
          prisma.$queryRawUnsafe(`
            SELECT
              COUNT(*) FILTER (WHERE status = 'queued')::int AS queued,
              COUNT(*) FILTER (WHERE status = 'deferred')::int AS deferred,
              COUNT(*) FILTER (WHERE status = 'sending')::int AS sending
            FROM campaign_recipients
            WHERE status IN ('queued', 'deferred', 'sending')
          `).catch(() => []),
          prisma.$queryRawUnsafe(`
            SELECT COUNT(*)::int AS "liveOrders1m"
            FROM orders
            WHERE "createdAt" >= NOW() - INTERVAL '60 seconds'
          `).catch(() => []),
          getPolicy().catch(() => null),
        ]);
        const stats = attemptStatsRows[0] || { total: 0, accepted: 0, rejected: 0, failed: 0 };
        const fcmSuccessRate = stats.total > 0
          ? Number(((stats.accepted / stats.total) * 100).toFixed(1))
          : null;
        const q = queueRows[0] || { queued: 0, deferred: 0, sending: 0 };
        const queueSummary = {
          queued: q.queued || 0,
          deferred: q.deferred || 0,
          sending: q.sending || 0,
          liveOrders1m: liveRows[0]?.liveOrders1m || 0,
          maxPerMinute: Math.max(10, Number(process.env.MARKETING_MAX_PER_MINUTE || 300)),
        };
        return { statusCounts, exposureCounts, recentAttempts, attemptStats: stats, fcmSuccessRate, queueSummary, policy };
      } catch {
        return {
          statusCounts: [],
          exposureCounts: [],
          recentAttempts: [],
          attemptStats: { total: 0, accepted: 0, rejected: 0, failed: 0 },
          fcmSuccessRate: null,
          queueSummary: { queued: 0, deferred: 0, sending: 0, liveOrders1m: 0, maxPerMinute: 300 },
          policy: null,
        };
      }
    };

    if (prisma === defaultPrisma) {
      const cached = await getCachedCafeReport('__platform_marketing__', 'telemetry', {}, loadTelemetry, { ttlSeconds: 15 });
      return cached.data;
    }
    const nowMs = Date.now();
    if (telemetryCache.data && telemetryCache.expiresAt > nowMs) {
      return telemetryCache.data;
    }
    const result = await loadTelemetry();
    telemetryCache = { data: result, expiresAt: Date.now() + 15_000 };
    return result;
  }

  return { getPolicy, updatePolicy, listCafeCoordinates, updateCafeLocation, serveNearbyOffer, listCafeOffers, listCafeMediaAssets, getMarketingTelemetry };
}
