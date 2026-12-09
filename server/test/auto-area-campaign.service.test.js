import test from 'node:test';
import assert from 'node:assert/strict';
import { selectFairAreaOffers, createAreaCampaignService } from '../modules/marketing/area-campaign.service.js';
import { createCustomerMarketingService } from '../services/customer-marketing.service.js';
import { createMarketingDispatchService } from '../modules/marketing/marketing-dispatch.service.js';

test('selectFairAreaOffers distributes offers fairly via round-robin across cafes per area', () => {
  const rows = [
    { areaId: 'area-1', cafeId: 'cafe-a', offerId: 'o1', createdAt: '2026-11-27T10:00:00Z' },
    { areaId: 'area-1', cafeId: 'cafe-a', offerId: 'o2', createdAt: '2026-11-27T09:00:00Z' },
    { areaId: 'area-1', cafeId: 'cafe-a', offerId: 'o3', createdAt: '2026-11-27T08:00:00Z' },
    { areaId: 'area-1', cafeId: 'cafe-a', offerId: 'o4', createdAt: '2026-11-27T07:00:00Z' },
    { areaId: 'area-1', cafeId: 'cafe-b', offerId: 'o5', createdAt: '2026-11-27T11:00:00Z' },
    { areaId: 'area-1', cafeId: 'cafe-b', offerId: 'o6', createdAt: '2026-11-27T06:00:00Z' },
    { areaId: 'area-1', cafeId: 'cafe-c', offerId: 'o7', createdAt: '2026-11-27T12:00:00Z' },
  ];

  const selected = selectFairAreaOffers(rows, { maxOffersPerArea: 5, maxOffersPerCafePerArea: 2 });
  assert.equal(selected.length, 5);
  assert.deepEqual(selected.map((s) => s.offerId), ['o1', 'o5', 'o7', 'o2', 'o6']);
  assert.deepEqual(selected.map((s) => s.selectionRank), [1, 2, 3, 4, 5]);
});

test('selectFairAreaOffers respects maxOffersPerCafePerArea even if total < maxOffersPerArea', () => {
  const rows = [
    { areaId: 'area-1', cafeId: 'cafe-a', offerId: 'o1', createdAt: '2026-11-27T10:00:00Z' },
    { areaId: 'area-1', cafeId: 'cafe-a', offerId: 'o2', createdAt: '2026-11-27T09:00:00Z' },
    { areaId: 'area-1', cafeId: 'cafe-a', offerId: 'o3', createdAt: '2026-11-27T08:00:00Z' },
  ];
  const selected = selectFairAreaOffers(rows, { maxOffersPerArea: 5, maxOffersPerCafePerArea: 2 });
  assert.equal(selected.length, 2);
  assert.deepEqual(selected.map((s) => s.offerId), ['o1', 'o2']);
});

test('customer updatePreferredAreas rejects inactive or unknown areas and deduplicates active areas', async () => {
  const executed = [];
  const prisma = {
    async $transaction(cb) { return cb(this); },
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM platform_areas') && sql.includes('id = ANY($1::text[])')) {
        return [{ id: 'area-1' }];
      }
      if (sql.includes('FROM platform_areas') && sql.includes('WHERE is_active = TRUE')) {
        return [{ id: 'area-1', nameAr: 'المعادي', nameEn: 'Maadi', cityNameAr: 'القاهرة', cityNameEn: 'Cairo', displayOrder: 1 }];
      }
      if (sql.includes('FROM customer_preferred_areas cpa')) {
        return [{ areaId: 'area-1' }];
      }
      if (sql.includes('FROM customer_marketing_preferences')) {
        return [{ marketingConsent: true }];
      }
      return [];
    },
    async $executeRawUnsafe(sql, ...params) {
      executed.push({ sql, params });
    },
  };

  const service = createCustomerMarketingService({ prisma });

  await assert.rejects(
    () => service.updatePreferredAreas('cust-1', ['area-1', 'inactive-area']),
    (err) => err.statusCode === 400,
  );

  const saved = await service.updatePreferredAreas('cust-1', ['area-1', 'area-1']);
  assert.deepEqual(saved.selectedAreaIds, ['area-1']);
  assert.equal(saved.marketingConsent, true);
  assert.ok(executed.some((e) => e.sql.includes('DELETE FROM customer_preferred_areas')));
  assert.ok(executed.some((e) => e.sql.includes('INSERT INTO customer_preferred_areas')));
});

test('previewAutoAreaCampaign enforces consent, deduplicates multi-area customers, and respects daily limit', async () => {
  const prisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM platform_areas pa') && sql.includes('JOIN cafe_offers o')) {
        return [
          { areaId: 'area-1', areaNameAr: 'المعادي', areaNameEn: 'Maadi', cityNameAr: 'القاهرة', cafeId: 'c1', cafeName: 'كافيه 1', offerId: 'o1', title: 'Offer 1', createdAt: '2026-11-27T10:00:00Z' },
          { areaId: 'area-2', areaNameAr: 'مدينة نصر', areaNameEn: 'Nasr City', cityNameAr: 'القاهرة', cafeId: 'c2', cafeName: 'كافيه 2', offerId: 'o2', title: 'Offer 2', createdAt: '2026-11-27T10:00:00Z' },
        ];
      }
      if (sql.includes("FROM marketing_policy WHERE id='global'")) {
        return [{ push_daily_limit: 1, min_gap_hours: 4, enabled: true }];
      }
      if (sql.includes('WITH area_customers AS')) {
        return [
          { customerId: 'cust-1', matchedAreaIds: ['area-1', 'area-2'], reason: 'ELIGIBLE' },
          { customerId: 'cust-2', matchedAreaIds: ['area-1'], reason: 'EXCLUDED_NO_MARKETING_CONSENT' },
          { customerId: 'cust-3', matchedAreaIds: ['area-2'], reason: 'EXCLUDED_DAILY_LIMIT' },
        ];
      }
      return [];
    },
  };

  const svc = createAreaCampaignService({ prisma, now: () => new Date('2026-11-27T14:00:00Z') });
  const preview = await svc.previewAutoAreaCampaign({ maxOffersPerArea: 5, maxOffersPerCafePerArea: 2 });
  assert.equal(preview.summary.targetedAreasCount, 2);
  assert.equal(preview.summary.selectedOffersCount, 2);
  assert.equal(preview.summary.eligibleCustomersCount, 1);
  assert.equal(preview.summary.excludedCustomersCount, 2);
  assert.equal(preview.summary.skippedReasons.EXCLUDED_NO_MARKETING_CONSENT, 1);
  assert.equal(preview.summary.skippedReasons.EXCLUDED_DAILY_LIMIT, 1);
});

test('createAndLaunchAutoAreaCampaign enforces idempotencyKey and returns existing campaign', async () => {
  const prisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes("audience->>'idempotencyKey' = $1")) {
        return [{ id: 'camp-existing', status: 'scheduled', title: 'Existing' }];
      }
      return [];
    },
  };
  const svc = createAreaCampaignService({ prisma });
  const res = await svc.createAndLaunchAutoAreaCampaign({
    title: 'Test',
    body: 'Body',
    idempotencyKey: 'idem-123',
  });
  assert.equal(res.id, 'camp-existing');
  assert.equal(res.idempotentReuse, true);
});

test('marketing dispatcher revalidates auto-area offers before send and skips with OFFER_NO_LONGER_ELIGIBLE if expired', async () => {
  const executed = [];
  const prisma = {
    async $transaction(cb) { return cb(this); },
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM campaign_recipients r JOIN marketing_campaigns')) {
        return [{
          id: 'rec-auto-1',
          customerId: 'cust-1',
          campaignId: 'camp-auto-1',
          status: 'queued',
          cafeId: null,
          kind: 'auto_preferred_area',
          cafeName: null,
          offerId: null,
          title: 'عروض منطقتك',
          body: 'اكتشف العروض',
          titleEn: 'Area Offers',
          bodyEn: 'Check offers',
          imageUrl: null,
          imageDisplayMode: 'both',
          campaignStatus: 'scheduled',
          scheduledAt: null,
          expiresAt: null,
          dailyLimit: 3,
          minGapHours: 4,
          cafeCooldownHours: 24,
          enabled: true,
        }];
      }
      if (sql.includes('FROM customer_marketing_preferences mp')) {
        return [{ ok: 1 }];
      }
      if (sql.includes('FROM campaign_recipient_offers cro')) {
        return [];
      }
      return [];
    },
    async $executeRawUnsafe(sql, ...params) {
      executed.push({ sql, params });
    },
  };

  const dispatcher = createMarketingDispatchService({ prisma, firebaseAdmin: null });
  const result = await dispatcher.dispatchRecipient('rec-auto-1');
  assert.equal(result.skipped, 'offer_no_longer_eligible');
  assert.ok(executed.some((e) => e.sql.includes("status='skipped'") && e.sql.includes('OFFER_NO_LONGER_ELIGIBLE')));
});

test('getCampaignDetailedAnalytics distinguishes FCM accepted vs confirmed delivered and aggregates area/cafe/offer', async () => {
  const prisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM marketing_campaigns WHERE id = $1')) {
        return [{
          id: 'camp-1',
          kind: 'auto_preferred_area',
          status: 'completed',
          title: 'حملة المناطق',
          body: 'عروض',
          scheduledAt: '2026-11-27T10:05:00Z',
          approvedAt: '2026-11-27T10:05:00Z',
          createdAt: '2026-11-27T10:00:00Z',
          updatedAt: '2026-11-27T10:06:00Z',
        }];
      }
      if (sql.includes('AS "uniqueCustomers"')) {
        return [{
          uniqueCustomers: 4,
          queuedCount: 0,
          pendingCount: 1,
          fcmAcceptedCount: 2,
          confirmedDeliveredCount: 1,
          openedCount: 1,
          failedOrNotDeliveredCount: 1,
          skippedCount: 0,
          failedAttemptsCount: 1,
        }];
      }
      if (sql.includes('GROUP BY reason_code')) {
        return [];
      }
      if (sql.includes('AS "cafesCount"')) {
        return [{
          areaId: 'area-1',
          areaName: 'المعادي',
          cityName: 'القاهرة',
          cafesCount: 1,
          offersCount: 1,
          targetedCustomers: 3,
          fcmAccepted: 2,
          confirmedDelivered: 1,
          opened: 1,
          failed: 1,
          pending: 0,
        }];
      }
      if (sql.includes('AS "selectedOffers"')) {
        return [{
          areaId: 'area-1',
          areaName: 'المعادي',
          cafeId: 'cafe-1',
          cafeName: 'كافيه المعادي',
          selectedOffers: 1,
          targetedCustomers: 3,
          fcmAccepted: 2,
          confirmedDelivered: 1,
          opened: 1,
          failed: 1,
        }];
      }
      if (sql.includes('AS "exposedCustomers"')) {
        return [{
          offerId: 'offer-1',
          offerTitle: 'خصم 20%',
          offerCode: 'MAADI20',
          cafeId: 'cafe-1',
          cafeName: 'كافيه المعادي',
          areaId: 'area-1',
          areaName: 'المعادي',
          exposedCustomers: 3,
          notificationsCount: 3,
          openedCount: 1,
          offerDetailViews: 1,
          attributedOrdersCount: 1,
          attributedRevenueEgp: 120,
        }];
      }
      if (sql.includes('FROM campaign_state_history')) {
        return [{ id: 'ev-1', action: 'approved_and_scheduled', createdAt: '2026-11-27T10:05:00Z' }];
      }
      if (sql.includes('AS "matchedItems"')) {
        return [{
          id: 'rec-1',
          customerId: 'cust-1',
          customerPhone: '0100***123',
          status: 'accepted',
          reasonCode: null,
          attemptCount: 1,
          lastAttemptAt: '2026-11-27T10:05:02Z',
          lastErrorCode: null,
          deliveredAt: '2026-11-27T10:05:04Z',
          openedAt: '2026-11-27T10:06:00Z',
          matchedItems: [{ areaName: 'المعادي', cafeName: 'كافيه المعادي', offerTitle: 'خصم 20%' }],
        }];
      }
      if (sql.includes('SELECT COUNT(*)::int AS total')) {
        return [{ total: 1 }];
      }
      return [];
    },
  };

  const svc = createAreaCampaignService({ prisma });
  const analytics = await svc.getCampaignDetailedAnalytics('camp-1', { page: 1, pageSize: 20 });

  assert.equal(analytics.overview.fcmAcceptedCount, 2);
  assert.equal(analytics.overview.confirmedDeliveredCount, 1);
  assert.equal(analytics.overview.failedAttemptsCount, 1);
  assert.equal(analytics.overview.pendingCount, 1);
  assert.equal(analytics.overview.openedCount, 1);
  assert.ok(analytics.attributionModel.cafeAttribution.includes('multi_offer_attribution'));
  assert.equal(analytics.areas.length, 1);
  assert.equal(analytics.cafes.length, 1);
  assert.equal(analytics.offers.length, 1);
  assert.equal(analytics.recipients.items.length, 1);
  assert.equal(analytics.timeline.length, 1);
});
