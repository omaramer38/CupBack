import test from 'node:test';
import assert from 'node:assert/strict';
import { createCustomerMarketingService } from '../services/customer-marketing.service.js';

function createPrismaHarness() {
  const calls = [];
  const tx = {
    async $queryRawUnsafe(sql, ...params) {
      calls.push({ sql, params });
      if (sql.includes('RETURNING marketing_consent')) {
        return [{ marketingConsent: params[1], consentedAt: params[1] ? new Date('2026-11-22T10:00:00Z') : null }];
      }
      return [];
    },
    async $executeRawUnsafe(sql, ...params) {
      calls.push({ sql, params });
      return 1;
    },
  };
  return {
    calls,
    prisma: {
      async $transaction(callback) { return callback(tx); },
      async $queryRawUnsafe(sql, ...params) { calls.push({ sql, params }); return []; },
    },
  };
}

test('consent updates lock the marketing state row and never lock the customer parent row', async () => {
  const { prisma, calls } = createPrismaHarness();
  const service = createCustomerMarketingService({ prisma, now: () => new Date('2026-11-22T10:00:00Z') });

  await service.updateConsent('customer-123', {
    enabled: true,
    disclosureVersion: 'marketing-v1',
    source: 'in_app_settings',
  });

  assert.ok(calls.some(({ sql }) => /FROM customer_marketing_state[\s\S]*FOR UPDATE/.test(sql)));
  assert.ok(calls.some(({ sql }) => /INSERT INTO customer_marketing_preference_history/.test(sql)));
  assert.ok(calls.every(({ sql }) => !/customer_accounts[\s\S]*FOR UPDATE/i.test(sql)));
});

test('invalid consent values are rejected before opening a transaction', async () => {
  const { prisma } = createPrismaHarness();
  let transactionCount = 0;
  prisma.$transaction = async (callback) => { transactionCount += 1; return callback({}); };
  const service = createCustomerMarketingService({ prisma });

  await assert.rejects(service.updateConsent('customer-123', { enabled: 'yes' }), /enabled.*boolean/i);
  assert.equal(transactionCount, 0);
});

test('cafe mute changes are scoped to the authenticated customer and cafe pair', async () => {
  const { prisma, calls } = createPrismaHarness();
  const service = createCustomerMarketingService({ prisma });

  await service.setCafeMute('customer-123', 'cafe-456', true);

  const write = calls.find(({ sql }) => /INSERT INTO customer_cafe_marketing_preferences/.test(sql));
  assert.deepEqual(write.params.slice(0, 3), ['customer-123', 'cafe-456', true]);
});
