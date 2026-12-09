import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteCustomerPushDeviceFromRequest,
  registerCustomerPushDeviceFromRequest,
} from '../services/customer-push-device.service.js';

const customerToken = 'A'.repeat(32);
const request = (authorization = `Bearer ${customerToken}`) => ({
  headers: authorization ? { authorization } : {},
  socket: { remoteAddress: '127.0.0.1' },
});

function customerAuthService(customer = { id: 'customer-a', phoneNumber: '201012345678' }) {
  return {
    async authenticateCustomer(token) {
      return token === customerToken ? customer : null;
    },
  };
}

test('an authenticated customer registers a device using only the session identity', async () => {
  let queryArgs;
  const result = await registerCustomerPushDeviceFromRequest({
    req: request(),
    customerAuthService: customerAuthService(),
    body: {
      customerId: 'customer-b',
      phone: '01099998888',
      deviceId: 'device_customer_a',
      pushToken: 'A'.repeat(40),
      platform: 'android',
    },
    allowRate: async () => true,
    queryRaw: async (sql, ...args) => {
      queryArgs = args;
      assert.match(sql, /customer_id/);
      assert.match(sql, /ON CONFLICT\(device_id\)/);
      return [{ deviceId: args[0] }];
    },
  });

  assert.equal(result.status, 200);
  assert.deepEqual(queryArgs, [
    'device_customer_a',
    'customer-a',
    '201012345678',
    'A'.repeat(40),
    'android',
  ]);
});

test('a customer can refresh a token for their own device', async () => {
  const result = await registerCustomerPushDeviceFromRequest({
    req: request(),
    customerAuthService: customerAuthService(),
    body: {
      deviceId: 'device_customer_a',
      pushToken: 'C'.repeat(40),
    },
    allowRate: async () => true,
    queryRaw: async (sql, deviceId, customerId, _phone, pushToken) => {
      assert.match(sql, /WHERE customer_push_devices\.customer_id=EXCLUDED\.customer_id/);
      assert.match(sql, /AND customer_push_devices\.customer_id IS NOT NULL/);
      assert.deepEqual([deviceId, customerId, pushToken], [
        'device_customer_a',
        'customer-a',
        'C'.repeat(40),
      ]);
      return [{ deviceId }];
    },
  });

  assert.equal(result.status, 200);
});

test('an unauthenticated customer cannot register a push device', async () => {
  let queried = false;
  const result = await registerCustomerPushDeviceFromRequest({
    req: request(null),
    customerAuthService: customerAuthService(),
    body: {
      deviceId: 'device_customer_a',
      pushToken: 'A'.repeat(40),
    },
    allowRate: async () => true,
    queryRaw: async () => {
      queried = true;
      return [];
    },
  });

  assert.equal(result.status, 401);
  assert.equal(queried, false);
});

test('a customer cannot take over a device owned by another customer or an unassigned legacy device', async () => {
  for (const existingOwner of ['customer-b', null]) {
    const result = await registerCustomerPushDeviceFromRequest({
      req: request(),
      customerAuthService: customerAuthService(),
      body: {
        deviceId: 'device_customer_b',
        pushToken: 'B'.repeat(40),
      },
      allowRate: async () => true,
      queryRaw: async (sql, deviceId, customerId) => {
        assert.match(sql, /WHERE customer_push_devices\.customer_id=EXCLUDED\.customer_id/);
        assert.match(sql, /customer_push_devices\.customer_id IS NOT NULL/);
        assert.deepEqual([deviceId, customerId], ['device_customer_b', 'customer-a']);
        assert.ok(existingOwner === 'customer-b' || existingOwner === null);
        return [];
      },
    });
    assert.equal(result.status, 409);
  }
});

test('a customer cannot claim a token already registered to another device', async () => {
  const result = await registerCustomerPushDeviceFromRequest({
    req: request(),
    customerAuthService: customerAuthService(),
    body: {
      deviceId: 'device_customer_a',
      pushToken: 'B'.repeat(40),
    },
    allowRate: async () => true,
    queryRaw: async () => {
      const error = new Error('Unique token conflict');
      error.code = '23505';
      throw error;
    },
  });

  assert.equal(result.status, 409);
});

test('one customer can register multiple devices with unique tokens', async () => {
  const registered = [];
  for (const suffix of ['1', '2']) {
    const result = await registerCustomerPushDeviceFromRequest({
      req: request(),
      customerAuthService: customerAuthService(),
      body: {
        deviceId: `device_customer_a_${suffix}`,
        pushToken: `${suffix}`.repeat(40),
      },
      allowRate: async () => true,
      queryRaw: async (_sql, deviceId, customerId) => {
        registered.push([deviceId, customerId]);
        return [{ deviceId }];
      },
    });
    assert.equal(result.status, 200);
  }
  assert.deepEqual(registered, [
    ['device_customer_a_1', 'customer-a'],
    ['device_customer_a_2', 'customer-a'],
  ]);
});

test('device deletion is scoped to the authenticated customer', async () => {
  const result = await deleteCustomerPushDeviceFromRequest({
    req: request(),
    customerAuthService: customerAuthService(),
    deviceId: 'device_customer_b',
    allowRate: async () => true,
    queryRaw: async (sql, ...args) => {
      assert.match(sql, /DELETE FROM customer_push_devices/);
      assert.match(sql, /device_id = \$1 AND customer_id = \$2/);
      assert.deepEqual(args, ['device_customer_b', 'customer-a']);
      return [];
    },
  });

  assert.equal(result.status, 404);
});

test('an unauthenticated customer cannot delete a push device', async () => {
  let queried = false;
  const result = await deleteCustomerPushDeviceFromRequest({
    req: request(null),
    customerAuthService: customerAuthService(),
    deviceId: 'device_customer_a',
    allowRate: async () => true,
    queryRaw: async () => {
      queried = true;
      return [];
    },
  });

  assert.equal(result.status, 401);
  assert.equal(queried, false);
});
