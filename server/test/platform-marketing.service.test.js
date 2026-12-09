import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createPlatformMarketingService } from '../modules/marketing/platform-marketing.service.js';
import { closePlatformCache } from '../storage/platform-cache.js';

after(() => {
  closePlatformCache();
});

test('policy updates persist the normalized runtime setting and increment version', async () => {
  let query;
  const prisma = {
    async $queryRawUnsafe(sql, ...params) {
      query = { sql, params };
      return [{ id: 'global', pushDailyLimit: params[0], cafeDailyPushLimit: params[1], minGapHours: params[2], version: 8 }];
    },
  };
  const service = createPlatformMarketingService({ prisma });
  const result = await service.updatePolicy({ minGapHours: 6 });
  assert.equal(result.minGapHours, 6);
  assert.equal(result.cafeDailyPushLimit, 1000);
  assert.match(query.sql, /version\s*=\s*version\s*\+\s*1/);
  assert.equal(query.params[2], 6);
});

test('policy update rejects invalid values before issuing SQL', async () => {
  let writes = 0;
  const service = createPlatformMarketingService({ prisma: {
    async $queryRawUnsafe() { writes += 1; return []; },
  } });
  await assert.rejects(service.updatePolicy({ minGapHours: 25 }), /1.*24/);
  assert.equal(writes, 0);
});

test('nearby coordinate downloads contain cafe coordinates only without correlated subqueries or suspended cafes', async () => {
  let sql;
  const prisma = {
    async $queryRawUnsafe(statement) {
      sql = statement;
      return [];
    },
  };
  const service = createPlatformMarketingService({ prisma });
  const result = await service.listCafeCoordinates();
  assert.deepEqual(result, []);
  assert.match(sql, /latitude/);
  assert.match(sql, /nameEn/);
  assert.match(sql, /LEFT JOIN marketing_policy/);
  assert.match(sql, /cafe_suspensions/);
});

test('in-app offer rechecks consent and cafe mute after acquiring the marketing state lock', async () => {
  const order = [];
  const prisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM marketing_policy')) return [{ timezone: 'Africa/Cairo', pushDailyLimit: 4, minGapHours: 4, cafeCooldownHours: 240, cohortWindowsPerDay: 4, inAppCooldownHours: 24, nearbyRadiusMeters: 200, enabled: true }];
      if (sql.includes('FROM customer_marketing_preferences')) return [{ marketing_consent: true }];
      if (sql.includes('FROM customer_cafe_marketing_preferences')) return [];
      if (sql.includes('FROM cafe_offers')) return [{ offerId: 'offer-1' }];
      throw new Error(`Unexpected outer query: ${sql}`);
    },
    async $transaction(callback) {
      return callback({
        async $executeRawUnsafe(sql) { order.push(sql); return 1; },
        async $queryRawUnsafe(sql) {
          order.push(sql);
          if (sql.includes('FROM customer_marketing_preferences')) return [];
          if (sql.includes('FROM customer_cafe_marketing_preferences')) return [];
          return [];
        },
      });
    },
  };
  const service = createPlatformMarketingService({ prisma });
  const result = await service.serveNearbyOffer('customer-1', 'cafe-1');
  assert.equal(result, null);
  const lock = order.findIndex((sql) => sql.includes('FROM customer_marketing_state') && sql.includes('FOR UPDATE'));
  const consent = order.findIndex((sql) => sql.includes('FROM customer_marketing_preferences'));
  const exposure = order.findIndex((sql) => sql.includes('INSERT INTO marketing_exposures'));
  assert.ok(lock >= 0 && consent > lock);
  assert.equal(exposure, -1);
});

test('serveNearbyOffer filters out targeted audiences and expired/future dates', async () => {
  let offerSql = '';
  let offerParams = [];
  const prisma = {
    async $queryRawUnsafe(sql, ...params) {
      if (sql.includes('FROM marketing_policy')) return [{ timezone: 'Africa/Cairo', pushDailyLimit: 4, minGapHours: 4, cafeCooldownHours: 240, cohortWindowsPerDay: 4, inAppCooldownHours: 24, nearbyRadiusMeters: 200, enabled: true }];
      if (sql.includes('FROM customer_marketing_preferences')) return [{ marketing_consent: true }];
      if (sql.includes('FROM customer_cafe_marketing_preferences')) return [];
      if (sql.includes('FROM cafe_offers')) {
        offerSql = sql;
        offerParams = params;
        return [];
      }
      return [];
    },
  };
  const service = createPlatformMarketingService({ prisma });
  const result = await service.serveNearbyOffer('customer-1', 'cafe-1');
  assert.equal(result, null);
  assert.match(offerSql, /targetAudience/);
  assert.match(offerSql, /validFrom/);
  assert.match(offerSql, /validUntil/);
  assert.match(offerParams[2], /^\d{4}-\d{2}-\d{2}$/);
});
