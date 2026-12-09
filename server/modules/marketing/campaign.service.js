import { randomUUID } from 'node:crypto';
import { prisma as defaultPrisma } from '../../storage/runtime-store.js';
import { getCachedCafeReport, invalidateCafeReportsCache } from '../../storage/reports-cache.js';
import { getCairoDayBounds, getCohortWindow, normalizeMarketingPolicy } from './marketing-policy.js';
import { planDayCohorts } from './cohort-planner.js';
import { isValidMediaUrl } from '../../services/cafe-branding.service.js';

const ALLOWED_AUDIENCE_KEYS = new Set([
  'type',
  'cafeRelation',
  'inactiveDays',
  'minOrdersCount',
  'platform',
  'registeredWithinDays',
]);

export function validateAudience(rawAudience) {
  const audience = rawAudience ?? { type: 'consented_push_users' };
  if (!audience || typeof audience !== 'object' || Array.isArray(audience)) {
    throw new TypeError('Only the consented_push_users audience is currently supported.');
  }
  if (audience.type !== 'consented_push_users' || Object.keys(audience).some((key) => !ALLOWED_AUDIENCE_KEYS.has(key))) {
    throw new TypeError('Only the consented_push_users audience is currently supported.');
  }
  const normalized = { type: 'consented_push_users' };
  if (audience.cafeRelation && audience.cafeRelation !== 'all') {
    if (!['ordered_from_cafe', 'never_ordered_from_cafe'].includes(audience.cafeRelation)) {
      throw new TypeError('Invalid audience cafeRelation filter.');
    }
    normalized.cafeRelation = audience.cafeRelation;
  }
  if (audience.platform && audience.platform !== 'all') {
    if (!['android', 'ios'].includes(audience.platform)) {
      throw new TypeError('Invalid audience platform filter.');
    }
    normalized.platform = audience.platform;
  }
  if (audience.inactiveDays != null && audience.inactiveDays !== '') {
    const days = Number(audience.inactiveDays);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new RangeError('audience.inactiveDays must be between 1 and 365.');
    }
    normalized.inactiveDays = days;
  }
  if (audience.minOrdersCount != null && audience.minOrdersCount !== '') {
    const count = Number(audience.minOrdersCount);
    if (!Number.isInteger(count) || count < 1 || count > 1000) {
      throw new RangeError('audience.minOrdersCount must be between 1 and 1000.');
    }
    normalized.minOrdersCount = count;
  }
  if (audience.registeredWithinDays != null && audience.registeredWithinDays !== '') {
    const days = Number(audience.registeredWithinDays);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new RangeError('audience.registeredWithinDays must be between 1 and 365.');
    }
    normalized.registeredWithinDays = days;
  }
  return normalized;
}

function buildAudienceFilterClauses(audience = {}, cafeIdExpr, params) {
  const clauses = [];
  if (audience.platform === 'android' || audience.platform === 'ios') {
    params.push(audience.platform);
    clauses.push(`EXISTS(SELECT 1 FROM customer_push_devices pd WHERE pd.customer_id=ca.id AND pd.enabled=TRUE AND pd.platform=$${params.length})`);
  }
  if (audience.registeredWithinDays) {
    params.push(audience.registeredWithinDays);
    clauses.push(`ca.created_at >= NOW() - ($${params.length}::int * INTERVAL '1 day')`);
  }
  if (audience.cafeRelation === 'ordered_from_cafe') {
    clauses.push(`EXISTS(SELECT 1 FROM orders o WHERE o."customerPhone" = ca.phone_number AND o."cafeId" = ${cafeIdExpr} AND o.status NOT IN ('cancelled','rejected'))`);
  } else if (audience.cafeRelation === 'never_ordered_from_cafe') {
    clauses.push(`NOT EXISTS(SELECT 1 FROM orders o WHERE o."customerPhone" = ca.phone_number AND o."cafeId" = ${cafeIdExpr} AND o.status NOT IN ('cancelled','rejected'))`);
  }
  if (audience.inactiveDays) {
    params.push(audience.inactiveDays);
    clauses.push(`NOT EXISTS(SELECT 1 FROM orders o WHERE o."customerPhone" = ca.phone_number AND o."cafeId" = ${cafeIdExpr} AND o.status NOT IN ('cancelled','rejected') AND o."createdAt" >= NOW() - ($${params.length}::int * INTERVAL '1 day'))`);
  }
  if (audience.minOrdersCount) {
    params.push(audience.minOrdersCount);
    clauses.push(`(SELECT COUNT(*) FROM orders o WHERE o."customerPhone" = ca.phone_number AND o."cafeId" = ${cafeIdExpr} AND o.status NOT IN ('cancelled','rejected')) >= $${params.length}`);
  }
  return clauses.length ? `AND ${clauses.join(' AND ')}` : '';
}

export function validateCampaignDraft(input = {}) {
  const cafeId = typeof input.cafeId === 'string' ? input.cafeId.trim() : '';
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (!cafeId || cafeId.length > 128) throw new TypeError('cafeId is required.');
  if (!title) throw new TypeError('Campaign title is required.');
  if (title.length > 160) throw new RangeError('Campaign title must be at most 160 characters.');
  if (!body) throw new TypeError('Campaign body is required.');
  if (body.length > 1000) throw new RangeError('Campaign body must be at most 1000 characters.');
  const audience = validateAudience(input.audience);
  const kind = input.kind || 'scheduled_offer';
  if (!['scheduled_offer', 'loyalty_reminder'].includes(kind)) throw new TypeError('Campaign kind is not supported.');
  const dateValue = (value, name) => {
    if (value == null || value === '') return null;
    const date = value instanceof Date ? value : new Date(value);
    if (!Number.isFinite(date.getTime())) throw new TypeError(`${name} must be a valid date.`);
    return date;
  };
  const scheduledAt = dateValue(input.scheduledAt, 'scheduledAt');
  const windowStart = dateValue(input.windowStart ?? input.scheduledAt, 'windowStart');
  const expiresAt = dateValue(input.expiresAt, 'expiresAt');
  if (expiresAt && windowStart && expiresAt <= windowStart) throw new RangeError('expiresAt must be after the campaign start.');
  const priority = input.priority == null ? 100 : Number(input.priority);
  if (!Number.isInteger(priority) || priority < 1 || priority > 1000) throw new RangeError('Campaign priority must be between 1 and 1000.');
  const imageUrl = typeof input.imageUrl === 'string' && input.imageUrl.trim() ? input.imageUrl.trim().slice(0, 500) : null;
  if (imageUrl && !isValidMediaUrl(imageUrl)) throw new TypeError('Campaign image URL is invalid.');
  const imageDisplayMode = ['thumbnail', 'banner', 'both'].includes(input.imageDisplayMode) ? input.imageDisplayMode : 'both';
  return {
    cafeId, title, body,
    titleEn: typeof input.titleEn === 'string' ? input.titleEn.trim().slice(0, 160) || null : null,
    bodyEn: typeof input.bodyEn === 'string' ? input.bodyEn.trim().slice(0, 1000) || null : null,
    offerId: typeof input.offerId === 'string' && input.offerId.trim() ? input.offerId.trim() : null,
    imageUrl,
    imageDisplayMode,
    audience, kind, priority,
    scheduledAt, windowStart, expiresAt,
  };
}

export function createMarketingCampaignService({ prisma = defaultPrisma, now = () => new Date() } = {}) {
  let campaignsListCache = { data: null, expiresAt: 0 };
  async function invalidateCampaignsListCache() {
    campaignsListCache = { data: null, expiresAt: 0 };
    if (prisma === defaultPrisma) {
      await invalidateCafeReportsCache('__platform_marketing__').catch(() => {});
    }
  }

  async function listCampaigns({ limit = 200, offset = 0 } = {}) {
    const safeLimit = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 200));
    const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
    const queryCampaigns = () => prisma.$queryRawUnsafe(`
      WITH recent_campaigns AS MATERIALIZED (
        SELECT *, COUNT(*) OVER()::int AS "_totalCount"
        FROM marketing_campaigns
        ORDER BY created_at DESC
        LIMIT $1 OFFSET $2
      )
      SELECT c.id, c.cafe_id AS "cafeId",
        COALESCE(cafe.name, CASE WHEN c.kind = 'auto_preferred_area' THEN 'حملة مناطق تلقائية' ELSE c.cafe_id END) AS "cafeName",
        c.offer_id AS "offerId",
        c.kind, c.status, c.version, c.title, c.body, c.title_en AS "titleEn", c.body_en AS "bodyEn",
        c.image_url AS "imageUrl",
        COALESCE(c.image_display_mode, 'both') AS "imageDisplayMode",
        c.audience, c.scheduled_at AS "scheduledAt", c.window_start AS "windowStart",
        c.expires_at AS "expiresAt", c.priority, c.approved_at AS "approvedAt", c.created_at AS "createdAt",
        c."_totalCount",
        COALESCE(stats.recipient_count, 0)::int AS "recipientCount",
        COALESCE(stats.sent_count, 0)::int AS "sentCount",
        COALESCE(stats.delivered_count, 0)::int AS "deliveredCount",
        COALESCE(stats.opened_count, 0)::int AS "openedCount",
        COALESCE(attr.converted_count, 0)::int AS "convertedCount",
        COALESCE(attr.orders_count, 0)::int AS "ordersCount",
        COALESCE(attr.revenue_egp, 0)::float AS "revenueEgp"
      FROM recent_campaigns c
      LEFT JOIN cafes cafe ON cafe.id=c.cafe_id
      LEFT JOIN LATERAL (
        SELECT
          COUNT(r.id) FILTER (WHERE r.status <> 'superseded') AS recipient_count,
          COUNT(r.id) FILTER (WHERE r.status IN ('sending','accepted','unknown','delivered','opened')) AS sent_count,
          COUNT(r.id) FILTER (WHERE r.delivered_at IS NOT NULL) AS delivered_count,
          COUNT(r.id) FILTER (WHERE r.opened_at IS NOT NULL OR r.status = 'opened') AS opened_count
        FROM campaign_recipients r
        WHERE r.campaign_id = c.id
      ) stats ON TRUE
      LEFT JOIN LATERAL (
        SELECT
          COUNT(DISTINCT ca.id) AS converted_count,
          COUNT(o.id) AS orders_count,
          COALESCE(SUM(o.total), 0) AS revenue_egp
        FROM campaign_recipients r
        JOIN customer_accounts ca ON ca.id = r.customer_id
        JOIN orders o ON o."customerPhone" = ca.phone_number
          AND o."cafeId" = c.cafe_id
          AND o.status NOT IN ('cancelled', 'rejected')
          AND o."createdAt" >= (COALESCE(r.reserved_at, r.created_at) - INTERVAL '5 minutes')
          AND o."createdAt" <= (COALESCE(r.reserved_at, r.created_at) + INTERVAL '4 hours')
        WHERE r.campaign_id = c.id
          AND r.status IN ('sending','accepted','unknown','delivered','opened')
      ) attr ON TRUE
      ORDER BY c.created_at DESC
    `, safeLimit, safeOffset);

    if (prisma === defaultPrisma) {
      const cached = await getCachedCafeReport('__platform_marketing__', 'campaigns_list', { limit: safeLimit, offset: safeOffset }, queryCampaigns, { ttlSeconds: 20 });
      return cached.data;
    }
    const nowMs = Date.now();
    if (campaignsListCache.data && campaignsListCache.expiresAt > nowMs) {
      return campaignsListCache.data;
    }
    const rows = await queryCampaigns();
    campaignsListCache = { data: rows, expiresAt: nowMs + 20_000 };
    return rows;
  }

  async function createDraft(input, adminId) {
    const campaign = validateCampaignDraft(input);
    const id = randomUUID();
    const created = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe(`
        INSERT INTO marketing_campaigns(
          id,cafe_id,offer_id,kind,status,version,title,body,title_en,body_en,audience,
          scheduled_at,window_start,expires_at,priority,image_url,image_display_mode,created_at,updated_at
        ) VALUES($1,$2,$3,$4,'draft',1,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$16)
        RETURNING id,cafe_id AS "cafeId",kind,status,version,title,body,image_url AS "imageUrl",
          image_display_mode AS "imageDisplayMode",audience,
          scheduled_at AS "scheduledAt",window_start AS "windowStart",expires_at AS "expiresAt",priority
      `, id, campaign.cafeId, campaign.offerId, campaign.kind, campaign.title, campaign.body,
      campaign.titleEn, campaign.bodyEn, JSON.stringify(campaign.audience), campaign.scheduledAt,
      campaign.windowStart, campaign.expiresAt, campaign.priority, campaign.imageUrl, campaign.imageDisplayMode, now());
      await tx.$executeRawUnsafe(`
        INSERT INTO campaign_state_history(id,campaign_id,actor_id,action,campaign_version,created_at)
        VALUES($1,$2,$3,'created',1,$4)
      `, randomUUID(), id, adminId || null, now());
      return rows[0];
    });
    await invalidateCampaignsListCache();
    return created;
  }

  async function updateDraft(campaignId, input, adminId) {
    const campaign = validateCampaignDraft(input);
    const updated = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe(`
        UPDATE marketing_campaigns SET cafe_id=$2,offer_id=$3,kind=$4,title=$5,body=$6,title_en=$7,body_en=$8,
          audience=$9::jsonb,scheduled_at=$10,window_start=$11,expires_at=$12,priority=$13,image_url=$14,
          image_display_mode=$15,
          status='draft',version=version+1,approved_by=NULL,approved_at=NULL,updated_at=$16
        WHERE id=$1 AND status IN ('draft','audience_preview','cohort_plan_proposed')
        RETURNING id,version,image_url AS "imageUrl",image_display_mode AS "imageDisplayMode"
      `, campaignId, campaign.cafeId, campaign.offerId, campaign.kind, campaign.title, campaign.body,
      campaign.titleEn, campaign.bodyEn, JSON.stringify(campaign.audience), campaign.scheduledAt,
      campaign.windowStart, campaign.expiresAt, campaign.priority, campaign.imageUrl, campaign.imageDisplayMode, now());
      if (!rows.length) throw Object.assign(new Error('Campaign not found or not editable.'), { statusCode: 404 });
      await tx.$executeRawUnsafe(`
        UPDATE campaign_recipients SET status='skipped',reason_code='CAMPAIGN_VERSION_CHANGED'
        WHERE campaign_id=$1 AND status='proposed'
      `, campaignId);
      await tx.$executeRawUnsafe(`
        INSERT INTO campaign_state_history(id,campaign_id,actor_id,action,reason,campaign_version,created_at)
        VALUES($1,$2,$3,'edited','Draft changed; previous plan invalidated',$4,$5)
      `, randomUUID(), campaignId, adminId || null, rows[0].version, now());
      return rows[0];
    });
    await invalidateCampaignsListCache();
    return updated;
  }

  async function estimateAudienceCount({ cafeId, audience: rawAudience } = {}) {
    if (typeof cafeId !== 'string' || !cafeId.trim()) throw new TypeError('cafeId is required.');
    const audience = validateAudience(rawAudience);
    const params = [cafeId.trim()];
    const filterSql = buildAudienceFilterClauses(audience, '$1', params);
    const rows = await prisma.$queryRawUnsafe(`
      SELECT COUNT(DISTINCT ca.id)::int AS "eligibleCount"
      FROM customer_accounts ca
      JOIN customer_marketing_preferences mp ON mp.customer_id=ca.id AND mp.marketing_consent=TRUE
      JOIN customer_push_devices d ON d.customer_id=ca.id AND d.enabled=TRUE
      WHERE ca.status='active' AND ca.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM customer_cafe_marketing_preferences cmp
          WHERE cmp.customer_id=ca.id AND cmp.cafe_id=$1 AND cmp.muted=TRUE
        )
        ${filterSql}
    `, ...params);
    return { eligibleCount: rows[0]?.eligibleCount || 0 };
  }

  async function previewAudience(campaignId) {
    const campaignRows = await prisma.$queryRawUnsafe('SELECT cafe_id, audience FROM marketing_campaigns WHERE id=$1', campaignId);
    if (!campaignRows.length) throw Object.assign(new Error('Campaign not found.'), { statusCode: 404 });
    const cafeId = campaignRows[0].cafe_id;
    const audience = validateAudience(campaignRows[0].audience || { type: 'consented_push_users' });
    const currentNow = now();
    const { start: dayStart } = getCairoDayBounds(currentNow);
    const policyRows = await prisma.$queryRawUnsafe("SELECT push_daily_limit, min_gap_hours, cafe_cooldown_hours FROM marketing_policy WHERE id='global'");
    const p = policyRows[0] || { push_daily_limit: 4, min_gap_hours: 4, cafe_cooldown_hours: 240 };
    const lookbackHours = Math.max(Number(p.cafe_cooldown_hours) || 240, Number(p.min_gap_hours) || 4, 24);

    const params = [cafeId, dayStart, currentNow, lookbackHours];
    const filterSql = buildAudienceFilterClauses(audience, '$1', params);

    const rows = await prisma.$queryRawUnsafe(`
      WITH exp_stats AS (
        SELECT
          e.customer_id,
          COUNT(*) FILTER (WHERE e.sent_at >= $2)::int AS daily_sends,
          MAX(e.sent_at) AS last_send,
          MAX(e.sent_at) FILTER (WHERE e.cafe_id = $1) AS last_cafe_send
        FROM marketing_exposures e
        WHERE e.channel = 'push'
          AND e.sent_at >= $3::timestamptz - ($4::int * INTERVAL '1 hour')
        GROUP BY e.customer_id
      ),
      active_devices AS (
        SELECT DISTINCT customer_id
        FROM customer_push_devices
        WHERE enabled = TRUE
      ),
      reasons AS (
        SELECT CASE
          WHEN COALESCE(mp.marketing_consent, FALSE) = FALSE THEN 'EXCLUDED_NO_MARKETING_CONSENT'
          WHEN ad.customer_id IS NULL THEN 'EXCLUDED_INVALID_DEVICE'
          WHEN COALESCE(es.daily_sends, 0) >= pol.push_daily_limit THEN 'EXCLUDED_DAILY_LIMIT'
          WHEN es.last_send > $3::timestamptz - (pol.min_gap_hours * INTERVAL '1 hour') THEN 'EXCLUDED_MINIMUM_GAP'
          WHEN es.last_cafe_send > $3::timestamptz - (pol.cafe_cooldown_hours * INTERVAL '1 hour') THEN 'EXCLUDED_CAFE_COOLDOWN'
          ELSE 'ELIGIBLE'
        END AS reason
        FROM customer_accounts ca
        LEFT JOIN customer_marketing_preferences mp ON mp.customer_id = ca.id
        LEFT JOIN active_devices ad ON ad.customer_id = ca.id
        LEFT JOIN exp_stats es ON es.customer_id = ca.id
        CROSS JOIN marketing_policy pol
        WHERE pol.id = 'global'
          AND ca.status = 'active'
          AND ca.deleted_at IS NULL
          ${filterSql}
      )
      SELECT reason AS "reasonCode", COUNT(*)::int AS count FROM reasons GROUP BY reason ORDER BY reason
    `, ...params);
    return Object.fromEntries(rows.map((row) => [row.reasonCode, row.count]));
  }

  function validatePlanInput({ campaignIds, cairoDate }) {
    if (!Array.isArray(campaignIds) || campaignIds.length === 0 || campaignIds.length > 50) {
      throw new TypeError('Select between 1 and 50 campaigns for cohort planning.');
    }
    const dateSeed = cairoDate || getCairoDayBounds(now()).localDate;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateSeed)) throw new TypeError('cairoDate must use YYYY-MM-DD.');
    return { campaignIds: [...new Set(campaignIds)], dateSeed, dayAnchor: new Date(`${dateSeed}T12:00:00.000Z`) };
  }

  async function readPlanInputs(db, parsed) {
    const policyRows = await db.$queryRawUnsafe(`
      SELECT timezone,push_daily_limit AS "pushDailyLimit",min_gap_hours AS "minGapHours",
        cafe_cooldown_hours AS "cafeCooldownHours",cohort_windows_per_day AS "cohortWindowsPerDay",
        in_app_cooldown_hours AS "inAppCooldownHours",nearby_radius_meters AS "nearbyRadiusMeters",enabled,version
      FROM marketing_policy WHERE id='global'
    `);
    if (!policyRows.length) throw new Error('Marketing policy is not initialized.');
    const policy = normalizeMarketingPolicy(policyRows[0]);
    const windows = Array.from({ length: policy.cohortWindowsPerDay }, (_, index) =>
      getCohortWindow(parsed.dayAnchor, index + 1, policy.cohortWindowsPerDay));
    const windowIds = windows.map((window) => window.id);
    const campaigns = await db.$queryRawUnsafe(`
      SELECT id,cafe_id AS "cafeId",kind,status,priority,approved_at AS "approvedAt",
        scheduled_at AS "scheduledAt",window_start AS "windowStart",expires_at AS "expiresAt"
      FROM marketing_campaigns WHERE id=ANY($1::text[])
        AND status IN ('draft','audience_preview','cohort_plan_proposed','pending_approval','scheduled','running')
    `, parsed.campaignIds);
    if (!campaigns.length) throw Object.assign(new Error('No selectable campaigns were found.'), { statusCode: 404 });
    const rawCandidateRows = await db.$queryRawUnsafe(`
      SELECT DISTINCT ca.id AS "customerId",mc.id AS "campaignId",mc.cafe_id AS "cafeId",
        (f.customer_id IS NOT NULL) AS "isFavoriteCafe",mc.priority
      FROM marketing_campaigns mc
      JOIN customer_accounts ca ON ca.status='active' AND ca.deleted_at IS NULL
      JOIN customer_marketing_preferences mp ON mp.customer_id=ca.id AND mp.marketing_consent=TRUE
      JOIN customer_push_devices d ON d.customer_id=ca.id AND d.enabled=TRUE
      LEFT JOIN customer_favorite_cafes f ON f.customer_id=ca.id AND (
        f.cafe_id=mc.cafe_id OR (mc.cafe_id IS NULL AND EXISTS (
          SELECT 1 FROM campaign_recipients cr_fav
          JOIN campaign_recipient_offers cro ON cro.recipient_id=cr_fav.id
          WHERE cr_fav.campaign_id=mc.id AND cr_fav.customer_id=ca.id AND cro.cafe_id=f.cafe_id
        ))
      )
      WHERE mc.id=ANY($1::text[]) AND mc.status IN ('draft','audience_preview','cohort_plan_proposed','pending_approval','scheduled','running')
        AND (mc.cafe_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM cafe_suspensions s WHERE s.cafe_id=mc.cafe_id AND s.lifted_at IS NULL
        ))
        AND (mc.expires_at IS NULL OR mc.expires_at > $2)
        AND (mc.window_start IS NULL OR mc.window_start < $3)
        AND (mc.audience->>'platform' IS NULL OR mc.audience->>'platform' = 'all' OR d.platform = mc.audience->>'platform')
        AND (mc.audience->>'registeredWithinDays' IS NULL OR ca.created_at >= NOW() - ((mc.audience->>'registeredWithinDays')::int * INTERVAL '1 day'))
        AND (
          mc.audience->>'cafeRelation' IS NULL OR mc.audience->>'cafeRelation' = 'all'
          OR (mc.audience->>'cafeRelation' = 'ordered_from_cafe' AND EXISTS(
            SELECT 1 FROM orders o WHERE o."customerPhone" = ca.phone_number AND o."cafeId" = mc.cafe_id AND o.status NOT IN ('cancelled','rejected')
          ))
          OR (mc.audience->>'cafeRelation' = 'never_ordered_from_cafe' AND NOT EXISTS(
            SELECT 1 FROM orders o WHERE o."customerPhone" = ca.phone_number AND o."cafeId" = mc.cafe_id AND o.status NOT IN ('cancelled','rejected')
          ))
        )
        AND (mc.audience->>'inactiveDays' IS NULL OR NOT EXISTS(
          SELECT 1 FROM orders o WHERE o."customerPhone" = ca.phone_number AND o."cafeId" = mc.cafe_id AND o.status NOT IN ('cancelled','rejected')
            AND o."createdAt" >= NOW() - ((mc.audience->>'inactiveDays')::int * INTERVAL '1 day')
        ))
        AND (mc.audience->>'minOrdersCount' IS NULL OR (
          SELECT COUNT(*) FROM orders o WHERE o."customerPhone" = ca.phone_number AND o."cafeId" = mc.cafe_id AND o.status NOT IN ('cancelled','rejected')
        ) >= (mc.audience->>'minOrdersCount')::int)
        AND NOT EXISTS (
          SELECT 1 FROM customer_cafe_marketing_preferences cmp
          WHERE cmp.customer_id=ca.id AND cmp.cafe_id=mc.cafe_id AND cmp.muted=TRUE
        )
        AND NOT EXISTS (
          SELECT 1 FROM campaign_recipients locked
          WHERE locked.customer_id=ca.id AND locked.cohort_window_id=ANY($4::text[])
            AND locked.status <> 'superseded'
        )
      ORDER BY (f.customer_id IS NOT NULL) DESC, mc.priority ASC, ca.id ASC
      LIMIT 50001
    `, parsed.campaignIds, windows[0].start, windows[windows.length - 1].end, windowIds);
    const candidateRowsTruncated = rawCandidateRows.length > 50000;
    const candidateRows = candidateRowsTruncated ? rawCandidateRows.slice(0, 50000) : rawCandidateRows;
    const candidateCustomerIds = [...new Set(candidateRows.map((r) => r.customerId).filter(Boolean))];
    const lookbackHours = Math.max(policy.cafeCooldownHours || 240, policy.minGapHours || 4, 24);
    const gapCutoff = new Date(windows[0].start.getTime() - (policy.minGapHours || 4) * 3600000);
    // Pre-aggregate historical 90-day exposures per (customer_id, cafe_id) in SQL so Node.js RAM stays bounded
    const activities = candidateCustomerIds.length
      ? await db.$queryRawUnsafe(`
          SELECT e.customer_id AS "customerId", e.cafe_id AS "cafeId", MAX(e.sent_at) AS at
          FROM marketing_exposures e
          WHERE e.channel='push' AND e.sent_at IS NOT NULL
            AND e.customer_id = ANY($3::text[])
            AND e.sent_at >= NOW() - ($2::int * INTERVAL '1 hour')
            AND e.sent_at < $4::timestamptz
          GROUP BY e.customer_id, e.cafe_id
          UNION ALL
          SELECT e.customer_id AS "customerId", e.cafe_id AS "cafeId", e.sent_at AS at
          FROM marketing_exposures e
          WHERE e.channel='push' AND e.sent_at IS NOT NULL
            AND e.customer_id = ANY($3::text[])
            AND e.sent_at >= $4::timestamptz
          UNION ALL
          SELECT r.customer_id,c.cafe_id,COALESCE(r.planned_send_at,r.created_at) AS at
          FROM campaign_recipients r JOIN marketing_campaigns c ON c.id=r.campaign_id
          WHERE r.status IN ('proposed','queued','reserved','sending')
            AND r.customer_id = ANY($3::text[])
            AND COALESCE(r.planned_send_at,r.created_at) >= NOW() - ($2::int * INTERVAL '1 hour')
            AND (r.cohort_window_id=ANY($1::text[]) OR c.approved_at IS NOT NULL)
            AND NOT (r.cohort_window_id=ANY($1::text[]) AND r.status IN ('proposed','queued'))
        `, windowIds, lookbackHours, candidateCustomerIds, gapCutoff)
      : [];
    const occupiedRows = await db.$queryRawUnsafe(`
      SELECT campaign_id AS "campaignId",customer_id AS "customerId",cohort_window_id AS "cohortWindowId"
      FROM campaign_recipients WHERE campaign_id=ANY($1::text[])
    `, parsed.campaignIds);
    const campaignCustomerWindows = new Map();
    for (const row of occupiedRows) {
      const key = `${row.campaignId}\u0000${row.customerId}`;
      const values = campaignCustomerWindows.get(key) || [];
      values.push(row.cohortWindowId);
      campaignCustomerWindows.set(key, values);
    }
    const versionRows = await db.$queryRawUnsafe(
      'SELECT cohort_window_id AS "windowId", COALESCE(MAX(plan_version),0)::int AS version FROM campaign_recipients WHERE cohort_window_id=ANY($1::text[]) GROUP BY cohort_window_id',
      windowIds,
    );
    const versionMap = new Map(versionRows.map((r) => [r.windowId, Number(r.version || 0)]));
    const planVersions = Object.fromEntries(windowIds.map((windowId) => [windowId, (versionMap.get(windowId) || 0) + 1]));
    return { policy, windows, windowIds, campaigns, candidateRows, candidateRowsTruncated, activities, planVersions, campaignCustomerWindows };
  }

  function makeCohortPlan(inputs, { weights = {}, caps = {}, exclusions = [] } = {}) {
    const plan = planDayCohorts({
      ...inputs,
      candidateRows: inputs.policy.enabled ? inputs.candidateRows : [],
      weights,
      caps,
      exclusions,
    });
    const countsByWindow = Object.fromEntries(inputs.windowIds.map((id) => [id, 0]));
    for (const row of plan.assignments) countsByWindow[row.cohortWindowId] = (countsByWindow[row.cohortWindowId] || 0) + 1;
    return {
      cairoDate: inputs.windows[0]?.localDate,
      windows: inputs.windows.map(({ id, start, end }) => ({ id, start, end, planVersion: inputs.planVersions[id] })),
      countsByCafe: plan.countsByCafe,
      countsByWindow,
      recipientCount: plan.assignments.length,
      expectedRecipientCount: plan.assignments.length,
      truncated: Boolean(inputs.candidateRowsTruncated),
      approvalRequired: true,
      previewRecipients: plan.assignments.slice(0, 50),
      excludedCount: Math.max(0, new Set(inputs.candidateRows.map((row) => row.customerId)).size - new Set(plan.assignments.map((row) => row.customerId)).size),
      assignments: plan.assignments,
    };
  }

  async function previewCohortPlan(input) {
    const parsed = validatePlanInput(input);
    const { assignments, ...preview } = makeCohortPlan(await readPlanInputs(prisma, parsed), input);
    return preview;
  }

  async function saveCohortPlan(input, adminId = null) {
    const parsed = validatePlanInput(input);
    const saved = await prisma.$transaction(async (tx) => {
      const policyRows = await tx.$queryRawUnsafe("SELECT cohort_windows_per_day AS \"cohortWindowsPerDay\" FROM marketing_policy WHERE id='global'");
      if (!policyRows.length) throw new Error('Marketing policy is not initialized.');
      const windowIds = Array.from({ length: policyRows[0].cohortWindowsPerDay }, (_, index) =>
        getCohortWindow(parsed.dayAnchor, index + 1, policyRows[0].cohortWindowsPerDay).id);
      for (const windowId of [...windowIds].sort()) {
        await tx.$queryRawUnsafe('SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext($1)::bigint)) AS window_lock', windowId);
      }
      await tx.$executeRawUnsafe(`
        UPDATE campaign_recipients SET status='superseded',reason_code='REPLANNED'
        WHERE cohort_window_id=ANY($1::text[]) AND status IN ('proposed','queued','skipped','failed')
      `, windowIds);
      await tx.$executeRawUnsafe(`
        UPDATE marketing_campaigns SET status='cohort_plan_proposed',approved_at=NULL,approved_by=NULL,updated_at=$2
        WHERE id IN (SELECT DISTINCT campaign_id FROM campaign_recipients
          WHERE cohort_window_id=ANY($1::text[]) AND status='superseded')
          AND status NOT IN ('cancelled','completed','expired')
      `, windowIds, now());
      const result = makeCohortPlan(await readPlanInputs(tx, parsed), input);
      if (result.truncated && !input.allowTruncated) {
        throw Object.assign(
          new Error('الجمهور المؤهل يتجاوز الحد الأقصى للتخطيط (50,000 صف). يرجى تضييق الفلاتر أو تأكيد حفظ الخطة الجزئية.'),
          { statusCode: 409, code: 'COHORT_PLAN_TRUNCATED', truncated: true },
        );
      }
      if (!result.assignments.length) {
        throw Object.assign(new Error('No recipients meet the consent and delivery limits for this plan.'), { statusCode: 409 });
      }
      const recipientRows = result.assignments.map((assignment) => ({ id: randomUUID(), ...assignment }));
      const CHUNK_SIZE = 2000;
      for (let i = 0; i < recipientRows.length; i += CHUNK_SIZE) {
        const chunk = recipientRows.slice(i, i + CHUNK_SIZE);
        await tx.$executeRawUnsafe(`
          INSERT INTO campaign_recipients(id,campaign_id,customer_id,cohort_window_id,plan_version,planned_send_at,status)
          SELECT id,campaign_id,customer_id,cohort_window_id,plan_version,planned_send_at,status
          FROM jsonb_to_recordset($1::jsonb) AS x(
            id text,campaign_id text,customer_id text,cohort_window_id text,
            plan_version integer,planned_send_at timestamptz,status text
          )
          ON CONFLICT (cohort_window_id, customer_id) WHERE status <> 'superseded'
          DO NOTHING
        `, JSON.stringify(chunk.map((row) => ({
          id: row.id, campaign_id: row.campaignId, customer_id: row.customerId,
          cohort_window_id: row.cohortWindowId, plan_version: row.planVersion,
          planned_send_at: row.plannedSendAt.toISOString(), status: row.status,
        }))));
      }
      const campaignIds = [...new Set(recipientRows.map((row) => row.campaignId))];
      for (const campaignId of campaignIds) {
        await tx.$executeRawUnsafe(`
          UPDATE marketing_campaigns SET status='cohort_plan_proposed',approved_at=NULL,approved_by=NULL,updated_at=$2
          WHERE id=$1 AND status IN ('draft','audience_preview','cohort_plan_proposed','pending_approval','scheduled','running')
        `, campaignId, now());
        await tx.$executeRawUnsafe(`
          INSERT INTO campaign_state_history(id,campaign_id,actor_id,action,campaign_version,created_at)
          SELECT $1,id,$2,'cohort_plan_proposed',version,$3 FROM marketing_campaigns WHERE id=$4
        `, randomUUID(), adminId, now(), campaignId);
      }
      const { assignments, ...response } = result;
      return response;
    });
    await invalidateCampaignsListCache();
    return saved;
  }

  async function approveCampaign(campaignId, adminId) {
    const approved = await prisma.$transaction(async (tx) => {
      const recipientCount = await tx.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS count FROM campaign_recipients WHERE campaign_id=$1 AND status='proposed'
      `, campaignId);
      if (!recipientCount[0]?.count) throw Object.assign(new Error('Generate a cohort plan before approval.'), { statusCode: 409 });
      const rows = await tx.$queryRawUnsafe(`
        UPDATE marketing_campaigns SET status='scheduled',approved_by=$2,approved_at=$3,updated_at=$3
        WHERE id=$1 AND status='cohort_plan_proposed'
        RETURNING id,status,version,scheduled_at AS "scheduledAt"
      `, campaignId, adminId, now());
      if (!rows.length) throw Object.assign(new Error('Campaign is not awaiting approval.'), { statusCode: 409 });
      await tx.$executeRawUnsafe(`
        UPDATE campaign_recipients SET status='queued'
        WHERE campaign_id=$1 AND status='proposed'
      `, campaignId);
      await tx.$executeRawUnsafe(`
        INSERT INTO campaign_state_history(id,campaign_id,actor_id,action,campaign_version,created_at)
        VALUES($1,$2,$3,'approved_and_scheduled',$4,$5)
      `, randomUUID(), campaignId, adminId, rows[0].version, now());
      return { ...rows[0], recipientCount: recipientCount[0].count };
    });
    await invalidateCampaignsListCache();
    return approved;
  }

  async function setCampaignState(campaignId, action, adminId, reason = null) {
    const allowed = { pause: ['scheduled', 'running'], resume: ['paused'], cancel: ['draft', 'audience_preview', 'cohort_plan_proposed', 'pending_approval', 'scheduled', 'running', 'paused'] };
    const target = { pause: 'paused', resume: 'scheduled', cancel: 'cancelled' }[action];
    if (!target) throw new TypeError('Campaign action is invalid.');
    const updated = await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe(`
        UPDATE marketing_campaigns SET status=$2,updated_at=$3
        WHERE id=$1 AND status=ANY($4::text[])
        RETURNING id,status,version
      `, campaignId, target, now(), allowed[action]);
      if (!rows.length) throw Object.assign(new Error('Campaign state does not allow this action.'), { statusCode: 409 });
      if (action === 'cancel') await tx.$executeRawUnsafe(`
        UPDATE campaign_recipients SET status='skipped',reason_code='CAMPAIGN_CANCELLED'
        WHERE campaign_id=$1 AND status IN ('proposed','queued','deferred')
      `, campaignId);
      await tx.$executeRawUnsafe(`
        INSERT INTO campaign_state_history(id,campaign_id,actor_id,action,reason,campaign_version,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7)
      `, randomUUID(), campaignId, adminId, action, reason, rows[0].version, now());
      return rows[0];
    });
    await invalidateCampaignsListCache();
    return updated;
  }

  async function deleteCampaign(campaignId) {
    if (typeof campaignId !== 'string' || !campaignId.trim()) {
      throw Object.assign(new Error('Campaign ID is required.'), { statusCode: 400 });
    }
    const deleted = await prisma.$transaction(async (tx) => {
      const existing = await tx.$queryRawUnsafe('SELECT id FROM marketing_campaigns WHERE id=$1 FOR UPDATE', campaignId);
      if (!existing.length) throw Object.assign(new Error('Campaign not found.'), { statusCode: 404 });

      await tx.$executeRawUnsafe('UPDATE marketing_exposures SET campaign_id=NULL WHERE campaign_id=$1', campaignId);
      await tx.$executeRawUnsafe(`
        DELETE FROM delivery_attempts
        WHERE recipient_id IN (SELECT id FROM campaign_recipients WHERE campaign_id=$1)
      `, campaignId);
      await tx.$executeRawUnsafe('DELETE FROM campaign_recipients WHERE campaign_id=$1', campaignId);
      await tx.$executeRawUnsafe('DELETE FROM campaign_state_history WHERE campaign_id=$1', campaignId);
      await tx.$executeRawUnsafe('DELETE FROM marketing_campaigns WHERE id=$1', campaignId);
      return { id: campaignId, deleted: true };
    });
    await invalidateCampaignsListCache();
    return deleted;
  }

  async function getCampaignRecipients(campaignId, { page = 1, pageSize = 50, status = 'ALL' } = {}) {
    const campaignRows = await prisma.$queryRawUnsafe('SELECT id, cafe_id AS "cafeId" FROM marketing_campaigns WHERE id=$1', campaignId);
    if (!campaignRows.length) throw Object.assign(new Error('Campaign not found.'), { statusCode: 404 });
    const cafeId = campaignRows[0].cafeId;
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safePageSize = Math.min(200, Math.max(10, Number.parseInt(pageSize, 10) || 50));
    const offset = (safePage - 1) * safePageSize;
    const statusFilter = typeof status === 'string' && status !== 'ALL' ? status.trim() : null;

    const params = [campaignId, cafeId, safePageSize, offset];
    const statusSql = statusFilter ? `AND r.status = $${params.push(statusFilter)}` : '';

    const [items, countRows] = await Promise.all([
      prisma.$queryRawUnsafe(`
        SELECT 
          r.id,
          r.customer_id AS "customerId",
          ca.full_name AS "customerName",
          ca.phone_number AS "customerPhone",
          r.status,
          r.reason_code AS "reasonCode",
          r.cohort_window_id AS "cohortWindowId",
          r.planned_send_at AS "plannedSendAt",
          r.created_at AS "createdAt",
          EXISTS(
            SELECT 1 FROM orders o
            WHERE o."customerPhone" = ca.phone_number
              AND o."cafeId" = $2
              AND o.status NOT IN ('cancelled', 'rejected')
              AND o."createdAt" >= (COALESCE(r.reserved_at, r.created_at) - INTERVAL '5 minutes')
              AND o."createdAt" <= (COALESCE(r.reserved_at, r.created_at) + INTERVAL '4 hours')
          ) AS "hasOrderedWithin4h",
          (
            SELECT json_build_object(
              'orderId', o.id,
              'total', o.total,
              'status', o.status,
              'createdAt', o."createdAt"
            )
            FROM orders o
            WHERE o."customerPhone" = ca.phone_number
              AND o."cafeId" = $2
              AND o.status NOT IN ('cancelled', 'rejected')
              AND o."createdAt" >= (COALESCE(r.reserved_at, r.created_at) - INTERVAL '5 minutes')
              AND o."createdAt" <= (COALESCE(r.reserved_at, r.created_at) + INTERVAL '4 hours')
            ORDER BY o."createdAt" ASC LIMIT 1
          ) AS "attributedOrder"
        FROM campaign_recipients r
        JOIN customer_accounts ca ON ca.id = r.customer_id
        WHERE r.campaign_id = $1 AND r.status <> 'superseded' ${statusSql}
        ORDER BY r.planned_send_at DESC NULLS LAST, r.created_at DESC
        LIMIT $3 OFFSET $4
      `, ...params),
      prisma.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS total
        FROM campaign_recipients r
        WHERE r.campaign_id = $1 AND r.status <> 'superseded'
          ${statusFilter ? 'AND r.status = $2' : ''}
      `, ...(statusFilter ? [campaignId, statusFilter] : [campaignId])),
    ]);
    return {
      items,
      total: countRows[0]?.total || 0,
      page: safePage,
      pageSize: safePageSize,
    };
  }

  return {
    listCampaigns, createDraft, updateDraft, previewAudience, estimateAudienceCount,
    previewCohortPlan, saveCohortPlan, approveCampaign, setCampaignState, deleteCampaign,
    getCampaignRecipients,
  };
}
