import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketingCampaignService, validateCampaignDraft } from '../modules/marketing/campaign.service.js';

test('campaign draft accepts the supported consented-push audience', () => {
  const result = validateCampaignDraft({
    cafeId: 'cafe-1', title: 'عرض اليوم', body: 'خصم على القهوة',
    audience: { type: 'consented_push_users' },
  });
  assert.equal(result.cafeId, 'cafe-1');
  assert.equal(result.audience.type, 'consented_push_users');
});

test('campaign draft rejects unsafe audience selectors and incomplete content', () => {
  assert.throws(() => validateCampaignDraft({ cafeId: 'c1', title: 'خصم', body: 'رسالة', audience: { sql: 'DROP TABLE users' } }), /audience/i);
  assert.throws(() => validateCampaignDraft({ cafeId: 'c1', title: '', body: 'رسالة' }), /title/i);
  assert.throws(() => validateCampaignDraft({ cafeId: 'c1', title: 'خصم', body: '' }), /body/i);
});

test('campaign draft enforces the documented message and schedule bounds', () => {
  assert.throws(() => validateCampaignDraft({ cafeId: 'c1', title: 'x'.repeat(161), body: 'رسالة' }), /160/);
  assert.throws(() => validateCampaignDraft({ cafeId: 'c1', title: 'خصم', body: 'رسالة', expiresAt: '2026-11-21T00:00:00Z', windowStart: '2026-11-22T00:00:00Z' }), /expires/i);
});

test('campaign draft rejects media URLs outside the approved HTTPS or local-upload forms', () => {
  assert.throws(() => validateCampaignDraft({
    cafeId: 'c1', title: 'خصم', body: 'رسالة', imageUrl: 'javascript:alert(1)',
  }), /image|media|URL/i);
});

test('cohort preview computes expected recipients without opening a transaction or writing', async () => {
  const writes = [];
  const prisma = {
    async $transaction() { throw new Error('preview must not start a transaction'); },
    async $executeRawUnsafe(sql) { writes.push(sql); throw new Error('preview must not write'); },
    async $queryRawUnsafe(sql, ...params) {
      if (sql.includes('FROM marketing_policy')) return [{
        timezone: 'Africa/Cairo', pushDailyLimit: 4, minGapHours: 4, cafeCooldownHours: 240,
        cohortWindowsPerDay: 4, inAppCooldownHours: 24, nearbyRadiusMeters: 200, enabled: true, version: 1,
      }];
      if (sql.includes('FROM marketing_campaigns WHERE id=ANY')) return [{
        id: 'campaign-1', cafeId: 'cafe-1', kind: 'scheduled_offer', status: 'draft', priority: 10,
      }];
      if (sql.includes('JOIN customer_accounts')) return [{ customerId: 'customer-1', campaignId: 'campaign-1', cafeId: 'cafe-1' }];
      if (sql.includes('FROM campaign_recipients WHERE campaign_id=ANY')) return [];
      if (sql.includes('MAX(plan_version)')) {
        const versions = { '2026-11-22:1': 4, '2026-11-22:2': 1, '2026-11-22:3': 6, '2026-11-22:4': 0 };
        return (Array.isArray(params[0]) ? params[0] : [params[0]]).map((windowId) => ({
          windowId,
          version: versions[windowId] || 0,
        }));
      }
      return [];
    },
  };
  const service = createMarketingCampaignService({ prisma, now: () => new Date('2026-11-22T00:00:00Z') });
  const result = await service.previewCohortPlan({ campaignIds: ['campaign-1'], cairoDate: '2026-11-22' });
  assert.equal(result.expectedRecipientCount, 1);
  assert.equal(result.approvalRequired, true);
  assert.deepEqual(result.windows.map((window) => window.planVersion), [5, 2, 7, 1]);
  assert.deepEqual(writes, []);
});

test('campaign draft validates optional audience targeting filters', () => {
  const result = validateCampaignDraft({
    cafeId: 'cafe-1',
    title: 'عرض خاص',
    body: 'خصم VIP',
    audience: {
      type: 'consented_push_users',
      cafeRelation: 'ordered_from_cafe',
      inactiveDays: 14,
      minOrdersCount: 3,
      platform: 'android',
      registeredWithinDays: 30,
    },
  });
  assert.equal(result.audience.cafeRelation, 'ordered_from_cafe');
  assert.equal(result.audience.inactiveDays, 14);
  assert.equal(result.audience.minOrdersCount, 3);
  assert.equal(result.audience.platform, 'android');
  assert.equal(result.audience.registeredWithinDays, 30);

  assert.throws(() => validateCampaignDraft({
    cafeId: 'c1', title: 't', body: 'b',
    audience: { type: 'consented_push_users', platform: 'windows' },
  }), /platform/i);
  assert.throws(() => validateCampaignDraft({
    cafeId: 'c1', title: 't', body: 'b',
    audience: { type: 'consented_push_users', inactiveDays: 999 },
  }), /inactiveDays/i);
});
