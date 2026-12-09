import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MARKETING_POLICY,
  getCairoDayBounds,
  getCohortWindow,
  normalizeMarketingPolicy,
} from '../modules/marketing/marketing-policy.js';

test('normalizes defaults and accepts the configurable minimum gap range', () => {
  assert.equal(DEFAULT_MARKETING_POLICY.pushDailyLimit, 4);
  assert.equal(DEFAULT_MARKETING_POLICY.cafeDailyPushLimit, 1000);
  assert.equal(DEFAULT_MARKETING_POLICY.minGapHours, 4);
  assert.equal(DEFAULT_MARKETING_POLICY.cafeCooldownHours, 240);
  assert.equal(DEFAULT_MARKETING_POLICY.cohortWindowsPerDay, 4);
  assert.equal(normalizeMarketingPolicy({ minGapHours: 1 }).minGapHours, 1);
  assert.equal(normalizeMarketingPolicy({ minGapHours: 24 }).minGapHours, 24);
});

test('marketing policy validates an editable per-cafe daily push limit', () => {
  assert.equal(normalizeMarketingPolicy({ ...DEFAULT_MARKETING_POLICY, cafeDailyPushLimit: 1250 }).cafeDailyPushLimit, 1250);
  assert.throws(() => normalizeMarketingPolicy({ ...DEFAULT_MARKETING_POLICY, cafeDailyPushLimit: 0 }), /cafe daily/i);
  assert.throws(() => normalizeMarketingPolicy({ ...DEFAULT_MARKETING_POLICY, cafeDailyPushLimit: 10001 }), /cafe daily/i);
});

test('rejects policy values outside administrator-configurable bounds', () => {
  assert.throws(() => normalizeMarketingPolicy({ minGapHours: 0 }), /1.*24/);
  assert.throws(() => normalizeMarketingPolicy({ minGapHours: 25 }), /1.*24/);
  assert.throws(() => normalizeMarketingPolicy({ pushDailyLimit: 0 }), /daily/i);
  assert.throws(() => normalizeMarketingPolicy({ cohortWindowsPerDay: 0 }), /window/i);
});

test('maps a Cairo-local date into UTC bounds including daylight-saving offsets', () => {
  const bounds = getCairoDayBounds(new Date('2026-11-22T10:00:00.000Z'));
  assert.equal(bounds.start.toISOString(), '2026-11-21T22:00:00.000Z');
  assert.equal(bounds.end.toISOString(), '2026-11-22T22:00:00.000Z');
});

test('creates four equal Cairo-day cohort windows with a stable ID per date and ordinal', () => {
  const first = getCohortWindow(new Date('2026-11-22T03:00:00.000Z'), 1, 4);
  const second = getCohortWindow(new Date('2026-11-22T03:00:00.000Z'), 2, 4);
  assert.equal(first.id, '2026-11-22:1');
  assert.equal(first.end.getTime() - first.start.getTime(), 6 * 60 * 60 * 1000);
  assert.notEqual(first.id, second.id);
  assert.equal(first.start.toISOString(), '2026-11-21T22:00:00.000Z');
});
