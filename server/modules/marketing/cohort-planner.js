import { createHash } from 'node:crypto';

const ACTIVE_CAMPAIGN_STATUSES = new Set([
  'draft', 'audience_preview', 'cohort_plan_proposed', 'pending_approval', 'scheduled', 'running',
]);
const ACTIVE_RECIPIENT_STATUSES = new Set(['proposed', 'queued', 'reserved', 'sending']);

function stableHash(...parts) {
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

function timeValue(value) {
  if (value == null) return null;
  const parsed = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function isWithinCooldown(activityAt, at, hours) {
  const activityTime = timeValue(activityAt);
  const referenceTime = timeValue(at);
  return activityTime !== null && referenceTime !== null &&
    referenceTime - activityTime < hours * 60 * 60 * 1000;
}

export function planDayCohorts({
  campaigns = [],
  candidateRows = [],
  windows = [],
  activities = [],
  policy = {},
  weights = {},
  caps = {},
  exclusions = [],
  planVersion = 1,
  planVersions = {},
  campaignCustomerWindows = new Map(),
} = {}) {
  const cooldownHours = Number.isInteger(policy.cafeCooldownHours) ? policy.cafeCooldownHours : 240;
  const dailyLimit = Number.isInteger(policy.pushDailyLimit) ? policy.pushDailyLimit : 4;
  const minGapHours = Number.isInteger(policy.minGapHours) ? policy.minGapHours : 4;
  const excludedCafes = new Set(exclusions);
  const eligibleCampaigns = new Map(campaigns
    .filter((campaign) => ACTIVE_CAMPAIGN_STATUSES.has(campaign.status) && !excludedCafes.has(campaign.cafeId))
    .map((campaign) => [campaign.id, campaign]));
  const candidatesByCustomer = new Map();
  for (const row of candidateRows) {
    const campaign = eligibleCampaigns.get(row.campaignId);
    if (!campaign || !row.customerId || campaign.cafeId !== row.cafeId) continue;
    if (!candidatesByCustomer.has(row.customerId)) candidatesByCustomer.set(row.customerId, []);
    candidatesByCustomer.get(row.customerId).push({ ...row, campaign });
  }

  const lastCafeActivity = new Map();
  const anyActivity = new Map();
  const dayCounts = new Map();
  const sortedWindows = [...windows].sort((a, b) => a.ordinal - b.ordinal);
  const dayStart = sortedWindows.length ? new Date(sortedWindows[0].start).getTime() : -Infinity;
  const dayEnd = sortedWindows.length ? new Date(sortedWindows[sortedWindows.length - 1].end).getTime() : Infinity;
  for (const activity of activities) {
    const at = timeValue(activity.at ?? activity.plannedSendAt ?? activity.sentAt ?? activity.servedAt);
    if (at === null || !activity.customerId) continue;
    if (!anyActivity.has(activity.customerId)) anyActivity.set(activity.customerId, []);
    anyActivity.get(activity.customerId).push(at);
    if (at >= dayStart && at < dayEnd) dayCounts.set(activity.customerId, (dayCounts.get(activity.customerId) || 0) + 1);
    if (!activity.cafeId) continue;
    const key = `${activity.customerId}\u0000${activity.cafeId}`;
    if (!lastCafeActivity.has(key) || lastCafeActivity.get(key) < at) lastCafeActivity.set(key, at);
  }

  const assignments = [];
  const countsByCafe = {};
  const plannedCampaignCustomers = new Set();
  for (const window of sortedWindows) {
    const start = new Date(window.start);
    const end = new Date(window.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) continue;
    const date = window.localDate || window.id.split(':')[0];
    const users = [...candidatesByCustomer.keys()].sort((left, right) => {
      const leftAny = Math.max(-Infinity, ...(anyActivity.get(left) || []));
      const rightAny = Math.max(-Infinity, ...(anyActivity.get(right) || []));
      return leftAny - rightAny || stableHash(left, date, window.id).localeCompare(stableHash(right, date, window.id));
    });
    const windowCafeCounts = new Map();
    const selectedCustomers = new Set();
    let windowAssignmentIndex = 0;
    for (const customerId of users) {
      if (selectedCustomers.has(customerId)) continue;
      const duration = end.getTime() - start.getTime();
      const slotOffset = Math.min(
        (windowAssignmentIndex / Math.max(1, users.length)) * duration,
        Math.max(0, duration - 1),
      );
      const plannedSendAt = new Date(start.getTime() + slotOffset);
      const plannedAt = plannedSendAt.getTime();
      const customerActivity = anyActivity.get(customerId) || [];
      if ((dayCounts.get(customerId) || 0) >= dailyLimit || customerActivity.some((at) => Math.abs(plannedAt - at) < minGapHours * 3600000)) continue;
      const possible = candidatesByCustomer.get(customerId)
        .filter(({ cafeId, campaignId }) => {
          if (isWithinCooldown(lastCafeActivity.get(`${customerId}\u0000${cafeId}`), start, cooldownHours)) return false;
          if (plannedCampaignCustomers.has(`${campaignId}\u0000${customerId}`)) return false;
          const priorWindows = campaignCustomerWindows.get(`${campaignId}\u0000${customerId}`) || [];
          return priorWindows.length === 0 || priorWindows.every((windowId) => windowId === window.id);
        })
        .sort((a, b) => {
          if (Boolean(a.isFavoriteCafe) !== Boolean(b.isFavoriteCafe)) return a.isFavoriteCafe ? -1 : 1;
          const leftKey = `${customerId}\u0000${a.cafeId}`;
          const rightKey = `${customerId}\u0000${b.cafeId}`;
          const leftLoyalty = a.campaign.kind === 'loyalty_reminder' ? 0 : 1;
          const rightLoyalty = b.campaign.kind === 'loyalty_reminder' ? 0 : 1;
          if (leftLoyalty !== rightLoyalty) return leftLoyalty - rightLoyalty;
          const leftWeight = Number(weights[a.cafeId]) > 0 ? Number(weights[a.cafeId]) : 1;
          const rightWeight = Number(weights[b.cafeId]) > 0 ? Number(weights[b.cafeId]) : 1;
          const leftLoad = (windowCafeCounts.get(a.cafeId) || 0) / leftWeight;
          const rightLoad = (windowCafeCounts.get(b.cafeId) || 0) / rightWeight;
          if (leftLoad !== rightLoad) return leftLoad - rightLoad;
          const leftLast = lastCafeActivity.get(leftKey) ?? -Infinity;
          const rightLast = lastCafeActivity.get(rightKey) ?? -Infinity;
          if (leftLast !== rightLast) return leftLast - rightLast;
          if (a.campaign.priority !== b.campaign.priority) return a.campaign.priority - b.campaign.priority;
          return stableHash(customerId, date, window.id, a.cafeId).localeCompare(
            stableHash(customerId, date, window.id, b.cafeId),
          );
        });
      const selected = possible.find(({ cafeId }) => {
        const cap = caps[cafeId];
        return cap == null || (windowCafeCounts.get(cafeId) || 0) < cap;
      });
      if (!selected) continue;
      selectedCustomers.add(customerId);
      windowAssignmentIndex += 1;
      dayCounts.set(customerId, (dayCounts.get(customerId) || 0) + 1);
      customerActivity.push(plannedAt);
      anyActivity.set(customerId, customerActivity);
      plannedCampaignCustomers.add(`${selected.campaignId}\u0000${customerId}`);
      const cafeId = selected.cafeId;
      const count = windowCafeCounts.get(cafeId) || 0;
      windowCafeCounts.set(cafeId, count + 1);
      countsByCafe[cafeId] = (countsByCafe[cafeId] || 0) + 1;
      assignments.push({
        customerId,
        campaignId: selected.campaignId,
        cafeId,
        cohortWindowId: window.id,
        planVersion: planVersions[window.id] ?? planVersion,
        plannedSendAt,
        status: 'proposed',
      });
      const activityKey = `${customerId}\u0000${cafeId}`;
      lastCafeActivity.set(activityKey, plannedSendAt.getTime());
    }
  }
  return { assignments, countsByCafe };
}

export { ACTIVE_RECIPIENT_STATUSES };
