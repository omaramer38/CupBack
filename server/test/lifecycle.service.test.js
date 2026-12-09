import test from 'node:test';
import assert from 'node:assert/strict';

const lifecycleModule = await import('../services/lifecycle.service.js').catch(() => null);

function withTimeout(...args) {
  assert.equal(typeof lifecycleModule?.withTimeout, 'function');
  return lifecycleModule.withTimeout(...args);
}

function createShutdownCoordinator(options) {
  assert.equal(typeof lifecycleModule?.createShutdownCoordinator, 'function');
  return lifecycleModule.createShutdownCoordinator(options);
}

function initializeWorkerDependencies(...args) {
  assert.equal(typeof lifecycleModule?.initializeWorkerDependencies, 'function');
  return lifecycleModule.initializeWorkerDependencies(...args);
}

test('withTimeout returns successful operation results', async () => {
  assert.equal(await withTimeout(async () => 'connected', 50, 'PostgreSQL'), 'connected');
});

test('withTimeout rejects a dependency operation that exceeds its deadline', async () => {
  await assert.rejects(
    withTimeout(() => new Promise(() => {}), 10, 'PostgreSQL connection'),
    /PostgreSQL connection timed out/i,
  );
});

test('worker startup fails on Redis loss after PostgreSQL succeeds', async () => {
  const completedChecks = [];
  await assert.rejects(
    initializeWorkerDependencies({
      connectPostgres: async () => { completedChecks.push('postgres-connect'); },
      checkPostgres: async () => { completedChecks.push('postgres-query'); },
      pingRedis: async () => {
        completedChecks.push('redis-ping');
        throw new Error('Redis connection refused.');
      },
      timeoutMs: 100,
    }),
    /Redis connection refused/i,
  );
  assert.deepEqual(completedChecks, ['postgres-connect', 'postgres-query', 'redis-ping']);
});

test('worker startup does not attempt Redis after PostgreSQL connection failure', async () => {
  const completedChecks = [];
  await assert.rejects(
    initializeWorkerDependencies({
      connectPostgres: async () => {
        completedChecks.push('postgres-connect');
        throw new Error('PostgreSQL connection refused.');
      },
      checkPostgres: async () => { completedChecks.push('postgres-query'); },
      pingRedis: async () => { completedChecks.push('redis-ping'); },
      timeoutMs: 100,
    }),
    /PostgreSQL connection refused/i,
  );
  assert.deepEqual(completedChecks, ['postgres-connect']);
});

test('repeated shutdown signals share one cleanup execution', async () => {
  let closeCount = 0;
  const shutdown = createShutdownCoordinator({
    steps: [{ name: 'HTTP server', run: async () => { closeCount += 1; } }],
    timeoutMs: 100,
    onError() {},
    onTimeout() {},
  });

  const firstShutdown = shutdown('SIGTERM');
  const repeatedShutdown = shutdown('SIGINT');
  assert.equal(firstShutdown, repeatedShutdown);
  assert.deepEqual(await firstShutdown, { ok: true });
  assert.equal(closeCount, 1);
});

test('a failed cleanup step is reported and does not skip later cleanup', async () => {
  const errors = [];
  let prismaClosed = false;
  const shutdown = createShutdownCoordinator({
    steps: [
      { name: 'Redis', run: async () => { throw new Error('connection closed'); } },
      { name: 'Prisma', run: async () => { prismaClosed = true; } },
    ],
    timeoutMs: 100,
    onError: (name, error) => errors.push([name, error.message]),
    onTimeout() {},
  });

  assert.deepEqual(await shutdown('SIGTERM'), { ok: false });
  assert.deepEqual(errors, [['Redis', 'connection closed']]);
  assert.equal(prismaClosed, true);
});

test('a shutdown deadline invokes its timeout handler once', async () => {
  let timeoutCount = 0;
  const shutdown = createShutdownCoordinator({
    steps: [{ name: 'HTTP server', run: () => new Promise(() => {}) }],
    timeoutMs: 10,
    onError() {},
    onTimeout() { timeoutCount += 1; },
  });

  const result = await shutdown('SIGTERM');
  await shutdown('SIGINT');

  assert.deepEqual(result, { ok: false, timedOut: true });
  assert.equal(timeoutCount, 1);
});
