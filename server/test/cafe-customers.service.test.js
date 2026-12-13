import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCafeCustomerDiscount,
  createCafeCustomer,
  getCafeCustomersPage,
  parseCustomerQueryParams,
  resetCafeCustomersSchemaCache,
  upsertCafeCustomerFromOrder,
} from '../services/cafe-customers.service.js';

test('parseCustomerQueryParams enforces allowlists and safe pagination bounds', () => {
  const defaults = parseCustomerQueryParams(new URLSearchParams());
  assert.deepEqual(defaults, {
    page: 1,
    pageSize: 25,
    offset: 0,
    segment: 'all',
    sortBy: 'spent',
    search: '',
  });

  const unsafe = parseCustomerQueryParams(
    new URLSearchParams('page=-3&pageSize=9999&segment=DROP_TABLE&sortBy=id;DELETE&search=  latte  '),
  );
  assert.deepEqual(unsafe, {
    page: 1,
    pageSize: 100,
    offset: 0,
    segment: 'all',
    sortBy: 'spent',
    search: 'latte',
  });
});

test('getCafeCustomersPage returns normalized numeric fields and real summary KPIs', async () => {
  resetCafeCustomersSchemaCache();
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() {
      return [{
        totalCount: 2,
        vipCount: 1,
        returningCount: 1,
        newCount: 0,
        atRiskCount: 0,
        withDiscountCount: 1,
        avgSpent: 1015,
        totalOrders: 22,
        filteredCount: 2,
        items: [
          {
            id: 'c1',
            cafeId: 'cafe_1',
            name: 'أحمد محمود',
            phone: '01012345678',
            orders: 14,
            stampsCount: 4,
            totalSpent: 1240,
            loyaltyPoints: 124,
            fav: 'سبانش لاتيه',
            discount: 'خصم 15%',
            discountEn: '15% Off',
            segmentKey: 'vip',
            lastVisit: '2026-11-28',
          },
        ],
      }];
    },
  };

  const params = parseCustomerQueryParams(new URLSearchParams('page=1&pageSize=25&segment=all&sortBy=spent'));
  const result = await getCafeCustomersPage(mockPrisma, 'cafe_1', params);

  assert.equal(result.summary.totalCount, 2);
  assert.equal(result.summary.vipSharePct, 50);
  assert.equal(result.summary.avgSpent, 1015);
  assert.equal(result.items[0].totalSpent, 1240);
  assert.equal(result.items[0].spent, 1240);
  assert.equal(result.items[0].lastVisit, '2026-11-28');
  assert.equal(result.items[0].fav, 'سبانش لاتيه');
});

test('createCafeCustomer rejects duplicate phone numbers in the same cafe', async () => {
  resetCafeCustomersSchemaCache();
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() { return [{ id: 'existing_1' }]; },
  };

  await assert.rejects(
    () => createCafeCustomer(mockPrisma, 'cafe_1', { name: 'سارة', phone: '+201012345678' }),
    (err) => err.statusCode === 409,
  );
});

test('applyCafeCustomerDiscount enforces best_offer anti-stacking protection', async () => {
  resetCafeCustomersSchemaCache();
  let updatedIds = null;
  const mockPrisma = {
    async $queryRawUnsafe() {
      return [
        { id: 'c_high', discount: 'خصم 25%', discountEn: '25% Off', discountTitle: '' },
        { id: 'c_free', discount: 'مشروب مجاني', discountEn: 'Free Drink', discountTitle: '' },
        { id: 'c_low', discount: 'خصم 10%', discountEn: '10% Off', discountTitle: '' },
        { id: 'c_none', discount: 'لا يوجد', discountEn: 'None', discountTitle: '' },
      ];
    },
    async $executeRawUnsafe(sql, ...args) {
      if (sql.includes('UPDATE customers')) {
        updatedIds = args[1];
      }
      return 0;
    },
  };

  const res = await applyCafeCustomerDiscount(mockPrisma, 'cafe_1', {
    targetMode: 'all',
    discountType: 'percentage',
    discountValue: 15,
    conflictPolicy: 'best_offer',
  });

  assert.equal(res.updatedCount, 2);
  assert.equal(res.protectedCount, 2);
  assert.deepEqual(updatedIds, ['c_low', 'c_none']);
});

test('upsertCafeCustomerFromOrder updates existing customer totals and stamps', async () => {
  resetCafeCustomersSchemaCache();
  const calls = [];
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe(sql, ...args) {
      calls.push({ sql, args });
      if (sql.includes('SELECT id FROM customers')) {
        return [{ id: 'c1' }];
      }
      return [{
        id: 'c1',
        cafeId: 'cafe_1',
        name: 'أحمد',
        phone: '01012345678',
        orders: 15,
        stampsCount: 5,
        totalSpent: 1315,
        loyaltyPoints: 132,
        fav: 'فلات وايت',
        lastVisit: '2026-11-29',
      }];
    },
  };

  const updated = await upsertCafeCustomerFromOrder(mockPrisma, {
    cafeId: 'cafe_1',
    customerName: 'أحمد',
    customerPhone: '01012345678',
    totalAmount: 75,
    favoriteItem: 'فلات وايت',
  });

  assert.equal(updated.orders, 15);
  assert.equal(updated.totalSpent, 1315);
  assert.ok(calls.some((c) => c.sql.includes('UPDATE customers')));
});

import {
  exportCafeCustomers,
  getCafeCustomerRecentOrders,
  removeCafeCustomerDiscount,
} from '../services/cafe-customers.service.js';

test('removeCafeCustomerDiscount scopes strictly by cafeId and resets discount fields', async () => {
  resetCafeCustomersSchemaCache();
  let capturedArgs = null;
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe(sql, ...args) {
      capturedArgs = args;
      return [{
        id: 'c1',
        cafeId: 'cafe_1',
        name: 'أحمد',
        phone: '01012345678',
        orders: 5,
        stampsCount: 2,
        totalSpent: 400,
        loyaltyPoints: 40,
        fav: 'لاتيه',
        discount: 'لا يوجد',
        discountEn: 'None',
        lastVisit: '2026-11-29',
      }];
    },
  };

  const res = await removeCafeCustomerDiscount(mockPrisma, 'cafe_1', 'c1');
  assert.deepEqual(capturedArgs, ['cafe_1', 'c1']);
  assert.equal(res.discount, 'لا يوجد');
});

test('getCafeCustomerRecentOrders queries orders strictly scoped by cafeId', async () => {
  resetCafeCustomersSchemaCache();
  let ordersSql = '';
  let ordersArgs = null;
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe(sql, ...args) {
      if (sql.includes('FROM customers')) {
        return [{ id: 'c1', name: 'أحمد', phone: '01012345678' }];
      }
      ordersSql = sql;
      ordersArgs = args;
      return [{ id: 'ord_1', total: 95, status: 'done', createdAt: '2026-11-29 14:00' }];
    },
  };

  const orders = await getCafeCustomerRecentOrders(mockPrisma, 'cafe_1', 'c1', 5);
  assert.ok(ordersSql.includes('"cafeId" = $1'));
  assert.equal(ordersArgs[0], 'cafe_1');
  assert.equal(orders.length, 1);
});

test('exportCafeCustomers scopes strictly by cafeId and skips summary CTE', async () => {
  resetCafeCustomersSchemaCache();
  let exportSql = '';
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe(sql) {
      exportSql = sql;
      return [];
    },
  };

  await exportCafeCustomers(mockPrisma, 'cafe_1', { segment: 'all', sortBy: 'spent', search: '' });
  assert.ok(exportSql.includes('WHERE c."cafeId" = $1'));
  assert.ok(!exportSql.includes('summary AS'));
});

import {
  computeDiscountStatus,
  getCustomerPersonalDiscountForCafe,
} from '../services/cafe-customers.service.js';

test('computeDiscountStatus enforces validFrom and validUntil date bounds', () => {
  assert.equal(computeDiscountStatus({ discount: 'خصم 15%', validFrom: '2026-12-01', validUntil: '2026-12-30' }, '2026-11-29'), 'scheduled');
  assert.equal(computeDiscountStatus({ discount: 'خصم 15%', validFrom: '2026-11-01', validUntil: '2026-11-28' }, '2026-11-29'), 'expired');
  assert.equal(computeDiscountStatus({ discount: 'خصم 15%', validFrom: '2026-11-01', validUntil: '2026-12-01' }, '2026-11-29'), 'active');
  assert.equal(computeDiscountStatus({ discount: 'لا يوجد', validFrom: '', validUntil: '' }, '2026-11-29'), 'none');
});

test('getCustomerPersonalDiscountForCafe hides expired discounts and returns active ones', async () => {
  resetCafeCustomersSchemaCache();
  let returnRow = {
    id: 'c1',
    cafeId: 'cafe_1',
    discount: 'خصم 20%',
    discountEn: '20% Off',
    discountTitle: 'عرض VIP',
    minOrder: 50,
    maxCap: 40,
    validFrom: '2020-01-01',
    validUntil: '2020-01-31',
  };
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() { return [returnRow]; },
  };

  const expired = await getCustomerPersonalDiscountForCafe(mockPrisma, 'cafe_1', '01012345678');
  assert.equal(expired, null);

  returnRow = {
    ...returnRow,
    validUntil: '2099-12-31',
  };
  const active = await getCustomerPersonalDiscountForCafe(mockPrisma, 'cafe_1', '01012345678');
  assert.ok(active);
  assert.equal(active.discountType, 'percentage');
  assert.equal(active.discountValue, 20);
  assert.equal(active.minOrder, 50);
  assert.equal(active.maxCap, 40);
});

test('applyCafeCustomerDiscount rejects validFrom after validUntil', async () => {
  resetCafeCustomersSchemaCache();
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() { return []; },
  };
  await assert.rejects(
    () => applyCafeCustomerDiscount(mockPrisma, 'cafe_1', {
      targetMode: 'all',
      discountType: 'percentage',
      discountValue: 15,
      validFrom: '2026-12-20',
      validUntil: '2026-12-10',
    }),
    (err) => err.statusCode === 400,
  );
});

import { consumeCustomerPersonalDiscount } from '../services/cafe-customers.service.js';

test('computeDiscountStatus marks exhausted vouchers and getCustomerPersonalDiscountForCafe hides them', async () => {
  assert.equal(
    computeDiscountStatus({ discount: 'خصم 20%', validFrom: '2026-01-01', validUntil: '2099-12-31', maxUsages: 1, usedCount: 1 }, '2026-11-29'),
    'exhausted',
  );

  resetCafeCustomersSchemaCache();
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() {
      return [{
        id: 'c1',
        cafeId: 'cafe_1',
        discount: 'خصم 20%',
        discountEn: '20% Off',
        discountTitle: 'عرض VIP',
        minOrder: 0,
        maxCap: 0,
        validFrom: '2026-01-01',
        validUntil: '2099-12-31',
        maxUsages: 1,
        usedCount: 1,
      }];
    },
  };
  const hidden = await getCustomerPersonalDiscountForCafe(mockPrisma, 'cafe_1', '01012345678');
  assert.equal(hidden, null);
});

test('consumeCustomerPersonalDiscount atomically increments usedCount and rejects when exhausted', async () => {
  resetCafeCustomersSchemaCache();
  let calls = 0;
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() {
      calls++;
      return calls === 1 ? [{ id: 'c1' }] : [];
    },
  };

  assert.equal(await consumeCustomerPersonalDiscount(mockPrisma, 'cafe_1', 'c1'), true);
  assert.equal(await consumeCustomerPersonalDiscount(mockPrisma, 'cafe_1', 'c1'), false);
});

import { flattenRuntimeState } from '../storage/runtime-store.js';
import { normalizePhone } from '../services/phone-normalization.service.js';
import { normalizeCustomerPhone } from '../services/customer-auth.service.js';

test('flattenRuntimeState uses stable order position so unshifting new orders never mutates existing orders', () => {
  const oldOrder = { id: 'ord_old', createdAt: '2026-11-29T10:00:00.000Z', total: 80 };
  const newOrder = { id: 'ord_new', createdAt: '2026-11-29T11:00:00.000Z', total: 95 };

  const before = flattenRuntimeState({
    meta: {},
    cafes: { cafe_1: { orders: [oldOrder] } },
  });
  const after = flattenRuntimeState({
    meta: {},
    cafes: { cafe_1: { orders: [newOrder, oldOrder] } },
  });

  assert.deepEqual(
    before.get('orders\u0000cafe_1:ord_old'),
    after.get('orders\u0000cafe_1:ord_old'),
  );
});

test('normalizePhone enforces identical canonical 20... format across customer_accounts, orders, and customers writes', async () => {
  for (const input of ['01012345678', '+201012345678', '00201012345678', '201012345678']) {
    assert.equal(normalizePhone(input), '201012345678');
    assert.equal(normalizeCustomerPhone(input), '201012345678');
  }

  resetCafeCustomersSchemaCache();
  let insertedCustomerPhone = null;
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe(sql, ...params) {
      if (sql.includes('SELECT id FROM customers')) return [];
      if (sql.includes('INSERT INTO customers')) {
        insertedCustomerPhone = params[3];
        return [{
          id: params[0], cafeId: params[1], name: params[2], nameEn: params[2],
          phone: params[3], email: '', orders: 1, stampsCount: 1, totalSpent: 50,
          loyaltyPoints: 5, fav: '', favEn: '', discount: 'لا يوجد', discountEn: 'None', lastVisit: '2026-12-13',
        }];
      }
      return [];
    },
  };
  const created = await upsertCafeCustomerFromOrder(mockPrisma, {
    cafeId: 'cafe_1',
    customerName: 'عميل موحد',
    customerPhone: '01012345678',
    totalAmount: 50,
  });
  assert.equal(insertedCustomerPhone, '201012345678');
  assert.equal(created.phone, '201012345678');
});
