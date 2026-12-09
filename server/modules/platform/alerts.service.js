import { prisma } from '../../storage/runtime-store.js';
import { getCachedPlatformData, invalidatePlatformCache } from '../../storage/platform-cache.js';
import { readWorkerHeartbeat as defaultReadWorkerHeartbeat } from '../../storage/catalog-cache.js';

/**
 * Pure helper to classify cafe cancellation rate alerts.
 */
export function evaluateCancellationAlert({ cafeId, cafeName, totalOrders, cancelledOrders }) {
  const total = Number(totalOrders || 0);
  const cancelled = Number(cancelledOrders || 0);
  if (total < 3 || cancelled <= 0) return null;
  const rate = Math.round((cancelled / total) * 100);
  if (rate < 20) return null;

  return {
    alertKey: `cancel_rate:${cafeId}`,
    type: 'HIGH_CANCELLATION_RATE',
    severity: rate >= 40 ? 'critical' : 'warning',
    title: `ارتفاع نسبة إلغاء الطلبات في "${cafeName}"`,
    message: `تم إلغاء ${cancelled} من أصل ${total} طلب (${rate}%).`,
    cafeId,
    cafeName
  };
}

/**
 * Pure helper to classify worker heartbeat outage alerts (> 60s absence).
 */
export function evaluateWorkerDownAlert({ present, ageSeconds = null, uptimeSeconds = 0 } = {}) {
  if (present) return null;
  const isAbsentOverThreshold = ageSeconds !== null && ageSeconds !== undefined
    ? Number(ageSeconds) > 60
    : Number(uptimeSeconds) > 60;
  if (!isAbsentOverThreshold) return null;

  return {
    alertKey: 'worker:down',
    type: 'WORKER_DOWN',
    severity: 'critical',
    title: 'توقف عامل المعالجة الخلفية (Worker)',
    message: ageSeconds !== null && ageSeconds !== undefined
      ? `نبض الـ Worker متوقف منذ ${Number(ageSeconds)} ثانية.`
      : 'لم يتم رصد نبض للـ Worker في Redis لأكثر من 60 ثانية.',
    cafeId: null,
    cafeName: null,
  };
}

/**
 * Pure helper to classify outbox backlog alerts (oldest pending > 120s or pending > 500).
 */
export function evaluateOutboxBacklogAlert({ pendingCount = 0, oldestPendingAgeSeconds = 0 } = {}) {
  const pending = Number(pendingCount || 0);
  const oldestAge = Number(oldestPendingAgeSeconds || 0);
  if (oldestAge <= 120 && pending <= 500) return null;

  return {
    alertKey: 'outbox:backlog',
    type: 'OUTBOX_BACKLOG',
    severity: oldestAge > 300 || pending > 2000 ? 'critical' : 'warning',
    title: 'تراكم أحداث الـ Outbox بالخلفية',
    message: `يوجد ${pending} حدث معلق في outbox_events (أقدم حدث منذ ${oldestAge} ثانية).`,
    cafeId: null,
    cafeName: null,
    pendingCount: pending,
    oldestPendingAgeSeconds: oldestAge,
  };
}

export async function getPlatformAlerts({
  prismaClient = prisma,
  readWorkerHeartbeat = defaultReadWorkerHeartbeat,
  uptimeSeconds = process.uptime(),
  useCache = prismaClient === prisma,
} = {}) {

  const loadAlerts = async () => {
    const [overdueInvoices, cafeOrderStats, outboxStatsRows, pendingAppsRows, activeAcks, workerHeartbeat] = await Promise.all([
      prismaClient.$queryRawUnsafe(`
        SELECT
          i.id,
          i.invoice_number AS "invoiceNumber",
          i.cafe_id AS "cafeId",
          c.name AS "cafeName",
          TO_CHAR(i.due_date, 'YYYY-MM-DD') AS "dueDate",
          (i.total_due_piasters - i.paid_piasters)::numeric / 100 AS "remaining"
        FROM platform_invoices i
        JOIN cafes c ON c.id = i.cafe_id
        WHERE i.status IN ('ISSUED', 'PARTIALLY_PAID', 'OVERDUE')
          AND i.due_date < CURRENT_DATE
          AND i.total_due_piasters > i.paid_piasters
        ORDER BY i.due_date ASC
        LIMIT 25
      `),

      prismaClient.$queryRawUnsafe(`
        SELECT
          o."cafeId" AS "cafeId",
          COALESCE(c.name, o."cafeId") AS "cafeName",
          COUNT(*)::int AS "totalOrders",
          COUNT(*) FILTER (
            WHERE o.status IN ('cancelled', 'canceled', 'rejected', 'CANCELLED', 'CANCELED', 'REJECTED')
          )::int AS "cancelledOrders"
        FROM orders o
        LEFT JOIN cafes c ON c.id = o."cafeId"
        WHERE o."updatedAt" >= NOW() - INTERVAL '7 days'
        GROUP BY o."cafeId", c.name
        HAVING COUNT(*) >= 3
           AND COUNT(*) FILTER (WHERE o.status IN ('cancelled', 'canceled', 'rejected', 'CANCELLED', 'CANCELED', 'REJECTED')) > 0
           AND ROUND(
             (COUNT(*) FILTER (WHERE o.status IN ('cancelled', 'canceled', 'rejected', 'CANCELLED', 'CANCELED', 'REJECTED'))::numeric / COUNT(*)) * 100
           ) >= 20
      `),

      prismaClient.$queryRawUnsafe(`
        SELECT
          COUNT(*) FILTER (WHERE attempts >= 3)::int AS "failedCount",
          MAX(event_type) FILTER (WHERE attempts >= 3) AS "sampleType",
          COUNT(*)::int AS "pendingCount",
          COALESCE(FLOOR(EXTRACT(EPOCH FROM (NOW() - MIN(created_at))))::int, 0) AS "oldestPendingAgeSeconds"
        FROM outbox_events
        WHERE published_at IS NULL
      `).catch(() => [{ failedCount: 0, pendingCount: 0, oldestPendingAgeSeconds: 0 }]),

      prismaClient.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS "pendingCount"
        FROM cafe_onboarding_applications
        WHERE status = 'pending'
      `),

      prismaClient.$queryRawUnsafe(`
        SELECT alert_key AS "alertKey"
        FROM platform_alert_acks
        WHERE expires_at > NOW()
      `),

      Promise.resolve().then(() => readWorkerHeartbeat()).catch(() => ({ present: false, ageSeconds: null })),
    ]);

    const ackedSet = new Set(activeAcks.map((a) => a.alertKey));
    const alerts = [];

    // 1. Overdue Invoices
    for (const inv of overdueInvoices) {
      const alertKey = `overdue_inv:${inv.id}`;
      if (ackedSet.has(alertKey)) continue;
      alerts.push({
        alertKey,
        type: 'OVERDUE_INVOICE',
        severity: 'critical',
        title: `فاتورة متأخرة على "${inv.cafeName}"`,
        message: `الفاتورة ${inv.invoiceNumber} متأخرة منذ ${inv.dueDate} بمبلغ متبقي ${Number(inv.remaining || 0).toLocaleString('en-US')} ج.م.`,
        cafeId: inv.cafeId,
        cafeName: inv.cafeName
      });
    }

    // 2. High Cancellation Rates
    for (const stat of cafeOrderStats) {
      const alert = evaluateCancellationAlert(stat);
      if (alert && !ackedSet.has(alert.alertKey)) {
        alerts.push(alert);
      }
    }

    // 3. Failed Outbox / Notification Dispatches & Outbox Backlog
    const outboxStats = outboxStatsRows[0] || {};
    const failedCount = Number(outboxStats.failedCount || 0);
    if (failedCount > 0 && !ackedSet.has('outbox:failed')) {
      alerts.push({
        alertKey: 'outbox:failed',
        type: 'NOTIFICATION_FAILURE',
        severity: 'warning',
        title: 'تعثر إرسال إشعارات أو أحداث بالخلفية',
        message: `يوجد ${failedCount} حدث/إشعار فشل إرساله بعد 3 محاولات (${outboxStats.sampleType || 'outbox'}).`,
        cafeId: null,
        cafeName: null
      });
    }

    const backlogAlert = evaluateOutboxBacklogAlert({
      pendingCount: outboxStats.pendingCount,
      oldestPendingAgeSeconds: outboxStats.oldestPendingAgeSeconds,
    });
    if (backlogAlert && !ackedSet.has(backlogAlert.alertKey)) {
      alerts.push(backlogAlert);
    }

    const workerAlert = evaluateWorkerDownAlert({
      present: workerHeartbeat?.present,
      ageSeconds: workerHeartbeat?.ageSeconds,
      uptimeSeconds,
    });
    if (workerAlert && !ackedSet.has(workerAlert.alertKey)) {
      alerts.push(workerAlert);
    }

    // 4. Pending Onboarding Applications
    const pendingApps = Number(pendingAppsRows[0]?.pendingCount || 0);
    if (pendingApps > 0 && !ackedSet.has('onboarding:pending')) {
      alerts.push({
        alertKey: 'onboarding:pending',
        type: 'NEW_CAFE_APPLICATION',
        severity: 'info',
        title: 'طلبات انضمام كافيهات جديدة',
        message: `يوجد ${pendingApps} طلب انضمام جديد بانتظار المراجعة وتفعيل العقد.`,
        cafeId: null,
        cafeName: null
      });
    }

    // 5. Server Memory Pressure Check
    const mem = process.memoryUsage();
    const heapMb = Math.round(mem.heapUsed / (1024 * 1024));
    if (heapMb > 450 && !ackedSet.has('system:memory')) {
      alerts.push({
        alertKey: 'system:memory',
        type: 'SERVER_PRESSURE',
        severity: 'critical',
        title: 'ارتفاع استهلاك ذاكرة السيرفر',
        message: `استهلاك الـ Heap الحالي ${heapMb} MB. يرجى مراجعة أداء السيرفر.`,
        cafeId: null,
        cafeName: null
      });
    }

    return {
      count: alerts.length,
      criticalCount: alerts.filter((a) => a.severity === 'critical').length,
      alerts
    };
  };

  return useCache ? getCachedPlatformData('alerts:v1', 30, loadAlerts) : loadAlerts();
}

export async function acknowledgeAlert(alertKey, alertType = 'GENERAL', adminId = null) {
  const cleanKey = String(alertKey || '').trim().slice(0, 160);
  if (!cleanKey) throw new Error('معرف التنبيه مطلوب.');

  await prisma.$executeRawUnsafe(`
    INSERT INTO platform_alert_acks (alert_key, alert_type, acknowledged_by_id, acknowledged_at, expires_at)
    VALUES ($1, $2, $3, NOW(), NOW() + INTERVAL '24 hours')
    ON CONFLICT (alert_key) DO UPDATE
      SET acknowledged_by_id = EXCLUDED.acknowledged_by_id,
          acknowledged_at = NOW(),
          expires_at = NOW() + INTERVAL '24 hours'
  `, cleanKey, String(alertType || 'GENERAL').slice(0, 50), adminId);

  await invalidatePlatformCache('alerts:v1');
  return { success: true, alertKey: cleanKey };
}
