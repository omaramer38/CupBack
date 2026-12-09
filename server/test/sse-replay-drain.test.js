import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import {
  SSE_REPLAY_MAX_EVENTS,
  SSE_REPLAY_WINDOW_MS,
  compareOutboxSeq,
  filterAuthorizedReplayEvents,
  formatSseMessage,
  parseLastEventId,
  parseLastEventTimestamp,
  parseOutboxSeq,
} from '../services/sse-outbox.service.js';
import {
  DEFAULT_SHUTDOWN_TIMEOUT_MS,
  getShutdownTimeoutMs,
  validateEnvironment,
} from '../config/environment.js';
import { OWNER_COOKIE_NAME, createOwnerSession } from '../auth/security.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(address.port)));
    });
  });
}

function parseSseChunks(buffer) {
  const frames = [];
  const rawBlocks = buffer.split(/\r?\n\r?\n/);
  for (const block of rawBlocks) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const frame = { id: null, event: null, retry: null, data: null, raw: block };
    const dataLines = [];
    for (const line of block.split(/\r?\n/)) {
      if (!line || line.startsWith(':')) continue;
      const idx = line.indexOf(':');
      const field = idx >= 0 ? line.slice(0, idx) : line;
      let val = idx >= 0 ? line.slice(idx + 1) : '';
      if (val.startsWith(' ')) val = val.slice(1);
      if (field === 'id') frame.id = val;
      else if (field === 'event') frame.event = val;
      else if (field === 'retry') frame.retry = Number(val);
      else if (field === 'data') dataLines.push(val);
    }
    if (dataLines.length) {
      const joined = dataLines.join('\n');
      try {
        frame.data = JSON.parse(joined);
      } catch {
        frame.data = joined;
      }
    }
    frames.push(frame);
  }
  return frames;
}

function openSseStream({ port, cookie, lastEventId = null, lastEventTimestamp = null }) {
  return new Promise((resolve, reject) => {
    const headers = {
      Accept: 'text/event-stream',
      Cookie: cookie,
    };
    if (lastEventId !== null) {
      headers['Last-Event-ID'] = lastEventId;
    }
    if (lastEventTimestamp !== null) {
      headers['X-Last-Event-Timestamp'] = lastEventTimestamp;
    }
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: '/api/events',
      method: 'GET',
      headers,
    }, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`Expected HTTP 200 for SSE, got ${res.statusCode}`));
        return;
      }
      let buffer = '';
      let closed = false;
      const listeners = new Set();
      const closeWaiters = new Set();

      const notifyFrames = () => {
        const parts = buffer.split(/\r?\n\r?\n/);
        buffer = parts.pop() || '';
        for (const rawBlock of parts) {
          const parsed = parseSseChunks(`${rawBlock}\n\n`);
          for (const frame of parsed) {
            for (const fn of listeners) fn(frame);
          }
        }
      };

      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buffer += chunk;
        notifyFrames();
      });
      res.on('end', () => {
        closed = true;
        if (buffer.trim()) {
          buffer += '\n\n';
          notifyFrames();
        }
        for (const fn of closeWaiters) fn();
        closeWaiters.clear();
      });
      res.on('close', () => {
        closed = true;
        for (const fn of closeWaiters) fn();
        closeWaiters.clear();
      });

      const received = [];
      listeners.add((frame) => received.push(frame));

      resolve({
        req,
        res,
        received,
        isClosed: () => closed,
        waitForFrames(predicate, timeoutMs = 5000) {
          if (predicate(received)) return Promise.resolve([...received]);
          return new Promise((resWait, rejWait) => {
            const timer = setTimeout(() => {
              listeners.delete(onFrame);
              rejWait(new Error(`Timed out waiting for SSE frames. Received: ${JSON.stringify(received)}`));
            }, timeoutMs);
            const onFrame = () => {
              if (predicate(received)) {
                clearTimeout(timer);
                listeners.delete(onFrame);
                resWait([...received]);
              }
            };
            listeners.add(onFrame);
          });
        },
        waitForClose(timeoutMs = 5000) {
          if (closed) return Promise.resolve();
          return new Promise((resClose, rejClose) => {
            const timer = setTimeout(() => {
              closeWaiters.delete(onDone);
              rejClose(new Error('Timed out waiting for SSE stream to close'));
            }, timeoutMs);
            const onDone = () => {
              clearTimeout(timer);
              resClose();
            };
            closeWaiters.add(onDone);
          });
        },
        drop() {
          req.destroy();
          res.destroy();
        },
      });
    });
    req.on('error', (err) => {
      if (err.code !== 'ECONNRESET') reject(err);
    });
    req.end();
  });
}

test('outbox seq IDs parse, compare numerically, and format SSE frames cleanly', () => {
  assert.equal(parseOutboxSeq(1), '1');
  assert.equal(parseOutboxSeq('42'), '42');
  assert.equal(parseOutboxSeq('0'), null);
  assert.equal(parseOutboxSeq('-5'), null);
  assert.equal(parseOutboxSeq('abc'), null);
  assert.equal(compareOutboxSeq('2', '10'), -1);
  assert.equal(compareOutboxSeq('10', '10'), 0);
  assert.equal(compareOutboxSeq('11', '2'), 1);

  assert.deepEqual(parseLastEventId(undefined), { present: false, valid: false, seq: null });
  assert.deepEqual(parseLastEventId('  '), { present: false, valid: false, seq: null });
  assert.deepEqual(parseLastEventId('7'), { present: true, valid: true, seq: '7' });
  assert.deepEqual(parseLastEventId('not-a-seq'), { present: true, valid: false, seq: null });

  const frame = formatSseMessage({
    id: '7',
    data: { action: 'order_status_updated', cafeId: 'cafe_1' },
  });
  assert.equal(
    frame,
    'id: 7\ndata: {"action":"order_status_updated","cafeId":"cafe_1"}\n\n',
  );

  const reconnectFrame = formatSseMessage({
    retry: 2500,
    event: 'reconnect',
    data: { type: 'reconnect', action: 'reconnect' },
  });
  assert.equal(
    reconnectFrame,
    'retry: 2500\nevent: reconnect\ndata: {"type":"reconnect","action":"reconnect"}\n\n',
  );
});

test('filterAuthorizedReplayEvents scopes replay by tenant/customer using seq and caps per connection', () => {
  const rows = [
    {
      seq: '1',
      id: randomUUID(),
      eventType: 'order.created',
      payload: { cafeId: 'cafe_a', action: 'new_order', order: { id: 'o1', customerId: 'cust_1' } },
    },
    {
      seq: '2',
      id: randomUUID(),
      eventType: 'order.created',
      payload: { cafeId: 'cafe_b', action: 'new_order', order: { id: 'o2', customerId: 'cust_2' } },
    },
    {
      seq: '3',
      id: randomUUID(),
      eventType: 'order.updated',
      payload: { cafeId: 'cafe_a', action: 'order_status_updated', customerId: 'spoofed', order: { id: 'o1', customerId: 'cust_1' } },
    },
    {
      seq: '4',
      id: randomUUID(),
      eventType: 'catalog.changed',
      payload: { cafeId: 'cafe_a', action: 'catalog_refresh' },
    },
  ];

  const ownerReplay = filterAuthorizedReplayEvents(rows, { owner: true, cafeId: 'cafe_a' }, { maxPerConnection: 2 });
  assert.equal(ownerReplay.length, 2);
  assert.deepEqual(ownerReplay.map((e) => e.id), ['1', '3']);

  const customerReplay = filterAuthorizedReplayEvents(rows, { customer: true, customerId: 'cust_1' });
  assert.deepEqual(customerReplay.map((e) => e.id), ['1', '3', '4']);
  assert.equal(customerReplay[1].payload.customerId, 'cust_1');
});

test('migration drops advisory-lock trigger and uses lock-free BIGSERIAL seq; SHUTDOWN_TIMEOUT_MS aligns with 30s drain', async () => {
  const migrationSql = await fs.readFile(
    path.join(serverDir, 'prisma', 'migrations', '20261209170000_outbox_monotonic_id_replay', 'migration.sql'),
    'utf8',
  );
  assert.match(migrationSql, /DROP TRIGGER IF EXISTS trg_outbox_events_monotonic_id/i);
  assert.match(migrationSql, /DROP FUNCTION IF EXISTS assign_outbox_event_monotonic_id/i);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS seq BIGSERIAL NOT NULL/i);
  assert.match(migrationSql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_outbox_events_seq/i);
  assert.doesNotMatch(migrationSql, /pg_advisory_xact_lock/i);

  assert.equal(DEFAULT_SHUTDOWN_TIMEOUT_MS, 30_000);
  assert.equal(getShutdownTimeoutMs({}), 30_000);
  assert.equal(getShutdownTimeoutMs({ SHUTDOWN_TIMEOUT_MS: '25000' }), 25_000);
  assert.throws(() => getShutdownTimeoutMs({ SHUTDOWN_TIMEOUT_MS: '500' }), /between 1000 and 120000/);

  const validated = validateEnvironment({
    NODE_ENV: 'test',
    AUTH_TOKEN_SECRET: 'a'.repeat(40),
    OTP_HASH_SECRET: 'b'.repeat(40),
    STORAGE_DRIVER: 'postgres',
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:5432/cupback',
  });
  assert.equal(validated.shutdownTimeoutMs, 30_000);
  assert.equal(SSE_REPLAY_WINDOW_MS, 5 * 60_000);
  assert.equal(SSE_REPLAY_MAX_EVENTS, 500);

  const composeText = await fs.readFile(path.resolve(serverDir, '..', 'docker-compose.yml'), 'utf8');
  assert.match(composeText, /SHUTDOWN_TIMEOUT_MS:\s*\$\{SHUTDOWN_TIMEOUT_MS:-30000\}/);
  assert.match(composeText, /stop_grace_period:\s*35s/);
});

test('PostgreSQL SSE replay on Last-Event-ID seq, no resync when absent, resync when invalid/stale, and 30s SIGTERM drain', {
  skip: !isSafeLocalAdminUrl(adminUrl)
    ? 'Set CUPBACK_MARKETING_TEST_DATABASE_URL to a loopback postgres/template1/cupback_test admin URL.'
    : false,
}, async (t) => {
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  const databaseName = `cupback_sse_test_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let db;
  let databaseCreated = false;
  let child;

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
    dbUrl.searchParams.set('connection_limit', '10');
    const testDbUrl = dbUrl.toString();

    const prismaCli = path.join(serverDir, 'node_modules', 'prisma', 'build', 'index.js');
    const pushResult = spawnSync(process.execPath, [prismaCli, 'db', 'push', '--skip-generate', '--accept-data-loss'], {
      cwd: serverDir,
      env: { ...process.env, DATABASE_URL: testDbUrl },
      encoding: 'utf8',
    });
    assert.equal(pushResult.status, 0, `prisma db push failed: ${pushResult.stdout}\n${pushResult.stderr}`);

    db = new PrismaClient({ datasources: { db: { url: testDbUrl } } });
    await db.$connect();

    // Verify no trigger exists on outbox_events and seq BIGSERIAL + unique index exist
    const triggers = await db.$queryRawUnsafe(
      `SELECT tgname FROM pg_trigger WHERE tgrelid = 'outbox_events'::regclass AND NOT tgisinternal`,
    );
    assert.equal(triggers.length, 0);

    // Seed minimal area + cafe + cafe_appearance + runtime_records state so server/index.js startup loadDb() and FK routes succeed
    await db.$executeRawUnsafe(
      `INSERT INTO areas(id, name_ar, name_en, updated_at) VALUES ('area_test_1', 'منطقة اختبار', 'Test Area', NOW()) ON CONFLICT (id) DO NOTHING`,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO cafes(id, name_ar, name_en, slug, area_id, phone_number, status, updated_at) VALUES ('cafe_test_1', 'مقهى اختبار', 'Test Cafe', 'test-cafe-1', 'area_test_1', '01000000001', 'active', NOW()) ON CONFLICT (id) DO NOTHING`,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO cafe_appearance(cafe_id, config, revision, updated_at) VALUES ('cafe_test_1', '{}'::jsonb, 1, NOW()) ON CONFLICT (cafe_id) DO NOTHING`,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO runtime_records(collection, record_id, payload, updated_at) VALUES ('meta', 'root', '{"version":1}'::jsonb, NOW()), ('cafes', 'cafe_test_1', '{"id":"cafe_test_1","name":"Test Cafe","status":{"isOpen":true}}'::jsonb, NOW()) ON CONFLICT (collection, record_id) DO NOTHING`,
    );

    // Seed old outbox rows (>5 min and >500 rows) before starting server to verify fresh connect without Last-Event-ID gets zero resync
    await db.$executeRawUnsafe(
      `INSERT INTO outbox_events(id, event_type, aggregate_id, priority, payload, published_at, created_at)
       SELECT gen_random_uuid()::text, 'catalog.changed', 'cafe_test_1', 10, '{"cafeId":"cafe_test_1","action":"catalog_refresh"}'::jsonb, NOW(), NOW() - INTERVAL '10 minutes'
       FROM generate_series(1, 510)`,
    );

    // Launch real API server against the disposable PostgreSQL DB with production SHUTDOWN_TIMEOUT_MS=30000
    const port = await getFreePort();
    const authSecret = 'sse-integration-auth-secret-32-bytes-01';
    const otpSecret = 'sse-integration-otp-secret-32-bytes-002';
    process.env.AUTH_TOKEN_SECRET = authSecret;
    const ownerToken = createOwnerSession({
      id: 'owner_test_1',
      role: 'cafe_owner',
      cafeId: 'cafe_test_1',
      displayName: 'Test Owner',
    });
    const ownerCookie = `${OWNER_COOKIE_NAME}=${encodeURIComponent(ownerToken)}`;

    const bootstrapCode = `
      import('./index.js');
      process.on('message', (msg) => {
        if (msg === 'SIGTERM') {
          process.emit('SIGTERM', 'SIGTERM');
          process.disconnect?.();
        }
      });
    `;
    let serverLogs = '';
    child = spawn(process.execPath, ['--input-type=module', '-e', bootstrapCode], {
      cwd: serverDir,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        STORAGE_DRIVER: 'postgres',
        DATABASE_URL: testDbUrl,
        PORT: String(port),
        SHUTDOWN_TIMEOUT_MS: '30000',
        AUTH_TOKEN_SECRET: authSecret,
        OTP_HASH_SECRET: otpSecret,
        SMS_PROVIDER: 'mock',
        ALLOWED_ORIGINS: 'http://localhost:5173',
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    child.stdout.on('data', (chunk) => { serverLogs += chunk.toString(); });
    child.stderr.on('data', (chunk) => { serverLogs += chunk.toString(); });

    await new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error(`Server failed to start:\n${serverLogs}`)), 10_000);
      const check = () => {
        if (/CupBack API running on port/.test(serverLogs)) {
          clearTimeout(deadline);
          resolve();
        }
      };
      child.stdout.on('data', check);
      child.once('exit', (code) => {
        clearTimeout(deadline);
        reject(new Error(`Server exited early (${code}):\n${serverLogs}`));
      });
    });

    // 1) Fresh connection with NO Last-Event-ID receives zero resync events and starts live
    const freshStream = await openSseStream({ port, cookie: ownerCookie });
    await freshStream.waitForFrames((frames) => frames.some((f) => f.data?.type === 'connected'));
    const loyaltyRes = await new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1',
        port,
        path: '/api/cafes/cafe_test_1/loyalty-programs',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: ownerCookie,
        },
      }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode, body }));
      });
      req.on('error', reject);
      req.write(JSON.stringify({ title: 'Live Loyalty', requiredOrders: 6 }));
      req.end();
    });
    assert.equal(loyaltyRes.status, 201, `Unexpected loyalty response: ${loyaltyRes.status} ${loyaltyRes.body}\n${serverLogs}`);
    await freshStream.waitForFrames((frames) => frames.some((f) => f.data?.action === 'loyalty_updated'));
    assert.equal(
      freshStream.received.some((f) => f.event === 'resync'),
      false,
      'Fresh connection without Last-Event-ID must receive zero resync events',
    );
    const liveEventFrame = freshStream.received.find((f) => f.data?.action === 'loyalty_updated');
    assert.ok(parseOutboxSeq(liveEventFrame.id), `Expected numeric seq id on SSE event, got ${liveEventFrame.id}`);
    freshStream.drop();

    // 2) Write anchor outbox event, connect, drop, write 3 outbox events, reconnect with Last-Event-ID + timestamp
    const anchorRow = (await db.$queryRawUnsafe(
      'INSERT INTO outbox_events(id,event_type,aggregate_id,priority,payload,published_at) VALUES($1,$2,$3,$4,$5::jsonb,NOW()) RETURNING seq::text AS seq, created_at AS "createdAt"',
      randomUUID(),
      'catalog.changed',
      'cafe_test_1',
      5,
      JSON.stringify({ cafeId: 'cafe_test_1', action: 'status_updated', status: { isOpen: true } }),
    ))[0];
    const anchorSeq = anchorRow.seq;
    const anchorTimestamp = new Date(anchorRow.createdAt).toISOString();
    const clientSeenSeqs = new Set([liveEventFrame.id, anchorSeq]);

    const firstStream = await openSseStream({ port, cookie: ownerCookie });
    await firstStream.waitForFrames((frames) => frames.some((f) => f.data?.type === 'connected'));
    firstStream.drop();

    const insertedThreeSeqs = [];
    for (let i = 1; i <= 3; i++) {
      const rows = await db.$queryRawUnsafe(
        'INSERT INTO outbox_events(id,event_type,aggregate_id,priority,payload,published_at) VALUES($1,$2,$3,$4,$5::jsonb,NOW()) RETURNING seq::text AS seq',
        randomUUID(),
        'order.updated',
        `ord_replay_${i}`,
        5,
        JSON.stringify({
          cafeId: 'cafe_test_1',
          action: 'order_status_updated',
          orderId: `ord_replay_${i}`,
          state: i === 1 ? 'preparing' : i === 2 ? 'ready' : 'done',
          order: { id: `ord_replay_${i}`, customerId: 'cust_test_1', state: i === 1 ? 'preparing' : i === 2 ? 'ready' : 'done' },
        }),
      );
      insertedThreeSeqs.push(rows[0].seq);
    }
    await db.$queryRawUnsafe(
      'INSERT INTO outbox_events(id,event_type,aggregate_id,priority,payload,published_at) VALUES($1,$2,$3,$4,$5::jsonb,NOW()) RETURNING seq::text AS seq',
      randomUUID(),
      'order.updated',
      'ord_other_cafe',
      5,
      JSON.stringify({ cafeId: 'cafe_other', action: 'order_status_updated', orderId: 'ord_other_cafe', state: 'ready' }),
    );

    const replayedStream = await openSseStream({
      port,
      cookie: ownerCookie,
      lastEventId: anchorSeq,
      lastEventTimestamp: anchorTimestamp,
    });
    const replayedFrames = await replayedStream.waitForFrames(
      (frames) => frames.filter((f) => f.id !== null && !clientSeenSeqs.has(f.id)).length >= 3,
    );
    const replayedEventFrames = replayedFrames.filter((f) => f.id !== null && !clientSeenSeqs.has(f.id));
    for (const f of replayedEventFrames) clientSeenSeqs.add(f.id);
    assert.equal(replayedEventFrames.length, 3);
    assert.deepEqual(replayedEventFrames.map((f) => f.id), insertedThreeSeqs);
    assert.deepEqual(
      replayedEventFrames.map((f) => f.data.orderId),
      ['ord_replay_1', 'ord_replay_2', 'ord_replay_3'],
    );
    console.log('=== PROOF: REPLAYED 3 OUTBOX EVENTS ON RECONNECT ===');
    for (const frame of replayedEventFrames) {
      console.log(frame.raw.trim());
    }
    console.log('=== END REPLAY PROOF ===');

    // 2b) Deterministic T1/T2 uncommitted-gap test:
    // T1 inserts outbox event and stays uncommitted; T2 inserts & commits; client receives T2 and disconnects;
    // T1 commits; client reconnects with T2 checkpoint (Last-Event-ID + timestamp) and MUST receive T1.
    const t1Db = new PrismaClient({ datasources: { db: { url: dbUrl.toString() } } });
    await t1Db.$connect();
    let resolveT1Inserted;
    let rejectT1Inserted;
    const t1Inserted = new Promise((resolve, reject) => {
      resolveT1Inserted = resolve;
      rejectT1Inserted = reject;
    });
    let releaseT1Commit;
    const t1CanCommit = new Promise((resolve) => {
      releaseT1Commit = resolve;
    });
    const t1TxPromise = t1Db.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe(
        'INSERT INTO outbox_events(id,event_type,aggregate_id,priority,payload,published_at) VALUES($1,$2,$3,$4,$5::jsonb,NOW()) RETURNING seq::text AS seq',
        randomUUID(),
        'order.updated',
        'ord_gap_t1',
        5,
        JSON.stringify({
          cafeId: 'cafe_test_1',
          action: 'order_status_updated',
          orderId: 'ord_gap_t1',
          state: 'preparing',
          order: { id: 'ord_gap_t1', customerId: 'cust_test_1', state: 'preparing' },
        }),
      );
      resolveT1Inserted(rows[0].seq);
      await t1CanCommit;
    }, { timeout: 15_000 }).catch((err) => {
      rejectT1Inserted(err);
      throw err;
    });

    try {
      const t1Seq = await t1Inserted;

      const t2Row = (await db.$queryRawUnsafe(
        'INSERT INTO outbox_events(id,event_type,aggregate_id,priority,payload,published_at) VALUES($1,$2,$3,$4,$5::jsonb,NOW()) RETURNING seq::text AS seq, created_at AS "createdAt"',
        randomUUID(),
        'order.updated',
        'ord_gap_t2',
        5,
        JSON.stringify({
          cafeId: 'cafe_test_1',
          action: 'order_status_updated',
          orderId: 'ord_gap_t2',
          state: 'ready',
          order: { id: 'ord_gap_t2', customerId: 'cust_test_1', state: 'ready' },
        }),
      ))[0];
      const t2Seq = t2Row.seq;
      const t2CreatedAt = new Date(t2Row.createdAt).toISOString();
      assert.ok(BigInt(t1Seq) < BigInt(t2Seq), `Expected T1 seq (${t1Seq}) < T2 seq (${t2Seq})`);

      const gapBeforeStream = await openSseStream({
        port,
        cookie: ownerCookie,
        lastEventId: insertedThreeSeqs[2],
        lastEventTimestamp: t2CreatedAt,
      });
      await gapBeforeStream.waitForFrames((frames) => frames.some((f) => f.data?.orderId === 'ord_gap_t2'));
      const t2Frame = gapBeforeStream.received.find((f) => f.data?.orderId === 'ord_gap_t2');
      assert.equal(t2Frame.id, t2Seq);
      assert.equal(
        gapBeforeStream.received.some((f) => f.data?.orderId === 'ord_gap_t1'),
        false,
        'Uncommitted T1 must not be visible before commit',
      );
      gapBeforeStream.drop();

      // Client checkpoints at T2 (higher seq) and seenSeqs
      const gapSeenSeqs = new Set([t2Seq, ...insertedThreeSeqs, anchorSeq, liveEventFrame.id]);

      // Now T1 commits after client already checkpointed at T2
      releaseT1Commit();
      await t1TxPromise;

      const gapAfterStream = await openSseStream({
        port,
        cookie: ownerCookie,
        lastEventId: t2Seq,
        lastEventTimestamp: t2CreatedAt,
      });
      const gapFrames = await gapAfterStream.waitForFrames(
        (frames) => frames.some((f) => f.id === t1Seq),
      );
      const dedupedNewFrames = gapFrames.filter((f) => f.id !== null && !gapSeenSeqs.has(f.id));
      const deliveredT1 = dedupedNewFrames.find((f) => f.id === t1Seq);
      assert.ok(deliveredT1, `Expected T1 (seq=${t1Seq}) to be replayed after checkpointing at T2 (seq=${t2Seq})`);
      assert.equal(deliveredT1.data.orderId, 'ord_gap_t1');
      assert.equal(
        dedupedNewFrames.some((f) => f.id === t2Seq),
        false,
        'Already-seen T2 must be deduped by client seq set',
      );
      console.log('=== PROOF: DETERMINISTIC T1/T2 UNCOMMITTED GAP REPLAY ===');
      console.log(`T1 seq=${t1Seq} (inserted uncommitted first, committed after client checkpoint)`);
      console.log(`T2 seq=${t2Seq} createdAt=${t2CreatedAt} (committed & received first; client checkpointed at seq=${t2Seq})`);
      console.log(deliveredT1.raw.trim());
      console.log('=== END T1/T2 GAP PROOF ===');
      gapAfterStream.drop();
    } finally {
      releaseT1Commit?.();
      await t1TxPromise.catch(() => {});
      await t1Db.$disconnect().catch(() => {});
    }

    // 3) Invalid Last-Event-ID sends one `event: resync`
    const invalidStream = await openSseStream({ port, cookie: ownerCookie, lastEventId: 'bad-id-abc' });
    const invalidFrames = await invalidStream.waitForFrames((frames) => frames.some((f) => f.event === 'resync'));
    assert.equal(invalidFrames.find((f) => f.event === 'resync').data.reason, 'invalid_last_event_id');
    invalidStream.drop();

    // 4) Old Last-Event-ID (> 5 minutes) sends one `event: resync`
    await db.$executeRawUnsafe(
      `UPDATE outbox_events SET created_at = NOW() - INTERVAL '6 minutes' WHERE seq = $1::bigint`,
      anchorSeq,
    );
    const staleStream = await openSseStream({ port, cookie: ownerCookie, lastEventId: anchorSeq });
    const staleFrames = await staleStream.waitForFrames((frames) => frames.some((f) => f.event === 'resync'));
    const resyncFrame = staleFrames.find((f) => f.event === 'resync');
    assert.equal(resyncFrame.data.type, 'resync');
    assert.equal(resyncFrame.data.reason, 'outside_time_window');
    staleStream.drop();

    // 5) Over 500 events newer than anchor sends `event: resync`
    const freshAnchorSeq = (await db.$queryRawUnsafe(
      'INSERT INTO outbox_events(id,event_type,aggregate_id,priority,payload,published_at) VALUES($1,$2,$3,$4,$5::jsonb,NOW()) RETURNING seq::text AS seq',
      randomUUID(),
      'catalog.changed',
      'cafe_test_1',
      5,
      JSON.stringify({ cafeId: 'cafe_test_1', action: 'catalog_refresh' }),
    ))[0].seq;
    await db.$executeRawUnsafe(
      `INSERT INTO outbox_events(id, event_type, aggregate_id, priority, payload, published_at)
       SELECT gen_random_uuid()::text, 'catalog.changed', 'cafe_other', 10, '{"cafeId":"cafe_other","action":"catalog_refresh"}'::jsonb, NOW()
       FROM generate_series(1, 501)`,
    );
    const overflowStream = await openSseStream({ port, cookie: ownerCookie, lastEventId: freshAnchorSeq });
    const overflowFrames = await overflowStream.waitForFrames((frames) => frames.some((f) => f.event === 'resync'));
    assert.equal(overflowFrames.find((f) => f.event === 'resync').data.reason, 'outside_event_window');
    overflowStream.drop();

    // 6) SIGTERM drain on live connected SSE client with SHUTDOWN_TIMEOUT_MS=30000
    const exitPromise = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
    const logOffsetBeforeTerm = serverLogs.length;
    if (process.platform === 'win32') {
      child.send('SIGTERM');
    } else {
      child.kill('SIGTERM');
    }
    await replayedStream.waitForClose(5000);
    const exitInfo = await exitPromise;
    assert.equal(exitInfo.code, 0, `Expected clean exit 0 on SIGTERM, got ${JSON.stringify(exitInfo)}\n${serverLogs}`);

    const reconnectFrame = replayedStream.received.find((f) => f.event === 'reconnect');
    assert.ok(reconnectFrame, `Expected reconnect event before socket close. Frames: ${JSON.stringify(replayedStream.received)}`);
    assert.equal(reconnectFrame.retry, 2500);
    assert.equal(reconnectFrame.data.type, 'reconnect');
    assert.equal(reconnectFrame.data.reason, 'server_shutdown');

    const sigtermLogSlice = serverLogs.slice(logOffsetBeforeTerm);
    const reconnectIdx = sigtermLogSlice.indexOf('api.sse.reconnect_sent');
    const closedIdx = sigtermLogSlice.indexOf('api.sse.socket_closed');
    assert.ok(reconnectIdx >= 0, `Expected api.sse.reconnect_sent in SIGTERM log:\n${sigtermLogSlice}`);
    assert.ok(closedIdx > reconnectIdx, `Expected api.sse.socket_closed after api.sse.reconnect_sent:\n${sigtermLogSlice}`);
    assert.match(sigtermLogSlice, /"shutdownTimeoutMs":30000/);
    console.log('=== PROOF: ACTUAL SIGTERM DRAIN LOG ===');
    console.log(sigtermLogSlice.trim());
    console.log('=== END SIGTERM LOG ===');
  } finally {
    if (child && child.exitCode === null) {
      child.kill('SIGKILL');
    }
    await db?.$disconnect();
    if (databaseCreated) {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => {});
    }
    await admin.$disconnect();
  }
});
