import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCustomerLoyaltyState,
  deleteCafeLoyaltyProgram,
  listCafeLoyaltyProgramsWithStats,
  listCustomerLoyaltyCards,
  redeemLoyaltyRewardAtomically,
  resetCafeLoyaltySchemaCache,
  revertLoyaltyOrderEffects,
  setPrimaryCafeLoyaltyProgram,
  toggleCafeLoyaltyProgram,
  upsertCafeLoyaltyProgram,
  validateAndPriceLoyaltyReward,
} from '../services/cafe-loyalty.service.js';

test('upsertCafeLoyaltyProgram validates requiredOrders and rewardValue bounds', async () => {
  resetCafeLoyaltySchemaCache();
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() { return []; },
  };

  await assert.rejects(
    () => upsertCafeLoyaltyProgram(mockPrisma, 'cafe_1', { title: 'كارت', requiredOrders: 1 }),
    (e) => e.statusCode === 400,
  );
  await assert.rejects(
    () => upsertCafeLoyaltyProgram(mockPrisma, 'cafe_1', { title: 'كارت', requiredOrders: 6, rewardType: 'percent_discount', rewardValue: 150 }),
    (e) => e.statusCode === 400,
  );
});

test('listCafeLoyaltyProgramsWithStats computes real retentionRate and unlockedAvailable', async () => {
  resetCafeLoyaltySchemaCache();
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() {
      return [{
        id: 'loy_1',
        cafeId: 'cafe_1',
        title: 'كارت الأكواب',
        requiredOrders: 6,
        rewardType: 'free_item',
        rewardValue: 0,
        status: 'active',
        isPrimary: true,
        totalCustomers: 4,
        returningCustomers: 3,
        activeMembers: 4,
        unlockedAvailable: 1,
        redeemedCount: 2,
      }];
    },
  };

  const list = await listCafeLoyaltyProgramsWithStats(mockPrisma, 'cafe_1');
  assert.equal(list.length, 1);
  assert.equal(list[0].activeMembers, 4);
  assert.equal(list[0].unlockedAvailable, 1);
  assert.equal(list[0].redeemedCount, 2);
  assert.equal(list[0].retentionRate, 75);
});

test('toggleCafeLoyaltyProgram, setPrimaryCafeLoyaltyProgram, and deleteCafeLoyaltyProgram scope by cafeId', async () => {
  resetCafeLoyaltySchemaCache();
  let capturedArgs = null;
  const mockPrisma = {
    async $executeRawUnsafe() { return 1; },
    async $queryRawUnsafe(sql, ...args) {
      capturedArgs = args;
      if (sql.includes('UPDATE cafe_loyalty_programs')) {
        return [{ id: 'loy_1', cafeId: 'cafe_1', title: 'كارت', requiredOrders: 6, status: 'paused', isPrimary: false }];
      }
      if (sql.includes('SELECT id, "requiredOrders"')) {
        return [{ id: 'loy_1', requiredOrders: 6 }];
      }
      if (sql.includes('SELECT * FROM cafe_loyalty_programs')) {
        return [{ id: 'loy_1', cafeId: 'cafe_1', title: 'كارت', requiredOrders: 6, status: 'active', isPrimary: true }];
      }
      return [{ id: 'loy_1' }];
    },
  };

  const toggled = await toggleCafeLoyaltyProgram(mockPrisma, 'cafe_1', 'loy_1');
  assert.deepEqual(capturedArgs, ['cafe_1', 'loy_1']);
  assert.equal(toggled.status, 'paused');

  const primary = await setPrimaryCafeLoyaltyProgram(mockPrisma, 'cafe_1', 'loy_1');
  assert.equal(primary.isPrimary, true);

  const deleted = await deleteCafeLoyaltyProgram(mockPrisma, 'cafe_1', 'loy_1');
  assert.equal(deleted.deletedId, 'loy_1');
});

test('computeCustomerLoyaltyState avoids modulo reset bug and clamps progress cleanly', () => {
  assert.deepEqual(
    computeCustomerLoyaltyState({ stampsCount: 5, requiredOrders: 5 }),
    {
      currentStamps: 5,
      requiredOrders: 5,
      progressCups: 5,
      remainingCups: 0,
      isRewardUnlocked: true,
    },
  );
  assert.deepEqual(
    computeCustomerLoyaltyState({ stampsCount: 7, requiredOrders: 5 }),
    {
      currentStamps: 7,
      requiredOrders: 5,
      progressCups: 5,
      remainingCups: 0,
      isRewardUnlocked: true,
    },
  );
  assert.deepEqual(
    computeCustomerLoyaltyState({ stampsCount: 2, requiredOrders: 12 }),
    {
      currentStamps: 2,
      requiredOrders: 12,
      progressCups: 2,
      remainingCups: 10,
      isRewardUnlocked: false,
    },
  );
});

test('validateAndPriceLoyaltyReward enforces stamps, minSpend, scope, caps, and reward types', () => {
  const baseProgram = {
    id: 'loy_1',
    status: 'active',
    requiredOrders: 5,
    rewardType: 'percent_discount',
    rewardValue: 40,
    maxRewardCap: 50,
    scope: 'entireMenu',
    minSpend: 60,
  };
  const items = [
    { productId: 'p1', name: 'Latte', category: 'Hot', unitPrice: 100, quantity: 1 },
    { productId: 'p2', name: 'Espresso', category: 'Espresso', unitPrice: 60, quantity: 1 },
  ];

  // Capped at maxRewardCap (40% of 160 = 64 -> capped at 50)
  const pctDiscount = validateAndPriceLoyaltyReward(baseProgram, {
    nonDiscountedItems: items,
    afterProductDiscount: 160,
    customerStampsCount: 5,
  });
  assert.equal(pctDiscount, 50);

  // Free item picks lowest priced non-discounted eligible item
  const freeDiscount = validateAndPriceLoyaltyReward(
    { ...baseProgram, rewardType: 'free_item', rewardValue: 0, maxRewardCap: 0 },
    { nonDiscountedItems: items, afterProductDiscount: 160, customerStampsCount: 5 },
  );
  assert.equal(freeDiscount, 60);

  // Fixed discount with specificCategory
  const catFixed = validateAndPriceLoyaltyReward(
    { ...baseProgram, rewardType: 'fixed_discount', rewardValue: 40, maxRewardCap: 0, scope: 'specificCategory', targetCategory: 'Hot' },
    { nonDiscountedItems: items, afterProductDiscount: 160, customerStampsCount: 5 },
  );
  assert.equal(catFixed, 40);

  // Insufficient stamps rejected
  assert.throws(
    () => validateAndPriceLoyaltyReward(baseProgram, { nonDiscountedItems: items, afterProductDiscount: 160, customerStampsCount: 4 }),
    (e) => e.statusCode === 400,
  );
  // Below minSpend rejected
  assert.throws(
    () => validateAndPriceLoyaltyReward(baseProgram, { nonDiscountedItems: [items[1]], afterProductDiscount: 50, customerStampsCount: 5 }),
    (e) => e.statusCode === 400,
  );
});

test('redeemLoyaltyRewardAtomically zeroes stampsCount immediately and logs idempotent ledger entry', async () => {
  const executed = [];
  const tx = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('FOR UPDATE')) {
        return [{ id: 'cust_1', stampsCount: 5 }];
      }
      return [];
    },
    async $executeRawUnsafe(sql, ...args) {
      executed.push({ sql, args });
      return 1;
    },
  };

  const result = await redeemLoyaltyRewardAtomically(tx, {
    cafeId: 'cafe_1',
    phoneVariants: ['01012345678'],
    program: { id: 'loy_1', title: 'خصم 40%', requiredOrders: 5 },
    orderId: 'ord_99',
  });

  assert.equal(result.redeemedStamps, 5);
  assert.equal(result.newStampsCount, 0);
  assert.ok(executed.some((e) => e.sql.includes('SET "stampsCount" = 0')));
  const ledgerInsert = executed.find((e) => e.sql.includes('INSERT INTO loyalty_stamp_ledger'));
  assert.ok(ledgerInsert);
  assert.equal(ledgerInsert.args[4], 'ord_99');
  assert.equal(ledgerInsert.args[5], -5);
});

test('revertLoyaltyOrderEffects restores redeemed stamps or removes earned stamps idempotently', async () => {
  const executed = [];
  const queriedInserts = [];
  const tx = {
    async $queryRawUnsafe(sql, ...args) {
      if (sql.includes('FROM loyalty_stamp_ledger')) {
        return [
          { id: 'led_1', customerId: 'cust_1', programId: 'loy_1', eventType: 'redeem_reward', deltaStamps: -5 },
        ];
      }
      if (sql.includes('INSERT INTO loyalty_stamp_ledger')) {
        queriedInserts.push({ sql, args });
        return [{ id: 'led_revert_1' }];
      }
      return [];
    },
    async $executeRawUnsafe(sql, ...args) {
      executed.push({ sql, args });
      return 1;
    },
  };

  const out = await revertLoyaltyOrderEffects(tx, {
    cafeId: 'cafe_1',
    orderId: 'ord_99',
  });

  assert.equal(out.reverted, true);
  assert.equal(out.delta, 5);
  assert.equal(queriedInserts.length, 1);
  assert.equal(queriedInserts[0].args[5], 'redeem_revert');
  assert.equal(queriedInserts[0].args[6], 5);
  const restoreUpdate = executed.find((e) => e.sql.includes('UPDATE customers'));
  assert.ok(restoreUpdate);
  assert.equal(restoreUpdate.args[2], 5);
});

test('listCustomerLoyaltyCards aggregates cards and summary accurately', async () => {
  const mockPrisma = {
    async $queryRawUnsafe() {
      return [
        {
          cafeId: 'cafe_1',
          cafeName: 'مقهى الزيتون',
          cafeNameEn: 'El Zaytoon',
          location: 'وسط البلد',
          programId: 'loy_1',
          title: 'خصم 40%',
          titleEn: '40% Off',
          description: '',
          descriptionEn: '',
          requiredOrders: 5,
          rewardType: 'percent_discount',
          rewardValue: 40,
          maxRewardCap: 0,
          scope: 'entireMenu',
          targetCategory: '',
          targetProduct: '',
          minSpend: 0,
          currentStamps: 5,
          ordersCount: 5,
          loyaltyPoints: 50,
        },
        {
          cafeId: 'cafe_2',
          cafeName: 'كافيه أروما',
          cafeNameEn: 'Aroma Cafe',
          location: 'حي الجامعة',
          programId: 'loy_2',
          title: 'مشروبك مجاناً',
          titleEn: 'Free Drink',
          description: '',
          descriptionEn: '',
          requiredOrders: 6,
          rewardType: 'free_item',
          rewardValue: 0,
          maxRewardCap: 0,
          scope: 'entireMenu',
          targetCategory: '',
          targetProduct: '',
          minSpend: 0,
          currentStamps: 2,
          ordersCount: 2,
          loyaltyPoints: 20,
        },
      ];
    },
  };

  const data = await listCustomerLoyaltyCards(mockPrisma, { phoneVariants: ['01012345678'] });
  assert.equal(data.cards.length, 2);
  assert.equal(data.cards[0].isRewardUnlocked, true);
  assert.equal(data.cards[0].progressCups, 5);
  assert.equal(data.cards[0].remainingCups, 0);
  assert.equal(data.cards[1].isRewardUnlocked, false);
  assert.equal(data.cards[1].progressCups, 2);
  assert.equal(data.cards[1].remainingCups, 4);
  assert.deepEqual(data.summary, {
    totalStamps: 7,
    unlockedCount: 1,
    activeCardsCount: 2,
  });
});
