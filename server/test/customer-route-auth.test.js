import test from 'node:test';
import assert from 'node:assert/strict';

const modulePromise = import('../services/customer-access.service.js').catch(() => null);

test('customer route helper rejects missing or mismatched session identity', async () => {
  const module = await modulePromise;
  assert.equal(typeof module?.isCustomerOrderOwnedBy, 'function');

  assert.equal(module.isCustomerOrderOwnedBy({
    customerId: 'customer-1',
  }, null), false);
  assert.equal(module.isCustomerOrderOwnedBy({
    customerId: 'customer-1',
  }, { id: 'customer-2' }), false);
});

test('customer route helper accepts stable customer ID ownership', async () => {
  const module = await modulePromise;
  assert.equal(module.isCustomerOrderOwnedBy({
    customerId: 'customer-1',
  }, { id: 'customer-1' }), true);
});

test('legacy app orders may use session-phone compatibility only when no customerId exists', async () => {
  const module = await modulePromise;
  assert.equal(module.isCustomerOrderOwnedBy({
    customerId: null,
    customerPhone: '01012345678',
  }, { id: 'customer-1', phoneNumber: '201012345678' }), true);
  assert.equal(module.isCustomerOrderOwnedBy({
    customerId: null,
    customerPhone: '01099998888',
  }, { id: 'customer-1', phoneNumber: '201012345678' }), false);
  assert.equal(module.isCustomerOrderOwnedBy({
    customerId: 'customer-2',
    customerPhone: '201012345678',
  }, { id: 'customer-1', phoneNumber: '201012345678' }), false);
});
