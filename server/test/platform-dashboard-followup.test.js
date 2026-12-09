import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { recordCustomerPulse, getLiveActiveUsersCount, aggregateProductDailyStats } from '../modules/platform/analytics.service.js';
import { sendJson, negotiateContentEncoding } from '../services/http-response.service.js';
import { upsertProductDailyStats, decrementProductDailyStats } from '../services/product-daily-stats.service.js';
import { getPlatformCacheVersion, invalidatePlatformCache } from '../storage/platform-cache.js';
import { createRequestRateWindow, recordRequestTimestamp, countRequestsLastMinute } from '../modules/platform/devops.service.js';
import { closePlatformCache } from '../storage/platform-cache.js';
import { createCafeOnboarding } from '../modules/platform/cafes.service.js';
import { getRuntimeStartupLimits } from '../storage/runtime-store.js';
import { getCustomerFromRequest } from '../auth/customer-session.js';

after(() => closePlatformCache());

test('customer pulse updates one Redis member and removes expired members', async () => {
  const calls = [];
  const redis = {
    async eval(script, ...args) { calls.push(['eval', script, ...args]); },
    async zcount(...args) { calls.push(['zcount', ...args]); return 7; },
  };

  await recordCustomerPulse('customer-7', redis, 200_000);
  assert.equal(await getLiveActiveUsersCount(redis, 200_000), 7);
  assert.equal(calls[0][0], 'eval');
  assert.match(calls[0][1], /ZADD/);
  assert.match(calls[0][1], /ZREMRANGEBYSCORE/);
  assert.deepEqual(calls[0].slice(2), [1, 'cupback:pulse:global', 200_000, 'customer-7']);
  assert.deepEqual(calls[1], ['zcount', 'cupback:pulse:global', 80_000, '+inf']);
});

test('authenticated customer requests trigger activity pulse updates', async () => {
  const customer = { id: 'customer-9' };
  const pulses = [];
  const result = await getCustomerFromRequest(
    { headers: { authorization: 'Bearer customer-token-012345678901234567890123456789' } },
    { async authenticateCustomer() { return customer; } },
    (authenticated) => pulses.push(authenticated.id),
  );
  assert.equal(result, customer);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(pulses, ['customer-9']);
});

test('product daily aggregation coalesces duplicate lines and ignores custom products', () => {
  assert.deepEqual(aggregateProductDailyStats([
    { productId: 'latte', quantity: 2, unitPrice: 50 },
    { productId: 'latte', quantity: 1, unitPrice: 55 },
    { productId: null, quantity: 3, unitPrice: 20 },
  ]), [
    { productId: 'latte', unitsSold: 3, totalSalesPiasters: '15500' },
  ]);
});

test('sendJson compresses large responses using the best accepted encoding', async () => {
  const calls = [];
  const response = {
    req: { headers: { 'accept-encoding': 'gzip, br' } },
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    getHeader(name) { return this.headers[name.toLowerCase()]; },
    writeHead(status, headers) { calls.push(['writeHead', status, headers]); },
    end(body) { calls.push(['end', body]); },
  };
  const payload = { data: 'cupback '.repeat(1000) };
  await sendJson(response, 200, payload);
  const headers = calls.find(([name]) => name === 'writeHead')[2];
  assert.equal(headers['Content-Encoding'], 'br');
  assert.equal(headers['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.ok(calls.find(([name]) => name === 'end')[1].length < Buffer.byteLength(JSON.stringify(payload)));
});

test('compression negotiation respects disabled encodings and falls back to gzip', () => {
  assert.equal(negotiateContentEncoding('br;q=0, gzip;q=0.8'), 'gzip');
  assert.equal(negotiateContentEncoding('br;q=0, gzip;q=0'), null);
});

test('product daily stats use one parameterized upsert in the order transaction', async () => {
  let call;
  const tx = { async $executeRawUnsafe(sql, ...params) { call = { sql, params }; return 1; } };
  await upsertProductDailyStats(tx, 'cafe-1', '2026-12-01', [
    { productId: 'latte', quantity: 2, unitPrice: 50 },
  ]);
  assert.match(call.sql, /jsonb_to_recordset\(\$3::jsonb\)/);
  assert.match(call.sql, /ON CONFLICT \(product_id, stat_date\) DO UPDATE/);
  assert.deepEqual(call.params.slice(0, 2), ['cafe-1', '2026-12-01']);
  assert.deepEqual(JSON.parse(call.params[2]), [
    { productId: 'latte', unitsSold: 2, totalSalesPiasters: '10000' },
  ]);
});

test('platform cache namespace invalidation advances a shared version', async () => {
  const namespace = `test-cafes-${Date.now()}`;
  const before = await getPlatformCacheVersion(namespace);
  await invalidatePlatformCache(`${namespace}:*`);
  const after = await getPlatformCacheVersion(namespace);
  assert.notEqual(after, before);
});

test('overview uses one cafe daily aggregate scan with matching month-to-date periods', async () => {
  const source = await import('node:fs').then((fs) =>
    fs.readFileSync(new URL('../modules/platform/analytics.service.js', import.meta.url), 'utf8'));
  assert.equal((source.match(/FROM cafe_daily_stats/g) || []).length, 1);
  assert.match(source, /EXTRACT\(DAY FROM CURRENT_DATE\)/);
  assert.match(source, /EXTRACT\(DAY FROM \(DATE_TRUNC\('month', CURRENT_DATE\) - INTERVAL '1 day'\)\)/);
  assert.doesNotMatch(source, /revenueChart/);
});

test('devops request rate tracking uses a fixed-size rolling window', () => {
  const window = createRequestRateWindow(60);
  recordRequestTimestamp(1_000, window);
  recordRequestTimestamp(1_999, window);
  recordRequestTimestamp(62_000, window);
  assert.equal(countRequestsLastMinute(62_000, window), 1);
  assert.equal(window.counts.length, 60);
});

test('platform API forwards AbortSignal to fetch', async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  let receivedSignal;
  globalThis.fetch = async (_url, options) => {
    receivedSignal = options.signal;
    return { ok: true, async json() { return { success: true }; } };
  };
  try {
    const api = await import('../../cafe_owner_web/src/utils/api.js');
    await api.getPlatformOverview({ signal: controller.signal });
    assert.equal(receivedSignal, controller.signal);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('dashboard aborts superseded loads and does not reopen a deleted cafe', async () => {
  const source = await import('node:fs').then((fs) =>
    fs.readFileSync(new URL('../../cafe_owner_web/src/components/PlatformAdminDashboard.jsx', import.meta.url), 'utf8'));
  assert.match(source, /loadControllerRef\.current\?\.abort\(\)/);
  assert.match(source, /signal: controller\.signal/);
  assert.match(source, /overview\?\.totalCafes \?\? cafes\.length/);
  const deleteHandler = source.slice(source.indexOf('async function handleDeleteCafe()'), source.indexOf('async function handleDeepDive'));
  assert.match(deleteHandler, /deepDiveControllerRef\.current\?\.abort\(\)/);
  assert.doesNotMatch(deleteHandler, /handleDeepDive\(/);
});

test('platform session, CSRF, throttling, and body size checks are wired before route handlers', async () => {
  const source = await import('node:fs').then((fs) =>
    fs.readFileSync(new URL('../index.js', import.meta.url), 'utf8'));
  assert.match(source, /session_revoked_before/);
  assert.match(source, /x-csrf-token/);
  assert.match(source, /platform-write/);
  assert.match(source, /2\.8 \* 1024 \* 1024 : 256 \* 1024/);
});

test('cafe onboarding validates values before opening a transaction', async () => {
  let transactionCalls = 0;
  await assert.rejects(
    createCafeOnboarding({ nameAr: 'Cafe', durationMonths: 1, periodPrice: -1 }, {
      prismaClient: { async $transaction() { transactionCalls++; } },
    }),
    (error) => error.statusCode === 400,
  );
  assert.equal(transactionCalls, 0);
});

test('cafe onboarding writes all related records through one transaction client', async () => {
  const calls = [];
  const prismaClient = {
    async $transaction(callback) {
      return callback({ async $executeRawUnsafe(sql) { calls.push(sql); return 1; } });
    },
  };
  const result = await createCafeOnboarding({ nameAr: 'Cafe', durationMonths: 1, periodPrice: 1000 }, { prismaClient });
  assert.equal(result.success, true);
  assert.equal(calls.length, 4);
  assert.ok(calls.every((sql) => /INSERT INTO/.test(sql)));
});

test('PostgreSQL runtime startup keeps per-cafe hot state bounded with configurable caps', () => {
  assert.deepEqual(getRuntimeStartupLimits({}), {
    ordersPerCafe: 100, customersPerCafe: 150, offersPerCafe: 50,
  });
  assert.deepEqual(getRuntimeStartupLimits({
    RUNTIME_STARTUP_ORDERS_PER_CAFE: '900',
    RUNTIME_STARTUP_CUSTOMERS_PER_CAFE: '0',
    RUNTIME_STARTUP_OFFERS_PER_CAFE: '25',
  }), {
    ordersPerCafe: 500, customersPerCafe: 0, offersPerCafe: 25,
  });
});

test('decrementProductDailyStats reduces units and sales using jsonb_to_recordset without going negative', async () => {
  let call;
  const tx = { async $executeRawUnsafe(sql, ...params) { call = { sql, params }; return 1; } };
  await decrementProductDailyStats(tx, 'cafe-1', '2026-12-01', [
    { productId: 'latte', quantity: 2, unitPrice: 50 },
  ]);
  assert.match(call.sql, /UPDATE product_daily_stats/);
  assert.match(call.sql, /GREATEST\(0, p\.units_sold - x\.units_sold\)/);
  assert.match(call.sql, /jsonb_to_recordset\(\$3::jsonb\)/);
  assert.deepEqual(call.params.slice(0, 2), ['cafe-1', '2026-12-01']);
  assert.deepEqual(JSON.parse(call.params[2]), [
    { productId: 'latte', unitsSold: 2, totalSalesPiasters: '10000' },
  ]);
});

test('dashboard hides header collect button on overview and avoids undefined isAr', async () => {
  const source = await import('node:fs').then((fs) =>
    fs.readFileSync(new URL('../../cafe_owner_web/src/components/PlatformAdminDashboard.jsx', import.meta.url), 'utf8'));
  assert.match(source, /activeTab === 'cafes' \|\| activeTab === 'billing'/);
  assert.doesNotMatch(source, /\bisAr\b/);
});

test('finance caches, alerts HAVING filter, and analytics LEFT JOIN are wired cleanly', async () => {
  const fs = await import('node:fs');
  const financeSrc = fs.readFileSync(new URL('../modules/platform/finance.service.js', import.meta.url), 'utf8');
  const alertsSrc = fs.readFileSync(new URL('../modules/platform/alerts.service.js', import.meta.url), 'utf8');
  const analyticsSrc = fs.readFileSync(new URL('../modules/platform/analytics.service.js', import.meta.url), 'utf8');
  assert.doesNotMatch(financeSrc, /let treasurySummaryCache/);
  assert.doesNotMatch(financeSrc, /new Map\(\)/);
  assert.match(financeSrc, /getCachedPlatformData/);
  assert.match(alertsSrc, /HAVING COUNT\(\*\) >= 3/);
  assert.doesNotMatch(analyticsSrc, /EXISTS \(SELECT 1 FROM cafe_suspensions/);
});


test('platform queries bound 90d order scans, cap topPerCafe to 10, avoid LOWER(o.status), and whitelist audit fields', async () => {
  const { readFileSync } = await import('node:fs');
  const cafesSrc = readFileSync(new URL('../modules/platform/cafes.service.js', import.meta.url), 'utf8');
  const analyticsSrc = readFileSync(new URL('../modules/platform/analytics.service.js', import.meta.url), 'utf8');
  const alertsSrc = readFileSync(new URL('../modules/platform/alerts.service.js', import.meta.url), 'utf8');
  const routerSrc = readFileSync(new URL('../modules/platform/platform.router.js', import.meta.url), 'utf8');

  assert.match(cafesSrc, /order_health_agg[\s\S]*INTERVAL '90 days'/);
  assert.match(analyticsSrc, /topPerCafeLimit:\s*10/);
  assert.doesNotMatch(alertsSrc, /LOWER\(o\.status\)/);
  assert.match(routerSrc, /function pickAuditFields\(/);
});
