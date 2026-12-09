import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authorizeCustomerOrderRead,
  getCustomerActiveOrder,
  getCustomerOrderById,
  getCustomerOrderFromMemory,
  getCustomerOrderHistory,
} from '../services/customer-order-read.service.js';

test('customer history uses one indexed query and returns only the latest two orders', async () => {
  const calls = [];
  const history = await getCustomerOrderHistory(async (...args) => {
    calls.push(args);
    return [{
      order: {
        id: 'order-1',
        state: 'done',
        status: 'مكتمل',
        orderType: 'pickup',
        total: 70,
        amount: 70,
        createdAt: '2026-11-20T10:00:00.000Z',
        completedAt: '2026-11-20T10:20:00.000Z',
        items: [],
      },
      cafeId: 'cafe_1',
      cafeName: 'Cafe One',
    }];
  }, '01012345678');

  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /FROM runtime_records/);
  assert.match(calls[0][0], /LIMIT 2/);
  assert.deepEqual(calls[0].slice(1), ['01012345678']);
  assert.deepEqual(history, [{
    id: 'order-1',
    cafeId: 'cafe_1',
    cafeName: 'Cafe One',
    state: 'done',
    status: 'مكتمل',
    orderType: 'pickup',
    total: 70,
    amount: 70,
    createdAt: '2026-11-20T10:00:00.000Z',
    completedAt: '2026-11-20T10:20:00.000Z',
    items: [],
  }]);
});

test('active order lookup excludes terminal and non-app orders in one query', async () => {
  const calls = [];
  const order = { id: 'order-1', state: 'preparing', orderType: 'pickup' };
  const result = await getCustomerActiveOrder(async (...args) => {
    calls.push(args);
    return [{ order }];
  }, '01012345678');

  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /idempotencyKey/);
  assert.match(calls[0][0], /LIMIT 1/);
  assert.deepEqual(calls[0].slice(1), ['01012345678']);
  assert.deepEqual(result, order);
});

test('single-order lookup uses the order ID and authenticated customer ID', async () => {
  const calls = [];
  const order = {
    id: 'order-1',
    state: 'ready',
    status: 'جاهز',
    orderType: 'pickup',
    amount: 120,
    createdAt: '2026-11-20T10:00:00.000Z',
    items: [],
  };
  const result = await getCustomerOrderById(async (...args) => {
    calls.push(args);
    return [{ order, cafeId: 'cafe_1', cafeName: 'Cafe One' }];
  }, 'order-1', 'customer-1');

  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /payload @>/);
  assert.match(calls[0][0], /customerId/);
  assert.doesNotMatch(calls[0][0], /customerPhone/);
  assert.deepEqual(calls[0].slice(1), ['order-1', 'customer-1']);
  assert.deepEqual(result, {
    ...order,
    cafeId: 'cafe_1',
    cafeName: 'Cafe One',
    total: undefined,
    subtotal: undefined,
    discount: undefined,
    itemsDetails: undefined,
    customerNotes: undefined,
    rejectionReason: undefined,
    completedAt: null,
  });
});

test('single-order authorization rejects missing sessions and other customers', async () => {
  const authService = {
    async authenticateCustomer(token) {
      return token === 'A'.repeat(32) ? { id: 'customer-a' } : null;
    },
  };
  let queryCount = 0;
  const resolveOrder = async (orderId, customerId) => {
    queryCount++;
    assert.deepEqual([orderId, customerId], ['order-b', 'customer-a']);
    return null;
  };

  const unauthenticated = await authorizeCustomerOrderRead(
    { headers: { 'x-customer-phone': '01012345678' } },
    authService,
    resolveOrder,
    'order-b',
  );
  assert.deepEqual(unauthenticated, { status: 401, order: null });
  assert.equal(queryCount, 0);

  const crossCustomer = await authorizeCustomerOrderRead(
    { headers: { authorization: `Bearer ${'A'.repeat(32)}` } },
    authService,
    resolveOrder,
    'order-b',
  );
  assert.deepEqual(crossCustomer, { status: 404, order: null });
  assert.equal(queryCount, 1);
});

test('memory order lookup requires stable customer ownership, never phone fallback', () => {
  const cafes = {
    'cafe-1': {
      name: 'Cafe One',
      orders: [
        {
          id: 'order-1',
          customerId: 'customer-b',
          customerPhone: '01012345678',
          state: 'ready',
          items: [],
        },
        {
          id: 'legacy-order',
          customerId: null,
          customerPhone: '01012345678',
          state: 'ready',
          items: [],
        },
      ],
    },
  };

  assert.equal(getCustomerOrderFromMemory(cafes, 'order-1', 'customer-a'), null);
  assert.equal(getCustomerOrderFromMemory(cafes, 'legacy-order', 'customer-a'), null);
  assert.equal(
    getCustomerOrderFromMemory(cafes, 'order-1', 'customer-b')?.cafeName,
    'Cafe One',
  );
});
