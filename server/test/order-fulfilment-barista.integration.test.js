import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
      const port = typeof addr === 'object' && addr ? addr.port : 33219;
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

test('Phase 2b: order fulfilment immutability, cash ledger, barista order flow, and phone override', {
  skip: !isSafeLocalAdminUrl(adminUrl)
    ? 'Set CUPBACK_MARKETING_TEST_DATABASE_URL to a loopback postgres/template1/cupback_test admin URL.'
    : false,
}, async () => {
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  const databaseName = `cupback_p2b_test_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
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

    await db.$executeRawUnsafe(`
      CREATE OR REPLACE FUNCTION prevent_immutable_order_fulfilment_payment_update()
      RETURNS trigger AS $$
      BEGIN
        IF NEW.fulfilment_type IS DISTINCT FROM OLD.fulfilment_type
           OR NEW.payment_type IS DISTINCT FROM OLD.payment_type
           OR NEW.self_collect IS DISTINCT FROM OLD.self_collect
           OR NEW.commission_bps IS DISTINCT FROM OLD.commission_bps THEN
          RAISE EXCEPTION 'Order fulfilment_type, payment_type, self_collect, and commission_bps are immutable after creation'
            USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `);
    await db.$executeRawUnsafe(`DROP TRIGGER IF EXISTS trg_orders_immutable_fulfilment_payment ON "orders"`);
    await db.$executeRawUnsafe(`
      CREATE TRIGGER trg_orders_immutable_fulfilment_payment
      BEFORE UPDATE ON "orders"
      FOR EACH ROW
      EXECUTE FUNCTION prevent_immutable_order_fulfilment_payment_update()
    `);
    await db.$executeRawUnsafe(
      `INSERT INTO platform_commission_settings (id, commission_bps, updated_at) VALUES ('global', 800, NOW()) ON CONFLICT (id) DO NOTHING`,
    );
    for (const ddl of [
      `CREATE TABLE IF NOT EXISTS cafe_billing_contracts (
        id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL, commission_bps INT NOT NULL DEFAULT 0,
        fixed_fee_per_order_piasters BIGINT NOT NULL DEFAULT 0, effective_from DATE, effective_to DATE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS platform_customer_blocks (
        id TEXT PRIMARY KEY, phone_key TEXT UNIQUE NOT NULL, reason TEXT, blocked_by_admin_id TEXT,
        is_active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), lifted_at TIMESTAMPTZ
      )`,
      `CREATE TABLE IF NOT EXISTS cafe_daily_stats (
        id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL, stat_date DATE NOT NULL, orders_count INT NOT NULL DEFAULT 0,
        gross_sales_piasters BIGINT NOT NULL DEFAULT 0, commission_piasters BIGINT NOT NULL DEFAULT 0,
        fixed_fees_piasters BIGINT NOT NULL DEFAULT 0, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (cafe_id, stat_date)
      )`,
      `CREATE TABLE IF NOT EXISTS product_daily_stats (
        id TEXT PRIMARY KEY, product_id TEXT NOT NULL, cafe_id TEXT NOT NULL, stat_date DATE NOT NULL,
        units_sold INT NOT NULL DEFAULT 0, total_sales_piasters BIGINT NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (product_id, stat_date)
      )`,
      `CREATE TABLE IF NOT EXISTS loyalty_stamp_ledger (
        id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL, customer_id TEXT NOT NULL,
        program_id TEXT, order_id TEXT, event_type TEXT NOT NULL, delta_stamps INT NOT NULL, note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE (cafe_id, order_id, event_type)
      )`,
      `CREATE TABLE IF NOT EXISTS cafe_owner_settings (
        cafe_id TEXT PRIMARY KEY, settings JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_by TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `ALTER TABLE orders ADD COLUMN IF NOT EXISTS loyalty_program_id TEXT, ADD COLUMN IF NOT EXISTS loyalty_stamps_redeemed INT NOT NULL DEFAULT 0`,
      `ALTER TABLE platform_admin_accounts ADD COLUMN IF NOT EXISTS session_revoked_before TIMESTAMPTZ`,
      `CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY, "cafeId" TEXT NOT NULL, name TEXT NOT NULL, "nameEn" TEXT,
        phone TEXT, email TEXT, "stampsCount" INT NOT NULL DEFAULT 0, "ordersCount" INT NOT NULL DEFAULT 0,
        "totalSpent" DOUBLE PRECISION NOT NULL DEFAULT 0, "loyaltyPoints" INT NOT NULL DEFAULT 0,
        fav TEXT, "favEn" TEXT, discount TEXT, "discountEn" TEXT,
        "lastOrderAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`,
      `CREATE TABLE IF NOT EXISTS cafe_suspensions (
        id TEXT PRIMARY KEY, cafe_id TEXT NOT NULL, lifted_at TIMESTAMPTZ
      )`,
    ]) {
      await db.$executeRawUnsafe(ddl);
    }

    await db.$executeRawUnsafe(
      `INSERT INTO permissions (name, guard_name, created_at, updated_at)
       VALUES ('orders', 'api', NOW(), NOW()), ('stock', 'api', NOW(), NOW())
       ON CONFLICT DO NOTHING`,
    );

    const runId = randomUUID().slice(0, 8);
    const cafeAId = `p2b_cafe_a_${runId}`;
    const cafeBId = `p2b_cafe_b_${runId}`;
    const areaId = `p2b_area_${runId}`;
    const productAId = `p2b_prod_a_${runId}`;
    const productBId = `p2b_prod_b_${runId}`;
    const ownerAPhone = `010${randomPhoneSuffix()}`;
    const baristaPhone = `012${randomPhoneSuffix()}`;
    const customer1Phone = canonicalizeEgyptianPhone(`010${randomPhoneSuffix()}`);
    const customer2Phone = canonicalizeEgyptianPhone(`011${randomPhoneSuffix()}`);
    const overridePhone = `015${randomPhoneSuffix()}`;
    const ownerPass = 'OwnerStrongPass!2026';
    const baristaPass = 'BaristaStrongPass!2026';

    const ownerHash = await hashPassword(ownerPass);
    const adminId = randomUUID();
    const adminEmail = `admin_${runId}@cupback.test`;
    const adminPass = 'PlatformAdminStrong!2026';
    const adminHash = await hashPassword(adminPass);
    const customer1Id = randomUUID();
    const customer2Id = randomUUID();
    const customer3Id = randomUUID();
    const customer1Token = `cust1_${randomBytes(24).toString('hex')}`;
    const customer2Token = `cust2_${randomBytes(24).toString('hex')}`;
    const customer3Token = `cust3_${randomBytes(24).toString('hex')}`;

    await db.$executeRawUnsafe(
      `INSERT INTO areas(id, name_ar, name_en, updated_at) VALUES ($1, 'منطقة', 'Area', NOW())`,
      areaId,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO cafes(id, name_ar, name_en, slug, area_id, phone_number, status, updated_at)
       VALUES ($1, 'كافيه أ', 'Cafe A', $2, $3, $4, 'active', NOW()),
              ($5, 'كافيه ب', 'Cafe B', $6, $3, $7, 'active', NOW())`,
      cafeAId, `p2b-a-${runId}`, areaId, ownerAPhone,
      cafeBId, `p2b-b-${runId}`, ownerAPhone,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO cafe_appearance(cafe_id, config, revision, updated_at)
       VALUES ($1, '{}'::jsonb, 1, NOW()), ($2, '{}'::jsonb, 1, NOW())`,
      cafeAId, cafeBId,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO catalog_categories(id, cafe_id, name_ar, name_en, normalized_key, display_order)
       VALUES ($1, $2, 'مشروبات', 'Drinks', 'drinks', 1),
              ($3, $4, 'مشروبات', 'Drinks', 'drinks', 1)`,
      `cat_a_${runId}`, cafeAId,
      `cat_b_${runId}`, cafeBId,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO catalog_products(id, cafe_id, category_id, name_ar, name_en, description, image_url, price_piasters, cost_piasters, is_available, display_order, metadata)
       VALUES ($1, $2, $3, 'لاتيه', 'Latte', '', '', 10000, 3000, TRUE, 1, $4::jsonb),
              ($5, $6, $7, 'اسبريسو', 'Espresso', '', '', 5000, 1500, TRUE, 1, $8::jsonb)`,
      productAId, cafeAId, `cat_a_${runId}`, JSON.stringify({ legacyId: productAId }),
      productBId, cafeBId, `cat_b_${runId}`, JSON.stringify({ legacyId: productBId }),
    );
    await db.$executeRawUnsafe(
      `INSERT INTO cafe_owner_accounts(id, phone, display_name, cafe_id, password_hash, role, is_active, created_at, updated_at)
       VALUES ($1, $2, 'Owner A', $3, $4, 'cafe_owner', TRUE, NOW(), NOW())`,
      randomUUID(), ownerAPhone, cafeAId, ownerHash,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO platform_admin_accounts(id, email, display_name, password_hash, is_active, created_at, updated_at)
       VALUES ($1, $2, 'Platform Admin', $3, TRUE, NOW(), NOW())`,
      adminId, adminEmail, adminHash,
    );
    await db.$executeRawUnsafe(
      `INSERT INTO customer_accounts(id, full_name, phone_number, phone_verified_at, status, created_at, updated_at)
       VALUES ($1, 'Customer One', $2, NOW(), 'active', NOW(), NOW()),
              ($3, 'Customer Two', $4, NOW(), 'active', NOW(), NOW()),
              ($5, 'Customer Three', $6, NOW(), 'active', NOW(), NOW())`,
      customer1Id, customer1Phone,
      customer2Id, customer2Phone,
      customer3Id, canonicalizeEgyptianPhone(`015${randomPhoneSuffix()}`),
    );
    await db.$executeRawUnsafe(
      `INSERT INTO customer_sessions(id, customer_id, token_hash, expires_at, created_at)
       VALUES ($1, $2, $3, NOW() + INTERVAL '1 day', NOW()),
              ($4, $5, $6, NOW() + INTERVAL '1 day', NOW()),
              ($7, $8, $9, NOW() + INTERVAL '1 day', NOW())`,
      randomUUID(), customer1Id, createHash('sha256').update(customer1Token).digest('base64url'),
      randomUUID(), customer2Id, createHash('sha256').update(customer2Token).digest('base64url'),
      randomUUID(), customer3Id, createHash('sha256').update(customer3Token).digest('base64url'),
    );

    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    serverChild = await startApiServer(port, testDbUrl);

    await db.$executeRawUnsafe(
      `INSERT INTO cafe_billing_contracts(id, cafe_id, commission_bps, fixed_fee_per_order_piasters, effective_from, created_at, updated_at)
       VALUES ($1, $2, 1000, 0, CURRENT_DATE, NOW(), NOW())`,
      randomUUID(), cafeAId,
    );

    // Owner logs in and creates barista for Cafe A
    const ownerLoginRes = await fetch(`${baseUrl}/api/owner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: ownerAPhone, password: ownerPass }),
    });
    assert.equal(ownerLoginRes.status, 200);
    const ownerToken = ownerLoginRes.headers.get('set-cookie').match(/cupback_owner=([^;]+)/)[1];

    const createBaristaRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/staff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({
        name: 'Barista P2B',
        phone: baristaPhone,
        roleKey: 'barista',
        permissions: ['orders', 'stock'],
        password: baristaPass,
      }),
    });
    assert.equal(createBaristaRes.status, 201);
    const baristaUserId = (await createBaristaRes.json()).data.staff.userId;

    const baristaLoginRes = await fetch(`${baseUrl}/api/barista/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: baristaPhone, password: baristaPass }),
    });
    assert.equal(baristaLoginRes.status, 200);
    const baristaToken = (await baristaLoginRes.json()).data.token;

    // 1. Create a cash in_cafe self-collect order (gateway disabled) -> stored in columns
    const createOrder1Res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer1Token}` },
      body: JSON.stringify({
        cafeId: cafeAId,
        idempotencyKey: `idem_1_${runId}`,
        fulfilmentType: 'in_cafe',
        paymentType: 'cash',
        selfCollect: true,
        items: [{ productId: productAId, quantity: 1 }],
      }),
    });
    assert.equal(createOrder1Res.status, 201, `Expected 201, got ${createOrder1Res.status}: ${await createOrder1Res.clone().text()}\nSERVER:\n${serverChild.getOutput()}`);
    const order1 = (await createOrder1Res.json()).data;
    assert.equal(order1.fulfilmentType, 'in_cafe');
    assert.equal(order1.paymentType, 'cash');
    assert.equal(order1.selfCollect, true);

    const dbOrder1Rows = await db.$queryRawUnsafe(
      `SELECT fulfilment_type, payment_type, self_collect FROM orders WHERE id = $1`,
      order1.id,
    );
    assert.equal(dbOrder1Rows[0].fulfilment_type, 'in_cafe');
    assert.equal(dbOrder1Rows[0].payment_type, 'cash');
    assert.equal(dbOrder1Rows[0].self_collect, true);

    // 1b. Prove fulfilment/payment/selfCollect are immutable via API and DB trigger
    const mutateApiRes = await fetch(`${baseUrl}/api/orders/${order1.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${baristaToken}` },
      body: JSON.stringify({ fulfilmentType: 'delivery', paymentType: 'card', selfCollect: false }),
    });
    assert.equal(mutateApiRes.status, 409);

    const mutateStatusRes = await fetch(`${baseUrl}/api/orders/${order1.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ state: 'preparing', paymentType: 'card' }),
    });
    assert.equal(mutateStatusRes.status, 409);

    await assert.rejects(
      db.$executeRawUnsafe(`UPDATE orders SET fulfilment_type = 'delivery' WHERE id = $1`, order1.id),
      /immutable after creation/i,
    );

    // Seed an order in Cafe B and an old yesterday order in Cafe A to verify today + own-cafe scoping
    const cafeBOrderId = randomUUID();
    await db.$executeRawUnsafe(
      `INSERT INTO orders(id, "cafeId", "customerName", "customerPhone", subtotal, total, "orderType", "paymentMethod", fulfilment_type, payment_type, self_collect, status, "createdAt", "updatedAt")
       VALUES ($1, $2, 'Other Cafe Cust', '201000000088', 50, 50, 'pickup', 'cash', 'in_cafe', 'cash', TRUE, 'new', NOW(), NOW())`,
      cafeBOrderId, cafeBId,
    );
    const yesterdayOrderId = randomUUID();
    await db.$executeRawUnsafe(
      `INSERT INTO orders(id, "cafeId", "customerName", "customerPhone", subtotal, total, "orderType", "paymentMethod", fulfilment_type, payment_type, self_collect, status, "createdAt", "updatedAt")
       VALUES ($1, $2, 'Yesterday Cust', '201000000077', 50, 50, 'pickup', 'cash', 'in_cafe', 'cash', TRUE, 'done', NOW() - INTERVAL '2 days', NOW() - INTERVAL '2 days')`,
      yesterdayOrderId, cafeAId,
    );

    // 3a. Barista lists today's orders for own cafe only
    const todayOrdersRes = await fetch(`${baseUrl}/api/barista/orders/today`, {
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(todayOrdersRes.status, 200);
    const todayOrders = (await todayOrdersRes.json()).data;
    assert.ok(todayOrders.some((o) => o.id === order1.id));
    assert.equal(todayOrders.some((o) => o.id === cafeBOrderId), false);
    assert.equal(todayOrders.some((o) => o.id === yesterdayOrderId), false);

    // 4. Barista updates customer phone on order1 -> records who made it
    const phoneUpdateRes = await fetch(`${baseUrl}/api/orders/${order1.id}/customer-phone`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${baristaToken}` },
      body: JSON.stringify({ customerPhone: overridePhone }),
    });
    assert.equal(phoneUpdateRes.status, 200);
    const phoneUpdateBody = (await phoneUpdateRes.json()).data;
    assert.equal(phoneUpdateBody.customerPhone, canonicalizeEgyptianPhone(overridePhone));
    assert.equal(phoneUpdateBody.customerPhoneUpdatedByUserId, baristaUserId);
    assert.equal(phoneUpdateBody.customerPhoneUpdatedByRole, 'barista');
    assert.ok(phoneUpdateBody.customerPhoneUpdatedAt);

    // 1c. Global commission starts at flat 8% (800 bps); cafe owner cannot change it
    assert.equal(order1.commissionBps, 800);
    const ownerChangeCommRes = await fetch(`${baseUrl}/api/platform/commission`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ commissionBps: 600 }),
    });
    assert.equal(ownerChangeCommRes.status, 403);

    // Platform admin logs in and changes global commission from 800 bps (8%) -> 600 bps (6%)
    const adminLoginRes = await fetch(`${baseUrl}/api/platform/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminEmail, password: adminPass }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminToken = (await adminLoginRes.json()).data.token;

    const adminChangeCommRes = await fetch(`${baseUrl}/api/platform/commission`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ commissionBps: 600 }),
    });
    assert.equal(adminChangeCommRes.status, 200, `Expected 200, got ${adminChangeCommRes.status}: ${await adminChangeCommRes.clone().text()}\nSERVER:\n${serverChild.getOutput()}`);
    const commAuditRows = await db.$queryRawUnsafe(
      `SELECT admin_id, old_commission_bps, new_commission_bps, changed_at FROM platform_commission_audit ORDER BY changed_at DESC LIMIT 1`,
    );
    assert.equal(commAuditRows[0].admin_id, adminId);
    assert.equal(commAuditRows[0].old_commission_bps, 800);
    assert.equal(commAuditRows[0].new_commission_bps, 600);
    assert.ok(commAuditRows[0].changed_at);

    // 2. Barista completes order1 (created at 8%) -> ledger MUST book 800 piasters (8%), NOT 6%
    const acceptRes = await fetch(`${baseUrl}/api/barista/orders/${order1.id}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(acceptRes.status, 200);
    assert.equal((await acceptRes.json()).data.state, 'preparing');

    const readyRes = await fetch(`${baseUrl}/api/barista/orders/${order1.id}/ready`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(readyRes.status, 200);
    assert.equal((await readyRes.json()).data.state, 'ready');

    const handoverRes = await fetch(`${baseUrl}/api/barista/orders/${order1.id}/handover`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(handoverRes.status, 200);
    const handedOverOrder = (await handoverRes.json()).data;
    assert.equal(handedOverOrder.state, 'done');
    assert.equal(handedOverOrder.handedOverByUserId, baristaUserId);

    // Status machine: done cannot return to preparing, and cannot be rejected after handover
    const doneToPreparingRes = await fetch(`${baseUrl}/api/orders/${order1.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${baristaToken}` },
      body: JSON.stringify({ state: 'preparing' }),
    });
    assert.equal(doneToPreparingRes.status, 409);

    const rejectAfterHandoverRes = await fetch(`${baseUrl}/api/barista/orders/${order1.id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${baristaToken}` },
      body: JSON.stringify({ rejectionReason: 'Too late' }),
    });
    assert.equal(rejectAfterHandoverRes.status, 409);

    // Verify zero payment_intents and exact balanced 8% (800 piasters) cash commission receivable ledger rows
    const intentRows = await db.$queryRawUnsafe(`SELECT * FROM payment_intents WHERE order_id = $1`, order1.id);
    assert.equal(intentRows.length, 0);

    const ledgerRows = await db.$queryRawUnsafe(
      `SELECT entry_type, account, amount_piasters::int AS amount_piasters, gateway_name, gateway_transaction_id, gateway_event_id, metadata
       FROM ledger_entries
       WHERE order_id = $1
       ORDER BY amount_piasters DESC`,
      order1.id,
    );
    console.log('# CASH_LEDGER_8PCT_ROWS:', JSON.stringify(ledgerRows));
    assert.equal(ledgerRows.length, 2);
    assert.equal(ledgerRows[0].entry_type, 'cash_commission_receivable');
    assert.equal(ledgerRows[0].account, 'cafe_receivable');
    assert.equal(ledgerRows[0].amount_piasters, 800);
    assert.equal(ledgerRows[0].gateway_name, 'cash');
    assert.equal(ledgerRows[1].entry_type, 'cupback_commission');
    assert.equal(ledgerRows[1].account, 'cupback_revenue');
    assert.equal(ledgerRows[1].amount_piasters, -800);
    assert.equal(ledgerRows[1].gateway_name, 'cash');
    assert.equal(ledgerRows.reduce((s, r) => s + r.amount_piasters, 0), 0);

    // 2b. Create a second cash order (order3) at the new 6% rate -> ledger books 600 piasters (6%)
    const createOrder3Res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer3Token}` },
      body: JSON.stringify({
        cafeId: cafeAId,
        idempotencyKey: `idem_3_${runId}`,
        fulfilmentType: 'in_cafe',
        paymentType: 'cash',
        selfCollect: true,
        items: [{ productId: productAId, quantity: 1 }],
      }),
    });
    assert.equal(createOrder3Res.status, 201);
    const order3 = (await createOrder3Res.json()).data;
    assert.equal(order3.commissionBps, 600);

    assert.equal((await fetch(`${baseUrl}/api/barista/orders/${order3.id}/accept`, { method: 'POST', headers: { Authorization: `Bearer ${baristaToken}` } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/barista/orders/${order3.id}/ready`, { method: 'POST', headers: { Authorization: `Bearer ${baristaToken}` } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/barista/orders/${order3.id}/handover`, { method: 'POST', headers: { Authorization: `Bearer ${baristaToken}` } })).status, 200);

    const ledgerRows3 = await db.$queryRawUnsafe(
      `SELECT entry_type, account, amount_piasters::int AS amount_piasters, gateway_name
       FROM ledger_entries
       WHERE order_id = $1
       ORDER BY amount_piasters DESC`,
      order3.id,
    );
    console.log('# CASH_LEDGER_6PCT_ROWS:', JSON.stringify(ledgerRows3));
    assert.equal(ledgerRows3[0].amount_piasters, 600);
    assert.equal(ledgerRows3[1].amount_piasters, -600);

    // 3b. Customer 2 places a delivery cash order -> barista rejects with reason -> visible to owner
    const createOrder2Res = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer2Token}` },
      body: JSON.stringify({
        cafeId: cafeAId,
        idempotencyKey: `idem_2_${runId}`,
        fulfilmentType: 'delivery',
        paymentType: 'cash',
        items: [{ productId: productAId, quantity: 1 }],
      }),
    });
    assert.equal(createOrder2Res.status, 201);
    const order2 = (await createOrder2Res.json()).data;
    assert.equal(order2.fulfilmentType, 'delivery');
    assert.equal(order2.selfCollect, false);

    // Missing rejectionReason -> 400
    const badRejectRes = await fetch(`${baseUrl}/api/barista/orders/${order2.id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${baristaToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(badRejectRes.status, 400);

    const rejectRes = await fetch(`${baseUrl}/api/barista/orders/${order2.id}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${baristaToken}` },
      body: JSON.stringify({ rejectionReason: 'Out of oat milk' }),
    });
    assert.equal(rejectRes.status, 200);
    const rejectedOrder = (await rejectRes.json()).data;
    assert.equal(rejectedOrder.state, 'rejected');
    assert.equal(rejectedOrder.rejectedByUserId, baristaUserId);
    assert.equal(rejectedOrder.rejectedByRole, 'barista');
    assert.equal(rejectedOrder.rejectionReason, 'Out of oat milk');
    assert.ok(rejectedOrder.rejectedAt);

    // Status machine: rejected order cannot be accepted
    const acceptRejectedRes = await fetch(`${baseUrl}/api/barista/orders/${order2.id}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${baristaToken}` },
    });
    assert.equal(acceptRejectedRes.status, 409);

    // DB trigger: payment_type update is also refused at DB level while audit columns above succeeded
    await assert.rejects(
      db.$executeRawUnsafe(`UPDATE orders SET payment_type = 'card' WHERE id = $1`, order2.id),
      /immutable after creation/i,
    );

    // Owner still sees the rejected order and who rejected it & why
    const ownerOrdersRes = await fetch(`${baseUrl}/api/cafes/${cafeAId}/orders`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(ownerOrdersRes.status, 200);
    const ownerOrders = (await ownerOrdersRes.json()).data;
    const ownerRejectedView = ownerOrders.find((o) => o.id === order2.id);
    assert.ok(ownerRejectedView);
    assert.equal(ownerRejectedView.state, 'rejected');
    assert.equal(ownerRejectedView.rejectedByUserId, baristaUserId);
    assert.equal(ownerRejectedView.rejectedByRole, 'barista');
    assert.equal(ownerRejectedView.rejectionReason, 'Out of oat milk');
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
