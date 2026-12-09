import { randomUUID } from 'node:crypto';
import { prisma as defaultPrisma } from '../../storage/runtime-store.js';
import { getCairoDayBounds } from './marketing-policy.js';

/**
 * Deterministically selects fair offers per area using round-robin across cafes
 * so no single cafe dominates an area's notification.
 */
export function selectFairAreaOffers(
  offerRows = [],
  { maxOffersPerArea = 5, maxOffersPerCafePerArea = 2 } = {},
) {
  const byArea = new Map();
  for (const row of offerRows) {
    if (!row.areaId || !row.cafeId || !row.offerId) continue;
    if (!byArea.has(row.areaId)) byArea.set(row.areaId, new Map());
    const byCafe = byArea.get(row.areaId);
    if (!byCafe.has(row.cafeId)) byCafe.set(row.cafeId, []);
    byCafe.get(row.cafeId).push(row);
  }

  const selected = [];
  const sortedAreaIds = [...byArea.keys()].sort();
  for (const areaId of sortedAreaIds) {
    const byCafe = byArea.get(areaId);
    const cafeIds = [...byCafe.keys()].sort();
    for (const cafeId of cafeIds) {
      byCafe.get(cafeId).sort((a, b) => {
        const tDiff = new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
        return tDiff !== 0 ? tDiff : String(a.offerId).localeCompare(String(b.offerId));
      });
    }

    const cafeCursor = new Map(cafeIds.map((id) => [id, 0]));
    let rank = 1;
    let madeProgress = true;
    while (rank <= maxOffersPerArea && madeProgress) {
      madeProgress = false;
      for (const cafeId of cafeIds) {
        if (rank > maxOffersPerArea) break;
        const idx = cafeCursor.get(cafeId);
        const list = byCafe.get(cafeId);
        if (idx < list.length && idx < maxOffersPerCafePerArea) {
          selected.push({ ...list[idx], selectionRank: rank });
          cafeCursor.set(cafeId, idx + 1);
          rank++;
          madeProgress = true;
        }
      }
    }
  }
  return selected;
}

export function createAreaCampaignService({ prisma = defaultPrisma, now = () => new Date() } = {}) {
  async function discoverEligibleAreaOffers({ maxOffersPerArea = 5, maxOffersPerCafePerArea = 2 } = {}) {
    const rawOffers = await prisma.$queryRawUnsafe(`
      SELECT DISTINCT
        pa.id AS "areaId",
        pa.name_ar AS "areaNameAr",
        pa.name_en AS "areaNameEn",
        pa.city_name_ar AS "cityNameAr",
        c.id AS "cafeId",
        c.name AS "cafeName",
        c."nameEn" AS "cafeNameEn",
        o.id AS "offerId",
        o.code,
        o.title,
        o.description,
        o."discountType",
        o."discountValue",
        o."requiredCups",
        o.scope,
        o."createdAt"
      FROM platform_areas pa
      JOIN cafes c ON c.area_id = pa.id
      JOIN cafe_offers o ON o."cafeId" = c.id AND o."isActive" = TRUE
      WHERE pa.is_active = TRUE
        AND EXISTS (SELECT 1 FROM customer_preferred_areas cpa WHERE cpa.area_id = pa.id)
        AND NOT EXISTS (SELECT 1 FROM cafe_suspensions s WHERE s.cafe_id = c.id AND s.lifted_at IS NULL)
      ORDER BY pa.id ASC, c.id ASC, o."createdAt" DESC
    `);

    return selectFairAreaOffers(rawOffers, {
      maxOffersPerArea: Math.min(20, Math.max(1, Number(maxOffersPerArea) || 5)),
      maxOffersPerCafePerArea: Math.min(5, Math.max(1, Number(maxOffersPerCafePerArea) || 2)),
    });
  }

  async function evaluateAreaCandidates(db, selectedOffers) {
    const areaIds = [...new Set(selectedOffers.map((o) => o.areaId))];
    if (!areaIds.length) {
      return { eligibleCustomers: [], skippedReasons: {}, totalCandidates: 0 };
    }

    const currentNow = now();
    const { start: dayStart } = getCairoDayBounds(currentNow);
    const policyRows = await db.$queryRawUnsafe("SELECT push_daily_limit, min_gap_hours, enabled FROM marketing_policy WHERE id='global'");
    const policy = policyRows[0] || { push_daily_limit: 4, min_gap_hours: 4, enabled: true };
    if (!policy.enabled) {
      return { eligibleCustomers: [], skippedReasons: { MARKETING_DISABLED: 1 }, totalCandidates: 0 };
    }
    const lookbackHours = Math.max(Number(policy.min_gap_hours) || 4, 24);

    const rows = await db.$queryRawUnsafe(`
      WITH area_customers AS (
        SELECT cpa.customer_id, ARRAY_AGG(DISTINCT cpa.area_id) AS matched_area_ids
        FROM customer_preferred_areas cpa
        WHERE cpa.area_id = ANY($1::text[])
        GROUP BY cpa.customer_id
      ),
      exp_stats AS (
        SELECT
          e.customer_id,
          COUNT(*) FILTER (WHERE e.sent_at >= $2)::int AS daily_sends,
          MAX(e.sent_at) AS last_send
        FROM marketing_exposures e
        WHERE e.channel = 'push'
          AND e.sent_at >= $3::timestamptz - ($4::int * INTERVAL '1 hour')
        GROUP BY e.customer_id
      ),
      active_devices AS (
        SELECT DISTINCT customer_id FROM customer_push_devices WHERE enabled = TRUE
      )
      SELECT
        ca.id AS "customerId",
        ac.matched_area_ids AS "matchedAreaIds",
        CASE
          WHEN COALESCE(mp.marketing_consent, FALSE) = FALSE THEN 'EXCLUDED_NO_MARKETING_CONSENT'
          WHEN ad.customer_id IS NULL THEN 'EXCLUDED_INVALID_DEVICE'
          WHEN COALESCE(es.daily_sends, 0) >= pol.push_daily_limit THEN 'EXCLUDED_DAILY_LIMIT'
          WHEN es.last_send > $3::timestamptz - (pol.min_gap_hours * INTERVAL '1 hour') THEN 'EXCLUDED_MINIMUM_GAP'
          ELSE 'ELIGIBLE'
        END AS reason
      FROM area_customers ac
      JOIN customer_accounts ca ON ca.id = ac.customer_id AND ca.status = 'active' AND ca.deleted_at IS NULL
      LEFT JOIN customer_marketing_preferences mp ON mp.customer_id = ca.id
      LEFT JOIN active_devices ad ON ad.customer_id = ca.id
      LEFT JOIN exp_stats es ON es.customer_id = ca.id
      CROSS JOIN marketing_policy pol
      WHERE pol.id = 'global'
    `, areaIds, dayStart, currentNow, lookbackHours);

    const eligibleCustomers = [];
    const skippedReasons = {};
    for (const r of rows) {
      if (r.reason === 'ELIGIBLE') {
        eligibleCustomers.push({ customerId: r.customerId, matchedAreaIds: r.matchedAreaIds });
      } else {
        skippedReasons[r.reason] = (skippedReasons[r.reason] || 0) + 1;
      }
    }
    return { eligibleCustomers, skippedReasons, totalCandidates: rows.length };
  }

  async function previewAutoAreaCampaign({ maxOffersPerArea = 5, maxOffersPerCafePerArea = 2 } = {}) {
    const selectedOffers = await discoverEligibleAreaOffers({ maxOffersPerArea, maxOffersPerCafePerArea });
    const { eligibleCustomers, skippedReasons, totalCandidates } = await evaluateAreaCandidates(prisma, selectedOffers);

    const areasMap = new Map();
    const cafesSet = new Set();
    for (const o of selectedOffers) {
      cafesSet.add(o.cafeId);
      if (!areasMap.has(o.areaId)) {
        areasMap.set(o.areaId, {
          areaId: o.areaId,
          areaNameAr: o.areaNameAr,
          cityNameAr: o.cityNameAr,
          cafes: new Set(),
          offers: [],
          eligibleCustomersCount: 0,
        });
      }
      const a = areasMap.get(o.areaId);
      a.cafes.add(o.cafeId);
      a.offers.push({
        offerId: o.offerId,
        title: o.title,
        code: o.code,
        discountType: o.discountType,
        discountValue: o.discountValue,
        cafeId: o.cafeId,
        cafeName: o.cafeName,
        selectionRank: o.selectionRank,
      });
    }

    for (const cust of eligibleCustomers) {
      for (const areaId of cust.matchedAreaIds) {
        if (areasMap.has(areaId)) {
          areasMap.get(areaId).eligibleCustomersCount += 1;
        }
      }
    }

    const areas = [...areasMap.values()].map((a) => ({
      areaId: a.areaId,
      areaNameAr: a.areaNameAr,
      cityNameAr: a.cityNameAr,
      cafesCount: a.cafes.size,
      selectedOffersCount: a.offers.length,
      eligibleCustomersCount: a.eligibleCustomersCount,
      offers: a.offers,
    }));

    return {
      summary: {
        targetedAreasCount: areas.length,
        eligibleCafesCount: cafesSet.size,
        selectedOffersCount: selectedOffers.length,
        eligibleCustomersCount: eligibleCustomers.length,
        excludedCustomersCount: Math.max(0, totalCandidates - eligibleCustomers.length),
        skippedReasons,
      },
      areas,
    };
  }

  async function createAndLaunchAutoAreaCampaign(input = {}, adminId = null) {
    const title = typeof input.title === 'string' && input.title.trim()
      ? input.title.trim().slice(0, 160)
      : 'عروض جديدة في مناطقك المفضلة!';
    const body = typeof input.body === 'string' && input.body.trim()
      ? input.body.trim().slice(0, 1000)
      : 'اكتشف أحدث العروض المتاحة الآن في الكافيهات القريبة من مناطقك المفضلة.';
    const titleEn = typeof input.titleEn === 'string' && input.titleEn.trim()
      ? input.titleEn.trim().slice(0, 160)
      : 'New offers in your preferred areas!';
    const bodyEn = typeof input.bodyEn === 'string' && input.bodyEn.trim()
      ? input.bodyEn.trim().slice(0, 1000)
      : 'Discover new offers available in your preferred areas.';
    const maxOffersPerArea = Math.min(20, Math.max(1, Number(input.maxOffersPerArea) || 5));
    const maxOffersPerCafePerArea = Math.min(5, Math.max(1, Number(input.maxOffersPerCafePerArea) || 2));
    const launchNow = Boolean(input.launchNow);
    const idempotencyKey = typeof input.idempotencyKey === 'string' && input.idempotencyKey.trim()
      ? input.idempotencyKey.trim().slice(0, 100)
      : null;

    if (idempotencyKey) {
      const existing = await prisma.$queryRawUnsafe(`
        SELECT id, status, title FROM marketing_campaigns
        WHERE kind = 'auto_preferred_area' AND audience->>'idempotencyKey' = $1
        LIMIT 1
      `, idempotencyKey);
      if (existing.length) return { ...existing[0], idempotentReuse: true };
    }

    const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : now();
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && expiresAt <= scheduledAt) {
      throw Object.assign(new RangeError('expiresAt must be after scheduledAt.'), { statusCode: 400 });
    }

    const selectedOffers = await discoverEligibleAreaOffers({ maxOffersPerArea, maxOffersPerCafePerArea });
    if (!selectedOffers.length) {
      throw Object.assign(new Error('لا توجد عروض نشطة ومؤهلة في المناطق المختارة حالياً.'), { statusCode: 409 });
    }

    const { eligibleCustomers } = await evaluateAreaCandidates(prisma, selectedOffers);
    if (!eligibleCustomers.length) {
      throw Object.assign(new Error('لا يوجد عملاء مؤهلون حالياً وفقاً لحدود التسويق والموافقات.'), { statusCode: 409 });
    }

    const offersByArea = new Map();
    for (const o of selectedOffers) {
      if (!offersByArea.has(o.areaId)) offersByArea.set(o.areaId, []);
      offersByArea.get(o.areaId).push(o);
    }

    const campaignId = randomUUID();
    const instant = now();
    const { localDate } = getCairoDayBounds(scheduledAt);
    const cohortWindowId = `${localDate}:auto`;
    const campaignStatus = launchNow ? 'scheduled' : 'draft';
    const recipientStatus = launchNow ? 'queued' : 'proposed';
    const audienceMeta = {
      type: 'preferred_areas',
      maxOffersPerArea,
      maxOffersPerCafePerArea,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    };

    return prisma.$transaction(async (tx) => {
      if (idempotencyKey) {
        await tx.$queryRawUnsafe(
          'SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext($1)::bigint)) AS idem_lock',
          `auto_area:${idempotencyKey}`,
        );
        const existingInTx = await tx.$queryRawUnsafe(`
          SELECT id, status, title FROM marketing_campaigns
          WHERE kind = 'auto_preferred_area' AND audience->>'idempotencyKey' = $1
          LIMIT 1
        `, idempotencyKey);
        if (existingInTx.length) return { ...existingInTx[0], idempotentReuse: true };
      }

      await tx.$executeRawUnsafe(`
        INSERT INTO marketing_campaigns(
          id, cafe_id, offer_id, kind, status, version, title, body, title_en, body_en,
          audience, scheduled_at, window_start, expires_at, priority, approved_by, approved_at, created_at, updated_at
        ) VALUES ($1, NULL, NULL, 'auto_preferred_area', $2, 1, $3, $4, $5, $6, $7::jsonb, $8, $8, $9, 100, $10, $11, $12, $12)
      `, campaignId, campaignStatus, title, body, titleEn, bodyEn, JSON.stringify(audienceMeta),
      scheduledAt, expiresAt, launchNow ? adminId : null, launchNow ? instant : null, instant);

      const areaOfferRows = selectedOffers.map((o) => ({
        id: randomUUID(),
        campaign_id: campaignId,
        area_id: o.areaId,
        cafe_id: o.cafeId,
        offer_id: o.offerId,
        offer_snapshot: {
          title: o.title,
          code: o.code,
          discountType: o.discountType,
          discountValue: o.discountValue,
          description: o.description || null,
          cafeName: o.cafeName,
          areaName: o.areaNameAr,
        },
        selection_rank: o.selectionRank,
      }));

      await tx.$executeRawUnsafe(`
        INSERT INTO campaign_area_offers(id, campaign_id, area_id, cafe_id, offer_id, offer_snapshot, selection_rank)
        SELECT id, campaign_id, area_id, cafe_id, offer_id, offer_snapshot, selection_rank
        FROM jsonb_to_recordset($1::jsonb) AS x(
          id text, campaign_id text, area_id text, cafe_id text, offer_id text, offer_snapshot jsonb, selection_rank integer
        )
        ON CONFLICT (campaign_id, area_id, offer_id) DO NOTHING
      `, JSON.stringify(areaOfferRows));

      const recipientRows = [];
      const recipientOfferRows = [];
      for (const cust of eligibleCustomers) {
        const recipientId = randomUUID();
        recipientRows.push({
          id: recipientId,
          campaign_id: campaignId,
          customer_id: cust.customerId,
          cohort_window_id: cohortWindowId,
          plan_version: 1,
          planned_send_at: scheduledAt.toISOString(),
          status: recipientStatus,
        });
        for (const areaId of cust.matchedAreaIds) {
          const areaOffers = offersByArea.get(areaId) || [];
          for (const o of areaOffers) {
            recipientOfferRows.push({
              id: randomUUID(),
              recipient_id: recipientId,
              campaign_id: campaignId,
              area_id: areaId,
              cafe_id: o.cafeId,
              offer_id: o.offerId,
            });
          }
        }
      }

      const CHUNK = 2000;
      for (let i = 0; i < recipientRows.length; i += CHUNK) {
        await tx.$executeRawUnsafe(`
          INSERT INTO campaign_recipients(id, campaign_id, customer_id, cohort_window_id, plan_version, planned_send_at, status)
          SELECT id, campaign_id, customer_id, cohort_window_id, plan_version, planned_send_at, status
          FROM jsonb_to_recordset($1::jsonb) AS x(
            id text, campaign_id text, customer_id text, cohort_window_id text,
            plan_version integer, planned_send_at timestamptz, status text
          )
          ON CONFLICT DO NOTHING
        `, JSON.stringify(recipientRows.slice(i, i + CHUNK)));
      }

      for (let i = 0; i < recipientOfferRows.length; i += CHUNK) {
        await tx.$executeRawUnsafe(`
          INSERT INTO campaign_recipient_offers(id, recipient_id, campaign_id, area_id, cafe_id, offer_id)
          SELECT id, recipient_id, campaign_id, area_id, cafe_id, offer_id
          FROM jsonb_to_recordset($1::jsonb) AS x(
            id text, recipient_id text, campaign_id text, area_id text, cafe_id text, offer_id text
          )
          ON CONFLICT DO NOTHING
        `, JSON.stringify(recipientOfferRows.slice(i, i + CHUNK)));
      }

      await tx.$executeRawUnsafe(`
        INSERT INTO campaign_state_history(id, campaign_id, actor_id, action, campaign_version, created_at)
        VALUES($1, $2, $3, $4, 1, $5)
      `, randomUUID(), campaignId, adminId, launchNow ? 'created_and_launched' : 'created', instant);

      return {
        id: campaignId,
        kind: 'auto_preferred_area',
        status: campaignStatus,
        title,
        selectedOffersCount: selectedOffers.length,
        recipientCount: recipientRows.length,
      };
    });
  }

  async function approveAutoAreaCampaign(campaignId, adminId) {
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe(`
        UPDATE marketing_campaigns
        SET status = 'scheduled', approved_by = $2, approved_at = $3, updated_at = $3
        WHERE id = $1 AND kind = 'auto_preferred_area' AND status = 'draft'
        RETURNING id, status, version
      `, campaignId, adminId, now());
      if (!rows.length) {
        throw Object.assign(new Error('الحملة غير موجودة أو تم اعتمادها بالفعل.'), { statusCode: 409 });
      }
      await tx.$executeRawUnsafe(`
        UPDATE campaign_recipients SET status = 'queued'
        WHERE campaign_id = $1 AND status = 'proposed'
      `, campaignId);
      await tx.$executeRawUnsafe(`
        INSERT INTO campaign_state_history(id, campaign_id, actor_id, action, campaign_version, created_at)
        VALUES($1, $2, $3, 'approved_and_scheduled', $4, $5)
      `, randomUUID(), campaignId, adminId, rows[0].version, now());
      return rows[0];
    });
  }

  async function getCampaignDetailedAnalytics(
    campaignId,
    { page = 1, pageSize = 20, areaId = 'ALL', cafeId = 'ALL', offerId = 'ALL', status = 'ALL', dateFrom = '', dateTo = '' } = {},
  ) {
    const campRows = await prisma.$queryRawUnsafe(`
      SELECT id, kind, status, title, body, scheduled_at AS "scheduledAt",
             approved_at AS "approvedAt", created_at AS "createdAt", updated_at AS "updatedAt"
      FROM marketing_campaigns WHERE id = $1
    `, campaignId);
    if (!campRows.length) throw Object.assign(new Error('Campaign not found.'), { statusCode: 404 });
    const campaign = campRows[0];

    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safePageSize = Math.min(100, Math.max(5, Number.parseInt(pageSize, 10) || 20));
    const offset = (safePage - 1) * safePageSize;

    const filterParams = [campaignId];
    const filterClauses = [];
    if (status && status !== 'ALL') {
      filterParams.push(status);
      filterClauses.push(`r.status = $${filterParams.length}`);
    }
    if (areaId && areaId !== 'ALL') {
      filterParams.push(areaId);
      filterClauses.push(`EXISTS(SELECT 1 FROM campaign_recipient_offers cro WHERE cro.recipient_id=r.id AND cro.area_id=$${filterParams.length})`);
    }
    if (cafeId && cafeId !== 'ALL') {
      filterParams.push(cafeId);
      filterClauses.push(`EXISTS(SELECT 1 FROM campaign_recipient_offers cro WHERE cro.recipient_id=r.id AND cro.cafe_id=$${filterParams.length})`);
    }
    if (offerId && offerId !== 'ALL') {
      filterParams.push(offerId);
      filterClauses.push(`EXISTS(SELECT 1 FROM campaign_recipient_offers cro WHERE cro.recipient_id=r.id AND cro.offer_id=$${filterParams.length})`);
    }
    if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      filterParams.push(dateFrom);
      filterClauses.push(`COALESCE(r.last_attempt_at, r.created_at)::date >= $${filterParams.length}::date`);
    }
    if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      filterParams.push(dateTo);
      filterClauses.push(`COALESCE(r.last_attempt_at, r.created_at)::date <= $${filterParams.length}::date`);
    }
    const recipWhereSql = filterClauses.length ? `AND ${filterClauses.join(' AND ')}` : '';

    const [
      overviewRows,
      skippedReasonsRows,
      areaStats,
      cafeStats,
      offerStats,
      timeline,
      recipientItems,
      recipientTotalRows,
    ] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.status <> 'superseded')::int AS "uniqueCustomers",
          COUNT(*) FILTER (WHERE r.status IN ('proposed','queued'))::int AS "queuedCount",
          COUNT(*) FILTER (WHERE r.status IN ('proposed','queued','deferred','reserved','sending'))::int AS "pendingCount",
          COUNT(*) FILTER (WHERE r.status IN ('accepted','delivered','opened'))::int AS "fcmAcceptedCount",
          COUNT(*) FILTER (WHERE r.delivered_at IS NOT NULL)::int AS "confirmedDeliveredCount",
          COUNT(*) FILTER (WHERE r.opened_at IS NOT NULL)::int AS "openedCount",
          COUNT(*) FILTER (WHERE r.status IN ('rejected','unknown') OR r.last_error_code IS NOT NULL)::int AS "failedOrNotDeliveredCount",
          COUNT(*) FILTER (WHERE r.status = 'skipped')::int AS "skippedCount",
          COALESCE((
            SELECT COUNT(*)::int FROM delivery_attempts da
            JOIN campaign_recipients cr ON cr.id = da.recipient_id
            WHERE cr.campaign_id = $1 AND da.provider_status IN ('failed','rejected')
          ), 0) AS "failedAttemptsCount"
        FROM campaign_recipients r
        WHERE r.campaign_id = $1
      `, campaignId),
      prisma.$queryRawUnsafe(`
        SELECT COALESCE(reason_code, 'UNKNOWN') AS "reasonCode", COUNT(*)::int AS count
        FROM campaign_recipients
        WHERE campaign_id = $1 AND status = 'skipped'
        GROUP BY reason_code
      `, campaignId),
      prisma.$queryRawUnsafe(`
        SELECT
          pa.id AS "areaId",
          pa.name_ar AS "areaName",
          pa.city_name_ar AS "cityName",
          COUNT(DISTINCT cro.cafe_id)::int AS "cafesCount",
          COUNT(DISTINCT cro.offer_id)::int AS "offersCount",
          COUNT(DISTINCT r.customer_id)::int AS "targetedCustomers",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.status IN ('accepted','delivered','opened'))::int AS "fcmAccepted",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.delivered_at IS NOT NULL)::int AS "confirmedDelivered",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.opened_at IS NOT NULL)::int AS "opened",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.status IN ('rejected','unknown') OR r.last_error_code IS NOT NULL)::int AS "failed",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.status IN ('proposed','queued','deferred','reserved','sending'))::int AS "pending"
        FROM campaign_recipient_offers cro
        JOIN platform_areas pa ON pa.id = cro.area_id
        JOIN campaign_recipients r ON r.id = cro.recipient_id
        WHERE cro.campaign_id = $1 AND r.status <> 'superseded'
        GROUP BY pa.id, pa.name_ar, pa.city_name_ar
        ORDER BY "targetedCustomers" DESC
      `, campaignId),
      prisma.$queryRawUnsafe(`
        SELECT
          pa.id AS "areaId",
          pa.name_ar AS "areaName",
          c.id AS "cafeId",
          c.name AS "cafeName",
          COUNT(DISTINCT cro.offer_id)::int AS "selectedOffers",
          COUNT(DISTINCT r.customer_id)::int AS "targetedCustomers",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.status IN ('accepted','delivered','opened'))::int AS "fcmAccepted",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.delivered_at IS NOT NULL)::int AS "confirmedDelivered",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.opened_at IS NOT NULL)::int AS "opened",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.status IN ('rejected','unknown') OR r.last_error_code IS NOT NULL)::int AS "failed"
        FROM campaign_recipient_offers cro
        JOIN platform_areas pa ON pa.id = cro.area_id
        JOIN cafes c ON c.id = cro.cafe_id
        JOIN campaign_recipients r ON r.id = cro.recipient_id
        WHERE cro.campaign_id = $1 AND r.status <> 'superseded'
        GROUP BY pa.id, pa.name_ar, c.id, c.name
        ORDER BY pa.name_ar ASC, "targetedCustomers" DESC
      `, campaignId),
      prisma.$queryRawUnsafe(`
        SELECT
          cao.offer_id AS "offerId",
          COALESCE(o.title, cao.offer_snapshot->>'title') AS "offerTitle",
          COALESCE(o.code, cao.offer_snapshot->>'code') AS "offerCode",
          COALESCE(o."discountType", cao.offer_snapshot->>'discountType') AS "discountType",
          COALESCE(o."discountValue", (cao.offer_snapshot->>'discountValue')::float) AS "discountValue",
          c.id AS "cafeId",
          c.name AS "cafeName",
          pa.id AS "areaId",
          pa.name_ar AS "areaName",
          COUNT(DISTINCT r.customer_id)::int AS "exposedCustomers",
          COUNT(DISTINCT r.id)::int AS "notificationsCount",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE r.opened_at IS NOT NULL)::int AS "openedCount",
          COUNT(DISTINCT r.customer_id) FILTER (WHERE cro.viewed_at IS NOT NULL)::int AS "offerDetailViews",
          COUNT(DISTINCT ord.id)::int AS "attributedOrdersCount",
          COALESCE(SUM(ord.total), 0)::float AS "attributedRevenueEgp"
        FROM campaign_area_offers cao
        JOIN cafes c ON c.id = cao.cafe_id
        JOIN platform_areas pa ON pa.id = cao.area_id
        LEFT JOIN cafe_offers o ON o.id = cao.offer_id
        LEFT JOIN campaign_recipient_offers cro ON cro.campaign_id = cao.campaign_id AND cro.area_id = cao.area_id AND cro.offer_id = cao.offer_id
        LEFT JOIN campaign_recipients r ON r.id = cro.recipient_id AND r.status <> 'superseded'
        LEFT JOIN customer_accounts ca ON ca.id = r.customer_id
        LEFT JOIN orders ord ON ord."customerPhone" = ca.phone_number
          AND ord."cafeId" = cao.cafe_id
          AND ord.status NOT IN ('cancelled', 'rejected')
          AND r.status IN ('accepted','delivered','opened')
          AND ord."createdAt" >= COALESCE(r.last_attempt_at, r.reserved_at, r.created_at)
          AND ord."createdAt" <= (COALESCE(r.last_attempt_at, r.reserved_at, r.created_at) + INTERVAL '4 hours')
        WHERE cao.campaign_id = $1
        GROUP BY cao.offer_id, o.title, cao.offer_snapshot, o.code, o."discountType", o."discountValue", c.id, c.name, pa.id, pa.name_ar
        ORDER BY "exposedCustomers" DESC
      `, campaignId),
      prisma.$queryRawUnsafe(`
        SELECT id, actor_id AS "actorId", action, reason, campaign_version AS "campaignVersion", created_at AS "createdAt"
        FROM campaign_state_history
        WHERE campaign_id = $1
        ORDER BY created_at DESC
        LIMIT 50
      `, campaignId),
      prisma.$queryRawUnsafe(`
        SELECT
          r.id,
          r.customer_id AS "customerId",
          ca.full_name AS "customerName",
          ca.phone_number AS "customerPhone",
          r.status,
          r.reason_code AS "reasonCode",
          r.attempt_count AS "attemptCount",
          r.last_attempt_at AS "lastAttemptAt",
          r.last_error_code AS "lastErrorCode",
          r.delivered_at AS "deliveredAt",
          r.opened_at AS "openedAt",
          r.created_at AS "createdAt",
          COALESCE((
            SELECT jsonb_agg(DISTINCT jsonb_build_object('areaName', pa.name_ar, 'cafeName', c.name, 'offerTitle', cao.offer_snapshot->>'title'))
            FROM campaign_recipient_offers cro
            JOIN platform_areas pa ON pa.id = cro.area_id
            JOIN cafes c ON c.id = cro.cafe_id
            LEFT JOIN campaign_area_offers cao ON cao.campaign_id = cro.campaign_id AND cao.area_id = cro.area_id AND cao.offer_id = cro.offer_id
            WHERE cro.recipient_id = r.id
          ), '[]'::jsonb) AS "matchedItems"
        FROM campaign_recipients r
        JOIN customer_accounts ca ON ca.id = r.customer_id
        WHERE r.campaign_id = $1 AND r.status <> 'superseded' ${recipWhereSql}
        ORDER BY COALESCE(r.last_attempt_at, r.created_at) DESC
        LIMIT $${filterParams.length + 1} OFFSET $${filterParams.length + 2}
      `, ...filterParams, safePageSize, offset),
      prisma.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS total
        FROM campaign_recipients r
        WHERE r.campaign_id = $1 AND r.status <> 'superseded' ${recipWhereSql}
      `, ...filterParams),
    ]);

    return {
      campaign,
      attributionModel: {
        cafeAttribution: 'multi_offer_attribution (customers matched to offers from multiple cafes are counted once in campaign-wide unique totals and once per cafe they were exposed to)',
        orderAttributionWindow: '4 hours post-send per matched cafe',
        deliveryRule: 'fcmAccepted = Firebase accepted message; confirmedDelivered = device receipt event; opened = app open event',
      },
      overview: {
        ...(overviewRows[0] || {}),
        skippedReasons: Object.fromEntries(skippedReasonsRows.map((r) => [r.reasonCode, r.count])),
      },
      areas: areaStats,
      cafes: cafeStats,
      offers: offerStats,
      timeline,
      recipients: {
        items: recipientItems,
        total: recipientTotalRows[0]?.total || 0,
        page: safePage,
        pageSize: safePageSize,
      },
    };
  }

  function normalizeSchedule(raw = {}) {
    return {
      enabled: Boolean(raw.enabled),
      dayOfWeek: raw.dayOfWeek === 'daily' ? 'daily' : Math.min(6, Math.max(0, Number.isFinite(Number(raw.dayOfWeek)) ? Number(raw.dayOfWeek) : 4)),
      hour: Math.min(23, Math.max(0, Number.isFinite(Number(raw.hour)) ? Number(raw.hour) : 16)),
      maxOffersPerArea: Math.min(20, Math.max(1, Number(raw.maxOffersPerArea) || 6)),
      maxOffersPerCafePerArea: Math.min(5, Math.max(1, Number(raw.maxOffersPerCafePerArea) || 2)),
      title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 160) : 'عروض جديدة في مناطقك المفضلة ☕',
      body: typeof raw.body === 'string' && raw.body.trim() ? raw.body.trim().slice(0, 1000) : 'اكتشف أحدث عروض الكافيهات المتاحة الآن في مناطقك المختارة.',
      titleEn: typeof raw.titleEn === 'string' && raw.titleEn.trim() ? raw.titleEn.trim().slice(0, 160) : 'New offers in your preferred area',
      bodyEn: typeof raw.bodyEn === 'string' && raw.bodyEn.trim() ? raw.bodyEn.trim().slice(0, 1000) : 'Check out the latest cafe offers available in your selected areas.',
      lastRunCairoDate: typeof raw.lastRunCairoDate === 'string' ? raw.lastRunCairoDate : null,
    };
  }

  async function getRecurringSchedule() {
    const rows = await prisma.$queryRawUnsafe("SELECT enabled AS \"marketingEnabled\", COALESCE(auto_area_schedule, '{}'::jsonb) AS schedule FROM marketing_policy WHERE id='global'");
    const row = rows[0] || { marketingEnabled: true, schedule: {} };
    return {
      marketingEnabled: Boolean(row.marketingEnabled),
      ...normalizeSchedule(row.schedule || {}),
    };
  }

  async function updateRecurringSchedule(input = {}) {
    const current = await getRecurringSchedule();
    const next = normalizeSchedule({
      ...current,
      ...input,
      lastRunCairoDate: current.lastRunCairoDate,
    });
    await prisma.$executeRawUnsafe(`
      UPDATE marketing_policy
      SET auto_area_schedule = $1::jsonb, updated_at = NOW()
      WHERE id = 'global'
    `, JSON.stringify(next));
    return { marketingEnabled: current.marketingEnabled, ...next };
  }

  async function runDueRecurringAutoAreaCampaign() {
    const schedule = await getRecurringSchedule();
    if (!schedule.marketingEnabled || !schedule.enabled) return { skipped: 'disabled' };

    const instant = now();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Cairo',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(instant);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const localDate = `${map.year}-${map.month}-${map.day}`;
    const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const cairoDay = dayMap[map.weekday] ?? -1;
    const cairoHour = Number(map.hour) % 24;

    if (schedule.lastRunCairoDate === localDate) return { skipped: 'already_ran_today' };
    if (schedule.dayOfWeek !== 'daily' && Number(schedule.dayOfWeek) !== cairoDay) return { skipped: 'day_mismatch' };
    if (cairoHour < Number(schedule.hour)) return { skipped: 'hour_not_reached' };

    try {
      const created = await createAndLaunchAutoAreaCampaign({
        title: schedule.title,
        body: schedule.body,
        titleEn: schedule.titleEn,
        bodyEn: schedule.bodyEn,
        maxOffersPerArea: schedule.maxOffersPerArea,
        maxOffersPerCafePerArea: schedule.maxOffersPerCafePerArea,
        launchNow: true,
        idempotencyKey: `recurring:${localDate}`,
      }, 'system:recurring');

      await prisma.$executeRawUnsafe(`
        UPDATE marketing_policy
        SET auto_area_schedule = jsonb_set(COALESCE(auto_area_schedule, '{}'::jsonb), '{lastRunCairoDate}', to_jsonb($1::text)),
            updated_at = NOW()
        WHERE id = 'global'
      `, localDate);

      return { launched: true, campaignId: created.id, recipientCount: created.recipientCount };
    } catch (err) {
      if (err.statusCode === 409) {
        await prisma.$executeRawUnsafe(`
          UPDATE marketing_policy
          SET auto_area_schedule = jsonb_set(COALESCE(auto_area_schedule, '{}'::jsonb), '{lastRunCairoDate}', to_jsonb($1::text)),
              updated_at = NOW()
          WHERE id = 'global'
        `, localDate);
        return { skipped: 'no_eligible_offers_or_customers' };
      }
      throw err;
    }
  }

  return {
    discoverEligibleAreaOffers,
    previewAutoAreaCampaign,
    createAndLaunchAutoAreaCampaign,
    approveAutoAreaCampaign,
    getCampaignDetailedAnalytics,
    getRecurringSchedule,
    updateRecurringSchedule,
    runDueRecurringAutoAreaCampaign,
  };
}
