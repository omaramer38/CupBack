import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkerHeartbeat } from '../storage/catalog-cache.js';

const healthModule = await import('../services/health.service.js').catch(() => null);

function createHealthService(options) {
  assert.equal(typeof healthModule?.createHealthService, 'function');
  return healthModule.createHealthService(options);
}

test('liveness does not depend on database or Redis checks', () => {
  let dependencyChecks = 0;
  const health = createHealthService({
    checkPostgres: async () => { dependencyChecks += 1; },
    checkRedis: async () => { dependencyChecks += 1; },
  });

  assert.deepEqual(health.live(), {
    statusCode: 200,
    body: { status: 'alive' },
  });
  assert.equal(dependencyChecks, 0);
});

test('health routes distinguish liveness from readiness and preserve the legacy alias', async () => {
  const health = createHealthService({
    checkPostgres: async () => undefined,
    checkRedis: async () => 'PONG',
  });

  assert.deepEqual(await health.forPath('/api/health/live'), {
    statusCode: 200,
    body: { status: 'alive' },
  });
  assert.deepEqual(await health.forPath('/api/health/ready'), {
    statusCode: 200,
    body: {
      status: 'ready',
      checks: { postgres: 'ok', redis: 'ok' },
    },
  });
  assert.deepEqual(await health.forPath('/api/health'), {
    statusCode: 200,
    body: {
      status: 'ready',
      checks: { postgres: 'ok', redis: 'ok' },
    },
  });
  assert.equal(await health.forPath('/api/health/internal'), null);
});

test('readiness succeeds when PostgreSQL and Redis checks succeed', async () => {
  const health = createHealthService({
    checkPostgres: async () => undefined,
    checkRedis: async () => 'PONG',
  });

  assert.deepEqual(await health.readiness(), {
    statusCode: 200,
    body: {
      status: 'ready',
      checks: { postgres: 'ok', redis: 'ok' },
    },
  });
});

test('readiness fails when PostgreSQL is unavailable without exposing diagnostics', async () => {
  const privateDiagnostic =
    'postgresql://db-user:secret-password@internal-db.example/orders';
  const health = createHealthService({
    checkPostgres: async () => {
      const error = new Error(privateDiagnostic);
      error.stack = `${privateDiagnostic}\n at internal database client`;
      throw error;
    },
    checkRedis: async () => 'PONG',
    logger: { error() {} },
  });

  const result = await health.readiness();
  assert.equal(result.statusCode, 503);
  assert.deepEqual(result.body, {
    status: 'not_ready',
    checks: { postgres: 'unavailable', redis: 'ok' },
  });
  assert.equal(JSON.stringify(result).includes(privateDiagnostic), false);
  assert.equal(JSON.stringify(result).includes('internal database client'), false);
});

test('readiness never treats a missing PostgreSQL check as healthy', async () => {
  const health = createHealthService({
    checkRedis: async () => 'PONG',
    logger: { error() {} },
  });

  assert.deepEqual(await health.readiness(), {
    statusCode: 503,
    body: {
      status: 'not_ready',
      checks: { postgres: 'unavailable', redis: 'ok' },
    },
  });
});

test('Redis failure is reported as degraded without blocking the documented single API', async () => {
  const health = createHealthService({
    checkPostgres: async () => undefined,
    checkRedis: async () => { throw new Error('Redis host and password must not be returned.'); },
    logger: { error() {} },
  });

  assert.deepEqual(await health.readiness(), {
    statusCode: 200,
    body: {
      status: 'ready',
      checks: { postgres: 'ok', redis: 'degraded' },
    },
  });
});

test('a dependency check that exceeds its deadline is marked unavailable', async () => {
  const health = createHealthService({
    checkPostgres: () => new Promise(() => {}),
    checkRedis: async () => 'PONG',
    timeoutMs: 15,
    logger: { error() {} },
  });
  const startedAt = Date.now();

  const result = await health.readiness();

  assert.equal(result.statusCode, 503);
  assert.equal(result.body.checks.postgres, 'unavailable');
  assert.ok(Date.now() - startedAt < 250);
});

test('concurrent readiness probes share the same in-flight dependency checks', async () => {
  let releasePostgres;
  let postgresChecks = 0;
  let redisChecks = 0;
  const postgresGate = new Promise((resolve) => { releasePostgres = resolve; });
  const health = createHealthService({
    checkPostgres: async () => {
      postgresChecks += 1;
      await postgresGate;
    },
    checkRedis: async () => {
      redisChecks += 1;
      return 'PONG';
    },
  });

  const first = health.readiness();
  const second = health.readiness();
  releasePostgres();

  assert.deepEqual(await first, await second);
  assert.equal(postgresChecks, 1);
  assert.equal(redisChecks, 1);
});

test('readiness reports workerHeartbeat without failing API readiness when worker is missing', async () => {
  const presentHealth = createHealthService({
    checkPostgres: async () => undefined,
    checkRedis: async () => 'PONG',
    checkWorkerHeartbeat: async () => ({ present: true, ageSeconds: 4 }),
  });
  const presentResult = await presentHealth.readiness();
  assert.equal(presentResult.statusCode, 200);
  assert.deepEqual(presentResult.body.workerHeartbeat, { present: true, ageSeconds: 4 });

  const missingHealth = createHealthService({
    checkPostgres: async () => undefined,
    checkRedis: async () => 'PONG',
    checkWorkerHeartbeat: async () => ({ present: false, ageSeconds: 75 }),
  });
  const missingResult = await missingHealth.readiness();
  assert.equal(missingResult.statusCode, 200);
  assert.equal(missingResult.body.status, 'ready');
  assert.deepEqual(missingResult.body.workerHeartbeat, { present: false, ageSeconds: 75 });
});

test('parseWorkerHeartbeat returns present: false when heartbeat value is invalid JSON', () => {
  const invalidJson = parseWorkerHeartbeat('{not-valid-json', null, 1_000_000);
  assert.deepEqual(invalidJson, { present: false, ageSeconds: null });

  const nonObjectJson = parseWorkerHeartbeat('12345', '2026-12-09T11:00:00.000Z', Date.parse('2026-12-09T11:01:10.000Z'));
  assert.deepEqual(nonObjectJson, { present: false, ageSeconds: 70 });
});
