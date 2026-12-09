import test from 'node:test';
import assert from 'node:assert/strict';
import { handleCustomerMarketingRoute } from '../modules/marketing/customer-marketing.router.js';

function request(method = 'GET') {
  return { headers: { authorization: `Bearer ${'A'.repeat(43)}` }, method };
}

test('customer marketing preferences require a valid customer session', async () => {
  let status;
  const result = await handleCustomerMarketingRoute({
    req: { headers: {} }, res: {}, pathname: '/api/customer/marketing-preferences', method: 'GET',
    customerAuthService: { async authenticateCustomer() { return null; } },
    marketingService: {},
    sendJson(_res, code, body) { status = code; return body; },
  });
  assert.equal(status, 401);
  assert.equal(result.success, false);
});

test('consent changes are attributed to the authenticated customer, not request body identity', async () => {
  let updated;
  let response;
  await handleCustomerMarketingRoute({
    req: request('PUT'), res: {}, pathname: '/api/customer/marketing-preferences', method: 'PUT',
    body: { enabled: true, disclosureVersion: 'marketing-v1', customerId: 'attacker' },
    customerAuthService: { async authenticateCustomer() { return { id: 'customer-authenticated' }; } },
    marketingService: { async updateConsent(...args) { updated = args; return { marketingConsent: true }; } },
    sendJson(_res, status, body) { response = { status, body }; return body; },
  });
  assert.equal(updated[0], 'customer-authenticated');
  assert.deepEqual(updated[1], { enabled: true, disclosureVersion: 'marketing-v1', source: 'in_app_settings' });
  assert.equal(response.status, 200);
});

test('unrecognized paths are left to the existing API router', async () => {
  const result = await handleCustomerMarketingRoute({ pathname: '/api/customer/profile' });
  assert.equal(result, null);
});

test('nearby offer route forwards only the selected cafe ID to the offer service', async () => {
  let args;
  const result = await handleCustomerMarketingRoute({
    req: { ...request(), url: '/api/offers/nearby?cafe_id=cafe-9&latitude=30.1&longitude=31.2' },
    res: {}, pathname: '/api/offers/nearby', method: 'GET',
    customerAuthService: { async authenticateCustomer() { return { id: 'customer-7' }; } },
    marketingService: { async serveNearbyOffer(...input) { args = input; return { offerId: 'offer-1' }; } },
    sendJson(_res, _status, body) { return body; },
  });
  assert.deepEqual(args, ['customer-7', 'cafe-9']);
  assert.deepEqual(result.data, { offerId: 'offer-1' });
});

test('nearby offer route rejects requests without cafe_id', async () => {
  let status;
  await handleCustomerMarketingRoute({
    req: { ...request(), url: '/api/offers/nearby?latitude=30&longitude=31' },
    res: {}, pathname: '/api/offers/nearby', method: 'GET',
    customerAuthService: { async authenticateCustomer() { return { id: 'customer-7' }; } },
    marketingService: {},
    sendJson(_res, code) { status = code; },
  });
  assert.equal(status, 400);
});

test('nearby and preferred-area marketing routes enforce rate limits when allowRate rejects', async () => {
  for (const path of [
    '/api/offers/nearby?cafe_id=cafe-1',
    '/api/customer/offers/nearby/coordinates',
    '/api/customer/preferred-area-offers',
  ]) {
    let status;
    const pathname = path.split('?')[0];
    const body = await handleCustomerMarketingRoute({
      req: { ...request(), url: path },
      res: {},
      pathname,
      method: 'GET',
      customerAuthService: { async authenticateCustomer() { return { id: 'customer-7' }; } },
      marketingService: {},
      allowRate: async () => false,
      sendJson(_res, code, payload) { status = code; return payload; },
    });
    assert.equal(status, 429);
    assert.equal(body.success, false);
  }
});
