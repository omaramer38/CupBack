import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyIncomingOrderCount,
  applyOrderStateTransitionCount,
  countNewOrders,
  formatOrderDisplayTime,
  formatOrdersBadge,
  formatShortOrderId,
  getOrderAmount,
  getOrderIsoDate,
  money,
} from '../src/utils/orderFormatters.js';
import {
  ROLE_PRESETS,
  STAFF_PERMISSIONS,
  dict,
  getSections,
  orderStatusMap,
} from '../src/data/ownerDashboardData.js';

test('orderFormatters parse amounts, ISO dates, short IDs, and currency cleanly', () => {
  assert.equal(getOrderAmount({ total: 145.5 }), 145.5);
  assert.equal(getOrderAmount({ amount: 90 }), 90);
  assert.equal(getOrderAmount({ total: '120 ج.م' }), 120);
  assert.equal(getOrderAmount({}), 0);

  assert.equal(getOrderIsoDate({ createdAt: '2026-12-06T12:00:00Z' }), '2026-12-06');
  assert.equal(getOrderIsoDate({ date: '2026-12-05' }), '2026-12-05');
  assert.equal(getOrderIsoDate({}), '');

  assert.equal(formatShortOrderId('#1042'), '#1042');
  assert.equal(formatShortOrderId('a1b2c3d4e5f67890'), '#F67890');
  assert.match(money(75), /[75\u0665\u0667].*ج\.م/);
  assert.equal(formatOrderDisplayTime({ time: 'الآن' }, 'ar', '2026-12-06'), 'الآن');
});

test('ownerDashboardData exports bilingual sections without hardcoded badge, RBAC presets, and order statuses', () => {
  assert.ok(dict.ar && dict.en);
  const arSections = getSections('ar');
  const enSections = getSections('en');
  assert.equal(arSections.length, enSections.length);
  const arOrdersSection = arSections.find((s) => s.id === 'orders');
  assert.ok(arOrdersSection);
  assert.equal(arOrdersSection.badge, undefined);
  assert.ok(STAFF_PERMISSIONS.length >= 6);
  assert.ok(Array.isArray(ROLE_PRESETS.barista.perms));
  assert.equal(orderStatusMap.en.done, 'Completed');
});

test('real-time order badge helpers track incoming orders, state transitions, deduplication, and 99+ cap', () => {
  const sampleRows = [
    { id: '#ord-1', state: 'new' },
    { id: 'ord-2', state: 'preparing' },
    { id: 'ord-3', state: 'new' },
  ];
  assert.equal(countNewOrders(sampleRows), 2);
  assert.equal(formatOrdersBadge(0), '');
  assert.equal(formatOrdersBadge(3), '3');
  assert.equal(formatOrdersBadge(125), '99+');

  // Avoids double counting duplicate SSE delivery for an order already in rows
  assert.equal(
    applyIncomingOrderCount(2, { prevRows: sampleRows, incomingOrder: { id: 'ord-1', state: 'new' } }),
    2,
  );
  // Increments cleanly for genuinely new unseen incoming order
  assert.equal(
    applyIncomingOrderCount(2, { prevRows: sampleRows, incomingOrder: { id: 'ord-4', state: 'new' } }),
    3,
  );
  // Decrements when leaving 'new', stays same on preparing -> ready
  assert.equal(
    applyOrderStateTransitionCount(3, { prevRows: sampleRows, orderId: 'ord-1', nextState: 'preparing' }),
    2,
  );
  assert.equal(
    applyOrderStateTransitionCount(2, { prevRows: sampleRows, orderId: 'ord-2', nextState: 'ready' }),
    2,
  );
  // Cross-page fallback via previousState when order isn't in current loaded slice
  assert.equal(
    applyOrderStateTransitionCount(5, { prevRows: sampleRows, orderId: 'ord-999', previousState: 'new', nextState: 'rejected' }),
    4,
  );
});
