import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAreaNormalizedKey } from '../modules/platform/areas.service.js';
import {
  evaluateCancellationAlert,
  evaluateOutboxBacklogAlert,
  evaluateWorkerDownAlert,
  getPlatformAlerts,
} from '../modules/platform/alerts.service.js';

test('buildAreaNormalizedKey normalizes city and area names to prevent duplicates', () => {
  assert.equal(
    buildAreaNormalizedKey('  كفر   الشيخ ', ' وسط  البلد '),
    'كفر الشيخ:وسط البلد'
  );
  assert.equal(
    buildAreaNormalizedKey('Tanta', 'El-Stad'),
    'tanta:el-stad'
  );
});

test('evaluateCancellationAlert flags cafes with >=20% cancellation rate and >=3 orders', () => {
  assert.equal(
    evaluateCancellationAlert({ cafeId: 'c1', cafeName: 'كافيه', totalOrders: 2, cancelledOrders: 2 }),
    null
  );
  assert.equal(
    evaluateCancellationAlert({ cafeId: 'c1', cafeName: 'كافيه', totalOrders: 10, cancelledOrders: 1 }),
    null
  );

  const warn = evaluateCancellationAlert({ cafeId: 'c1', cafeName: 'كافيه', totalOrders: 10, cancelledOrders: 2 });
  assert.equal(warn.severity, 'warning');
  assert.equal(warn.alertKey, 'cancel_rate:c1');

  const crit = evaluateCancellationAlert({ cafeId: 'c2', cafeName: 'كافيه 2', totalOrders: 5, cancelledOrders: 2 });
  assert.equal(crit.severity, 'critical');
});

test('evaluateWorkerDownAlert and evaluateOutboxBacklogAlert enforce production thresholds', () => {
  assert.equal(evaluateWorkerDownAlert({ present: true, ageSeconds: 5 }), null);
  assert.equal(evaluateWorkerDownAlert({ present: false, ageSeconds: 60 }), null);
  const down = evaluateWorkerDownAlert({ present: false, ageSeconds: 61 });
  assert.equal(down.alertKey, 'worker:down');
  assert.equal(down.severity, 'critical');

  assert.equal(evaluateOutboxBacklogAlert({ pendingCount: 500, oldestPendingAgeSeconds: 120 }), null);
  const ageBacklog = evaluateOutboxBacklogAlert({ pendingCount: 1, oldestPendingAgeSeconds: 121 });
  assert.equal(ageBacklog.alertKey, 'outbox:backlog');
  const countBacklog = evaluateOutboxBacklogAlert({ pendingCount: 501, oldestPendingAgeSeconds: 10 });
  assert.equal(countBacklog.alertKey, 'outbox:backlog');
});

test('getPlatformAlerts emits worker:down and outbox:backlog independent of attempts', async () => {
  const mockPrisma = {
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM outbox_events')) {
        return [{ failedCount: 0, sampleType: null, pendingCount: 520, oldestPendingAgeSeconds: 130 }];
      }
      return [];
    },
  };
  const result = await getPlatformAlerts({
    prismaClient: mockPrisma,
    readWorkerHeartbeat: async () => ({ present: false, ageSeconds: 70 }),
    uptimeSeconds: 120,
    useCache: false,
  });
  const keys = result.alerts.map((a) => a.alertKey);
  assert.ok(keys.includes('worker:down'));
  assert.ok(keys.includes('outbox:backlog'));
  assert.equal(keys.includes('outbox:failed'), false);
});
