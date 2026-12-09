import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarketingDispatchService } from '../modules/marketing/marketing-dispatch.service.js';

test('marketing dispatcher ignores a recipient that is not queued', async () => {
  const calls = [];
  const prisma = {
    async $transaction(callback) { return callback(this); },
    async $queryRawUnsafe(sql) {
      calls.push(sql);
      return sql.includes('FROM campaign_recipients r JOIN marketing_campaigns')
        ? [{ id: 'recipient-1', status: 'accepted' }]
        : [];
    },
    async $executeRawUnsafe() { throw new Error('must not write a completed recipient'); },
  };
  const service = createMarketingDispatchService({ prisma, firebaseAdmin: null });
  assert.deepEqual(await service.dispatchRecipient('recipient-1'), { skipped: 'recipient_not_queued' });
  assert.equal(calls.length, 1);
});

test('marketing dispatcher dispatches deferred recipients and includes offerId in payload', async () => {
  let sentMessage;
  const prisma = {
    async $transaction(callback) { return callback(this); },
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM campaign_recipients r JOIN marketing_campaigns')) {
        return [{
          id: 'recipient-2',
          customerId: 'cust-1',
          campaignId: 'camp-1',
          status: 'deferred',
          cafeId: 'cafe-1',
          cafeName: 'كافيه النيل',
          offerId: 'offer-99',
          title: 'خصم 20%',
          body: 'اطلب الآن',
          titleEn: '20% Off',
          bodyEn: 'Order now',
          imageUrl: null,
          imageDisplayMode: 'both',
          campaignStatus: 'running',
          windowStart: null,
          expiresAt: null,
          dailyLimit: 4,
          minGapHours: 4,
          cafeCooldownHours: 24,
          enabled: true,
        }];
      }
      if (sql.includes('FROM customer_marketing_preferences')) return [{ '?column?': 1 }];
      if (sql.includes('FROM customer_cafe_marketing_preferences')) return [];
      if (sql.includes('AS sent_today')) return [{ sent_today: 0, reserved_today: 0, last_sent: null, last_planned: null, cafe_sent: null, cafe_planned: null }];
      if (sql.includes('UPDATE campaign_recipients SET status=\'reserved\'')) return [{ id: 'recipient-2' }];
      if (sql.includes('FROM customer_push_devices')) return [{ deviceId: 'dev-1', pushToken: 'token-12345678901234567890' }];
      return [];
    },
    async $executeRawUnsafe() { return 1; },
  };
  const firebaseAdmin = {
    messaging: () => ({
      async sendEachForMulticast(msg) {
        sentMessage = msg;
        return { successCount: 1, failureCount: 0, responses: [{ success: true, messageId: 'msg-1' }] };
      },
    }),
  };
  const service = createMarketingDispatchService({ prisma, firebaseAdmin });
  const res = await service.dispatchRecipient('recipient-2');
  assert.equal(res.status, 'accepted');
  assert.equal(sentMessage.data.offerId, 'offer-99');
  assert.equal(sentMessage.data.screen, 'cafe_offer');
});
