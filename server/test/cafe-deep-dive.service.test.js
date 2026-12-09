import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCommissionPercent,
  normalizeDateRange,
  buildOrderDerivedInsights,
  computeProductPricing
} from '../modules/platform/cafe-deep-dive.service.js';
import { calculateCollectionRate } from '../modules/platform/finance.service.js';

test('formatCommissionPercent formats basis points cleanly without trailing zeros', () => {
  assert.equal(formatCommissionPercent(0), '0%');
  assert.equal(formatCommissionPercent(300), '3%');
  assert.equal(formatCommissionPercent(250), '2.5%');
  assert.equal(formatCommissionPercent(125), '1.25%');
});

test('normalizeDateRange validates ISO dates and swaps inverted ranges', () => {
  assert.deepEqual(normalizeDateRange('2026-11-01', '2026-11-26'), {
    from: '2026-11-01',
    to: '2026-11-26'
  });
  assert.deepEqual(normalizeDateRange('2026-11-26', '2026-11-01'), {
    from: '2026-11-01',
    to: '2026-11-26'
  });
  assert.deepEqual(normalizeDateRange('invalid', '2026-11-26; DROP TABLE cafes;'), {
    from: null,
    to: null
  });
});

test('buildOrderDerivedInsights derives real offer stats, customer favorites, discounts, and platform fees', () => {
  const orderRecords = [
    {
      recordId: 'cafe_1:ord_1',
      payload: {
        value: {
          id: 'ord_1',
          customerName: 'أحمد',
          customerPhone: '01012345678',
          state: 'completed',
          status: 'مكتمل',
          paymentMethod: 'cash',
          subtotal: 100,
          discount: 20,
          total: 80,
          offerCode: 'COLD20',
          createdAt: '2026-11-20T10:00:00Z',
          itemsDetails: [
            {
              productId: 'p1',
              name: 'كولد برو',
              quantity: 2,
              listUnitPrice: 50,
              unitPrice: 40,
              productDiscount: 10
            }
          ]
        }
      }
    },
    {
      recordId: 'cafe_1:ord_2',
      payload: {
        value: {
          id: 'ord_2',
          customerName: 'أحمد',
          customerPhone: '01012345678',
          state: 'cancelled',
          status: 'ملغي',
          paymentMethod: 'online',
          subtotal: 60,
          discount: 10,
          total: 50,
          offerCode: 'COLD20',
          createdAt: '2026-11-21T10:00:00Z',
          itemsDetails: []
        }
      }
    }
  ];

  const insights = buildOrderDerivedInsights(orderRecords, {
    commissionBps: 500, // 5%
    fixedFeePerOrder: 2
  });

  assert.equal(insights.recentOrders.length, 2);
  // Completed order: 80 * 5% + 2 = 6
  assert.equal(insights.recentOrders[0].platformFee, 6);
  // Cancelled order: 0 platform fee
  assert.equal(insights.recentOrders[1].platformFee, 0);

  // Only completed order counts toward offer redemptions
  assert.deepEqual(insights.offerStatsMap.get('COLD20'), {
    redemptionsCount: 1,
    totalSavings: 20
  });

  assert.equal(insights.customerFavMap.get('01012345678'), 'كولد برو');
  assert.equal(insights.productDiscounts.totals.discountAmount, 20);
  assert.equal(insights.productDiscounts.totals.discountedUnits, 2);
});

test('computeProductPricing resolves product-level and category-offer discounts accurately', () => {
  const directDiscount = computeProductPricing(
    {
      id: 'p1',
      category: 'قهوة مختصة',
      price: 100,
      metadata: {
        productDiscountActive: true,
        productDiscountType: 'percentage',
        productDiscountValue: 20
      }
    },
    []
  );
  assert.deepEqual(directDiscount, {
    originalPrice: 100,
    currentPrice: 80,
    hasDiscount: true,
    discountBadge: '-20%',
    discountSource: 'خصم مباشر على الصنف'
  });

  const offerDiscount = computeProductPricing(
    {
      id: 'p2',
      category: 'مشروبات باردة',
      price: 88,
      metadata: {}
    },
    [
      {
        code: 'COLD15',
        isActive: true,
        discountType: 'fixed',
        discountValue: 15,
        scope: 'specificCategory',
        targetCategory: 'مشروبات باردة'
      }
    ]
  );
  assert.deepEqual(offerDiscount, {
    originalPrice: 88,
    currentPrice: 73,
    hasDiscount: true,
    discountBadge: '-15 ج.م',
    discountSource: 'عرض COLD15'
  });
});

test('calculateCollectionRate measures invoice paid ratio rather than total treasury cash', () => {
  assert.equal(calculateCollectionRate(10361.5, 20723.05), 50);
  assert.equal(calculateCollectionRate(20723.05, 20723.05), 100);
  assert.equal(calculateCollectionRate(0, 0), 100);
});


test('cafe deep dive uses Redis cache, LATERAL aggregations, prefix order lookup, and bounded 10-customer pagination', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../modules/platform/cafe-deep-dive.service.js', import.meta.url), 'utf8');
  assert.match(src, /getCachedPlatformData/);
  assert.match(src, /LEFT JOIN LATERAL[\s\S]*cafe_daily_stats/);
  assert.match(src, /record_id LIKE \$1 ESCAPE/);
  assert.doesNotMatch(src, /split_part\(record_id/);
  assert.doesNotMatch(src, /ensureCafeReviewsSchema/);
  assert.match(src, /recent_3h[\s\S]*INTERVAL '3 hours'/);
  assert.match(src, /cafe_customer_counters/);
  assert.match(src, /customers: \[\]/);
});
