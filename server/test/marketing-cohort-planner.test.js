import test from 'node:test';
import assert from 'node:assert/strict';
import { planDayCohorts } from '../modules/marketing/cohort-planner.js';

test('four windows in one Cairo day never assign a customer the same cafe twice', () => {
  const campaigns = ['cafe-a', 'cafe-b', 'cafe-c', 'cafe-d'].map((cafeId) => ({
    id: `campaign-${cafeId}`, cafeId, kind: 'scheduled_offer', status: 'draft', priority: 100,
  }));
  const candidateRows = campaigns.map((campaign) => ({ customerId: 'customer-1', campaignId: campaign.id, cafeId: campaign.cafeId }));
  const result = planDayCohorts({
    campaigns,
    candidateRows,
    windows: [1, 2, 3, 4].map((ordinal) => ({ id: `2026-11-22:${ordinal}`, ordinal, start: new Date(Date.UTC(2026, 10, 22, ordinal * 6)), end: new Date(Date.UTC(2026, 10, 22, ordinal * 6 + 6)) })),
    policy: { cafeCooldownHours: 240 },
    now: new Date('2026-11-22T00:00:00Z'),
  });
  assert.equal(result.assignments.length, 4);
  assert.equal(new Set(result.assignments.map((row) => row.cafeId)).size, 4);
});

test('cohort assignments are disjoint and distribute users across available cafes', () => {
  const campaigns = ['cafe-a', 'cafe-b'].map((cafeId) => ({ id: cafeId, cafeId, kind: 'scheduled_offer', status: 'draft', priority: 100 }));
  const candidateRows = ['user-1', 'user-2', 'user-3', 'user-4'].flatMap((customerId) => campaigns.map((campaign) => ({ customerId, campaignId: campaign.id, cafeId: campaign.cafeId })));
  const result = planDayCohorts({
    campaigns,
    candidateRows,
    windows: [{ id: '2026-11-22:1', ordinal: 1, start: new Date('2026-11-22T00:00Z'), end: new Date('2026-11-22T06:00Z') }],
    policy: { cafeCooldownHours: 240 },
  });
  assert.equal(new Set(result.assignments.map((row) => row.customerId)).size, result.assignments.length);
  assert.deepEqual(result.countsByCafe, { 'cafe-a': 2, 'cafe-b': 2 });
});

test('loyalty campaigns win planning priority without bypassing cafe cooldown', () => {
  const campaigns = [
    { id: 'scheduled', cafeId: 'cafe-a', kind: 'scheduled_offer', status: 'draft', priority: 1 },
    { id: 'loyalty', cafeId: 'cafe-b', kind: 'loyalty_reminder', status: 'draft', priority: 999 },
  ];
  const result = planDayCohorts({
    campaigns,
    candidateRows: campaigns.map((campaign) => ({ customerId: 'user-1', campaignId: campaign.id, cafeId: campaign.cafeId })),
    windows: [{ id: 'day-1', ordinal: 1, start: new Date('2026-11-22T00:00Z'), end: new Date('2026-11-22T06:00Z') }],
    policy: { cafeCooldownHours: 240 },
  });
  assert.equal(result.assignments[0].campaignId, 'loyalty');
});

test('daily cap and minimum gap reduce the expected plan across windows', () => {
  const campaigns = [1, 2, 3].map((i) => ({ id: `campaign-${i}`, cafeId: `cafe-${i}`, kind: 'scheduled_offer', status: 'draft', priority: 10 }));
  const result = planDayCohorts({
    campaigns,
    candidateRows: campaigns.map((campaign) => ({ customerId: 'user-1', campaignId: campaign.id, cafeId: campaign.cafeId })),
    windows: [1, 2, 3].map((ordinal) => ({
      id: `2026-11-22:${ordinal}`, ordinal,
      start: new Date(Date.UTC(2026, 10, 22, (ordinal - 1) * 6)),
      end: new Date(Date.UTC(2026, 10, 22, ordinal * 6)),
    })),
    policy: { pushDailyLimit: 4, minGapHours: 7, cafeCooldownHours: 0 },
    planVersions: { '2026-11-22:1': 8, '2026-11-22:2': 2, '2026-11-22:3': 9 },
  });
  assert.equal(result.assignments.length, 2);
  assert.deepEqual(result.assignments.map((row) => row.planVersion), [8, 9]);
});

test('a campaign/customer pair occupied by a different cohort window is not selected again', () => {
  const campaign = { id: 'campaign-a', cafeId: 'cafe-a', kind: 'scheduled_offer', status: 'draft', priority: 10 };
  const result = planDayCohorts({
    campaigns: [campaign],
    candidateRows: [{ customerId: 'user-1', campaignId: campaign.id, cafeId: campaign.cafeId }],
    windows: [{ id: '2026-11-22:2', ordinal: 2, start: new Date('2026-11-22T06:00:00Z'), end: new Date('2026-11-22T12:00:00Z') }],
    policy: { pushDailyLimit: 4, minGapHours: 1, cafeCooldownHours: 0 },
    campaignCustomerWindows: new Map([[`campaign-a\u0000user-1`, ['2026-11-22:1']]]),
  });
  assert.equal(result.assignments.length, 0);
});
