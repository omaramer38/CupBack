import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { closePlatformCache } from '../storage/platform-cache.js';
import {
  blockCustomer,
  invalidateHighRiskModerationCache,
  isCustomerPhoneBlocked,
  listPlatformCustomersForModeration,
  normalizeBlockPhoneKey,
  unblockCustomer,
} from '../modules/platform/customer-blocks.service.js';
import { handlePlatformRoute } from '../modules/platform/platform.router.js';
import { loadCafeOrdersFromPostgres } from '../services/cafe-rbac.service.js';

test.after(() => {
  closePlatformCache();
});

test('normalizeBlockPhoneKey canonicalizes Egyptian numbers across formats and rejects malformed input', () => {
  assert.equal(normalizeBlockPhoneKey('01012345678'), '201012345678');
  assert.equal(normalizeBlockPhoneKey('+20 101 234 5678'), '201012345678');
  assert.equal(normalizeBlockPhoneKey('201012345678'), '201012345678');
  assert.equal(normalizeBlockPhoneKey('123'), '');
  assert.equal(normalizeBlockPhoneKey('not-a-phone'), '');
});

test('blockCustomer revokes sessions, marks customer_accounts blocked, and unblockCustomer restores active status', async () => {
  const executed = [];
  const mockTx = {
    async $queryRawUnsafe(sql, ...params) {
      executed.push({ sql, params });
      if (sql.includes('FROM customer_accounts')) {
        return [{ id: 'cust_acc_1', fullName: 'أحمد', phoneNumber: '01012345678' }];
      }
      if (sql.includes('INSERT INTO platform_customer_blocks')) {
        return [{
          id: 'blk_1',
          phoneKey: params[1],
          phoneNumber: params[2],
          customerAccountId: params[3],
          customerName: params[4],
          reason: params[5],
          isActive: true,
        }];
      }
      if (sql.includes('UPDATE platform_customer_blocks')) {
        return [{
          id: 'blk_1',
          phoneKey: '201012345678',
          phoneNumber: '01012345678',
          customerAccountId: 'cust_acc_1',
        }];
      }
      return [];
    },
    async $executeRawUnsafe(sql, ...params) {
      executed.push({ sql, params });
      return 1;
    },
  };
  const mockPrisma = {
    async $transaction(fn) {
      return fn(mockTx);
    },
  };

  await assert.rejects(
    () => blockCustomer({ phone: '123', reason: 'bad' }, { prisma: mockPrisma }),
    (err) => err.statusCode === 400,
  );

  const blocked = await blockCustomer(
    { phone: '01012345678', reason: 'طلب أوردر ولم يستلمه', adminId: 'adm_1' },
    { prisma: mockPrisma },
  );
  assert.equal(blocked.phoneKey, '201012345678');
  assert.equal(blocked.isActive, true);
  assert.ok(executed.some((q) => q.sql.includes("UPDATE customer_accounts SET status = 'blocked'")));
  assert.ok(executed.some((q) => q.sql.includes('UPDATE customer_sessions SET revoked_at = NOW()')));

  const unblocked = await unblockCustomer(
    { blockId: 'blk_1', adminId: 'adm_1' },
    { prisma: mockPrisma },
  );
  assert.equal(unblocked.unblocked, true);
  assert.equal(unblocked.unblockedCount, 1);
  assert.ok(executed.some((q) => q.sql.includes("SET status = 'active'")));
});

test('isCustomerPhoneBlocked queries indexed active block and listPlatformCustomersForModeration avoids functional joins', async () => {
  const seenSql = [];
  const mockPrisma = {
    async $queryRawUnsafe(sql, ...params) {
      seenSql.push({ sql, params });
      if (sql.includes('FROM platform_customer_blocks')) {
        return [{ reason: 'No-show abuse', blockedByAdminId: 'adm_1', createdAt: new Date() }];
      }
      return [];
    },
  };

  const check = await isCustomerPhoneBlocked('+201012345678', { prisma: mockPrisma, useCache: false });
  assert.equal(check.blocked, true);
  assert.equal(check.reason, 'No-show abuse');
  assert.match(seenSql[0].sql, /WHERE phone_key = \$1 AND is_active = TRUE\s+LIMIT 1/);

  seenSql.length = 0;
  await listPlatformCustomersForModeration({ filter: 'high_risk', search: '010', limit: 25, offset: 0 }, { prisma: mockPrisma });
  assert.equal(seenSql.length, 1);
  assert.match(seenSql[0].sql, /WITH recent_rejected AS/);
  assert.match(seenSql[0].sql, /COUNT\(\*\) OVER\(\)/);
  assert.doesNotMatch(seenSql[0].sql, /EXISTS\s*\(/);
  for (const q of seenSql) {
    assert.doesNotMatch(q.sql, /RIGHT\(REGEXP_REPLACE/);
  }
});

test('server & UI enforce customer block, require customer phone on orders, and show phone to Barista/Owner/Admin', async () => {
  const [migrationSql, partialIdxSql, indexSrc, routerSrc, ordersPageSrc, modalSrc, overviewSrc, ordersTabSrc, customersTabSrc, cartDartSrc] = await Promise.all([
    fs.promises.readFile(new URL('../prisma/migrations/20261207180000_platform_customer_blocks/migration.sql', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../prisma/migrations/20261207183000_orders_rejected_phone_partial_idx/migration.sql', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../modules/platform/platform.router.js', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cafe_owner_web/src/components/orders/OrdersPage.jsx', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cafe_owner_web/src/components/modals/OwnerActionModal.jsx', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cafe_owner_web/src/components/dashboard/DashboardOverview.jsx', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cafe_owner_web/src/components/cafe-details/OrdersTab.jsx', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cafe_owner_web/src/components/customers/PlatformCustomersTab.jsx', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cupback_mobile/lib/screens/cart_screen.dart', import.meta.url), 'utf8'),
  ]);

  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS platform_customer_blocks/);
  assert.match(migrationSql, /uq_platform_customer_blocks_active_phone_key/);
  assert.match(partialIdxSql, /idx_orders_rejected_nonpos_phone_created/);
  assert.match(customersTabSrc, /new AbortController\(\)/);
  assert.match(customersTabSrc, /requestSeqRef/);
  assert.match(customersTabSrc, /disabled=\{Boolean\(busyKey\)\}/);
  assert.match(customersTabSrc, /if \(!blockModalTarget \|\| busyKey\) return/);
  assert.match(indexSrc, /isCustomerPhoneBlocked\(body\?\.phone\)/);
  assert.match(indexSrc, /isCustomerPhoneBlocked\(result\?\.user\?\.phoneNumber\)/);
  assert.match(indexSrc, /isCustomerPhoneBlocked\(customerPhone\)/);
  assert.match(cartDartSrc, /if \(!appState\.isCustomer\)/);
  assert.match(routerSrc, /\/api\/platform\/customers\/block/);
  assert.match(routerSrc, /action:\s*'customer_blocked'/);
  assert.match(ordersPageSrc, /customerPhone/);
  assert.match(modalSrc, /customerPhone/);
  assert.match(overviewSrc, /customerPhone/);
  assert.match(ordersTabSrc, /blockPlatformCustomer/);
});

test('platform router RBAC rejects non-platform_admin callers and memory fallback enforces full block/unblock cycle across phone formats', async () => {
  const responses = [];
  const captureSendJson = (_res, status, payload) => responses.push({ status, payload });

  for (const badSession of [null, { role: 'cafe_owner', sub: 'o1' }, { role: 'cafe_staff', sub: 's1' }, { role: 'customer', sub: 'c1' }]) {
    await handlePlatformRoute(
      { url: '/api/platform/customers/block' },
      {},
      '/api/platform/customers/block',
      'POST',
      { phone: '01012345678' },
      badSession,
      captureSendJson,
    );
  }
  assert.equal(responses.length, 4);
  for (const r of responses) {
    assert.equal(r.status, 403);
    assert.equal(r.payload.success, false);
  }

  const prevDriver = process.env.STORAGE_DRIVER;
  process.env.STORAGE_DRIVER = 'memory';
  try {
    const initialCheck = await isCustomerPhoneBlocked('01099887766');
    assert.equal(initialCheck.blocked, false);

    const createdBlock = await blockCustomer({
      phone: '01099887766',
      customerName: 'عميل تجريبي',
      reason: 'طلب أوردر ولم يأت لاستلامه',
      adminId: 'admin_1',
    });
    assert.equal(createdBlock.isActive, true);
    assert.equal(createdBlock.phoneKey, '201099887766');

    for (const variant of ['01099887766', '+201099887766', '201099887766', '00201099887766']) {
      const checkVariant = await isCustomerPhoneBlocked(variant);
      assert.equal(checkVariant.blocked, true, `Expected ${variant} to be blocked`);
    }

    const listed = await listPlatformCustomersForModeration({ filter: 'blocked' });
    assert.ok(listed.customers.some((c) => c.phoneKey === '201099887766'));

    const unblocked = await unblockCustomer({ phone: '+201099887766' });
    assert.equal(unblocked.unblocked, true);

    const afterUnblock = await isCustomerPhoneBlocked('01099887766');
    assert.equal(afterUnblock.blocked, false);
  } finally {
    if (prevDriver === undefined) delete process.env.STORAGE_DRIVER;
    else process.env.STORAGE_DRIVER = prevDriver;
  }

  // Verify owner/barista order loader includes customerPhone on every returned order
  const orderMockPrisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('COUNT(*)::int AS total')) return [{ total: 1 }];
      if (sql.includes('COUNT(*)::int AS "newCount"')) return [{ newCount: 1 }];
      return [{
        id: 'ord_test_1',
        cafeId: 'cafe_1',
        customerName: 'كريم علي',
        customerPhone: '01012345678',
        customerNotes: '',
        total: 80,
        subtotal: 80,
        discount: 0,
        orderType: 'pickup',
        paymentMethod: 'cash',
        status: 'new',
        createdAt: new Date().toISOString(),
        itemsSummary: 'لاتيه × 1',
      }];
    },
  };
  const ownerOrders = await loadCafeOrdersFromPostgres(orderMockPrisma, 'cafe_1', { limit: 25, offset: 0 });
  assert.equal(ownerOrders.orders[0].customerPhone, '01012345678');
});

test('high_risk moderation list caches paginated queries and invalidates on block/rejection events', async () => {
  await invalidateHighRiskModerationCache();
  let queryCalls = 0;
  const mockPrisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('WITH recent_rejected AS')) {
        queryCalls += 1;
        return [{
          customerAccountId: 'ca_1',
          fullName: 'عميل مرفوض',
          phoneNumber: '01055556666',
          status: 'active',
          createdAt: '2026-12-01T10:00:00Z',
          blockId: null,
          reason: null,
          blockedAt: null,
          isBlocked: false,
          rejectedOrders: 3,
          totalCount: 1,
        }];
      }
      return [{
        customerPhone: '01055556666',
        totalOrders: 4,
        completedOrders: 1,
        rejectedOrders: 3,
        lastOrderAt: '2026-12-07T10:00:00Z',
      }];
    },
  };

  const first = await listPlatformCustomersForModeration(
    { filter: 'high_risk', search: '0105555', limit: 25, offset: 0 },
    { prisma: mockPrisma },
  );
  assert.equal(queryCalls, 1);
  assert.equal(first.totalCount, 1);
  assert.equal(first.customers[0].rejectedOrders, 3);

  const second = await listPlatformCustomersForModeration(
    { filter: 'high_risk', search: '0105555', limit: 25, offset: 0 },
    { prisma: mockPrisma },
  );
  assert.equal(queryCalls, 1, 'Expected repeated identical high_risk page query to hit cache');
  assert.equal(second.totalCount, 1);

  await invalidateHighRiskModerationCache();
  await listPlatformCustomersForModeration(
    { filter: 'high_risk', search: '0105555', limit: 25, offset: 0 },
    { prisma: mockPrisma },
  );
  assert.equal(queryCalls, 2, 'Expected invalidation to refresh high_risk cache version');

  const indexSrc = await fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(indexSrc, /invalidateHighRiskModerationCache\(\)/);
});
