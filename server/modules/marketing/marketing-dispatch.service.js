import { randomUUID } from 'node:crypto';
import { prisma as defaultPrisma } from '../../storage/runtime-store.js';
import { invalidateCafeReportsCache } from '../../storage/reports-cache.js';
import {
  consumeSlidingWindowDeviceBudget,
  refundSlidingWindowDeviceBudget,
} from '../../storage/catalog-cache.js';
import { getCairoDayBounds } from './marketing-policy.js';

const INVALID_TOKEN_CODES = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered',
]);

function isInvalidFcmRegistrationToken(error) {
  const code = error?.errorInfo?.code || error?.code || '';
  if (INVALID_TOKEN_CODES.has(code)) return true;
  return code === 'messaging/invalid-argument' &&
    /registration token is not a valid fcm registration token/i.test(error?.message || '');
}

export function createMarketingDispatchService({
  prisma = defaultPrisma,
  firebaseAdmin,
  now = () => new Date(),
  consumeDeviceBudget = consumeSlidingWindowDeviceBudget,
  refundDeviceBudget = refundSlidingWindowDeviceBudget,
  maxDevicesPerMinute = Math.max(10, Number(process.env.MARKETING_MAX_PER_MINUTE || 300)),
} = {}) {
  /**
   * Acquires sliding-60s device-token send quota AND marks granted recipients as `sending`.
   * - Redis path: atomic ZSET sliding window, refunds unused partial slots, then marks `sending`.
   * - PostgreSQL fallback (when Redis is unavailable): checks `delivery_attempts` + per-device `inflight`
   *   AND updates `status='sending'` / `deferred` inside the SAME `pg_advisory_xact_lock` transaction
   *   so concurrent workers cannot over-allocate quota.
   */
  async function acquireQuotaAndMarkSending(targets = []) {
    if (!targets.length) return { activeTargets: [], deferredIds: [], zkey: null, usedMembers: [] };
    const totalRequestedTokens = targets.reduce((sum, t) => sum + t.devices.length, 0);
    const allTargetIds = targets.map((t) => t.reservation.id);
    const retryAt = new Date(now().getTime() + 15_000);

    let redisGrant = null;
    if (prisma === defaultPrisma || consumeDeviceBudget !== consumeSlidingWindowDeviceBudget) {
      redisGrant = await consumeDeviceBudget('marketing:fcm:60s', totalRequestedTokens, maxDevicesPerMinute, 60_000);
    }

    if (redisGrant !== null) {
      const activeTargets = [];
      const deferredIds = [];
      let usedTokens = 0;
      for (const target of targets) {
        if (usedTokens + target.devices.length <= redisGrant.granted) {
          activeTargets.push(target);
          usedTokens += target.devices.length;
        } else {
          deferredIds.push(target.reservation.id);
        }
      }
      if (redisGrant.zkey && redisGrant.members?.length > usedTokens) {
        await refundDeviceBudget(redisGrant.zkey, redisGrant.members.slice(usedTokens));
      }
      if (deferredIds.length) {
        await prisma.$executeRawUnsafe(
          `UPDATE campaign_recipients
           SET status='deferred', reserved_at=NULL, planned_send_at=$2, reason_code='RATE_LIMIT_DEFERRED'
           WHERE id = ANY($1::text[]) AND status='reserved'`,
          deferredIds,
          retryAt,
        );
      }
      if (activeTargets.length) {
        await prisma.$executeRawUnsafe(
          `UPDATE campaign_recipients SET status='sending' WHERE id = ANY($1::text[]) AND status='reserved'`,
          activeTargets.map((t) => t.reservation.id),
        );
      }
      return {
        activeTargets,
        deferredIds,
        zkey: redisGrant.zkey || null,
        usedMembers: (redisGrant.members || []).slice(0, usedTokens),
      };
    }

    // Atomic PostgreSQL fallback when Redis is unavailable: compute quota AND mark `sending` inside one lock
    return prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext($1)::bigint)) AS rate_lock',
        'marketing_fcm_60s_fallback',
      );
      // Count completed attempts and all active sends in one MVCC snapshot. A sending
      // reservation occupies quota until its outcome is durably written, even if the
      // provider call itself takes longer than 60 seconds.
      const usageRows = await tx.$queryRawUnsafe(`
        WITH sent AS (
          SELECT COUNT(*)::int AS sent_60s
          FROM delivery_attempts
          WHERE attempted_at >= NOW() - INTERVAL '60 seconds'
        ), inflight AS (
          SELECT COUNT(pd.device_id)::int AS inflight
          FROM campaign_recipients r
          JOIN customer_push_devices pd ON pd.customer_id = r.customer_id AND pd.enabled = TRUE
          WHERE r.status = 'sending'
            AND NOT (r.id = ANY($1::text[]))
        )
        SELECT sent.sent_60s, inflight.inflight
        FROM sent CROSS JOIN inflight
      `, allTargetIds);
      const sent60s = Number(usageRows[0]?.sent_60s || 0);
      const inflight = Number(usageRows[0]?.inflight || 0);
      const avail = Math.max(0, maxDevicesPerMinute - sent60s - inflight);

      const activeTargets = [];
      const deferredIds = [];
      let usedTokens = 0;
      for (const target of targets) {
        if (usedTokens + target.devices.length <= avail) {
          activeTargets.push(target);
          usedTokens += target.devices.length;
        } else {
          deferredIds.push(target.reservation.id);
        }
      }
      if (deferredIds.length) {
        await tx.$executeRawUnsafe(
          `UPDATE campaign_recipients
           SET status='deferred', reserved_at=NULL, planned_send_at=$2, reason_code='RATE_LIMIT_DEFERRED'
           WHERE id = ANY($1::text[]) AND status='reserved'`,
          deferredIds,
          retryAt,
        );
      }
      if (activeTargets.length) {
        await tx.$executeRawUnsafe(
          `UPDATE campaign_recipients SET status='sending', reserved_at=$2 WHERE id = ANY($1::text[]) AND status='reserved'`,
          activeTargets.map((t) => t.reservation.id),
          now(),
        );
      }
      return { activeTargets, deferredIds, zkey: null, usedMembers: [] };
    });
  }
  async function reserveRecipient(recipientId) {
    return prisma.$transaction(async (tx) => {
      const found = await tx.$queryRawUnsafe(`
        SELECT r.id,r.customer_id AS "customerId",r.campaign_id AS "campaignId",r.status,
          c.kind,c.cafe_id AS "cafeId",c.offer_id AS "offerId",COALESCE(cafe.name, cafe."nameEn", c.cafe_id) AS "cafeName",
          c.title,c.body,c.title_en AS "titleEn",c.body_en AS "bodyEn",c.image_url AS "imageUrl",
          COALESCE(c.image_display_mode, 'both') AS "imageDisplayMode",
          c.status AS "campaignStatus",c.window_start AS "windowStart",c.expires_at AS "expiresAt",c.version AS "campaignVersion",
          r.plan_version AS "planVersion",p.push_daily_limit AS "dailyLimit",p.min_gap_hours AS "minGapHours",
          p.cafe_cooldown_hours AS "cafeCooldownHours",p.cafe_daily_push_limit AS "cafeDailyPushLimit",p.enabled
        FROM campaign_recipients r JOIN marketing_campaigns c ON c.id=r.campaign_id
        LEFT JOIN cafes cafe ON cafe.id=c.cafe_id
        CROSS JOIN marketing_policy p WHERE r.id=$1 AND p.id='global' FOR UPDATE OF r,c
      `, recipientId);
      const item = found[0];
      if (!item || !['queued', 'deferred'].includes(item.status)) return { skipped: 'recipient_not_queued' };
      if (!item.enabled || !['scheduled','running'].includes(item.campaignStatus)) return { skipped: 'campaign_not_active' };
      if (item.expiresAt && new Date(item.expiresAt) <= now()) {
        await tx.$executeRawUnsafe("UPDATE campaign_recipients SET status='skipped',reason_code='CAMPAIGN_EXPIRED' WHERE id=$1", recipientId);
        return { skipped: 'campaign_expired' };
      }
      if (item.windowStart && new Date(item.windowStart) > now()) {
        await tx.$executeRawUnsafe("UPDATE campaign_recipients SET status='deferred',planned_send_at=$2,reason_code='BEFORE_WINDOW_START' WHERE id=$1", recipientId, new Date(item.windowStart));
        return { skipped: 'before_window_start' };
      }

      // This dedicated row serializes marketing reservations without blocking customer_accounts FK inserts.
      await tx.$executeRawUnsafe('INSERT INTO customer_marketing_state(customer_id) VALUES($1) ON CONFLICT(customer_id) DO NOTHING', item.customerId);
      await tx.$queryRawUnsafe('SELECT customer_id FROM customer_marketing_state WHERE customer_id=$1 FOR UPDATE', item.customerId);
      const consent = await tx.$queryRawUnsafe(`
        SELECT 1 FROM customer_marketing_preferences mp
        JOIN customer_accounts ca ON ca.id=mp.customer_id
        WHERE mp.customer_id=$1 AND mp.marketing_consent=TRUE AND ca.status='active' AND ca.deleted_at IS NULL
      `, item.customerId);
      if (!consent.length) {
        await tx.$executeRawUnsafe("UPDATE campaign_recipients SET status='skipped',reason_code='NO_MARKETING_CONSENT' WHERE id=$1", recipientId);
        return { skipped: 'no_marketing_consent' };
      }
      if (item.cafeId) {
        const muted = await tx.$queryRawUnsafe('SELECT 1 FROM customer_cafe_marketing_preferences WHERE customer_id=$1 AND cafe_id=$2 AND muted=TRUE', item.customerId, item.cafeId);
        if (muted.length) {
          await tx.$executeRawUnsafe("UPDATE campaign_recipients SET status='skipped',reason_code='CAFE_MUTED' WHERE id=$1", recipientId);
          return { skipped: 'cafe_muted' };
        }
      } else if (item.kind === 'auto_preferred_area') {
        const validOffers = await tx.$queryRawUnsafe(`
          SELECT 1 FROM campaign_recipient_offers cro
          JOIN cafe_offers o ON o.id = cro.offer_id AND o."isActive" = TRUE
          JOIN cafes cf ON cf.id = cro.cafe_id
          JOIN platform_areas pa ON pa.id = cro.area_id AND pa.is_active = TRUE
          WHERE cro.recipient_id = $1
            AND NOT EXISTS (SELECT 1 FROM cafe_suspensions s WHERE s.cafe_id = cf.id AND s.lifted_at IS NULL)
          LIMIT 1
        `, recipientId);
        if (!validOffers.length) {
          await tx.$executeRawUnsafe("UPDATE campaign_recipients SET status='skipped',reason_code='OFFER_NO_LONGER_ELIGIBLE' WHERE id=$1", recipientId);
          return { skipped: 'offer_no_longer_eligible' };
        }
      }
      const at = now();
      const bounds = getCairoDayBounds(at);
      if (item.cafeId) {
        await tx.$queryRawUnsafe(
          'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)::text AS acquired',
          `marketing-cafe-daily:${item.cafeId}:${bounds.localDate}`,
        );
        const cafeUsage = await tx.$queryRawUnsafe(`
          SELECT COUNT(*)::int AS count
          FROM campaign_recipients r
          JOIN marketing_campaigns c ON c.id=r.campaign_id
          WHERE c.cafe_id=$1 AND r.id<>$2
            AND r.status IN ('reserved','sending','accepted','unknown','delivered','opened')
            AND (CASE WHEN r.status IN ('reserved','sending') THEN r.reserved_at
                      ELSE COALESCE(r.last_attempt_at,r.planned_send_at,r.created_at) END) >= $3
            AND (CASE WHEN r.status IN ('reserved','sending') THEN r.reserved_at
                      ELSE COALESCE(r.last_attempt_at,r.planned_send_at,r.created_at) END) < $4
        `, item.cafeId, recipientId, bounds.start, bounds.end);
        if (Number(cafeUsage[0]?.count || 0) >= Number(item.cafeDailyPushLimit || 1000)) {
          await tx.$executeRawUnsafe(
            "UPDATE campaign_recipients SET status='deferred',planned_send_at=$2,reason_code='CAFE_DAILY_LIMIT' WHERE id=$1",
            recipientId,
            bounds.end,
          );
          return { skipped: 'cafe_daily_limit' };
        }
      }
      const counts = await tx.$queryRawUnsafe(`
        SELECT
          (SELECT COUNT(*)::int FROM marketing_exposures e WHERE e.customer_id=$1 AND e.channel='push' AND e.sent_at >= $2 AND e.sent_at < $3) AS sent_today,
          (SELECT COUNT(*)::int FROM campaign_recipients r
           WHERE r.customer_id=$1 AND r.id<>$4 AND r.status IN ('queued','reserved','sending')
             AND COALESCE(r.planned_send_at,r.created_at) >= $2 AND COALESCE(r.planned_send_at,r.created_at) < $3) AS reserved_today,
          (SELECT MAX(e.sent_at) FROM marketing_exposures e WHERE e.customer_id=$1 AND e.channel='push') AS last_sent,
          (SELECT MAX(COALESCE(r.planned_send_at,r.created_at)) FROM campaign_recipients r
           WHERE r.customer_id=$1 AND r.id<>$4 AND r.status IN ('queued','reserved','sending')
             AND COALESCE(r.planned_send_at,r.created_at)<=$5) AS last_planned,
          (SELECT MAX(e.sent_at) FROM marketing_exposures e WHERE e.customer_id=$1 AND e.cafe_id=$6 AND e.channel='push') AS cafe_sent,
          (SELECT MAX(COALESCE(r.planned_send_at,r.created_at)) FROM campaign_recipients r JOIN marketing_campaigns c ON c.id=r.campaign_id
           WHERE r.customer_id=$1 AND c.cafe_id=$6 AND r.id<>$4 AND r.status IN ('queued','reserved','sending')
             AND COALESCE(r.planned_send_at,r.created_at)<=$5) AS cafe_planned
      `, item.customerId, bounds.start, bounds.end, recipientId, at, item.cafeId);
      const activity = counts[0];
      const last = [activity.last_sent, activity.last_planned].filter(Boolean).map((d) => new Date(d).getTime());
      const cafeLast = [activity.cafe_sent, activity.cafe_planned].filter(Boolean).map((d) => new Date(d).getTime());
      const capReached = Number(activity.sent_today) + Number(activity.reserved_today) >= item.dailyLimit;
      const gapMs = Math.max(0, at.getTime() - Math.max(-Infinity, ...last));
      const cafeGapMs = item.cafeId ? Math.max(0, at.getTime() - Math.max(-Infinity, ...cafeLast)) : Infinity;
      const inCafeCooldown = Boolean(item.cafeId) && cafeLast.length && cafeGapMs < item.cafeCooldownHours * 3600000;
      if (capReached || (last.length && gapMs < item.minGapHours * 3600000) || inCafeCooldown) {
        const retryAt = capReached
          ? bounds.end
          : new Date(at.getTime() + Math.max(
            last.length ? Math.max(0, item.minGapHours * 3600000 - gapMs) : 0,
            inCafeCooldown ? Math.max(0, item.cafeCooldownHours * 3600000 - cafeGapMs) : 0,
          ));
        await tx.$executeRawUnsafe("UPDATE campaign_recipients SET status='deferred',planned_send_at=$3,reason_code=$2 WHERE id=$1", recipientId,
          capReached ? 'DAILY_LIMIT' : last.length && gapMs < item.minGapHours * 3600000 ? 'MINIMUM_GAP' : 'CAFE_COOLDOWN', retryAt);
        return { skipped: capReached ? 'daily_limit' : 'cooldown' };
      }
      const changed = await tx.$queryRawUnsafe(`
        UPDATE campaign_recipients SET status='reserved',reserved_at=$2
        WHERE id=$1 AND status IN ('queued','deferred') RETURNING id
      `, recipientId, at);
      if (!changed.length) return { skipped: 'reservation_lost' };
      await tx.$executeRawUnsafe("UPDATE marketing_campaigns SET status='running',updated_at=$2 WHERE id=$1 AND status='scheduled'", item.campaignId, at);
      return { ...item, reservedAt: at };
    });
  }

  function buildCampaignFcmPayload(reservation) {
    const isAreaCampaign = reservation.kind === 'auto_preferred_area' || !reservation.cafeId;
    const notificationTitle = (!isAreaCampaign && reservation.cafeName)
      ? `☕ ${reservation.cafeName} | ${reservation.title}`
      : reservation.title;

    let resolvedImageUrl = reservation.imageUrl;
    if (resolvedImageUrl && resolvedImageUrl.startsWith('/')) {
      const publicBase = process.env.API_PUBLIC_URL || 'http://10.0.2.2:3000';
      resolvedImageUrl = `${publicBase.replace(/\/+$/, '')}${resolvedImageUrl}`;
    }

    const displayMode = reservation.imageDisplayMode || 'both';
    const showBigBanner = (displayMode === 'banner' || displayMode === 'both') && !!resolvedImageUrl;
    const showThumbnail = (displayMode === 'thumbnail' || displayMode === 'both') && !!resolvedImageUrl;

    return {
      notification: {
        title: notificationTitle,
        body: reservation.body,
        ...(showBigBanner ? { imageUrl: resolvedImageUrl } : {}),
      },
      data: {
        campaignId: reservation.campaignId,
        kind: reservation.kind || 'scheduled_offer',
        cafeId: reservation.cafeId || '',
        cafeName: isAreaCampaign ? '' : (reservation.cafeName || ''),
        offerId: reservation.offerId || '',
        titleEn: reservation.titleEn || '',
        bodyEn: reservation.bodyEn || '',
        imageUrl: resolvedImageUrl || '',
        thumbnailUrl: showThumbnail ? (resolvedImageUrl || '') : '',
        imageDisplayMode: displayMode,
        screen: isAreaCampaign ? 'preferred_area_offers' : (reservation.offerId ? 'cafe_offer' : 'cafe_details'),
      },
      android: {
        priority: 'high',
        ttl: 86400,
        notification: {
          channelId: 'cupback_marketing_offers',
          ...(showBigBanner ? { imageUrl: resolvedImageUrl } : {}),
        },
      },
      apns: {
        payload: { aps: { 'mutable-content': 1 } },
        ...(showBigBanner ? { fcmOptions: { imageUrl: resolvedImageUrl } } : {}),
      },
    };
  }

  async function dispatchRecipient(recipientId) {
    const reservation = await reserveRecipient(recipientId);
    if (reservation.skipped) return reservation;

    const devices = await prisma.$queryRawUnsafe(`
      SELECT device_id AS "deviceId",push_token AS "pushToken" FROM customer_push_devices
      WHERE customer_id=$1 AND enabled=TRUE ORDER BY updated_at DESC LIMIT 500
    `, reservation.customerId);
    if (!devices.length) {
      await prisma.$executeRawUnsafe("UPDATE campaign_recipients SET status='skipped',reason_code='NO_ACTIVE_DEVICE' WHERE id=$1 AND status='reserved'", recipientId);
      return { skipped: 'no_active_device' };
    }
    if (!firebaseAdmin) {
      await prisma.$executeRawUnsafe("UPDATE campaign_recipients SET status='queued',reserved_at=NULL,reason_code='FCM_NOT_CONFIGURED' WHERE id=$1 AND status='reserved'", recipientId);
      throw new Error('Firebase Admin is not configured for marketing delivery.');
    }
    const quota = await acquireQuotaAndMarkSending([{ reservation, devices }]);
    if (!quota.activeTargets.length) {
      return { skipped: 'rate_limit_deferred' };
    }
    const payload = buildCampaignFcmPayload(reservation);
    let fcmCallStarted = false;
    try {
      // Firebase Admin SDK multicast accepts up to 500 registration tokens; verify the exact limit with the deployed SDK.
      // Once the call begins, a rejection/timeout has an ambiguous provider outcome; keep quota conservatively.
      fcmCallStarted = true;
      const result = await firebaseAdmin.messaging().sendEachForMulticast({ ...payload, tokens: devices.map((d) => d.pushToken) });
      const at = now();
      await prisma.$transaction(async (tx) => {
        const attempts = result.responses.map((response, index) => ({
          id: randomUUID(), device_id: devices[index].deviceId,
          provider_status: response.success ? 'accepted' : isInvalidFcmRegistrationToken(response.error) ? 'rejected' : 'failed',
          error_code: response.error?.errorInfo?.code || response.error?.code || null,
          provider_message_id: response.messageId || null,
        }));
        if (attempts.length) await tx.$executeRawUnsafe(`
          INSERT INTO delivery_attempts(id,recipient_id,device_id,provider_status,error_code,provider_message_id,attempted_at)
          SELECT x.id,$2,x.device_id,x.provider_status,x.error_code,x.provider_message_id,$3
          FROM jsonb_to_recordset($1::jsonb) AS x(
            id text,device_id text,provider_status text,error_code text,provider_message_id text
          )
        `, JSON.stringify(attempts), recipientId, at);
        const invalidDeviceIds = result.responses
          .map((response, index) => !response.success && isInvalidFcmRegistrationToken(response.error) ? devices[index].deviceId : null)
          .filter(Boolean);
        if (invalidDeviceIds.length) await tx.$executeRawUnsafe(
          'UPDATE customer_push_devices SET enabled=FALSE,updated_at=$3 WHERE customer_id=$1 AND device_id=ANY($2::text[])',
          reservation.customerId, invalidDeviceIds, at,
        );
        const accepted = result.successCount > 0;
        const outcome = accepted ? 'accepted' : result.failureCount === result.responses.length ? 'rejected' : 'unknown';
        const firstErrorCode = result.responses.find((r) => !r.success)?.error?.code || null;
        await tx.$executeRawUnsafe(`
          INSERT INTO marketing_exposures(id,customer_id,cafe_id,campaign_id,channel,sent_at,outcome)
          VALUES($1,$2,$3,$4,'push',$5,$6)
        `, randomUUID(), reservation.customerId, reservation.cafeId || null, reservation.campaignId, at, outcome);
        await tx.$executeRawUnsafe(`
          UPDATE campaign_recipients
          SET status=$2,
              reason_code=NULL,
              attempt_count=attempt_count+1,
              last_attempt_at=$3,
              last_error_code=$4
          WHERE id=$1
        `, recipientId, outcome, at, accepted ? null : firstErrorCode);
        await tx.$executeRawUnsafe(`
          UPDATE marketing_campaigns SET status='completed',updated_at=$2
          WHERE id=$1 AND status IN ('scheduled','running')
            AND NOT EXISTS (
              SELECT 1 FROM campaign_recipients
              WHERE campaign_id=$1 AND status IN ('proposed','queued','reserved','sending','deferred')
            )
        `, reservation.campaignId, at);
      });
      return { status: result.successCount ? 'accepted' : 'rejected', successCount: result.successCount, failureCount: result.failureCount };
    } catch (error) {
      // Only failures before invoking FCM are known not to have consumed provider quota.
      // A rejected request may have timed out after FCM accepted it, so do not refund it.
      if (!fcmCallStarted && quota.zkey && quota.usedMembers?.length) {
        await refundDeviceBudget(quota.zkey, quota.usedMembers);
      }
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`INSERT INTO marketing_exposures(id,customer_id,cafe_id,campaign_id,channel,sent_at,outcome) VALUES($1,$2,$3,$4,'push',$5,'unknown')`, randomUUID(), reservation.customerId, reservation.cafeId || null, reservation.campaignId, now());
        await tx.$executeRawUnsafe("UPDATE campaign_recipients SET status='unknown',reason_code='PROVIDER_RESULT_UNKNOWN',attempt_count=attempt_count+1,last_attempt_at=NOW(),last_error_code='PROVIDER_RESULT_UNKNOWN' WHERE id=$1", recipientId);
      });
      return { status: 'unknown', error: error.message };
    }
  }

  /**
   * Reserves a batch of recipients in ONE PostgreSQL transaction (eliminates N sequential transactions).
   */
  async function reserveRecipientBatch(recipientIds = []) {
    const at = now();
    const bounds = getCairoDayBounds(at);
    return prisma.$transaction(async (tx) => {
      const items = await tx.$queryRawUnsafe(`
        SELECT r.id,r.customer_id AS "customerId",r.campaign_id AS "campaignId",r.status,
          c.kind,c.cafe_id AS "cafeId",c.offer_id AS "offerId",COALESCE(cafe.name, cafe."nameEn", c.cafe_id) AS "cafeName",
          c.title,c.body,c.title_en AS "titleEn",c.body_en AS "bodyEn",c.image_url AS "imageUrl",
          COALESCE(c.image_display_mode, 'both') AS "imageDisplayMode",
          c.status AS "campaignStatus",c.window_start AS "windowStart",c.expires_at AS "expiresAt",
          p.push_daily_limit AS "dailyLimit",p.min_gap_hours AS "minGapHours",
          p.cafe_cooldown_hours AS "cafeCooldownHours",p.cafe_daily_push_limit AS "cafeDailyPushLimit",p.enabled
        FROM campaign_recipients r
        JOIN marketing_campaigns c ON c.id=r.campaign_id
        LEFT JOIN cafes cafe ON cafe.id=c.cafe_id
        CROSS JOIN marketing_policy p
        WHERE r.id=ANY($1::text[]) AND p.id='global'
        FOR UPDATE OF r,c
      `, recipientIds);
      if (!items.length) return { reserved: [], skippedCount: recipientIds.length };

      const customerIds = [...new Set(items.map((i) => i.customerId))].sort();
      await tx.$executeRawUnsafe(
        `INSERT INTO customer_marketing_state(customer_id)
         SELECT x FROM UNNEST($1::text[]) AS x
         ON CONFLICT(customer_id) DO NOTHING`,
        customerIds,
      );
      await tx.$queryRawUnsafe(
        `SELECT customer_id FROM customer_marketing_state WHERE customer_id=ANY($1::text[]) ORDER BY customer_id FOR UPDATE`,
        customerIds,
      );

      const cafeIds = [...new Set(items.map((i) => i.cafeId).filter(Boolean))].sort();
      const cafeDailyCounts = new Map();
      if (cafeIds.length) {
        for (const cafeId of cafeIds) {
          await tx.$queryRawUnsafe(
            'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)::text AS acquired',
            `marketing-cafe-daily:${cafeId}:${bounds.localDate}`,
          );
        }
        const usageRows = await tx.$queryRawUnsafe(`
          SELECT c.cafe_id AS "cafeId", COUNT(*)::int AS count
          FROM campaign_recipients r
          JOIN marketing_campaigns c ON c.id=r.campaign_id
          WHERE c.cafe_id=ANY($1::text[]) AND NOT (r.id=ANY($2::text[]))
            AND r.status IN ('reserved','sending','accepted','unknown','delivered','opened')
            AND (CASE WHEN r.status IN ('reserved','sending') THEN r.reserved_at
                      ELSE COALESCE(r.last_attempt_at,r.planned_send_at,r.created_at) END) >= $3
            AND (CASE WHEN r.status IN ('reserved','sending') THEN r.reserved_at
                      ELSE COALESCE(r.last_attempt_at,r.planned_send_at,r.created_at) END) < $4
          GROUP BY c.cafe_id
        `, cafeIds, recipientIds, bounds.start, bounds.end);
        for (const row of usageRows) cafeDailyCounts.set(row.cafeId, Number(row.count || 0));
      }

      const areaRecipientIds = items.filter((i) => !i.cafeId && i.kind === 'auto_preferred_area').map((i) => i.id);
      const [consentRows, muteRows, validAreaRows, activityRows] = await Promise.all([
        tx.$queryRawUnsafe(`
          SELECT mp.customer_id AS "customerId"
          FROM customer_marketing_preferences mp
          JOIN customer_accounts ca ON ca.id=mp.customer_id
          WHERE mp.customer_id=ANY($1::text[]) AND mp.marketing_consent=TRUE AND ca.status='active' AND ca.deleted_at IS NULL
        `, customerIds),
        cafeIds.length
          ? tx.$queryRawUnsafe(`
              SELECT customer_id AS "customerId", cafe_id AS "cafeId"
              FROM customer_cafe_marketing_preferences
              WHERE customer_id=ANY($1::text[]) AND cafe_id=ANY($2::text[]) AND muted=TRUE
            `, customerIds, cafeIds)
          : [],
        areaRecipientIds.length
          ? tx.$queryRawUnsafe(`
              SELECT DISTINCT cro.recipient_id AS "recipientId"
              FROM campaign_recipient_offers cro
              JOIN cafe_offers o ON o.id = cro.offer_id AND o."isActive" = TRUE
              JOIN cafes cf ON cf.id = cro.cafe_id
              JOIN platform_areas pa ON pa.id = cro.area_id AND pa.is_active = TRUE
              WHERE cro.recipient_id = ANY($1::text[])
                AND NOT EXISTS (SELECT 1 FROM cafe_suspensions s WHERE s.cafe_id = cf.id AND s.lifted_at IS NULL)
            `, areaRecipientIds)
          : [],
        tx.$queryRawUnsafe(`
          SELECT e.customer_id AS "customerId", e.cafe_id AS "cafeId", e.sent_at AS at, 'sent' AS src
          FROM marketing_exposures e
          WHERE e.customer_id=ANY($1::text[]) AND e.channel='push' AND e.sent_at >= NOW() - INTERVAL '90 days'
          UNION ALL
          SELECT r.customer_id, c.cafe_id, COALESCE(r.planned_send_at, r.created_at) AS at, 'planned' AS src
          FROM campaign_recipients r
          JOIN marketing_campaigns c ON c.id=r.campaign_id
          WHERE r.customer_id=ANY($1::text[]) AND NOT (r.id=ANY($2::text[]))
            AND r.status IN ('queued','reserved','sending')
            AND COALESCE(r.planned_send_at, r.created_at) <= $3
        `, customerIds, recipientIds, at),
      ]);

      const consentedSet = new Set(consentRows.map((r) => r.customerId));
      const mutedSet = new Set(muteRows.map((r) => `${r.customerId}\u0000${r.cafeId}`));
      const validAreaOfferSet = new Set(validAreaRows.map((r) => r.recipientId));
      const activityByCustomer = new Map();
      for (const act of activityRows) {
        if (!activityByCustomer.has(act.customerId)) activityByCustomer.set(act.customerId, []);
        activityByCustomer.get(act.customerId).push(act);
      }

      const skippedIds = [];
      const expiredIds = [];
      const noConsentIds = [];
      const mutedIds = [];
      const offerIneligibleIds = [];
      const deferredUpdates = [];
      const reserved = [];

      for (const item of items) {
        if (!['queued', 'deferred'].includes(item.status) || !item.enabled || !['scheduled', 'running'].includes(item.campaignStatus)) {
          skippedIds.push(item.id);
          continue;
        }
        if (item.expiresAt && new Date(item.expiresAt) <= at) {
          expiredIds.push(item.id);
          continue;
        }
        if (item.windowStart && new Date(item.windowStart) > at) {
          deferredUpdates.push({ id: item.id, reason_code: 'BEFORE_WINDOW_START', planned_send_at: new Date(item.windowStart).toISOString() });
          continue;
        }
        if (!consentedSet.has(item.customerId)) {
          noConsentIds.push(item.id);
          continue;
        }
        if (item.cafeId && mutedSet.has(`${item.customerId}\u0000${item.cafeId}`)) {
          mutedIds.push(item.id);
          continue;
        }
        if (!item.cafeId && item.kind === 'auto_preferred_area' && !validAreaOfferSet.has(item.id)) {
          offerIneligibleIds.push(item.id);
          continue;
        }

        if (item.cafeId) {
          const cafeCount = cafeDailyCounts.get(item.cafeId) || 0;
          if (cafeCount >= Number(item.cafeDailyPushLimit || 1000)) {
            deferredUpdates.push({
              id: item.id,
              reason_code: 'CAFE_DAILY_LIMIT',
              planned_send_at: bounds.end.toISOString(),
            });
            continue;
          }
        }

        const acts = activityByCustomer.get(item.customerId) || [];
        let sentOrReservedToday = 0;
        let lastAny = -Infinity;
        let lastCafe = -Infinity;
        for (const a of acts) {
          const t = new Date(a.at).getTime();
          if (!Number.isFinite(t)) continue;
          if (t >= bounds.start.getTime() && t < bounds.end.getTime()) sentOrReservedToday++;
          if (t > lastAny) lastAny = t;
          if (item.cafeId && a.cafeId === item.cafeId && t > lastCafe) lastCafe = t;
        }
        const capReached = sentOrReservedToday >= item.dailyLimit;
        const gapMs = Math.max(0, at.getTime() - lastAny);
        const cafeGapMs = item.cafeId ? Math.max(0, at.getTime() - lastCafe) : Infinity;
        const inGap = lastAny > -Infinity && gapMs < item.minGapHours * 3600000;
        const inCafeCooldown = Boolean(item.cafeId) && lastCafe > -Infinity && cafeGapMs < item.cafeCooldownHours * 3600000;
        if (capReached || inGap || inCafeCooldown) {
          const retryAt = capReached
            ? bounds.end
            : new Date(at.getTime() + Math.max(
              inGap ? item.minGapHours * 3600000 - gapMs : 0,
              inCafeCooldown ? item.cafeCooldownHours * 3600000 - cafeGapMs : 0,
            ));
          deferredUpdates.push({
            id: item.id,
            reason_code: capReached ? 'DAILY_LIMIT' : inGap ? 'MINIMUM_GAP' : 'CAFE_COOLDOWN',
            planned_send_at: retryAt.toISOString(),
          });
          continue;
        }
        acts.push({ customerId: item.customerId, cafeId: item.cafeId, at, src: 'planned' });
        activityByCustomer.set(item.customerId, acts);
        reserved.push({ ...item, reservedAt: at });
        if (item.cafeId) cafeDailyCounts.set(item.cafeId, (cafeDailyCounts.get(item.cafeId) || 0) + 1);
      }

      if (expiredIds.length) {
        await tx.$executeRawUnsafe(`UPDATE campaign_recipients SET status='skipped',reason_code='CAMPAIGN_EXPIRED' WHERE id=ANY($1::text[])`, expiredIds);
      }
      if (noConsentIds.length) {
        await tx.$executeRawUnsafe(`UPDATE campaign_recipients SET status='skipped',reason_code='NO_MARKETING_CONSENT' WHERE id=ANY($1::text[])`, noConsentIds);
      }
      if (mutedIds.length) {
        await tx.$executeRawUnsafe(`UPDATE campaign_recipients SET status='skipped',reason_code='CAFE_MUTED' WHERE id=ANY($1::text[])`, mutedIds);
      }
      if (offerIneligibleIds.length) {
        await tx.$executeRawUnsafe(`UPDATE campaign_recipients SET status='skipped',reason_code='OFFER_NO_LONGER_ELIGIBLE' WHERE id=ANY($1::text[])`, offerIneligibleIds);
      }
      if (deferredUpdates.length) {
        await tx.$executeRawUnsafe(`
          UPDATE campaign_recipients r
          SET status='deferred', planned_send_at=x.planned_send_at::timestamptz, reason_code=x.reason_code
          FROM jsonb_to_recordset($1::jsonb) AS x(id text, reason_code text, planned_send_at text)
          WHERE r.id=x.id
        `, JSON.stringify(deferredUpdates));
      }
      if (reserved.length) {
        const reservedIds = reserved.map((r) => r.id);
        await tx.$executeRawUnsafe(
          `UPDATE campaign_recipients SET status='reserved', reserved_at=$2 WHERE id=ANY($1::text[]) AND status IN ('queued','deferred')`,
          reservedIds,
          at,
        );
        const reservedCampaignIds = [...new Set(reserved.map((r) => r.campaignId))];
        await tx.$executeRawUnsafe(
          `UPDATE marketing_campaigns SET status='running', updated_at=$2 WHERE id=ANY($1::text[]) AND status='scheduled'`,
          reservedCampaignIds,
          at,
        );
      }

      const skippedCount = skippedIds.length + expiredIds.length + noConsentIds.length + mutedIds.length + offerIneligibleIds.length + deferredUpdates.length + Math.max(0, recipientIds.length - items.length);
      return { reserved, skippedCount };
    });
  }

  /**
   * Batch-dispatches multiple recipients of the same campaign by grouping up to 500 device tokens
   * into a single FCM sendEachForMulticast call (cuts FCM HTTP calls and DB writes by up to 500x).
   */
  async function dispatchCampaignBatch(recipientIds = []) {
    const cleanIds = [...new Set((recipientIds || []).map((id) => String(id || '').trim()).filter(Boolean))];
    if (!cleanIds.length) return { successCount: 0, failureCount: 0, skippedCount: 0 };
    if (cleanIds.length === 1) {
      const single = await dispatchRecipient(cleanIds[0]);
      return {
        successCount: single.successCount || 0,
        failureCount: single.failureCount || 0,
        skippedCount: single.skipped ? 1 : 0,
      };
    }

    const { reserved, skippedCount: initialSkipped } = await reserveRecipientBatch(cleanIds);
    let skippedCount = initialSkipped;
    if (!reserved.length) return { successCount: 0, failureCount: 0, skippedCount };

    const customerIds = [...new Set(reserved.map((r) => r.customerId))];
    const deviceRows = await prisma.$queryRawUnsafe(
      `SELECT customer_id AS "customerId", device_id AS "deviceId", push_token AS "pushToken"
       FROM customer_push_devices
       WHERE customer_id = ANY($1::text[]) AND enabled = TRUE
       ORDER BY updated_at DESC`,
      customerIds,
    );
    const devicesByCustomer = new Map();
    for (const d of deviceRows) {
      if (!devicesByCustomer.has(d.customerId)) devicesByCustomer.set(d.customerId, []);
      if (devicesByCustomer.get(d.customerId).length < 10) {
        devicesByCustomer.get(d.customerId).push(d);
      }
    }

    const noDeviceIds = [];
    const sendTargets = [];
    for (const r of reserved) {
      const devs = devicesByCustomer.get(r.customerId) || [];
      if (!devs.length) noDeviceIds.push(r.id);
      else sendTargets.push({ reservation: r, devices: devs });
    }

    if (noDeviceIds.length) {
      await prisma.$executeRawUnsafe(
        `UPDATE campaign_recipients SET status='skipped', reason_code='NO_ACTIVE_DEVICE'
         WHERE id = ANY($1::text[]) AND status='reserved'`,
        noDeviceIds,
      );
      skippedCount += noDeviceIds.length;
    }
    if (!sendTargets.length) return { successCount: 0, failureCount: 0, skippedCount };

    if (!firebaseAdmin) {
      await prisma.$executeRawUnsafe(
        `UPDATE campaign_recipients SET status='queued', reserved_at=NULL, reason_code='FCM_NOT_CONFIGURED'
         WHERE id = ANY($1::text[]) AND status='reserved'`,
        sendTargets.map((t) => t.reservation.id),
      );
      throw new Error('Firebase Admin is not configured for marketing delivery.');
    }

    const quota = await acquireQuotaAndMarkSending(sendTargets);
    skippedCount += quota.deferredIds.length;
    const activeTargets = quota.activeTargets;
    if (!activeTargets.length) {
      return { successCount: 0, failureCount: 0, skippedCount };
    }

    const byCampaign = new Map();
    for (const target of activeTargets) {
      const cId = target.reservation.campaignId;
      if (!byCampaign.has(cId)) byCampaign.set(cId, []);
      byCampaign.get(cId).push(target);
    }

    let totalSuccess = 0;
    let totalFailure = 0;

    for (const [campaignId, targets] of byCampaign.entries()) {
      const payload = buildCampaignFcmPayload(targets[0].reservation);
      const flatDevices = [];
      for (const t of targets) {
        for (const d of t.devices) {
          flatDevices.push({ reservation: t.reservation, device: d });
        }
      }

      const recipientOutcomes = new Map(targets.map((t) => [t.reservation.id, {
        reservation: t.reservation,
        attempts: [],
        invalidDeviceIds: [],
        successCount: 0,
        failureCount: 0,
        firstErrorCode: null,
        unknownError: false,
      }]));

      const FCM_MULTICAST_LIMIT = 500;
      for (let i = 0; i < flatDevices.length; i += FCM_MULTICAST_LIMIT) {
        const chunk = flatDevices.slice(i, i + FCM_MULTICAST_LIMIT);
        try {
          const result = await firebaseAdmin.messaging().sendEachForMulticast({
            ...payload,
            tokens: chunk.map((item) => item.device.pushToken),
          });
          totalSuccess += result.successCount || 0;
          totalFailure += result.failureCount || 0;
          result.responses.forEach((response, idx) => {
            const { reservation, device } = chunk[idx];
            const entry = recipientOutcomes.get(reservation.id);
            const invalid = !response.success && isInvalidFcmRegistrationToken(response.error);
            entry.attempts.push({
              id: randomUUID(),
              recipient_id: reservation.id,
              device_id: device.deviceId,
              provider_status: response.success ? 'accepted' : invalid ? 'rejected' : 'failed',
              error_code: response.error?.errorInfo?.code || response.error?.code || null,
              provider_message_id: response.messageId || null,
            });
            if (response.success) {
              entry.successCount++;
            } else {
              entry.failureCount++;
              if (!entry.firstErrorCode) entry.firstErrorCode = response.error?.code || null;
              if (invalid) entry.invalidDeviceIds.push(device.deviceId);
            }
          });
        } catch {
          for (const { reservation } of chunk) {
            recipientOutcomes.get(reservation.id).unknownError = true;
          }
        }
      }

      const at = now();
      const allAttempts = [];
      const allInvalidDevices = [];
      const exposures = [];
      const recipientUpdates = [];

      for (const entry of recipientOutcomes.values()) {
        const { reservation } = entry;
        allAttempts.push(...entry.attempts);
        for (const devId of entry.invalidDeviceIds) {
          allInvalidDevices.push({ customer_id: reservation.customerId, device_id: devId });
        }
        // A confirmed success on any device is an accepted recipient outcome,
        // even if another provider chunk returned an ambiguous result.
        const outcome = entry.successCount > 0
          ? 'accepted'
          : entry.unknownError
            ? 'unknown'
            : entry.failureCount > 0 ? 'rejected' : 'unknown';
        exposures.push({
          id: randomUUID(),
          customer_id: reservation.customerId,
          cafe_id: reservation.cafeId || null,
          campaign_id: campaignId,
          sent_at: at.toISOString(),
          outcome,
        });
        recipientUpdates.push({
          id: reservation.id,
          status: outcome,
          reason_code: entry.unknownError && entry.successCount === 0 ? 'PROVIDER_RESULT_UNKNOWN' : null,
          last_error_code: entry.unknownError ? 'PROVIDER_RESULT_UNKNOWN' : (outcome === 'accepted' ? null : entry.firstErrorCode),
        });
      }

      let anyCampaignCompleted = false;
      await prisma.$transaction(async (tx) => {
        if (allAttempts.length) {
          await tx.$executeRawUnsafe(`
            INSERT INTO delivery_attempts(id,recipient_id,device_id,provider_status,error_code,provider_message_id,attempted_at)
            SELECT x.id,x.recipient_id,x.device_id,x.provider_status,x.error_code,x.provider_message_id,$2
            FROM jsonb_to_recordset($1::jsonb) AS x(
              id text,recipient_id text,device_id text,provider_status text,error_code text,provider_message_id text
            )
          `, JSON.stringify(allAttempts), at);
        }
        if (allInvalidDevices.length) {
          await tx.$executeRawUnsafe(`
            UPDATE customer_push_devices d
            SET enabled=FALSE, updated_at=$2
            FROM jsonb_to_recordset($1::jsonb) AS x(customer_id text, device_id text)
            WHERE d.customer_id=x.customer_id AND d.device_id=x.device_id
          `, JSON.stringify(allInvalidDevices), at);
        }
        if (exposures.length) {
          await tx.$executeRawUnsafe(`
            INSERT INTO marketing_exposures(id,customer_id,cafe_id,campaign_id,channel,sent_at,outcome)
            SELECT x.id,x.customer_id,x.cafe_id,x.campaign_id,'push',x.sent_at::timestamptz,x.outcome
            FROM jsonb_to_recordset($1::jsonb) AS x(
              id text,customer_id text,cafe_id text,campaign_id text,sent_at text,outcome text
            )
          `, JSON.stringify(exposures));
        }
        if (recipientUpdates.length) {
          await tx.$executeRawUnsafe(`
            UPDATE campaign_recipients r
            SET status=x.status,
                reason_code=x.reason_code,
                attempt_count=r.attempt_count+1,
                last_attempt_at=$2,
                last_error_code=x.last_error_code
            FROM jsonb_to_recordset($1::jsonb) AS x(
              id text,status text,reason_code text,last_error_code text
            )
            WHERE r.id=x.id
          `, JSON.stringify(recipientUpdates), at);
        }
        const completed = await tx.$queryRawUnsafe(`
          UPDATE marketing_campaigns SET status='completed',updated_at=$2
          WHERE id=$1 AND status IN ('scheduled','running')
            AND NOT EXISTS (
              SELECT 1 FROM campaign_recipients
              WHERE campaign_id=$1 AND status IN ('proposed','queued','reserved','sending','deferred')
            )
          RETURNING id
        `, campaignId, at);
        if (completed.length) anyCampaignCompleted = true;
      });
      if (anyCampaignCompleted && prisma === defaultPrisma) {
        await invalidateCafeReportsCache('__platform_marketing__').catch(() => {});
      }
    }

    return { successCount: totalSuccess, failureCount: totalFailure, skippedCount };
  }

  return { dispatchRecipient, dispatchCampaignBatch };
}
