import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import {
  OUTBOX_RETENTION_BATCH_SIZE,
  OUTBOX_RETENTION_INTERVAL_MS,
  prunePublishedOutboxEvents,
} from '../jobs/outbox-retention.js';

const adminUrl = process.env.CUPBACK_MARKETING_TEST_DATABASE_URL;
function isSafeLocalAdminUrl(value) {
  if (!value) return false;
  try {
    const url = new URL(value);
    const localHost = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
    const safeDatabase = ['postgres', 'template1', 'cupback_test'].includes(url.pathname.replace(/^\//, ''));
    return localHost && safeDatabase;
  } catch {
    return false;
  }
}

test('prunePublishedOutboxEvents deletes in bounded batches with pauses and stops when empty', async () => {
  const executed = [];
  const sleeps = [];
  const logs = [];
  const counts = [5000, 5000, 320];
  let callIndex = 0;

  const mockPrisma = {
    async $executeRawUnsafe(sql, ...params) {
      executed.push({ sql, params });
      return counts[callIndex++] ?? 0;
    },
  };

  const result = await prunePublishedOutboxEvents(mockPrisma, {
    pauseMs: 25,
    sleep: async (ms) => { sleeps.push(ms); },
    logger: { log: (msg) => logs.push(msg) },
  });

  assert.equal(OUTBOX_RETENTION_BATCH_SIZE, 5000);
  assert.equal(OUTBOX_RETENTION_INTERVAL_MS, 10 * 60_000);
  assert.deepEqual(result, {
    batches: 3,
    batchCounts: [5000, 5000, 320],
    totalDeleted: 10320,
  });
  assert.deepEqual(sleeps, [25, 25]);
  assert.equal(executed.length, 3);
  for (const call of executed) {
    assert.deepEqual(call.params, [5000]);
    assert.match(call.sql, /LIMIT \$1/);
    assert.match(call.sql, /published_at < NOW\(\) - INTERVAL '7 days'/);
  }
  assert.equal(logs.length, 1);
  const parsedLog = JSON.parse(logs[0]);
  assert.equal(parsedLog.event, 'worker.outbox.retention_cleanup');
  assert.equal(parsedLog.batches, 3);
  assert.equal(parsedLog.totalDeleted, 10320);
});

test('prunePublishedOutboxEvents stops immediately when nothing is left and respects shouldStop', async () => {
  let calls = 0;
  const mockPrisma = {
    async $executeRawUnsafe() {
      calls += 1;
      return calls === 1 ? 5000 : 0;
    },
  };

  const emptyResult = await prunePublishedOutboxEvents(
    { async $executeRawUnsafe() { return 0; } },
    { logger: { log() {} } },
  );
  assert.deepEqual(emptyResult, { batches: 0, batchCounts: [], totalDeleted: 0 });

  let stop = false;
  const stoppedResult = await prunePublishedOutboxEvents(mockPrisma, {
    pauseMs: 1,
    shouldStop: () => stop,
    sleep: async () => { stop = true; },
    logger: { log() {} },
  });
  assert.deepEqual(stoppedResult, { batches: 1, batchCounts: [5000], totalDeleted: 5000 });
  assert.equal(calls, 1);
});

test('worker.js runs outbox retention on a 10-minute timer instead of dispatchCycles % 300', async () => {
  const workerSrc = await fs.readFile(new URL('../jobs/worker.js', import.meta.url), 'utf8');
  assert.doesNotMatch(workerSrc, /dispatchCycles/);
  assert.doesNotMatch(workerSrc, /%\s*300/);
  assert.match(workerSrc, /OUTBOX_RETENTION_INTERVAL_MS/);
  assert.match(workerSrc, /prunePublishedOutboxEvents/);
  assert.match(workerSrc, /clearInterval\(retentionInterval\)/);
});

test('local PostgreSQL outbox retention deletes more than one 5000-row batch', {
  skip: !isSafeLocalAdminUrl(adminUrl)
    ? 'Set CUPBACK_MARKETING_TEST_DATABASE_URL to a loopback postgres/template1/cupback_test admin URL.'
    : false,
}, async (t) => {
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  const databaseName = `cupback_outbox_test_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let db;
  let databaseCreated = false;
  try {
    try {
      await admin.$connect();
      await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
      databaseCreated = true;
    } catch (error) {
      t.skip(`Local test PostgreSQL is unavailable: ${error.message}`);
      return;
    }

    const dbUrl = new URL(adminUrl);
    dbUrl.pathname = `/${databaseName}`;
    db = new PrismaClient({ datasources: { db: { url: dbUrl.toString() } } });
    await db.$connect();

    await db.$executeRawUnsafe(`
      CREATE TABLE outbox_events (
        id TEXT PRIMARY KEY,
        event_type VARCHAR(80) NOT NULL,
        aggregate_id VARCHAR(255) NOT NULL,
        priority INTEGER NOT NULL DEFAULT 10 CHECK (priority BETWEEN 1 AND 100),
        payload JSONB NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        locked_at TIMESTAMPTZ,
        published_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await db.$executeRawUnsafe(`
      CREATE INDEX idx_outbox_dispatch
        ON outbox_events (published_at, available_at, priority, created_at)
    `);
    await db.$executeRawUnsafe(`
      CREATE INDEX idx_outbox_pending_dispatch
        ON outbox_events (priority ASC, created_at ASC, available_at)
        WHERE published_at IS NULL
    `);

    await db.$executeRawUnsafe(`
      INSERT INTO outbox_events (id, event_type, aggregate_id, priority, payload, published_at, created_at)
      SELECT
        'expired-' || g,
        'order.updated',
        'agg-' || g,
        10,
        '{}'::jsonb,
        NOW() - INTERVAL '8 days',
        NOW() - INTERVAL '8 days'
      FROM generate_series(1, 6250) AS g
    `);
    await db.$executeRawUnsafe(`
      INSERT INTO outbox_events (id, event_type, aggregate_id, priority, payload, published_at, created_at)
      SELECT
        'recent-' || g,
        'order.updated',
        'agg-recent-' || g,
        10,
        '{}'::jsonb,
        NOW() - INTERVAL '1 day',
        NOW() - INTERVAL '1 day'
      FROM generate_series(1, 5) AS g
    `);
    await db.$executeRawUnsafe(`
      INSERT INTO outbox_events (id, event_type, aggregate_id, priority, payload, published_at, created_at)
      SELECT
        'pending-' || g,
        'order.updated',
        'agg-pending-' || g,
        10,
        '{}'::jsonb,
        NULL,
        NOW()
      FROM generate_series(1, 5) AS g
    `);

    const result = await prunePublishedOutboxEvents(db);
    assert.deepEqual(result, {
      batches: 2,
      batchCounts: [5000, 1250],
      totalDeleted: 6250,
    });

    const remainingRows = await db.$queryRawUnsafe(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE published_at < NOW() - INTERVAL '7 days')::int AS expired
      FROM outbox_events
    `);
    assert.equal(remainingRows[0].total, 10);
    assert.equal(remainingRows[0].expired, 0);
  } finally {
    await db?.$disconnect();
    if (databaseCreated) {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => {});
    }
    await admin.$disconnect();
  }
});
