import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../auth/security.js';
import { canonicalizeEgyptianPhone } from '../services/phone-normalization.service.js';
import { getLocalPostgresTestAdminUrl, isSafeLocalAdminUrl } from './helpers/local-postgres-test-admin.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const adminUrl = getLocalPostgresTestAdminUrl(process.env.CUPBACK_MARKETING_TEST_DATABASE_URL);

function randomPhoneSuffix() {
  return String(Math.floor(10000000 + Math.random() * 89999999));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 33189;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

async function startApiServer(port, databaseUrl) {
  const child = spawn(process.execPath, [path.join(serverDir, 'index.js')], {
    cwd: serverDir,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      STORAGE_DRIVER: 'postgres',
      DATABASE_URL: databaseUrl,
      PORT: String(port),
      CUPBACK_DISABLE_RATE_LIMIT: 'true',
      SMS_PROVIDER: 'mock',
      PAYMENT_GATEWAY: 'FakeGateway',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  child.stdout.on('data', (d) => { output += d.toString(); });
  child.stderr.on('data', (d) => { output += d.toString(); });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Server failed to start on port ${port}. Output:\n${output}`));
    }, 15_000);
    const onData = () => {
      if (output.includes(`CupBack API running on port ${port}`)) {
        clearTimeout(timer);
        child.stdout.off('data', onData);
        resolve();
      }
    };
    child.stdout.on('data', onData);
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early (${code}). Output:\n${output}`));
    });
  });

  return child;
}

test('Phase 2a: strict roles, cross-cafe isolation, owner barista lifecycle, and immediate revocation', {
  skip: !isSafeLocalAdminUrl(adminUrl)
    ? 'Set CUPBACK_MARKETING_TEST_DATABASE_URL to a loopback postgres/template1/cupback_test admin URL.'
    : false,
}, async () => {
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  const databaseName = `cupback_staff_test_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let db;
  let databaseCreated = false;
  let serverChild;

  try {
    await admin.$connect();
    await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;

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

    await db.$executeRawUnsafe(
      `INSERT INTO permissions (name, guard_name, created_at, updated_at)
       VALUES ('orders', 'api', NOW(), NOW()),
              ('stock', 'api', NOW(), NOW()),
              ('cash_confirm', 'api', NOW(), NOW()),
              ('menu', 'api', NOW(), NOW()),
              ('customers', 'api', NOW(), NOW()),
              ('customer_block', 'api', NOW(), NOW()),
              ('reports', 'api', NOW(), NOW()),
              ('payroll', 'api', NOW(), NOW())
       ON CONFLICT DO NOTHING`,
    );

    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const runId = randomUUID().slice(0, 8);
    const cafeAId = `test_cafe_a_${runId}`;
    const cafeBId = `test_cafe_b_${runId}`;
    const areaId = `test_area_${runId}`;
    const ownerAPhone = `010${randomPhoneSuffix()}`;
    const ownerBPhone = `011${randomPhoneSuffix()}`;
    const baristaPhone1 = `012${randomPhoneSuffix()}`;
    const baristaPhone2 = `015${randomPhoneSuffix()}`;
    const customerPhone = canonicalizeEgyptianPhone(`010${randomPhoneSuffix()}`);
    const ownerPassword = 'OwnerStrongPassword!2026';
    const baristaPass1 = 'BaristaPassOne!2026';
    const baristaPass2 = 'BaristaPassTwo!2026';

    const ownerAId = randomUUID();
    const ownerBId = randomUUID();
    const customerId = randomUUID();
    const customerToken = `cust_tok_${randomBytes(24).toString('hex')}`;
    const customerTokenHash = createHash('sha256').update(customerToken).digest('hex');

    await db.$executeRawUnsafe(
      `INSERT INTO areas(id, name_ar, name_en, updated_at) VALUES ($1, 'منطقة اختبار', 'Test Area', NOW())`,
      areaId,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO cafes(id, name_ar, name_en, slug, area_id, phone_number, status, updated_at)
       VALUES ($1, 'كافيه أ', 'Cafe A', $2, $3, $4, 'active', NOW()),
              ($5, 'كافيه ب', 'Cafe B', $6, $3, $7, 'active', NOW())`,
      cafeAId,
      `cafe-a-${runId}`,
      areaId,
      ownerAPhone,
      cafeBId,
      `cafe-b-${runId}`,
      ownerBPhone,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO cafe_appearance(cafe_id, config, revision, updated_at)
       VALUES ($1, '{}'::jsonb, 1, NOW()), ($2, '{}'::jsonb, 1, NOW())`,
      cafeAId,
      cafeBId,
    );

    const ownerHash = await hashPassword(ownerPassword);
    await db.$executeRawUnsafe(
      `INSERT INTO cafe_owner_accounts (id, phone, display_name, cafe_id, password_hash, role, is_active, created_at, updated_at)
       VALUES ($1, $2, 'Owner A', $3, $4, 'cafe_owner', TRUE, NOW(), NOW()),
              ($5, $6, 'Owner B', $7, $4, 'cafe_owner', TRUE, NOW(), NOW())`,
      ownerAId,
      ownerAPhone,
      cafeAId,
      ownerHash,
      ownerBId,
      ownerBPhone,
      cafeBId,
    );

    await db.$executeRawUnsafe(
      `INSERT INTO customer_accounts (id, full_name, phone_number, phone_verified_at, status, created_at, updated_at)
       VALUES ($1, 'Test Customer', $2, NOW(), 'active', NOW(), NOW())`,
      customerId,
      customerPhone,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO customer_sessions (id, customer_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '1 day', NOW())`,
      randomUUID(),
      customerId,
      customerTokenHash,
    );

    serverChild = await startApiServer(port, testDbUrl);

    function extractCookie(res) {
      const setCookie = res.headers.get('set-cookie') || '';
      const m = setCookie.match(/cupback_owner=([^;]+)/);
      return m ? m[1] : null;
    }

    // 1. Customer-scoped token cannot reach any barista or owner endpoint
    for (const [method, urlPath] of [
      ['GET', '/api/barista/session'],
      ['GET', '/api/owner/session'],
      ['GET', `/api/cafes/${cafeAId}/orders`],
      ['GET', `/api/cafes/${cafeAId}/staff`],
      ['POST', `/api/cafes/${cafeAId}/staff`],
    ]) {
      const r = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: { Authorization: `Bearer ${customerToken}` },
      });
      assert.ok(r.status === 401 || r.status === 403, `Expected 401/403 for customer token on ${method} ${urlPath}, got ${r.status}`);
    }

    // 2. Owners log in
    const ownerALogin = await fetch(`${baseUrl}/api/owner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: ownerAPhone, password: ownerPassword }),
    });
    assert.equal(ownerALogin.status, 200);
    const ownerAToken = extractCookie(ownerALogin);
    assert.ok(ownerAToken);

    const ownerBLogin = await fetch(`${baseUrl}/api/owner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: ownerBPhone, password: ownerPassword }),
    });
    assert.equal(ownerBLogin.status, 200);
    const ownerBToken = extractCookie(ownerBLogin);
    assert.ok(ownerBToken);

    // 3. Owner A creates a barista in Cafe A
    const createBaristaRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`,
      },
      body: JSON.stringify({
        name: 'Barista One',
        phone: baristaPhone1,
        roleKey: 'barista',
        permissions: ['orders', 'stock'],
        password: baristaPass1,
      }),
    });
    assert.equal(createBaristaRes.status, 201);
    const createdData = await createBaristaRes.json();
    const baristaStaffId = createdData.data.staff.id;
    assert.ok(baristaStaffId);

    // 4. A barista belongs to exactly one cafe: Owner B cannot add the same barista to Cafe B
    const crossCafeAssignRes = await fetch(`${baseUrl}/api/cafes/${cafeBId}/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerBToken}`,
      },
      body: JSON.stringify({
        name: 'Barista One',
        phone: baristaPhone1,
        roleKey: 'barista',
        permissions: ['orders'],
        password: baristaPass1,
      }),
    });
    assert.equal(crossCafeAssignRes.status, 409);

    // 5. Barista logs in via dedicated /api/barista/login and gets role 'barista'
    const baristaLoginRes = await fetch(`${baseUrl}/api/barista/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: baristaPhone1, password: baristaPass1 }),
    });
    assert.equal(baristaLoginRes.status, 200);
    const baristaLoginBody = await baristaLoginRes.json();
    assert.equal(baristaLoginBody.data.role, 'barista');
    assert.equal(baristaLoginBody.data.cafeId, cafeAId);
    const baristaToken = baristaLoginBody.data.token;
    assert.ok(baristaToken);

    // 6. Barista acts inside Cafe A, cannot read/write Cafe B (real second cafe), and cannot create/delete baristas
    const ownOrdersRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/orders`, {
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(ownOrdersRes.status, 200);

    const otherCafeOrdersRes = await fetch(`${baseUrl}/api/cafes/${cafeBId}/orders`, {
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(otherCafeOrdersRes.status, 403);

    const otherCafeWriteRes = await fetch(`${baseUrl}/api/cafes/${cafeBId}/menu`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${baristaToken}`,
      },
      body: JSON.stringify({ itemId: 'nonexistent', inStock: false }),
    });
    assert.equal(otherCafeWriteRes.status, 403);

    const baristaListStaffRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/staff`, {
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(baristaListStaffRes.status, 403);

    const baristaCreateStaffRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${baristaToken}`,
      },
      body: JSON.stringify({
        name: 'Unauthorized Barista',
        phone: `010${randomPhoneSuffix()}`,
        roleKey: 'barista',
        permissions: ['orders'],
        password: baristaPass1,
      }),
    });
    assert.equal(baristaCreateStaffRes.status, 403);

    const baristaDeleteStaffRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/staff/${baristaStaffId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(baristaDeleteStaffRes.status, 403);

    // 7. Owner lists, updates name & phone, and changes password
    const listRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/staff`, {
      headers: { Authorization: `Bearer ${ownerAToken}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.ok(listBody.data.items.some((s) => s.id === baristaStaffId));

    const updateRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/staff/${baristaStaffId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`,
      },
      body: JSON.stringify({
        name: 'Barista Updated',
        phone: baristaPhone2,
      }),
    });
    assert.equal(updateRes.status, 200);
    const updateBody = await updateRes.json();
    assert.equal(updateBody.data.name, 'Barista Updated');
    assert.equal(updateBody.data.phone, canonicalizeEgyptianPhone(baristaPhone2));

    const changePassRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/staff/${baristaStaffId}/password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`,
      },
      body: JSON.stringify({ password: baristaPass2 }),
    });
    assert.equal(changePassRes.status, 200);

    const oldPassLoginRes = await fetch(`${baseUrl}/api/barista/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: baristaPhone2, password: baristaPass1 }),
    });
    assert.equal(oldPassLoginRes.status, 401);

    const newPassLoginRes = await fetch(`${baseUrl}/api/barista/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: baristaPhone2, password: baristaPass2 }),
    });
    assert.equal(newPassLoginRes.status, 200);
    const activeSessionToken = (await newPassLoginRes.json()).data.token;

    // Confirm active token works right before revocation
    const beforeRevokeRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/orders`, {
      headers: { Authorization: `Bearer ${activeSessionToken}` },
    });
    assert.equal(beforeRevokeRes.status, 200);

    // 7b. Role separation the other way round: barista token must NOT act as a customer
    const baristaAsCustomerOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeSessionToken}`,
      },
      body: JSON.stringify({
        cafeId: cafeAId,
        items: [{ id: 'item_1', quantity: 1 }],
        orderType: 'pickup',
      }),
    });
    assert.ok(baristaAsCustomerOrderRes.status === 401 || baristaAsCustomerOrderRes.status === 403);

    const baristaAsCustomerHistoryRes = await fetch(`${baseUrl}/api/orders/history`, {
      headers: { Authorization: `Bearer ${activeSessionToken}` },
    });
    assert.ok(baristaAsCustomerHistoryRes.status === 401 || baristaAsCustomerHistoryRes.status === 403);

    const baristaAsCustomerProfileRes = await fetch(`${baseUrl}/api/customer/auth/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${activeSessionToken}`,
      },
      body: JSON.stringify({ fullName: 'Hacked Customer' }),
    });
    assert.ok(baristaAsCustomerProfileRes.status === 401 || baristaAsCustomerProfileRes.status === 403);

    // 8. Open SSE stream is closed immediately at revoke time and receives no further events
    const sseState = {
      chunksAfterRevoke: '',
      closed: false,
      revokedAt: false,
    };
    let sseReq;
    const sseClosedPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('SSE stream did not close on revoke')), 5_000);
      sseReq = http.get(
        `${baseUrl}/api/events`,
        { headers: { Authorization: `Bearer ${activeSessionToken}` } },
        (sseRes) => {
          if (sseRes.statusCode !== 200) {
            clearTimeout(timer);
            reject(new Error(`Expected SSE 200, got ${sseRes.statusCode}`));
            return;
          }
          sseRes.on('data', (chunk) => {
            if (sseState.revokedAt) {
              sseState.chunksAfterRevoke += chunk.toString();
            }
          });
          const onClose = () => {
            clearTimeout(timer);
            sseState.closed = true;
            resolve();
          };
          sseRes.once('end', onClose);
          sseRes.once('close', onClose);
        },
      );
      sseReq.on('error', (err) => {
        if (!sseState.closed) {
          clearTimeout(timer);
          reject(err);
        }
      });
    });

    // Give the SSE stream a moment to register before revoking
    await new Promise((r) => setTimeout(r, 150));

    // 9. Owner revokes barista mid-session -> SSE stream closes, very next request is 401, and login fails
    sseState.revokedAt = true;
    const revokeRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/staff/${baristaStaffId}/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerAToken}` },
    });
    assert.equal(revokeRes.status, 200);

    await sseClosedPromise;
    assert.equal(sseState.closed, true);
    // Emit a new cafe event after revoke and verify revoked SSE client receives nothing
    await fetch(`${baseUrl}/api/cafes/${cafeAId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerAToken}`,
      },
      body: JSON.stringify({ isOpen: false }),
    });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(sseState.chunksAfterRevoke, '');

    const immediateNextRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/orders`, {
      headers: { Authorization: `Bearer ${activeSessionToken}` },
    });
    assert.equal(immediateNextRes.status, 401);

    const immediateSessionRes = await fetch(`${baseUrl}/api/barista/session`, {
      headers: { Authorization: `Bearer ${activeSessionToken}` },
    });
    assert.equal(immediateSessionRes.status, 401);

    const revokedLoginRes = await fetch(`${baseUrl}/api/barista/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: baristaPhone2, password: baristaPass2 }),
    });
    assert.equal(revokedLoginRes.status, 401);
  } finally {
    if (serverChild && serverChild.exitCode === null) {
      serverChild.kill();
    }
    await db?.$disconnect().catch(() => {});
    if (databaseCreated) {
      await admin.$executeRawUnsafe(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        databaseName,
      ).catch(() => {});
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${databaseName}"`).catch(() => {});
    }
    await admin.$disconnect().catch(() => {});
  }
});

test('Phase 2a cross-process: revoke on process B immediately closes SSE and rejects next request on process A', {
  skip: !isSafeLocalAdminUrl(adminUrl)
    ? 'Set CUPBACK_MARKETING_TEST_DATABASE_URL to a loopback postgres/template1/cupback_test admin URL.'
    : false,
}, async () => {
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  const databaseName = `cupback_xproc_test_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let db;
  let databaseCreated = false;
  let processA;
  let processB;

  try {
    await admin.$connect();
    await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;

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

    await db.$executeRawUnsafe(
      `INSERT INTO permissions (name, guard_name, created_at, updated_at)
       VALUES ('orders', 'api', NOW(), NOW()), ('stock', 'api', NOW(), NOW())
       ON CONFLICT DO NOTHING`,
    );

    const runId = randomUUID().slice(0, 8);
    const cafeId = `xproc_cafe_${runId}`;
    const areaId = `xproc_area_${runId}`;
    const ownerPhone = `010${randomPhoneSuffix()}`;
    const baristaPhone = `012${randomPhoneSuffix()}`;
    const ownerPassword = 'OwnerStrongPassword!2026';
    const baristaPassword = 'BaristaStrongPassword!2026';

    await db.$executeRawUnsafe(
      `INSERT INTO areas(id, name_ar, name_en, updated_at) VALUES ($1, 'منطقة', 'Area', NOW())`,
      areaId,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO cafes(id, name_ar, name_en, slug, area_id, phone_number, status, updated_at)
       VALUES ($1, 'كافيه', 'Cafe', $2, $3, $4, 'active', NOW())`,
      cafeId,
      `xproc-cafe-${runId}`,
      areaId,
      ownerPhone,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO cafe_appearance(cafe_id, config, revision, updated_at) VALUES ($1, '{}'::jsonb, 1, NOW())`,
      cafeId,
    );
    const ownerHash = await hashPassword(ownerPassword);
    await db.$executeRawUnsafe(
      `INSERT INTO cafe_owner_accounts (id, phone, display_name, cafe_id, password_hash, role, is_active, created_at, updated_at)
       VALUES ($1, $2, 'Owner', $3, $4, 'cafe_owner', TRUE, NOW(), NOW())`,
      randomUUID(),
      ownerPhone,
      cafeId,
      ownerHash,
    );

    const portA = await getFreePort();
    const portB = await getFreePort();
    const urlA = `http://127.0.0.1:${portA}`;
    const urlB = `http://127.0.0.1:${portB}`;

    [processA, processB] = await Promise.all([
      startApiServer(portA, testDbUrl),
      startApiServer(portB, testDbUrl),
    ]);

    const ownerLoginRes = await fetch(`${urlB}/api/owner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: ownerPhone, password: ownerPassword }),
    });
    assert.equal(ownerLoginRes.status, 200);
    const ownerToken = ownerLoginRes.headers.get('set-cookie').match(/cupback_owner=([^;]+)/)[1];

    const createRes = await fetch(`${urlB}/api/cafes/${cafeId}/staff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        name: 'CrossProc Barista',
        phone: baristaPhone,
        roleKey: 'barista',
        permissions: ['orders', 'stock'],
        password: baristaPassword,
      }),
    });
    assert.equal(createRes.status, 201);
    const staffId = (await createRes.json()).data.staff.id;

    // 1. Log barista in against Process A
    const baristaLoginRes = await fetch(`${urlA}/api/barista/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: baristaPhone, password: baristaPassword }),
    });
    assert.equal(baristaLoginRes.status, 200);
    const baristaToken = (await baristaLoginRes.json()).data.token;

    // Warm the shared Redis cache via Process A
    const warm1 = await fetch(`${urlA}/api/cafes/${cafeId}/orders`, {
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(warm1.status, 200);
    const warm2 = await fetch(`${urlA}/api/cafes/${cafeId}/orders`, {
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(warm2.status, 200);

    // 2. Open SSE stream on Process A
    let sseClosed = false;
    let sseChunksAfterRevoke = '';
    let revokedAt = false;
    const sseClosedPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Process A SSE stream did not close on Process B revoke')), 5_000);
      const req = http.get(
        `${urlA}/api/events`,
        { headers: { Authorization: `Bearer ${baristaToken}` } },
        (res) => {
          if (res.statusCode !== 200) {
            clearTimeout(timer);
            reject(new Error(`Expected SSE 200 on Process A, got ${res.statusCode}`));
            return;
          }
          res.on('data', (chunk) => {
            if (revokedAt) sseChunksAfterRevoke += chunk.toString();
          });
          const done = () => {
            clearTimeout(timer);
            sseClosed = true;
            resolve();
          };
          res.once('end', done);
          res.once('close', done);
        },
      );
      req.on('error', (err) => {
        if (!sseClosed) {
          clearTimeout(timer);
          reject(err);
        }
      });
    });

    await new Promise((r) => setTimeout(r, 200));

    // 3. Revoke through Process B
    revokedAt = true;
    const revokeRes = await fetch(`${urlB}/api/cafes/${cafeId}/staff/${staffId}/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(revokeRes.status, 200);

    // 4. Process A closes open SSE stream immediately and rejects the very next request
    await sseClosedPromise;
    assert.equal(sseClosed, true);
    assert.equal(sseChunksAfterRevoke, '');

    const nextOrdersOnA = await fetch(`${urlA}/api/cafes/${cafeId}/orders`, {
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(nextOrdersOnA.status, 401);

    const nextSessionOnA = await fetch(`${urlA}/api/barista/session`, {
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(nextSessionOnA.status, 401);
  } finally {
    if (processA && processA.exitCode === null) processA.kill();
    if (processB && processB.exitCode === null) processB.kill();
    await db?.$disconnect().catch(() => {});
    if (databaseCreated) {
      await admin.$executeRawUnsafe(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        databaseName,
      ).catch(() => {});
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${databaseName}"`).catch(() => {});
    }
    await admin.$disconnect().catch(() => {});
  }
});
