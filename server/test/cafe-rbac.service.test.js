import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canAccessCafeReviews,
  loadStaffScopedDashboardData,
  resolveCafeRoutePermission,
} from '../services/cafe-rbac.service.js';
import { requiresCafeOwnerAuthentication } from '../services/cafe-reviews.service.js';

test('resolveCafeRoutePermission keeps GET /menu public while protecting menu mutations and stock', () => {
  assert.equal(resolveCafeRoutePermission('menu', 'GET', requiresCafeOwnerAuthentication), null);
  assert.deepEqual(resolveCafeRoutePermission('menu', 'POST', requiresCafeOwnerAuthentication), { key: 'menu' });
  assert.deepEqual(resolveCafeRoutePermission('menu/prod-1', 'PUT', requiresCafeOwnerAuthentication), { key: 'menu' });
  assert.deepEqual(resolveCafeRoutePermission('menu/prod-1', 'DELETE', requiresCafeOwnerAuthentication), { key: 'menu' });
  assert.deepEqual(resolveCafeRoutePermission('menu/prod-1/stock', 'PATCH', requiresCafeOwnerAuthentication), { key: 'stock' });
  assert.deepEqual(resolveCafeRoutePermission('menu/restock-all', 'POST', requiresCafeOwnerAuthentication), { key: 'stock' });
});

test('resolveCafeRoutePermission enforces ownerOnly for branding, status, settings, and review replies while allowing staff activity GET to handler', () => {
  assert.deepEqual(resolveCafeRoutePermission('branding', 'PUT', requiresCafeOwnerAuthentication), { ownerOnly: true });
  assert.deepEqual(resolveCafeRoutePermission('branding/upload-image', 'POST', requiresCafeOwnerAuthentication), { ownerOnly: true });
  assert.deepEqual(resolveCafeRoutePermission('status', 'PUT', requiresCafeOwnerAuthentication), { ownerOnly: true });
  assert.deepEqual(resolveCafeRoutePermission('settings', 'GET', requiresCafeOwnerAuthentication), { ownerOnly: true });
  assert.deepEqual(resolveCafeRoutePermission('settings', 'PUT', requiresCafeOwnerAuthentication), { ownerOnly: true });
  assert.deepEqual(resolveCafeRoutePermission('reviews/rev_1/reply', 'POST', requiresCafeOwnerAuthentication), { ownerOnly: true });
  assert.deepEqual(resolveCafeRoutePermission('reviews', 'GET', requiresCafeOwnerAuthentication), {});
  assert.deepEqual(resolveCafeRoutePermission('staff', 'GET', requiresCafeOwnerAuthentication), {});
  assert.deepEqual(resolveCafeRoutePermission('staff/staff_1/activity', 'GET', requiresCafeOwnerAuthentication), {});
  assert.deepEqual(resolveCafeRoutePermission('staff', 'POST', requiresCafeOwnerAuthentication), { ownerOnly: true });
  assert.equal(resolveCafeRoutePermission('public-offers', 'GET', requiresCafeOwnerAuthentication), null);
  assert.equal(resolveCafeRoutePermission('offers/validate', 'POST', requiresCafeOwnerAuthentication), null);
  assert.deepEqual(resolveCafeRoutePermission('offers', 'GET', requiresCafeOwnerAuthentication), { key: 'customers' });
});

test('canAccessCafeReviews restricts GET /reviews to owner, cafe_manager, or staff with customers permission', () => {
  assert.equal(canAccessCafeReviews({ role: 'cafe_owner', roleKey: 'owner', permissions: [] }), true);
  assert.equal(canAccessCafeReviews({ role: 'cafe_staff', roleKey: 'cafe_manager', permissions: ['orders'] }), true);
  assert.equal(canAccessCafeReviews({ role: 'cafe_staff', roleKey: 'custom', permissions: ['customers'] }), true);
  assert.equal(canAccessCafeReviews({ role: 'cafe_staff', roleKey: 'barista', permissions: ['orders', 'stock'] }), false);
  assert.equal(canAccessCafeReviews({ role: 'cafe_staff', roleKey: 'cashier', permissions: ['orders', 'cash_confirm'] }), false);
});

test('loadStaffScopedDashboardData reads fresh PostgreSQL data scoped strictly to staff permissions', async () => {
  const staleRamCafe = {
    id: 'cafe_1',
    name: 'مقهى الاختبار',
    nameEn: 'Test Cafe',
    ownerName: 'أحمد',
    status: { isOpen: true },
    menu: [{ id: 'stale-ram-prod' }],
    orders: [{ id: 'stale-ram-order' }],
    offers: [{ id: 'stale-ram-offer' }],
    loyaltyPrograms: undefined,
  };

  const fakePrisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('COUNT(*)::int AS total')) {
        return [{ total: 1 }];
      }
      if (sql.includes('COUNT(*)::int AS "newCount"')) {
        return [{ newCount: 3 }];
      }
      if (sql.includes('FROM orders o')) {
        return [{
          id: 'ord_pg_1',
          cafeId: 'cafe_1',
          customerName: 'سلمى',
          total: 95,
          subtotal: 95,
          discount: 0,
          orderType: 'pickup',
          paymentMethod: 'cash',
          status: 'new',
          createdAt: new Date('2026-11-30T12:00:00Z'),
          itemsSummary: 'لاتيه × 1',
        }];
      }
      return [];
    },
  };

  const baristaData = await loadStaffScopedDashboardData({
    prisma: fakePrisma,
    cafe: staleRamCafe,
    cafeId: 'cafe_1',
    permissions: ['orders', 'stock'],
    storageDriver: 'postgres',
    readNormalizedCatalog: async () => new Map([['cafe_1', [{ id: 'pg-prod-1', name: 'لاتيه' }]]]),
    listCafeOffersWithStats: async () => [{ id: 'pg-offer-1' }],
    listCafeLoyaltyProgramsWithStats: async () => [{ id: 'pg-loy-1' }],
    getCafeCustomersPage: async () => ({ items: [{ id: 'pg-cust-1' }], summary: { totalCount: 1 }, pagination: { page: 1 } }),
  });

  assert.equal(baristaData.menu[0].id, 'pg-prod-1');
  assert.equal(baristaData.orders[0].id, 'ord_pg_1');
  assert.equal(baristaData.ordersTotalCount, 1);
  assert.equal(baristaData.newOrdersCount, 3);
  assert.equal('offers' in baristaData, false);
  assert.equal('loyaltyPrograms' in baristaData, false);
  assert.equal('customers' in baristaData, false);

  const crmStaffData = await loadStaffScopedDashboardData({
    prisma: fakePrisma,
    cafe: staleRamCafe,
    cafeId: 'cafe_1',
    permissions: ['customers'],
    storageDriver: 'postgres',
    readNormalizedCatalog: async () => new Map(),
    listCafeOffersWithStats: async () => [{ id: 'pg-offer-1' }],
    listCafeLoyaltyProgramsWithStats: async () => [{ id: 'pg-loy-1' }],
    getCafeCustomersPage: async () => ({ items: [{ id: 'pg-cust-1' }], summary: { totalCount: 1 }, pagination: { page: 1 } }),
  });

  assert.equal('menu' in crmStaffData, false);
  assert.equal('orders' in crmStaffData, false);
  assert.equal('newOrdersCount' in crmStaffData, false);
  assert.equal(crmStaffData.offers[0].id, 'pg-offer-1');
  assert.equal(crmStaffData.loyaltyPrograms[0].id, 'pg-loy-1');
  assert.equal(crmStaffData.customers[0].id, 'pg-cust-1');
});

test('owner_dashboard_hardening migration guards orders FK and idempotency conflicts during backfill', () => {
  const migrationSql = fs.readFileSync(
    path.resolve('prisma/migrations/20261130120000_owner_dashboard_hardening/migration.sql'),
    'utf8',
  );
  assert.ok(migrationSql.includes("EXISTS (SELECT 1 FROM cafes c WHERE c.id = split_part(r.record_id, ':', 1))"));
  assert.ok(migrationSql.includes('ON CONFLICT DO NOTHING;'));
  assert.equal(migrationSql.includes('ON CONFLICT (id) DO NOTHING;'), false);
});
