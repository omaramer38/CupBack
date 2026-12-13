import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  assertOfferUsageLimitsAtomically,
  assertSingleActiveOrderAtomically,
} from '../services/order-atomicity.service.js';
import {
  acquireDistributedOrderLock,
  closeCatalogCache,
  getCachedOrderIdempotencyResult,
  releaseDistributedOrderLock,
  setCachedOrderIdempotencyResult,
} from '../storage/catalog-cache.js';

test.after(async () => {
  await closeCatalogCache();
});

test('assertSingleActiveOrderAtomically acquires advisory lock and rejects concurrent active order with 409', async () => {
  const calls = [];
  const txPass = {
    async $queryRawUnsafe(sql, ...args) {
      calls.push({ sql, args });
      return [];
    },
  };
  await assertSingleActiveOrderAtomically(txPass, {
    customerPhone: '01012345678',
    enforceSingleActiveOrder: true,
  });
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /pg_advisory_xact_lock\(hashtext\('active_order'\).+::text AS acquired/);
  assert.match(calls[1].sql, /COALESCE\("orderType", ''\) <> 'pos'/);
  assert.match(calls[1].sql, /NULLIF\("idempotencyKey", ''\) IS NOT NULL/);
  assert.match(calls[1].sql, /status IN \('new', 'preparing', 'ready'\)/);

  const txBlock = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM orders')) return [{ '?column?': 1 }];
      return [];
    },
  };
  await assert.rejects(
    () => assertSingleActiveOrderAtomically(txBlock, {
      customerPhone: '01012345678',
      enforceSingleActiveOrder: true,
    }),
    (err) => err.statusCode === 409,
  );

  // POS orders bypass customer single-active-order lock
  await assertSingleActiveOrderAtomically(txBlock, {
    customerPhone: '01012345678',
    enforceSingleActiveOrder: false,
  });
});

test('assertOfferUsageLimitsAtomically enforces global maxUses and maxPerUser under advisory locks', async () => {
  const lockKeys = [];
  const txGlobalFull = {
    async $queryRawUnsafe(sql, ...args) {
      if (sql.includes('pg_advisory_xact_lock')) {
        lockKeys.push(args[1]);
        return [];
      }
      if (sql.includes("status <> 'rejected'")) {
        return [{ count: 5 }];
      }
      return [{ count: 0 }];
    },
  };
  await assert.rejects(
    () => assertOfferUsageLimitsAtomically(txGlobalFull, {
      cafeId: 'cafe_1',
      offerId: 'offer_50',
      customerPhone: '01012345678',
      offerMaxUses: 5,
      offerMaxPerUser: 1,
    }),
    (err) => err.statusCode === 409,
  );
  assert.deepEqual(lockKeys, ['offer_global:offer_50']);

  const perUserLocks = [];
  const txPerUserFull = {
    async $queryRawUnsafe(sql, ...args) {
      if (sql.includes('pg_advisory_xact_lock')) {
        perUserLocks.push(args[1]);
        return [];
      }
      if (sql.includes("status <> 'rejected'")) {
        return [{ count: 2 }];
      }
      return [{ count: 1 }];
    },
  };
  await assert.rejects(
    () => assertOfferUsageLimitsAtomically(txPerUserFull, {
      cafeId: 'cafe_1',
      offerId: 'offer_50',
      customerPhone: '01012345678',
      offerMaxUses: 5,
      offerMaxPerUser: 1,
    }),
    (err) => err.statusCode === 409,
  );
  assert.equal(perUserLocks[0], 'offer_global:offer_50');
  assert.match(perUserLocks[1], /^offer:offer_50:/);
});

test('persistNewOrderAtomically wires atomic single-active-order and global maxUses enforcement', async () => {
  const indexSrc = await fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(indexSrc, /await assertSingleActiveOrderAtomically\(tx/);
  assert.match(indexSrc, /await assertOfferUsageLimitsAtomically\(tx/);
  assert.match(indexSrc, /offerMaxUses:\s*calculated\.appliedOffer\?\.maxUses \|\| 0/);
  assert.match(indexSrc, /enforceSingleActiveOrder:\s*body\.orderType !== 'pos'/);
  assert.match(indexSrc, /FROM jsonb_to_recordset\(\$1::jsonb\)/);
  assert.match(indexSrc, /INSERT INTO cafe_daily_stats[\s\S]*?return \{ duplicate: false, order, customerUpdated, redeemedLoyaltyInfo \}/);
  assert.match(indexSrc, /`create-order:customer:\$\{customer\.id\}`/);
  assert.match(indexSrc, /getPricingCatalog\(targetCafeId\)/);
  assert.match(indexSrc, /getCafeOrderSettings\(/);
  assert.match(indexSrc, /acquireDistributedOrderLock\(/);
  assert.match(indexSrc, /getCachedOrderIdempotencyResult\(/);
  assert.match(indexSrc, /rawOrderType\.includes\('dine'\)/);
  assert.match(indexSrc, /wantsOnlineVisa/);
  assert.match(indexSrc, /isCustomerOrderOwnedBy\(existingOrder/);
  assert.match(indexSrc, /isCustomerOrderOwnedBy\(previousOrder, customer\)/);
  assert.match(indexSrc, /\/checkout-context\$/);
  assert.match(indexSrc, /waitMinimumElapsed/);
  assert.match(indexSrc, /GENERIC_PROMO_ERROR/);
});

test('distributed order lock serializes rapid 4x taps and idempotency cache returns cached order', async () => {
  const attempts = await Promise.all([
    acquireDistributedOrderLock('test_cust_burst_1', 5000),
    acquireDistributedOrderLock('test_cust_burst_1', 5000),
    acquireDistributedOrderLock('test_cust_burst_1', 5000),
    acquireDistributedOrderLock('test_cust_burst_1', 5000),
  ]);
  const acquiredLocks = attempts.filter((r) => r.acquired);
  assert.equal(acquiredLocks.length, 1);

  await releaseDistributedOrderLock(acquiredLocks[0]);
  const afterRelease = await acquireDistributedOrderLock('test_cust_burst_1', 5000);
  assert.equal(afterRelease.acquired, true);
  await releaseDistributedOrderLock(afterRelease);

  const sampleOrder = { id: 'ord_idem_1', amount: 80 };
  await setCachedOrderIdempotencyResult('cust:test_1', 'idem_key_1234567890', sampleOrder, 60);
  const cached = await getCachedOrderIdempotencyResult('cust:test_1', 'idem_key_1234567890');
  assert.deepEqual(cached, sampleOrder);

  assert.match(
    await fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8'),
    /if\s*\(orderLock\.unavailable\)\s*\{\s*return sendJson\(res,\s*503/,
  );
});
