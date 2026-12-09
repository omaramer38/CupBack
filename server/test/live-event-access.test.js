import test from 'node:test';
import assert from 'node:assert/strict';
import * as runtimeStore from '../storage/runtime-store.js';
import {
  authorizeOwnerEventStream,
  authorizeCustomerEventStream,
  getOwnerEventStreamContext,
  isSyncEventAuthorizedForContext,
} from '../services/live-event-access.service.js';
import { createRealtimeEventForRedis } from '../jobs/realtime-event.js';

test('outbox order events include customer identity from the persisted order', () => {
  assert.equal(typeof runtimeStore.createOrderOutboxPayload, 'function');
  const payload = runtimeStore.createOrderOutboxPayload({
    action: 'order_status_updated',
    customerId: 'untrusted-customer',
    order: { id: 'order-1', customerId: 'customer-a', state: 'ready' },
  });
  assert.equal(payload.customerId, 'customer-a');
  assert.equal(payload.order.customerId, 'customer-a');

  for (const customerId of [undefined, '', '   ']) {
    const invalidPayload = runtimeStore.createOrderOutboxPayload({
      customerId: 'untrusted-customer',
      order: { id: 'order-2', customerId },
    });
    assert.equal(Object.hasOwn(invalidPayload, 'customerId'), false);
    assert.equal(isSyncEventAuthorizedForContext({ customerId: 'untrusted-customer', customer: true }, invalidPayload), false);
  }
});

test('forwarded order events carry trusted customer identity for the matching customer stream', () => {
  const forwarded = createRealtimeEventForRedis({
    action: 'order_status_updated',
    customerId: 'untrusted-top-level',
    order: { id: 'order-1', customerId: 'customer-a', state: 'ready' },
    statusChanged: true,
    origin: 'instance-a',
  });

  assert.deepEqual(forwarded, {
    action: 'order_status_updated',
    customerId: 'customer-a',
    order: { id: 'order-1', customerId: 'customer-a', state: 'ready' },
    origin: 'instance-a',
  });
  assert.equal(isSyncEventAuthorizedForContext({ customerId: 'customer-a', customer: true }, forwarded), true);
  assert.equal(isSyncEventAuthorizedForContext({ customerId: 'customer-b', customer: true }, forwarded), false);
});

test('forwarded events without a persisted order customer ID fail closed', () => {
  const forwarded = createRealtimeEventForRedis({
    action: 'order_status_updated',
    customerId: 'untrusted-top-level',
    order: { id: 'order-1', state: 'ready' },
  });

  assert.equal(Object.hasOwn(forwarded, 'customerId'), false);
  assert.equal(isSyncEventAuthorizedForContext({ customerId: 'untrusted-top-level', customer: true }, forwarded), false);
});

test('forwarding preserves non-customer events and local customer event authorization', () => {
  const ownerEvent = createRealtimeEventForRedis({ action: 'catalog_refresh', cafeId: 'cafe-1' });
  assert.deepEqual(ownerEvent, { action: 'catalog_refresh', cafeId: 'cafe-1' });
  assert.equal(isSyncEventAuthorizedForContext({ owner: true, cafeId: 'cafe-1' }, ownerEvent), true);
  assert.equal(isSyncEventAuthorizedForContext({ customer: true, customerId: 'customer-a' }, {
    action: 'order_status_updated', customerId: 'customer-a', order: { id: 'order-1' },
  }), true);
});

test('customer sessions do not produce an SSE context', () => {
  assert.equal(getOwnerEventStreamContext(null), null);
  assert.deepEqual(authorizeOwnerEventStream(null), {
    status: 403,
    context: null,
  });
});

test('signed owner sessions retain their event stream context', () => {
  const session = {
    cafeId: 'cafe-1',
    exp: 1_900_000_000,
  };
  assert.deepEqual(authorizeOwnerEventStream(session), {
    status: 200,
    context: {
      cafeId: 'cafe-1',
      owner: true,
      expiresAt: 1_900_000_000,
    },
  });
});

test('owner café streams retain café event filtering', () => {
  const context = getOwnerEventStreamContext({ cafeId: 'cafe-1' });
  assert.equal(isSyncEventAuthorizedForContext(context, {
    action: 'new_order',
    cafeId: 'cafe-1',
    order: { id: 'order-1' },
  }), true);
  assert.equal(isSyncEventAuthorizedForContext(context, {
    action: 'product_updated',
    cafeId: 'cafe-1',
  }), true);
  assert.equal(isSyncEventAuthorizedForContext(context, {
    action: 'order_status_updated',
    cafeId: 'cafe-2',
  }), false);
});

test('owner event streams without a café retain platform events only', () => {
  const context = getOwnerEventStreamContext({});
  assert.equal(isSyncEventAuthorizedForContext(context, {
    action: 'platform_sync',
    cafeId: 'cafe-1',
  }), true);
  assert.equal(isSyncEventAuthorizedForContext(context, {
    action: 'new_order',
    cafeId: 'cafe-1',
  }), false);
});

test('non-owner contexts cannot receive any forwarded events', () => {
  const customer = { id: 'customer-a', expiresAt: null };
  assert.deepEqual(authorizeCustomerEventStream(customer), {
    status: 200,
    context: {
      customerId: 'customer-a',
      customer: true,
      expiresAt: null,
    },
  });
  assert.equal(isSyncEventAuthorizedForContext({
    customerId: 'customer-a',
    customer: true,
  }, {
    action: 'order_status_updated',
    customerId: 'customer-a',
  }), true);
  assert.equal(isSyncEventAuthorizedForContext({
    customerId: 'customer-a',
    customer: true,
  }, {
    action: 'order_status_updated',
    customerId: 'customer-b',
  }), false);
  assert.equal(isSyncEventAuthorizedForContext({
    customerId: 'customer-a',
    customer: true,
  }, {
    action: 'order_status_updated',
    order: { id: 'order-1', customerId: 'customer-a' },
  }), false);
});

test('customer event streams carry the authenticated session expiration', () => {
  const expiresAt = new Date('2026-12-01T12:00:00.000Z');

  assert.deepEqual(authorizeCustomerEventStream({
    id: 'customer-a',
    sessionExpiresAt: expiresAt,
  }), {
    status: 200,
    context: {
      customerId: 'customer-a',
      customer: true,
      expiresAt: Math.floor(expiresAt.getTime() / 1000),
    },
  });
});
