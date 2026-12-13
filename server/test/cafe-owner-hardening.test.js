import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listCafeLoyaltyProgramsWithStats,
  upsertCafeLoyaltyProgram,
} from '../services/cafe-loyalty.service.js';
import { upsertCafeOffer } from '../services/cafe-offers.service.js';
import { loadCafeOrdersFromPostgres } from '../services/cafe-rbac.service.js';
import { updateCafeStaff } from '../services/cafe-staff.service.js';
import { closeCatalogCache } from '../storage/catalog-cache.js';

test.after(async () => {
  await closeCatalogCache().catch(() => {});
});

test('upsertCafeLoyaltyProgram normalizes UI rewardType aliases and wraps isPrimary in a transaction', async () => {
  let txUsed = false;
  const queries = [];
  const fakePrisma = {
    async $transaction(fn) {
      txUsed = true;
      const tx = {
        async $executeRawUnsafe(sql, ...params) {
          queries.push({ sql, params });
          return 1;
        },
        async $queryRawUnsafe(sql, ...params) {
          queries.push({ sql, params });
          return [{
            id: params[0],
            cafeId: params[1],
            title: params[2],
            titleEn: params[3],
            description: params[4],
            descriptionEn: params[5],
            requiredOrders: params[6],
            rewardType: params[7],
            rewardValue: params[8],
            maxRewardCap: params[9],
            scope: params[10],
            targetCategory: params[11],
            targetProduct: params[12],
            minSpend: params[13],
            status: params[14],
            isPrimary: params[15],
            createdAt: new Date('2026-11-30T12:00:00Z'),
          }];
        },
      };
      return fn(tx);
    },
    async $executeRawUnsafe() {
      return 1;
    },
  };

  const saved = await upsertCafeLoyaltyProgram(fakePrisma, 'cafe_1', {
    title: 'كارت القهوة',
    requiredOrders: 6,
    rewardType: 'percentage',
    rewardValue: 25,
    isPrimary: true,
  });

  assert.equal(txUsed, true);
  assert.equal(saved.rewardType, 'percent_discount');
  assert.equal(saved.rewardValue, 25);
  assert.equal(saved.isPrimary, true);
  assert.equal(queries.length, 2);
  assert.match(queries[0].sql, /UPDATE cafe_loyalty_programs SET "isPrimary" = FALSE/);
  assert.match(queries[1].sql, /INSERT INTO cafe_loyalty_programs/);
});

test('listCafeLoyaltyProgramsWithStats uses CTE + LEFT JOIN instead of correlated order subqueries', async () => {
  let capturedSql = '';
  const fakePrisma = {
    async $queryRawUnsafe(sql) {
      capturedSql = sql;
      return [{
        id: 'loy_1',
        cafeId: 'cafe_1',
        title: 'ولاء',
        requiredOrders: 5,
        rewardType: 'free_item',
        rewardValue: 0,
        status: 'active',
        isPrimary: true,
        totalCustomers: 10,
        returningCustomers: 4,
        activeMembers: 8,
        unlockedAvailable: 2,
        redeemedCount: 3,
      }];
    },
  };

  const programs = await listCafeLoyaltyProgramsWithStats(fakePrisma, 'cafe_1');
  assert.equal(programs.length, 1);
  assert.equal(programs[0].redeemedCount, 3);
  assert.match(capturedSql, /program_orders AS/i);
  assert.match(capturedSql, /LEFT JOIN program_orders po/i);
});

test('upsertCafeOffer persists and returns global maxUses cap', async () => {
  let capturedParams = [];
  const fakePrisma = {
    async $queryRawUnsafe(sql, ...params) {
      if (sql.includes('UPPER(code)')) return [];
      capturedParams = params;
      return [{
        id: params[0],
        cafeId: params[1],
        code: params[2],
        title: params[3],
        titleEn: params[4],
        description: params[5],
        descriptionEn: params[6],
        discountType: params[7],
        discountValue: params[8],
        requiredCups: params[9],
        scope: params[10],
        targetCategory: params[11],
        targetProductId: params[12],
        targetProductName: params[13],
        targetAudience: params[14],
        minOrder: params[15],
        maxCap: params[16],
        validFrom: params[17],
        validUntil: params[18],
        maxPerUser: params[19],
        max_uses: params[20],
        conflictPolicy: params[21],
        status: params[22],
        channel: params[23],
        isActive: params[24],
        createdAt: new Date('2026-11-30T12:00:00Z'),
      }];
    },
  };

  const offer = await upsertCafeOffer(fakePrisma, 'cafe_1', {
    title: 'خصم الافتتاح',
    code: 'OPEN20',
    discountType: 'percentage',
    discountValue: 20,
    maxPerUser: 2,
    maxUses: 150,
  });

  assert.equal(capturedParams[20], 150);
  assert.equal(offer.maxUses, 150);
});

test('loadCafeOrdersFromPostgres parameterizes filters, rejects invalid statuses, and avoids runtime_records JOIN', async () => {
  const calls = [];
  const fakePrisma = {
    async $queryRawUnsafe(sql, ...params) {
      calls.push({ sql, params });
      if (sql.includes('COUNT(*)::int')) return [{ total: 1 }];
      return [{
        id: 'ord_1',
        cafeId: 'cafe_1',
        customerName: 'كريم',
        customerPhone: '01012345678',
        customerNotes: '',
        total: 120,
        subtotal: 120,
        discount: 0,
        orderType: 'pickup',
        paymentMethod: 'cash',
        status: 'preparing',
        createdAt: new Date('2026-11-30T12:00:00Z'),
        itemsSummary: 'لاتيه × 2',
      }];
    },
  };

  const res = await loadCafeOrdersFromPostgres(fakePrisma, 'cafe_1', {
    status: 'preparing',
    period: 'today',
    search: "'; DROP TABLE orders; --",
    limit: 50,
    offset: 0,
  });

  assert.equal(res.orders.length, 1);
  assert.equal(res.orders[0].items, 'لاتيه × 2');
  assert.equal(res.totalCount, 1);
  assert.doesNotMatch(calls[0].sql, /runtime_records/i);
  assert.doesNotMatch(calls[0].sql, /DROP TABLE/i);
  assert.ok(calls[0].params.includes('preparing'));
  assert.ok(calls[0].params.includes("%'; DROP TABLE orders; --%"));

  // Invalid status should be ignored by allowlist
  calls.length = 0;
  await loadCafeOrdersFromPostgres(fakePrisma, 'cafe_1', { status: 'hacked_status' });
  assert.doesNotMatch(calls[0].sql, /o\.status =/);
});

test('updateCafeStaff rejects phone numbers already registered to another user with 409', async () => {
  const fakePrisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM cafe_staff cs')) {
        return [{
          id: 'staff_1',
          cafe_id: 'cafe_1',
          user_id: 'user_1',
          role_key: 'barista',
          role_title: 'باريستا',
          role_title_en: 'Barista',
          display_name_en: 'Ali',
          status: 'active',
          is_active: true,
          fullName: 'علي',
          phoneNumber: '+201000000001',
          email: null,
        }];
      }
      if (sql.includes('SELECT id FROM users WHERE phone_number')) {
        return [{ id: 'other_user_2' }];
      }
      return [];
    },
  };

  const result = await updateCafeStaff(fakePrisma, 'cafe_1', 'staff_1', {
    phone: '01000000002',
  });

  assert.equal(result.statusCode, 409);
  assert.match(result.error, /مسجل بالفعل/);
});
