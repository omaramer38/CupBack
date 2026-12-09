import test from 'node:test';
import assert from 'node:assert/strict';
import { planDayCohorts } from '../modules/marketing/cohort-planner.js';
import { createMarketingCampaignService } from '../modules/marketing/campaign.service.js';
import { createPlatformMarketingService } from '../modules/marketing/platform-marketing.service.js';
import { createMarketingDispatchService } from '../modules/marketing/marketing-dispatch.service.js';
import { createAreaCampaignService } from '../modules/marketing/area-campaign.service.js';

import {
  consumeSlidingWindowDeviceBudget,
  refundSlidingWindowDeviceBudget,
} from '../storage/catalog-cache.js';

test('planDayCohorts gives strict priority to favorite cafe over competing cafes in the same window', () => {
  const window = {
    id: '2026-11-30:1',
    localDate: '2026-11-30',
    ordinal: 1,
    start: '2026-11-30T08:00:00.000Z',
    end: '2026-11-30T12:00:00.000Z',
  };
  const campaigns = [
    { id: 'camp_1', cafeId: 'cafe_1', kind: 'loyalty_reminder', status: 'draft', priority: 1 },
    { id: 'camp_2', cafeId: 'cafe_2', kind: 'scheduled_offer', status: 'draft', priority: 10 },
    { id: 'camp_3', cafeId: 'cafe_3', kind: 'scheduled_offer', status: 'draft', priority: 99 },
  ];
  const candidateRows = [
    { customerId: 'cust_1', campaignId: 'camp_1', cafeId: 'cafe_1', isFavoriteCafe: false },
    { customerId: 'cust_1', campaignId: 'camp_2', cafeId: 'cafe_2', isFavoriteCafe: false },
    { customerId: 'cust_1', campaignId: 'camp_3', cafeId: 'cafe_3', isFavoriteCafe: true },
  ];

  const plan = planDayCohorts({
    campaigns,
    candidateRows,
    windows: [window],
    activities: [],
    policy: { pushDailyLimit: 4, minGapHours: 4, cafeCooldownHours: 240 },
  });

  assert.equal(plan.assignments.length, 1);
  assert.equal(plan.assignments[0].cafeId, 'cafe_3');
  assert.equal(plan.assignments[0].campaignId, 'camp_3');
});

test('previewCohortPlan uses campaign_recipient_offers, excludes suspended cafes, and batches planVersions', async () => {
  const queries = [];
  const fakePrisma = {
    async $queryRawUnsafe(sql) {
      queries.push(sql);
      if (sql.includes('FROM marketing_policy')) {
        return [{
          timezone: 'Africa/Cairo',
          pushDailyLimit: 4,
          minGapHours: 4,
          cafeCooldownHours: 240,
          cohortWindowsPerDay: 4,
          inAppCooldownHours: 24,
          nearbyRadiusMeters: 200,
          enabled: true,
          version: 1,
        }];
      }
      if (sql.includes('FROM marketing_campaigns WHERE id=ANY')) {
        return [{ id: 'camp_1', cafeId: 'cafe_1', kind: 'scheduled_offer', status: 'draft', priority: 100 }];
      }
      if (sql.includes('FROM marketing_campaigns mc')) {
        return [{ customerId: 'cust_1', campaignId: 'camp_1', cafeId: 'cafe_1', isFavoriteCafe: true }];
      }
      if (sql.includes('GROUP BY cohort_window_id')) {
        return [{ windowId: '2026-11-30:1', version: 2 }];
      }
      return [];
    },
  };

  const svc = createMarketingCampaignService({
    prisma: fakePrisma,
    now: () => new Date('2026-11-30T10:00:00Z'),
  });
  const preview = await svc.previewCohortPlan({ campaignIds: ['camp_1'], cairoDate: '2026-11-30' });

  assert.equal(preview.recipientCount, 1);
  const candidateSql = queries.find((s) => s.includes('FROM marketing_campaigns mc'));
  assert.ok(candidateSql);
  assert.doesNotMatch(candidateSql, /campaign_area_offers/);
  assert.match(candidateSql, /campaign_recipient_offers/);
  assert.match(candidateSql, /cr_fav\.customer_id=ca\.id/);
  assert.match(candidateSql, /cafe_suspensions/);
  assert.match(candidateSql, /LIMIT 50001/);
  assert.equal(preview.truncated, false);

  const activitiesSql = queries.find((s) => s.includes('FROM marketing_exposures e'));
  assert.ok(activitiesSql);
  assert.match(activitiesSql, /e\.customer_id = ANY/);

  const versionQueries = queries.filter((s) => s.includes('MAX(plan_version)'));
  assert.equal(versionQueries.length, 1);
});

test('listCampaigns and getMarketingTelemetry serve cached responses within TTL', async () => {
  let campaignCalls = 0;
  let telemetryCalls = 0;
  const fakePrisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM recent_campaigns c')) {
        campaignCalls++;
        return [{ id: 'c1', cafeId: 'cafe_1', title: 'Test' }];
      }
      telemetryCalls++;
      return [];
    },
  };

  const campSvc = createMarketingCampaignService({ prisma: fakePrisma });
  await campSvc.listCampaigns();
  await campSvc.listCampaigns();
  assert.equal(campaignCalls, 1);

  const platSvc = createPlatformMarketingService({ prisma: fakePrisma });
  await platSvc.getMarketingTelemetry();
  await platSvc.getMarketingTelemetry();
  assert.equal(telemetryCalls, 7);
});

test('dispatchCampaignBatch reserves in ONE transaction and sends multiple recipients in a single FCM multicast call', async () => {
  let multicastCalls = 0;
  let txCount = 0;
  let lastTokens = [];

  const fakePrisma = {
    async $transaction(fn) {
      txCount++;
      const tx = {
        async $executeRawUnsafe() {
          return 1;
        },
        async $queryRawUnsafe(sql) {
          if (sql.includes('FROM campaign_recipients r') && sql.includes('FOR UPDATE OF r,c')) {
            return [
              {
                id: 'rec_1',
                customerId: 'cust_rec_1',
                campaignId: 'camp_batch_1',
                status: 'queued',
                kind: 'scheduled_offer',
                cafeId: 'cafe_1',
                cafeName: 'مقهى الزيتون',
                title: 'عرض خاص',
                body: 'خصم 20%',
                campaignStatus: 'scheduled',
                dailyLimit: 4,
                minGapHours: 4,
                cafeCooldownHours: 240,
                enabled: true,
              },
              {
                id: 'rec_2',
                customerId: 'cust_rec_2',
                campaignId: 'camp_batch_1',
                status: 'queued',
                kind: 'scheduled_offer',
                cafeId: 'cafe_1',
                cafeName: 'مقهى الزيتون',
                title: 'عرض خاص',
                body: 'خصم 20%',
                campaignStatus: 'scheduled',
                dailyLimit: 4,
                minGapHours: 4,
                cafeCooldownHours: 240,
                enabled: true,
              },
            ];
          }
          if (sql.includes('FROM customer_marketing_preferences mp')) {
            return [{ customerId: 'cust_rec_1' }, { customerId: 'cust_rec_2' }];
          }
          return [];
        },
      };
      return fn(tx);
    },
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM customer_push_devices')) {
        return [
          { customerId: 'cust_rec_1', deviceId: 'dev_1', pushToken: 'tok_1' },
          { customerId: 'cust_rec_2', deviceId: 'dev_2', pushToken: 'tok_2' },
        ];
      }
      return [];
    },
    async $executeRawUnsafe() { return 1; },
  };

  const fakeFirebase = {
    messaging() {
      return {
        async sendEachForMulticast(msg) {
          multicastCalls++;
          lastTokens = msg.tokens;
          return {
            successCount: msg.tokens.length,
            failureCount: 0,
            responses: msg.tokens.map((_, i) => ({ success: true, messageId: `msg_${i}` })),
          };
        },
      };
    },
  };

  const dispatchSvc = createMarketingDispatchService({
    prisma: fakePrisma,
    firebaseAdmin: fakeFirebase,
    consumeDeviceBudget: async (_k, req) => ({ granted: req, remaining: 300 - req, zkey: 'zk', members: [] }),
  });
  const res = await dispatchSvc.dispatchCampaignBatch(['rec_1', 'rec_2']);

  // 1 transaction for reserveRecipientBatch + 1 transaction for persisting results (not N per recipient)
  assert.equal(txCount, 2);
  assert.equal(multicastCalls, 1);
  assert.deepEqual(lastTokens, ['tok_1', 'tok_2']);
  assert.equal(res.successCount, 2);
  assert.equal(res.failureCount, 0);
});

test('runDueRecurringAutoAreaCampaign runs if current Cairo hour is >= scheduled hour and not yet run today', async () => {
  const fakePrisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('auto_area_schedule')) {
        return [{
          marketingEnabled: true,
          schedule: {
            enabled: true,
            dayOfWeek: 'daily',
            hour: 10,
            lastRunCairoDate: '2026-11-29',
          },
        }];
      }
      if (sql.includes("audience->>'idempotencyKey'")) {
        return [{ id: 'camp_auto_today', status: 'scheduled', title: 'عروض' }];
      }
      return [];
    },
    async $executeRawUnsafe() { return 1; },
  };

  // Current Cairo time is 11:15 (hour 11 >= scheduled hour 10)
  const svc = createAreaCampaignService({
    prisma: fakePrisma,
    now: () => new Date('2026-11-30T09:15:00.000Z'),
  });
  const result = await svc.runDueRecurringAutoAreaCampaign();
  assert.equal(result.launched, true);
  assert.equal(result.campaignId, 'camp_auto_today');
});

test('reserveRecipientBatch validates multiple auto_preferred_area recipients in ONE query (zero N+1)', async () => {
  let areaOfferQueries = 0;
  let txCount = 0;
  const fakePrisma = {
    async $transaction(fn) {
      txCount++;
      const tx = {
        async $executeRawUnsafe() { return 1; },
        async $queryRawUnsafe(sql) {
          if (sql.includes('FROM campaign_recipients r') && sql.includes('FOR UPDATE OF r,c')) {
            return [
              { id: 'r1', customerId: 'c1', campaignId: 'camp_area', status: 'queued', kind: 'auto_preferred_area', cafeId: null, title: 'A', body: 'B', campaignStatus: 'scheduled', dailyLimit: 4, minGapHours: 4, cafeCooldownHours: 240, enabled: true },
              { id: 'r2', customerId: 'c2', campaignId: 'camp_area', status: 'queued', kind: 'auto_preferred_area', cafeId: null, title: 'A', body: 'B', campaignStatus: 'scheduled', dailyLimit: 4, minGapHours: 4, cafeCooldownHours: 240, enabled: true },
            ];
          }
          if (sql.includes('FROM customer_marketing_preferences mp')) {
            return [{ customerId: 'c1' }, { customerId: 'c2' }];
          }
          if (sql.includes('FROM campaign_recipient_offers cro')) {
            areaOfferQueries++;
            return [{ recipientId: 'r1' }]; // r2 offer expired
          }
          return [];
        },
      };
      return fn(tx);
    },
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM customer_push_devices')) {
        return [{ customerId: 'c1', deviceId: 'd1', pushToken: 't1' }];
      }
      return [];
    },
    async $executeRawUnsafe() { return 1; },
  };
  const fakeFirebase = {
    messaging() {
      return {
        async sendEachForMulticast(msg) {
          return { successCount: msg.tokens.length, failureCount: 0, responses: msg.tokens.map(() => ({ success: true, messageId: 'm1' })) };
        },
      };
    },
  };

  const svc = createMarketingDispatchService({
    prisma: fakePrisma,
    firebaseAdmin: fakeFirebase,
    consumeDeviceBudget: async (_k, req) => ({ granted: req, remaining: 300 - req, zkey: 'zk', members: [] }),
  });
  const res = await svc.dispatchCampaignBatch(['r1', 'r2']);
  assert.equal(areaOfferQueries, 1);
  assert.equal(txCount, 2);
  assert.equal(res.successCount, 1);
  assert.equal(res.skippedCount, 1);
});

test('createAndLaunchAutoAreaCampaign acquires pg_advisory_xact_lock inside transaction for atomic idempotency', async () => {
  const txSqls = [];
  let preCheckCount = 0;
  const fakePrisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes("audience->>'idempotencyKey' = $1")) {
        preCheckCount++;
        return [];
      }
      if (sql.includes('FROM platform_areas pa')) {
        return [{ areaId: 'a1', areaNameAr: 'وسط البلد', cityNameAr: 'كفر الشيخ', cafeId: 'cafe_1', cafeName: 'مقهى', offerId: 'o1', title: 'خصم', code: 'C1', discountType: 'percentage', discountValue: 10, selectionRank: 1 }];
      }
      if (sql.includes('FROM area_customers ac')) {
        return [{ customerId: 'c1', matchedAreaIds: ['a1'], reason: 'ELIGIBLE' }];
      }
      if (sql.includes("SELECT push_daily_limit")) {
        return [{ push_daily_limit: 4, min_gap_hours: 4, enabled: true }];
      }
      return [];
    },
    async $transaction(fn) {
      const tx = {
        async $queryRawUnsafe(sql) {
          txSqls.push(sql);
          if (sql.includes("audience->>'idempotencyKey' = $1")) {
            return [{ id: 'camp_winner', status: 'scheduled', title: 'Winner' }];
          }
          return [{ locked: 1 }];
        },
        async $executeRawUnsafe() { return 1; },
      };
      return fn(tx);
    },
  };

  const svc = createAreaCampaignService({ prisma: fakePrisma });
  const res = await svc.createAndLaunchAutoAreaCampaign({ title: 'T', body: 'B', idempotencyKey: 'recurring:2026-11-30' });
  assert.equal(preCheckCount, 1);
  assert.ok(txSqls.some((s) => s.includes('pg_advisory_xact_lock')));
  assert.equal(res.id, 'camp_winner');
  assert.equal(res.idempotentReuse, true);
});

test('dispatchCampaignBatch defers excess recipients when sliding-window device budget is reached (and supports atomic DB fallback)', async () => {
  const executed = [];
  const txExecuted = [];
  const fakePrisma = {
    async $transaction(fn) {
      const tx = {
        async $executeRawUnsafe(sql, ...params) {
          txExecuted.push({ sql, params });
          return 1;
        },
        async $queryRawUnsafe(sql) {
          if (sql.includes('FROM campaign_recipients r') && sql.includes('FOR UPDATE OF r,c')) {
            return [
              { id: 'r1', customerId: 'c1', campaignId: 'camp_1', status: 'queued', kind: 'scheduled_offer', cafeId: 'cafe_1', title: 'A', body: 'B', campaignStatus: 'scheduled', dailyLimit: 4, minGapHours: 4, cafeCooldownHours: 240, enabled: true },
              { id: 'r2', customerId: 'c2', campaignId: 'camp_1', status: 'queued', kind: 'scheduled_offer', cafeId: 'cafe_1', title: 'A', body: 'B', campaignStatus: 'scheduled', dailyLimit: 4, minGapHours: 4, cafeCooldownHours: 240, enabled: true },
            ];
          }
          if (sql.includes('FROM customer_marketing_preferences mp')) {
            return [{ customerId: 'c1' }, { customerId: 'c2' }];
          }
          if (sql.includes('AS sent_60s') && sql.includes('AS inflight')) {
            // DB fallback sees 299 devices already sent out of 300 max
            assert.match(sql, /JOIN customer_push_devices pd/);
            return [{ sent_60s: 299, inflight: 0 }];
          }
          return [];
        },
      };
      return fn(tx);
    },
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM customer_push_devices')) {
        return [
          { customerId: 'c1', deviceId: 'd1', pushToken: 't1' },
          { customerId: 'c2', deviceId: 'd2', pushToken: 't2' },
        ];
      }
      return [];
    },
    async $executeRawUnsafe(sql, ...params) {
      executed.push({ sql, params });
      return 1;
    },
  };
  let sentTokens = [];
  const fakeFirebase = {
    messaging() {
      return {
        async sendEachForMulticast(msg) {
          sentTokens = msg.tokens;
          return { successCount: msg.tokens.length, failureCount: 0, responses: msg.tokens.map(() => ({ success: true, messageId: 'm1' })) };
        },
      };
    },
  };

  // Simulate Redis unavailable -> triggers atomic DB fallback with maxDevicesPerMinute=300 (299 sent -> 1 granted)
  const svc = createMarketingDispatchService({
    prisma: fakePrisma,
    firebaseAdmin: fakeFirebase,
    consumeDeviceBudget: async () => null,
    maxDevicesPerMinute: 300,
  });
  const res = await svc.dispatchCampaignBatch(['r1', 'r2']);
  assert.deepEqual(sentTokens, ['t1']);
  assert.equal(res.successCount, 1);
  // Both RATE_LIMIT_DEFERRED and status='sending' happen inside the atomic advisory-lock transaction
  assert.ok(txExecuted.some((e) => e.sql.includes('RATE_LIMIT_DEFERRED') && e.params[0]?.includes('r2')));
  assert.ok(txExecuted.some((e) => e.sql.includes("SET status='sending'") && e.params[0]?.includes('r1')));
});

test('dispatchRecipient defers on partial quota (< devices.length), refunds partial slots, and never refunds after FCM succeeds', async () => {
  const refunded = [];
  let fcmCalled = 0;

  const makeSinglePrisma = ({ throwOnPersist = false, cafeDailyCount = 0 } = {}) => {
    let txStep = 0;
    return {
      async $transaction(fn) {
        txStep++;
        const currentTx = txStep;
        const tx = {
          async $executeRawUnsafe() {
            if (throwOnPersist && currentTx === 2) {
              throw new Error('DB commit failed after FCM');
            }
            return 1;
          },
          async $queryRawUnsafe(sql) {
            if (sql.includes('AS count') && sql.includes('JOIN marketing_campaigns c')) return [{ count: cafeDailyCount }];
            if (sql.includes('FROM campaign_recipients r JOIN marketing_campaigns c')) {
              return [{
                id: 'r_single', customerId: 'c_single', campaignId: 'camp_1', status: 'queued',
                kind: 'scheduled_offer', cafeId: 'cafe_1', title: 'A', body: 'B',
                campaignStatus: 'scheduled', dailyLimit: 4, minGapHours: 4, cafeCooldownHours: 240, enabled: true,
              }];
            }
            if (sql.includes('FROM customer_marketing_preferences mp')) return [{ ok: 1 }];
            if (sql.includes('AS sent_today')) return [{ sent_today: 0, reserved_today: 0, last_sent: null, last_planned: null, cafe_sent: null, cafe_planned: null }];
            if (sql.includes("SET status='reserved'")) return [{ id: 'r_single' }];
            return [];
          },
        };
        return fn(tx);
      },
      async $queryRawUnsafe(sql) {
        if (sql.includes('FROM customer_push_devices')) {
          return [
            { deviceId: 'd1', pushToken: 't1' },
            { deviceId: 'd2', pushToken: 't2' },
            { deviceId: 'd3', pushToken: 't3' },
          ];
        }
        return [];
      },
      async $executeRawUnsafe() { return 1; },
    };
  };

  // Case A: customer has 3 devices, Redis grants only 1 -> must defer, refund the 1 slot, and NOT call FCM
  const svcPartial = createMarketingDispatchService({
    prisma: makeSinglePrisma(),
    firebaseAdmin: { messaging: () => ({ sendEachForMulticast: async () => { fcmCalled++; return { successCount: 3, failureCount: 0, responses: [] }; } }) },
    consumeDeviceBudget: async () => ({ granted: 1, remaining: 0, zkey: 'zk', members: ['m1'] }),
    refundDeviceBudget: async (zk, members) => refunded.push({ zk, members }),
  });
  const resPartial = await svcPartial.dispatchRecipient('r_single');
  assert.equal(resPartial.skipped, 'rate_limit_deferred');
  assert.equal(fcmCalled, 0);
  assert.deepEqual(refunded, [{ zk: 'zk', members: ['m1'] }]);

  // Case B: FCM succeeds for all 3 devices, then DB persist throws -> must NOT refund quota
  refunded.length = 0;
  const svcPostFcmFail = createMarketingDispatchService({
    prisma: makeSinglePrisma({ throwOnPersist: true }),
    firebaseAdmin: {
      messaging: () => ({
        sendEachForMulticast: async (msg) => {
          fcmCalled++;
          return { successCount: msg.tokens.length, failureCount: 0, responses: msg.tokens.map(() => ({ success: true, messageId: 'ok' })) };
        },
      }),
    },
    consumeDeviceBudget: async () => ({ granted: 3, remaining: 10, zkey: 'zk', members: ['m1', 'm2', 'm3'] }),
    refundDeviceBudget: async (zk, members) => refunded.push({ zk, members }),
  });
  await svcPostFcmFail.dispatchRecipient('r_single');
  assert.equal(fcmCalled, 1);
  assert.deepEqual(refunded, []);

  // Case C: a transport timeout can happen after FCM accepted the request; keep quota conservatively.
  refunded.length = 0;
  const svcAmbiguousFcmFailure = createMarketingDispatchService({
    prisma: makeSinglePrisma(),
    firebaseAdmin: {
      messaging: () => ({
        sendEachForMulticast: async () => { throw new Error('socket timeout after request write'); },
      }),
    },
    consumeDeviceBudget: async () => ({ granted: 3, remaining: 10, zkey: 'zk', members: ['m1', 'm2', 'm3'] }),
    refundDeviceBudget: async (zk, members) => refunded.push({ zk, members }),
  });
  const ambiguousResult = await svcAmbiguousFcmFailure.dispatchRecipient('r_single');
  assert.equal(ambiguousResult.status, 'unknown');
  assert.deepEqual(refunded, []);

  // Case D: recipients beyond the cafe's daily cap are deferred before any FCM call.
  const callsBeforeCafeCap = fcmCalled;
  const svcCafeCap = createMarketingDispatchService({
    prisma: makeSinglePrisma({ cafeDailyCount: 1000 }),
    firebaseAdmin: { messaging: () => ({ sendEachForMulticast: async () => { fcmCalled++; return {}; } }) },
    consumeDeviceBudget: async () => ({ granted: 3, remaining: 7, zkey: 'zk', members: ['a', 'b', 'c'] }),
  });
  const cappedResult = await svcCafeCap.dispatchRecipient('r_single');
  assert.equal(cappedResult.skipped, 'cafe_daily_limit');
  assert.equal(fcmCalled, callsBeforeCafeCap);
});

test('PostgreSQL fallback keeps sending device quota occupied after the initial 60 seconds', async () => {
  const executed = [];
  let fcmCalls = 0;
  const fakePrisma = {
    async $transaction(fn) {
      const tx = {
        async $executeRawUnsafe(sql, ...params) {
          executed.push({ sql, params });
          return 1;
        },
        async $queryRawUnsafe(sql) {
          if (sql.includes('FROM campaign_recipients r') && sql.includes('FOR UPDATE OF r,c')) {
            return [{
              id: 'r_current', customerId: 'c_current', campaignId: 'camp_1', status: 'queued',
              kind: 'scheduled_offer', cafeId: 'cafe_1', title: 'A', body: 'B',
              campaignStatus: 'scheduled', dailyLimit: 4, minGapHours: 4,
              cafeCooldownHours: 240, enabled: true,
            }];
          }
          if (sql.includes('FROM customer_marketing_preferences mp')) return [{ customerId: 'c_current' }];
          if (sql.includes('AS sent_today')) return [{ sent_today: 0, reserved_today: 0, last_sent: null, last_planned: null, cafe_sent: null, cafe_planned: null }];
          if (sql.includes("SET status='reserved'") && sql.includes('RETURNING id')) return [{ id: 'r_current' }];
          if (sql.includes('AS sent_60s') && sql.includes('AS inflight')) {
            // One other device is still sending and its reservation began over 60 seconds ago.
            return [{
              sent_60s: 299,
              inflight: sql.includes("reserved_at >= NOW() - INTERVAL '60 seconds'") ? 0 : 1,
            }];
          }
          return [];
        },
      };
      return fn(tx);
    },
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM customer_push_devices')) {
        return [{ customerId: 'c_current', deviceId: 'd_current', pushToken: 't_current' }];
      }
      return [];
    },
    async $executeRawUnsafe(sql, ...params) {
      executed.push({ sql, params });
      return 1;
    },
  };
  const svc = createMarketingDispatchService({
    prisma: fakePrisma,
    firebaseAdmin: {
      messaging: () => ({
        async sendEachForMulticast(msg) {
          fcmCalls++;
          return { successCount: msg.tokens.length, failureCount: 0, responses: msg.tokens.map(() => ({ success: true })) };
        },
      }),
    },
    consumeDeviceBudget: async () => null,
    maxDevicesPerMinute: 300,
  });

  const result = await svc.dispatchCampaignBatch(['r_current']);
  assert.equal(result.successCount, 0);
  assert.equal(fcmCalls, 0);
  assert.ok(executed.some((e) => e.sql.includes('RATE_LIMIT_DEFERRED')), JSON.stringify({ result, fcmCalls, executed }));
});

test('saveCohortPlan blocks saving a truncated (>50,000) audience unless allowTruncated=true', async () => {
  const rows50001 = Array.from({ length: 50001 }, (_, i) => ({
    customerId: `cust_${i}`,
    campaignId: 'camp_1',
    cafeId: 'cafe_1',
    isFavoriteCafe: i < 10,
  }));
  const fakePrisma = {
    async $transaction(fn) {
      const tx = {
        async $executeRawUnsafe() { return 1; },
        async $queryRawUnsafe(sql) {
          if (sql.includes('cohort_windows_per_day')) return [{ cohortWindowsPerDay: 4 }];
          if (sql.includes('pg_advisory_xact_lock')) return [{ locked: 1 }];
          if (sql.includes('FROM marketing_policy')) {
            return [{
              timezone: 'Africa/Cairo', pushDailyLimit: 4, minGapHours: 4,
              cafeCooldownHours: 240, cohortWindowsPerDay: 4, inAppCooldownHours: 24,
              nearbyRadiusMeters: 200, enabled: true, version: 1,
            }];
          }
          if (sql.includes('FROM marketing_campaigns WHERE id=ANY')) {
            return [{ id: 'camp_1', cafeId: 'cafe_1', kind: 'scheduled_offer', status: 'draft', priority: 100 }];
          }
          if (sql.includes('FROM marketing_campaigns mc')) return rows50001;
          if (sql.includes('GROUP BY cohort_window_id')) return [{ windowId: '2026-11-30:1', version: 1 }];
          return [];
        },
      };
      return fn(tx);
    },
  };

  const svc = createMarketingCampaignService({ prisma: fakePrisma, now: () => new Date('2026-11-30T10:00:00Z') });
  await assert.rejects(
    () => svc.saveCohortPlan({ campaignIds: ['camp_1'], cairoDate: '2026-11-30' }),
    (err) => err.code === 'COHORT_PLAN_TRUNCATED' && err.statusCode === 409,
  );
  // Keep reference to Redis helpers imported so syntax/module checks cover them
  assert.equal(typeof consumeSlidingWindowDeviceBudget, 'function');
  assert.equal(typeof refundSlidingWindowDeviceBudget, 'function');
});
