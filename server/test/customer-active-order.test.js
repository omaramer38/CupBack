import test from 'node:test';
import assert from 'node:assert/strict';
import { canPlaceOrder } from '../services/order-state.service.js';

test('a legacy cafe order does not block the customer from placing an app order', () => {
  assert.equal(canPlaceOrder([{
    id: '#1047',
    state: 'preparing',
    customerPhone: '01012345678',
  }]), true);
});

test('an active app order still prevents a second customer app order', () => {
  assert.equal(canPlaceOrder([{
    id: '39f03942-8da2-4ce6-b51f-dd7016760e94',
    idempotencyKey: '39f03942-8da2-4ce6-b51f-dd7016760e94',
    state: 'preparing',
    customerPhone: '01012345678',
  }]), false);
});
