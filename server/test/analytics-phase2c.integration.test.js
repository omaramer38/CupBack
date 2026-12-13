import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../auth/security.js';
import { canonicalizeEgyptianPhone } from '../services/phone-normalization.service.js';
import { getCafeOrderAnalytics, getPlatformOrderAnalytics } from '../services/order-analytics.service.js';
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
      const port = typeof addr === 'object' && addr ? addr.port : 33239;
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
      ONLINE_PAYMENT_GATEWAY_ENABLED: 'false',
      SMS_PROVIDER: 'mock',
      PAYMENT_GATEWAY: 'FakeGateway',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  child.stdout.on('data', (d) => { output += d.toString(); });
  child.stderr.on('data', (d) => { output += d.toString(); });
  child.getOutput = () => output;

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

test('Phase 2c: owner/admin analytics from ledger, role scoping, customer block, and zero-N+1 10x100 query count', {
  skip: !isSafeLocalAdminUrl(adminUrl)
    ? 'Set CUPBACK_MARKETING_TEST_DATABASE_URL to a loopback postgres/template1/cupback_test admin URL.'
    : false,
}, async () => {
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  const databaseName = `cupback_p2c_test_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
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

    for (const ddl of [
      `ALTER TABLE platform_admin_accounts ADD COLUMN IF NOT EXISTS session_revoked_before TIMESTAMPTZ`,
      `CREATE TABLE IF NOT EXISTS platform_customer_blocks (
        id TEXT PRIMARY KEY, phone_key TEXT UNIQUE NOT NULL, phone_number TEXT,
        customer_account_id TEXT, customer_name TEXT, reason TEXT, blocked_by_admin_id TEXT,
        is_active BOOLEAN NOT NULL DEFAULT TRUE, unblocked_at TIMESTAMPTZ, unblocked_by_admin_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS platform_audit_logs (
        id TEXT PRIMARY KEY, actor_admin_id TEXT, cafe_id TEXT, action TEXT NOT NULL,
        resource_type TEXT, resource_id TEXT, new_values JSONB, ip_address TEXT, user_agent TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS cafe_suspensions (id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL, lifted_at TIMESTAMPTZ)`,
    ]) {
      await db.$executeRawUnsafe(ddl);
    }

    await db.$executeRawUnsafe(
      `INSERT INTO permissions (name, guard_name, created_at, updated_at)
       VALUES ('orders', 'api', NOW(), NOW()), ('stock', 'api', NOW(), NOW())
       ON CONFLICT DO NOTHING`,
    );

    const runId = randomUUID().slice(0, 8);
    const areaId = `p2c_area_${runId}`;
    const cafeAId = `p2c_cafe_a_${runId}`;
    const cafeBId = `p2c_cafe_b_${runId}`;
    const ownerAPhone = `010${randomPhoneSuffix()}`;
    const ownerBPhone = `011${randomPhoneSuffix()}`;
    const baristaPhone = `012${randomPhoneSuffix()}`;
    const blockCustPhone = canonicalizeEgyptianPhone(`015${randomPhoneSuffix()}`);
    const ownerPass = 'OwnerStrongPass!2026';
    const baristaPass = 'BaristaStrongPass!2026';
    const adminPass = 'AdminStrongPass!2026';
    const adminId = randomUUID();
    const adminEmail = `admin_p2c_${runId}@cupback.test`;

    await db.$executeRawUnsafe(`INSERT INTO areas(id, name_ar, name_en, updated_at) VALUES ($1, 'منطقة', 'Area', NOW())`, areaId);
    await db.$executeRawUnsafe(
      `INSERT INTO cafes(id, name_ar, name_en, slug, area_id, phone_number, status, updated_at)
       VALUES ($1, 'كافيه أ', 'Cafe A', $2, $3, $4, 'active', NOW()),
              ($5, 'كافيه ب', 'Cafe B', $6, $3, $7, 'active', NOW())`,
      cafeAId, `p2c-a-${runId}`, areaId, ownerAPhone,
      cafeBId, `p2c-b-${runId}`, areaId, ownerBPhone,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO cafe_appearance(cafe_id, config, revision, updated_at)
       VALUES ($1, '{}'::jsonb, 1, NOW()), ($2, '{}'::jsonb, 1, NOW())`,
      cafeAId, cafeBId,
    );

    const ownerHash = await hashPassword(ownerPass);
    const adminHash = await hashPassword(adminPass);
    await db.$executeRawUnsafe(
      `INSERT INTO cafe_owner_accounts(id, phone, display_name, cafe_id, password_hash, role, is_active, created_at, updated_at)
       VALUES ($1, $2, 'Owner A', $3, $4, 'cafe_owner', TRUE, NOW(), NOW()),
              ($5, $6, 'Owner B', $7, $4, 'cafe_owner', TRUE, NOW(), NOW())`,
      randomUUID(), ownerAPhone, cafeAId, ownerHash,
      randomUUID(), ownerBPhone, cafeBId,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO platform_admin_accounts(id, email, display_name, password_hash, is_active, created_at, updated_at)
       VALUES ($1, $2, 'Platform Admin', $3, TRUE, NOW(), NOW())`,
      adminId, adminEmail, adminHash,
    );

    const blockCustId = randomUUID();
    const blockCustToken = `bcust_${randomBytes(24).toString('hex')}`;
    await db.$executeRawUnsafe(
      `INSERT INTO customer_accounts(id, full_name, phone_number, phone_verified_at, status, created_at, updated_at)
       VALUES ($1, 'Bad Customer', $2, NOW(), 'active', NOW(), NOW())`,
      blockCustId, blockCustPhone,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO customer_sessions(id, customer_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '1 day', NOW())`,
      randomUUID(), blockCustId, createHash('sha256').update(blockCustToken).digest('base64url'),
    );

    // Hand-built fixture for Cafe A (in-range: 2026-12-10 to 2026-12-14)
    const o1 = `ord_1_${runId}`;
    const o2 = `ord_2_${runId}`;
    const o3 = `ord_3_${runId}`;
    const o4 = `ord_4_${runId}`;
    const o5Old = `ord_5_old_${runId}`;
    const oCafeB = `ord_b_${runId}`;

    await db.$executeRawUnsafe(
      `INSERT INTO orders(id, "cafeId", "customerName", "customerPhone", subtotal, total, "orderType", "paymentMethod", fulfilment_type, payment_type, self_collect, commission_bps, status, rejection_reason, "createdAt", "updatedAt")
       VALUES
         ($1, $2, 'Cust 1', '201000000001', 100, 100, 'pickup', 'cash', 'in_cafe', 'cash', TRUE, 800, 'done', NULL, '2026-12-12T10:00:00Z'::timestamp, NOW()),
         ($3, $2, 'Cust 2', '201000000002', 200, 200, 'pickup', 'card', 'in_cafe', 'card', FALSE, 800, 'done', NULL, '2026-12-12T11:00:00Z'::timestamp, NOW()),
         ($4, $2, 'Cust 3', '201000000003', 50, 50, 'delivery', 'cash', 'delivery', 'cash', FALSE, 800, 'rejected', 'Out of beans', '2026-12-12T12:00:00Z'::timestamp, NOW()),
         ($5, $2, 'Cust 4', '201000000004', 75, 75, 'delivery', 'card', 'delivery', 'card', FALSE, 800, 'pending_payment', NULL, '2026-12-12T13:00:00Z'::timestamp, NOW()),
         ($6, $2, 'Cust Old', '201000000005', 300, 300, 'pickup', 'cash', 'in_cafe', 'cash', TRUE, 800, 'done', NULL, '2026-11-01T10:00:00Z'::timestamp, NOW()),
         ($7, $8, 'Cust B', '201000000006', 150, 150, 'pickup', 'cash', 'in_cafe', 'cash', TRUE, 800, 'done', NULL, '2026-12-12T14:00:00Z'::timestamp, NOW())`,
      o1, cafeAId, o2, o3, o4, o5Old, oCafeB, cafeBId,
    );

    // Ledger entries: deliberate +50 piaster adjustment on o1 to PROVE totals are read from ledger_entries, NOT recomputed from orders!
    // o1 cash commission: 850 (not 800) | o2 card commission: 1600, cafe_payable: -18400
    // Expected for Cafe A (in-range):
    //   commissionOwedToCupbackPiasters = 850 + 1600 = 2450
    //   cashCommissionReceivablePiasters = 850
    //   cardCafePayablePiasters = 18400
    //   netPayableToCafePiasters = 18400 - 850 = 17550
    await db.$executeRawUnsafe(
      `INSERT INTO ledger_entries(id, order_id, cafe_id, entry_type, account, amount_piasters, gateway_name, gateway_transaction_id, gateway_event_id, created_at)
       VALUES
         ($1, $2, $3, 'cash_commission_receivable', 'cafe_receivable', 850, 'cash', 'cash:o1', 'ev1', NOW()),
         ($4, $2, $3, 'cupback_commission', 'cupback_revenue', -850, 'cash', 'cash:o1', 'ev1', NOW()),
         ($5, $6, $3, 'customer_payment_received', 'gateway_clearing', 20000, 'paymob', 'tx:o2', 'ev2', NOW()),
         ($7, $6, $3, 'cupback_commission', 'cupback_revenue', -1600, 'paymob', 'tx:o2', 'ev2', NOW()),
         ($8, $6, $3, 'cafe_payable', 'cafe_payable', -18400, 'paymob', 'tx:o2', 'ev2', NOW()),
         ($9, $10, $11, 'cash_commission_receivable', 'cafe_receivable', 1200, 'cash', 'cash:ob', 'evb', NOW()),
         ($12, $10, $11, 'cupback_commission', 'cupback_revenue', -1200, 'cash', 'cash:ob', 'evb', NOW())`,
      randomUUID(), o1, cafeAId,
      randomUUID(),
      randomUUID(), o2,
      randomUUID(),
      randomUUID(),
      randomUUID(), oCafeB, cafeBId,
      randomUUID(),
    );

    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    serverChild = await startApiServer(port, testDbUrl);

    const ownerALogin = await fetch(`${baseUrl}/api/owner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: ownerAPhone, password: ownerPass }),
    });
    const ownerAToken = ownerALogin.headers.get('set-cookie').match(/cupback_owner=([^;]+)/)[1];

    await fetch(`${baseUrl}/api/cafes/${cafeAId}/staff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerAToken}` },
      body: JSON.stringify({ name: 'Barista', phone: baristaPhone, roleKey: 'barista', permissions: ['orders'], password: baristaPass }),
    });
    const baristaLogin = await fetch(`${baseUrl}/api/barista/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: baristaPhone, password: baristaPass }),
    });
    const baristaToken = (await baristaLogin.json()).data.token;

    const adminLogin = await fetch(`${baseUrl}/api/platform/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminEmail, password: adminPass }),
    });
    const adminLoginBody = (await adminLogin.json()).data;
    const adminToken = adminLoginBody.token;
    const adminCsrf = adminLoginBody.csrfToken;

    // 1. Verify hand-built fixture numbers for Cafe A over date range 2026-12-10..2026-12-14
    const ownerStatsRes = await fetch(
      `${baseUrl}/api/cafes/${cafeAId}/analytics?from=2026-12-10&to=2026-12-14`,
      { headers: { Authorization: `Bearer ${ownerAToken}` } },
    );
    assert.equal(ownerStatsRes.status, 200);
    const stats = (await ownerStatsRes.json()).data;
    assert.equal(stats.totalOrders, 4);
    assert.equal(stats.acceptedOrders, 2);
    assert.equal(stats.rejectedOrders, 1);
    assert.equal(stats.unpaidOrAbandonedOrders, 1);
    assert.deepEqual(stats.rejectedReasons, [{ reason: 'Out of beans', count: 1 }]);
    assert.deepEqual(stats.byPaymentType, {
      cash: { count: 2, totalPiasters: 15000 },
      card: { count: 2, totalPiasters: 27500 },
    });
    assert.deepEqual(stats.byFulfilmentType, {
      delivery: { count: 2, totalPiasters: 12500 },
      in_cafe: {
        count: 2,
        totalPiasters: 30000,
        selfCollectCount: 1,
        selfCollectTotalPiasters: 10000,
        assistedCount: 1,
        assistedTotalPiasters: 20000,
      },
    });
    assert.deepEqual(stats.ledger, {
      commissionOwedToCupbackPiasters: 2450,
      cashCommissionReceivablePiasters: 850,
      cardCafePayablePiasters: 18400,
      netPayableToCafePiasters: 17550,
    });

    // Verify filters: paymentType=cash
    const cashOnlyRes = await fetch(
      `${baseUrl}/api/cafes/${cafeAId}/analytics?from=2026-12-10&to=2026-12-14&paymentType=cash`,
      { headers: { Authorization: `Bearer ${ownerAToken}` } },
    );
    const cashOnly = (await cashOnlyRes.json()).data;
    assert.equal(cashOnly.totalOrders, 2);
    assert.equal(cashOnly.byPaymentType.card.count, 0);
    assert.equal(cashOnly.ledger.commissionOwedToCupbackPiasters, 850);

    // 2. Role scoping: owner cannot see Cafe B or platform; barista cannot see analytics
    assert.equal((await fetch(`${baseUrl}/api/cafes/${cafeBId}/analytics`, { headers: { Authorization: `Bearer ${ownerAToken}` } })).status, 403);
    const ownerPlatformRes = await fetch(`${baseUrl}/api/platform/analytics`, { headers: { Authorization: `Bearer ${ownerAToken}` } });
    assert.ok(ownerPlatformRes.status === 401 || ownerPlatformRes.status === 403);
    assert.equal((await fetch(`${baseUrl}/api/cafes/${cafeAId}/analytics`, { headers: { Authorization: `Bearer ${baristaToken}` } })).status, 403);
    const baristaPlatformRes = await fetch(`${baseUrl}/api/platform/analytics`, { headers: { Authorization: `Bearer ${baristaToken}` } });
    assert.ok(baristaPlatformRes.status === 401 || baristaPlatformRes.status === 403);

    // 3. Platform admin sees all cafes, per-cafe drill-down, rejected & unpaid orders with customer, and blocks customer
    const adminStatsRes = await fetch(
      `${baseUrl}/api/platform/analytics?from=2026-12-10&to=2026-12-14`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    assert.equal(adminStatsRes.status, 200, `Expected 200, got ${adminStatsRes.status}: ${await adminStatsRes.clone().text()}\nSERVER:\n${serverChild.getOutput()}`);
    const adminStats = (await adminStatsRes.json()).data;
    assert.equal(adminStats.totalOrders, 5); // 4 in Cafe A + 1 in Cafe B
    assert.equal(adminStats.cafes.length, 2);
    assert.equal(adminStats.rejectedOrders.length, 1);
    assert.equal(adminStats.rejectedOrders[0].customerPhone, '201000000003');
    assert.equal(adminStats.unpaidOrders.length, 1);
    assert.equal(adminStats.unpaidOrders[0].customerPhone, '201000000004');

    const drillDownRes = await fetch(
      `${baseUrl}/api/platform/analytics/cafes/${cafeBId}?from=2026-12-10&to=2026-12-14`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    assert.equal(drillDownRes.status, 200);
    assert.equal((await drillDownRes.json()).data.totalOrders, 1);

    // Admin blocks customer with reason -> records who & why -> customer cannot create order
    const blockRes = await fetch(`${baseUrl}/api/platform/customers/block`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
        Cookie: `cupback_csrf=${adminCsrf}`,
        'x-csrf-token': adminCsrf,
      },
      body: JSON.stringify({ phone: blockCustPhone, reason: 'Repeated no-show' }),
    });
    assert.equal(blockRes.status, 200);
    const blockData = (await blockRes.json()).data;
    assert.equal(blockData.blockedByAdminId, adminId);
    assert.equal(blockData.reason, 'Repeated no-show');

    const blockedOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${blockCustToken}` },
      body: JSON.stringify({ cafeId: cafeAId, idempotencyKey: `blk_${runId}`, items: [{ productId: 'x', quantity: 1 }] }),
    });
    assert.ok(blockedOrderRes.status === 401 || blockedOrderRes.status === 403);

    // 4. Zero N+1: measure query count before and after seeding 10 cafes x 100 orders (1000 orders)
    let queryCount = 0;
    const countedPrisma = {
      $queryRawUnsafe: (...args) => {
        queryCount += 1;
        return db.$queryRawUnsafe(...args);
      },
    };

    queryCount = 0;
    await getCafeOrderAnalytics(countedPrisma, cafeAId, {});
    const ownerQueriesBefore = queryCount;

    queryCount = 0;
    await getPlatformOrderAnalytics(countedPrisma, {});
    const adminQueriesBefore = queryCount;

    // Seed 10 cafes x 100 orders each (1,000 orders)
    const bulkCafeIds = [];
    for (let c = 0; c < 10; c++) {
      const cid = `bulk_cafe_${c}_${runId}`;
      bulkCafeIds.push(cid);
      await db.$executeRawUnsafe(
        `INSERT INTO cafes(id, name_ar, name_en, slug, area_id, phone_number, status, updated_at)
         VALUES ($1, $2, $2, $3, $4, '01000000000', 'active', NOW())`,
        cid, `Bulk Cafe ${c}`, `bulk-cafe-${c}-${runId}`, areaId,
      );
      await db.$executeRawUnsafe(
        `INSERT INTO orders(id, "cafeId", "customerName", "customerPhone", subtotal, total, "orderType", "paymentMethod", fulfilment_type, payment_type, self_collect, commission_bps, status, "createdAt", "updatedAt")
         SELECT $1 || '_' || g, $1, 'Bulk Cust', '201000000099', 100, 100, 'pickup', 'cash', 'in_cafe', 'cash', TRUE, 800, 'done', NOW(), NOW()
         FROM generate_series(1, 100) AS g`,
        cid,
      );
    }

    queryCount = 0;
    await getCafeOrderAnalytics(countedPrisma, bulkCafeIds[0], {});
    const ownerQueriesAfter = queryCount;

    queryCount = 0;
    const afterPlatform = await getPlatformOrderAnalytics(countedPrisma, {});
    const adminQueriesAfter = queryCount;

    console.log('# ANALYTICS_QUERY_COUNTS:', JSON.stringify({
      ownerQueriesBefore,
      ownerQueriesAfter,
      adminQueriesBefore,
      adminQueriesAfter,
      totalOrdersAfterSeed: afterPlatform.totalOrders,
    }));

    assert.equal(ownerQueriesBefore, 3);
    assert.equal(ownerQueriesAfter, 3);
    assert.equal(adminQueriesBefore, 5);
    assert.equal(adminQueriesAfter, 5);
    assert.ok(afterPlatform.totalOrders >= 1005);

    // 7) Cash-ledger reconciliation: admin-only, catches missing ledger rows and orphan cash ledger entries
    const ownerReconRes = await fetch(`${baseUrl}/api/platform/analytics/cash-reconciliation`, {
      headers: { Authorization: `Bearer ${ownerAToken}` },
    });
    assert.ok([401, 403].includes(ownerReconRes.status));
    const baristaReconRes = await fetch(`${baseUrl}/api/platform/analytics/cash-reconciliation`, {
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.ok([401, 403].includes(baristaReconRes.status));

    const cafeReconId = `cafe_recon_${runId}`;
    await db.$executeRawUnsafe(
      `INSERT INTO cafes(id, name_ar, name_en, slug, area_id, phone_number, status, updated_at)
       VALUES ($1, 'Recon Cafe', 'Recon Cafe', $2, $3, '01000000099', 'active', NOW())`,
      cafeReconId,
      `recon-cafe-${runId}`,
      areaId,
    );

    const cleanReconRes = await fetch(`${baseUrl}/api/platform/analytics/cash-reconciliation?cafeId=${encodeURIComponent(cafeReconId)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(cleanReconRes.status, 200);
    const cleanReconBody = await cleanReconRes.json();
    assert.equal(cleanReconBody.data.ok, true);
    assert.equal(cleanReconBody.data.missingLedgerOrders.length, 0);
    assert.equal(cleanReconBody.data.orphanLedgerEntries.length, 0);

    // Case A: done cash order whose ledger rows are deleted -> missingLedgerOrders catches it
    const missingOrderId = `ord_missing_${runId}`;
    await db.$executeRawUnsafe(
      `INSERT INTO orders(
        id, "cafeId", "customerName", "customerPhone", subtotal, total, "orderType", "paymentMethod",
        fulfilment_type, payment_type, self_collect, commission_bps, status, "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, 'Recon Cust', '201011111111', 100, 100, 'pickup', 'cash',
        'in_cafe', 'cash', false, 800, 'done', NOW(), NOW()
      )`,
      missingOrderId,
      cafeReconId,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO ledger_entries(
        id, order_id, cafe_id, entry_type, account, amount_piasters, gateway_name, gateway_transaction_id, gateway_event_id, created_at
      ) VALUES
        ($1, $2, $3, 'cash_commission_receivable', 'cafe_receivable', 800, 'cash', $4, $5, NOW()),
        ($6, $2, $3, 'cupback_commission', 'cupback_revenue', -800, 'cash', $4, $7, NOW())`,
      randomUUID(),
      missingOrderId,
      cafeReconId,
      `cash:${missingOrderId}`,
      `ev_miss_1_${runId}`,
      randomUUID(),
      `ev_miss_2_${runId}`,
    );

    const beforeDeleteReconRes = await fetch(`${baseUrl}/api/platform/analytics/cash-reconciliation?cafeId=${encodeURIComponent(cafeReconId)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(beforeDeleteReconRes.status, 200);
    const beforeDeleteReconBody = await beforeDeleteReconRes.json();
    assert.equal(beforeDeleteReconBody.data.ok, true);

    await db.$executeRawUnsafe(`DELETE FROM ledger_entries WHERE order_id = $1`, missingOrderId);

    const afterDeleteReconRes = await fetch(`${baseUrl}/api/platform/analytics/cash-reconciliation?cafeId=${encodeURIComponent(cafeReconId)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(afterDeleteReconRes.status, 200);
    const afterDeleteReconBody = await afterDeleteReconRes.json();
    assert.equal(afterDeleteReconBody.data.ok, false);
    assert.ok(afterDeleteReconBody.data.missingLedgerOrders.some((row) => row.orderId === missingOrderId));

    // Case B (reverse): cash ledger entries with no matching done cash order -> orphanLedgerEntries catches both
    const orphanOrderId = `ord_orphan_${runId}`;
    await db.$executeRawUnsafe(
      `INSERT INTO ledger_entries(
        id, order_id, cafe_id, entry_type, account, amount_piasters, gateway_name, gateway_transaction_id, gateway_event_id, created_at
      ) VALUES
        ($1, $2, $3, 'cash_commission_receivable', 'cafe_receivable', 800, 'cash', $4, $5, NOW()),
        ($6, $7, $3, 'cupback_commission', 'cupback_revenue', -800, 'cash', $8, $9, NOW())`,
      randomUUID(),
      o3,
      cafeReconId,
      `cash:${o3}`,
      `ev_orph_1_${runId}`,
      randomUUID(),
      orphanOrderId,
      `cash:${orphanOrderId}`,
      `ev_orph_2_${runId}`,
    );

    const orphanReconRes = await fetch(`${baseUrl}/api/platform/analytics/cash-reconciliation?cafeId=${encodeURIComponent(cafeReconId)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(orphanReconRes.status, 200);
    const orphanReconBody = await orphanReconRes.json();
    assert.equal(orphanReconBody.data.ok, false);
    assert.ok(orphanReconBody.data.orphanLedgerEntries.some((row) => row.orderId === o3));
    assert.ok(orphanReconBody.data.orphanLedgerEntries.some((row) => row.orderId === orphanOrderId));
  } finally {
    if (serverChild && serverChild.exitCode === null) serverChild.kill();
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
