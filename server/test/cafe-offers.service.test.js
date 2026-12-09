import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertCustomerOfferAudienceEligibility,
  deleteCafeOffer,
  listCafeOffersWithStats,
  resetCafeOffersSchemaCache,
  toggleCafeOffer,
  upsertCafeOffer,
  validateAndPriceCafeOffer,
} from '../services/cafe-offers.service.js';

test('upsertCafeOffer validates discount bounds, code format, dates, and duplicates', async () => {
  resetCafeOffersSchemaCache();
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() { return []; },
  };

  await assert.rejects(
    () => upsertCafeOffer(mockPrisma, 'cafe_1', { title: 'خصم', code: 'SALE1', discountType: 'percentage', discountValue: 150 }),
    (e) => e.statusCode === 400,
  );
  await assert.rejects(
    () => upsertCafeOffer(mockPrisma, 'cafe_1', { title: 'خصم', code: 'BAD CODE!', discountType: 'percentage', discountValue: 15 }),
    (e) => e.statusCode === 400,
  );
  await assert.rejects(
    () => upsertCafeOffer(mockPrisma, 'cafe_1', { title: 'خصم', code: 'SALE1', discountType: 'percentage', discountValue: 15, validFrom: '2026-12-20', validUntil: '2026-12-10' }),
    (e) => e.statusCode === 400,
  );

  const dupPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe(sql) {
      if (sql.includes('SELECT id FROM cafe_offers')) return [{ id: 'other_offer' }];
      return [];
    },
  };
  await assert.rejects(
    () => upsertCafeOffer(dupPrisma, 'cafe_1', { title: 'خصم', code: 'SALE1', discountType: 'percentage', discountValue: 15 }),
    (e) => e.statusCode === 409,
  );
});

test('listCafeOffersWithStats returns normalized status and real order stats', async () => {
  resetCafeOffersSchemaCache();
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() {
      return [{
        id: 'off_1',
        cafeId: 'cafe_1',
        code: 'VIP20',
        title: 'خصم VIP',
        description: 'خصم 20%',
        discountType: 'percentage',
        discountValue: 20,
        requiredCups: 0,
        scope: 'entireMenu',
        targetAudience: 'vipCustomers',
        minOrder: 50,
        maxCap: 40,
        validFrom: '2026-11-01',
        validUntil: '2026-12-01',
        maxPerUser: 2,
        conflictPolicy: 'best_offer',
        status: 'active',
        isActive: true,
        uses: 12,
        revenue: 1850,
        savings: 320,
      }];
    },
  };

  const offers = await listCafeOffersWithStats(mockPrisma, 'cafe_1');
  assert.equal(offers.length, 1);
  assert.equal(offers[0].status, 'active');
  assert.equal(offers[0].isActive, true);
  assert.equal(offers[0].uses, 12);
  assert.equal(offers[0].revenue, 1850);
  assert.equal(offers[0].savings, 320);
  assert.equal(offers[0].minOrder, 50);
  assert.equal(offers[0].maxCap, 40);
});

test('toggleCafeOffer and deleteCafeOffer scope strictly by cafeId', async () => {
  resetCafeOffersSchemaCache();
  let capturedArgs = null;
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe(sql, ...args) {
      capturedArgs = args;
      if (sql.includes('UPDATE cafe_offers')) {
        return [{ id: 'off_1', cafeId: 'cafe_1', isActive: false, status: 'paused', discountType: 'percentage', discountValue: 10 }];
      }
      return [{ id: 'off_1' }];
    },
  };

  const toggled = await toggleCafeOffer(mockPrisma, 'cafe_1', 'off_1');
  assert.deepEqual(capturedArgs, ['cafe_1', 'off_1']);
  assert.equal(toggled.status, 'paused');
  assert.equal(toggled.isActive, false);

  const deleted = await deleteCafeOffer(mockPrisma, 'cafe_1', 'off_1');
  assert.equal(deleted.deletedId, 'off_1');
});

test('validateAndPriceCafeOffer enforces specificCategory, minOrder, maxCap, dates, and product anti-stacking', () => {
  const nonDiscountedItems = [
    { productId: 'p1', name: 'لاتيه', category: 'قهوة باردة', unitPrice: 100, quantity: 2, productDiscountTotal: 0 },
    { productId: 'p2', name: 'كرواسون', category: 'مخبوزات', unitPrice: 60, quantity: 1, productDiscountTotal: 0 },
  ];

  // Category scoping + maxCap
  const catOffer = {
    isActive: true,
    status: 'active',
    discountType: 'percentage',
    discountValue: 50,
    scope: 'specificCategory',
    targetCategory: 'قهوة باردة',
    minOrder: 100,
    maxCap: 70,
    validFrom: '2026-11-01',
    validUntil: '2026-12-01',
  };
  const disc = validateAndPriceCafeOffer(catOffer, {
    nonDiscountedItems,
    afterProductDiscount: 260,
    todayCairo: '2026-11-29',
  });
  // 50% of 200 (cold coffee only) = 100, capped by maxCap = 70
  assert.equal(disc, 70);

  // Expired offer rejected
  assert.throws(
    () => validateAndPriceCafeOffer({ ...catOffer, validUntil: '2026-11-28' }, { nonDiscountedItems, afterProductDiscount: 260, todayCairo: '2026-11-29' }),
    (e) => e.statusCode === 400,
  );

  // Below minOrder rejected
  assert.throws(
    () => validateAndPriceCafeOffer({ ...catOffer, minOrder: 300 }, { nonDiscountedItems, afterProductDiscount: 260, todayCairo: '2026-11-29' }),
    (e) => e.statusCode === 400,
  );

  // All items already on product discount -> rejected (anti-stacking)
  assert.throws(
    () => validateAndPriceCafeOffer({ ...catOffer, scope: 'entireMenu' }, { nonDiscountedItems: [], afterProductDiscount: 100, todayCairo: '2026-11-29' }),
    (e) => e.statusCode === 400,
  );
});

test('validateAndPriceCafeOffer & assertCustomerOfferAudienceEligibility enforce targetAudience and usage limits', () => {
  const nonDiscountedItems = [
    { productId: 'p1', name: 'لاتيه', category: 'قهوة', unitPrice: 100, quantity: 1, productDiscountTotal: 0 },
  ];
  const baseOffer = {
    isActive: true,
    status: 'active',
    discountType: 'percentage',
    discountValue: 20,
    scope: 'entireMenu',
    maxPerUser: 1,
    maxUses: 10,
    uses: 2,
  };

  // New customers only: allows 0 previous orders, rejects >= 1
  assert.equal(
    validateAndPriceCafeOffer(
      { ...baseOffer, targetAudience: 'newCustomersOnly' },
      { nonDiscountedItems, afterProductDiscount: 100, customerStats: { ordersCount: 0, totalSpent: 0, offerUsageCount: 0 } },
    ),
    20,
  );
  assert.throws(
    () => validateAndPriceCafeOffer(
      { ...baseOffer, targetAudience: 'newCustomersOnly' },
      { nonDiscountedItems, afterProductDiscount: 100, customerStats: { ordersCount: 1, totalSpent: 80, offerUsageCount: 0 } },
    ),
    (e) => e.statusCode === 403,
  );

  // VIP / Loyal only: rejects 0 orders, allows >= 3 orders or >= 1000 spent
  assert.throws(
    () => assertCustomerOfferAudienceEligibility(
      { ...baseOffer, targetAudience: 'vipCustomers' },
      { ordersCount: 1, totalSpent: 90, offerUsageCount: 0 },
    ),
    (e) => e.statusCode === 403,
  );
  assert.doesNotThrow(() => assertCustomerOfferAudienceEligibility(
    { ...baseOffer, targetAudience: 'vipCustomers' },
    { ordersCount: 3, totalSpent: 200, offerUsageCount: 0 },
  ));

  // At-risk: requires >= 2 orders and > 30 days since last order
  const oldDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
  const recentDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
  assert.throws(
    () => assertCustomerOfferAudienceEligibility(
      { ...baseOffer, targetAudience: 'at_risk' },
      { ordersCount: 3, lastOrderAt: recentDate, offerUsageCount: 0 },
    ),
    (e) => e.statusCode === 403,
  );
  assert.doesNotThrow(() => assertCustomerOfferAudienceEligibility(
    { ...baseOffer, targetAudience: 'at_risk' },
    { ordersCount: 3, lastOrderAt: oldDate, offerUsageCount: 0 },
  ));

  // Usage caps
  assert.throws(
    () => assertCustomerOfferAudienceEligibility(
      { ...baseOffer, targetAudience: 'allCustomers' },
      { ordersCount: 1, offerUsageCount: 1 },
    ),
    (e) => e.statusCode === 400,
  );
  assert.throws(
    () => assertCustomerOfferAudienceEligibility(
      { ...baseOffer, uses: 10, maxUses: 10, targetAudience: 'allCustomers' },
      { ordersCount: 1, offerUsageCount: 0 },
    ),
    (e) => e.statusCode === 400,
  );
});
