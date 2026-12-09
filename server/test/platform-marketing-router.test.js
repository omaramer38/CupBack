import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlatformMarketingRoute } from '../modules/marketing/platform-marketing.router.js';

test('marketing policy is restricted to platform administrators', async () => {
  let status;
  const result = await handlePlatformMarketingRoute({
    pathname: '/api/platform/marketing/policy', method: 'GET', session: { role: 'cafe_owner' }, res: {},
    sendJson(_res, code, body) { status = code; return body; }, marketingService: {},
  });
  assert.equal(status, 403);
  assert.equal(result.success, false);
});

test('platform admin can update policy through a validated service', async () => {
  let args;
  let status;
  const result = await handlePlatformMarketingRoute({
    pathname: '/api/platform/marketing/policy', method: 'PUT', session: { role: 'platform_admin' },
    body: { minGapHours: 6 }, res: {},
    marketingService: { async updatePolicy(input) { args = input; return { minGapHours: 6 }; } },
    sendJson(_res, code, body) { status = code; return body; },
  });
  assert.deepEqual(args, { minGapHours: 6 });
  assert.equal(status, 200);
  assert.equal(result.data.minGapHours, 6);
});

test('platform marketing router leaves unrelated paths to existing handlers', async () => {
  const result = await handlePlatformMarketingRoute({ pathname: '/api/platform/overview' });
  assert.equal(result, null);
});

test('test push rejects unsafe image URLs before querying devices or calling FCM', async () => {
  let dbQueried = false;
  let fcmCalled = false;
  let status;
  const result = await handlePlatformMarketingRoute({
    pathname: '/api/platform/marketing/test-push', method: 'POST',
    session: { role: 'platform_admin', sub: 'admin-1' },
    body: { phoneNumber: '01012345678', title: 'T', body: 'B', imageUrl: 'javascript:alert(1)' },
    res: {}, marketingService: {}, campaignService: {},
    prisma: { async $queryRawUnsafe() { dbQueried = true; return []; } },
    firebaseAdmin: { messaging: () => ({ sendEachForMulticast: async () => { fcmCalled = true; return {}; } }) },
    sendJson(_res, code, body) { status = code; return body; },
  });
  assert.equal(status, 400);
  assert.equal(result.success, false);
  assert.equal(dbQueried, false);
  assert.equal(fcmCalled, false);
});

test('cohort preview is a read-only admin operation and plan save has its own route', async () => {
  let received;
  const result = await handlePlatformMarketingRoute({
    pathname: '/api/platform/marketing/cohort-preview', method: 'POST',
    session: { role: 'platform_admin', sub: 'admin-1' }, body: { campaignIds: ['campaign-1'] }, res: {},
    marketingService: {}, campaignService: { async previewCohortPlan(input) { received = input; return { expectedRecipientCount: 1 }; } },
    sendJson(_res, status, body) { assert.equal(status, 200); return body; },
  });
  assert.deepEqual(received, { campaignIds: ['campaign-1'] });
  assert.equal(result.data.expectedRecipientCount, 1);

  let saved;
  await handlePlatformMarketingRoute({
    pathname: '/api/platform/marketing/cohort-plan', method: 'POST',
    session: { role: 'platform_admin', sub: 'admin-1' }, body: { campaignIds: ['campaign-1'] }, res: {},
    marketingService: {}, campaignService: { async saveCohortPlan(input, actor) { saved = [input, actor]; return {}; } },
    sendJson(_res, status) { assert.equal(status, 201); },
  });
  assert.deepEqual(saved, [{ campaignIds: ['campaign-1'] }, 'admin-1']);
});

test('campaign recipients route dispatches to getCampaignRecipients', async () => {
  let requestedId;
  let status;
  const result = await handlePlatformMarketingRoute({
    pathname: '/api/platform/marketing/campaigns/camp-42/recipients',
    method: 'GET',
    session: { role: 'platform_admin', sub: 'admin-1' },
    res: {},
    marketingService: {},
    campaignService: {
      async getCampaignRecipients(id) {
        requestedId = id;
        return [{ id: 'recip-1', status: 'accepted' }];
      },
    },
    sendJson(_res, code, body) {
      status = code;
      return body;
    },
  });
  assert.equal(status, 200);
  assert.equal(requestedId, 'camp-42');
  assert.equal(result.data.length, 1);
});

test('campaign delete route dispatches to deleteCampaign', async () => {
  let deletedId;
  let status;
  const result = await handlePlatformMarketingRoute({
    pathname: '/api/platform/marketing/campaigns/camp-99',
    method: 'DELETE',
    session: { role: 'platform_admin', sub: 'admin-1' },
    res: {},
    marketingService: {},
    campaignService: {
      async deleteCampaign(id) {
        deletedId = id;
        return { id, deleted: true };
      },
    },
    sendJson(_res, code, body) {
      status = code;
      return body;
    },
  });
  assert.equal(status, 200);
  assert.equal(deletedId, 'camp-99');
  assert.equal(result.data.deleted, true);
});
