import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { Worker } from 'bullmq';
import { prisma, closeRuntimeStore } from '../storage/runtime-store.js';
import { getRedisConnection, getEventsQueue, getMarketingQueue, getCustomerProfileQueue } from './queue.js';
import { validateEnvironment } from '../config/environment.js';
import {
  createShutdownCoordinator,
  initializeWorkerDependencies,
  registerProcessCrashHandlers,
  withTimeout,
} from '../services/lifecycle.service.js';
import {
  sendOrderPushNotifications,
  shouldSendOrderStatusNotification,
} from '../services/push-notification.service.js';
import { createRealtimeEventForRedis } from './realtime-event.js';
import { createMarketingDispatchService } from '../modules/marketing/marketing-dispatch.service.js';
import { createAreaCampaignService } from '../modules/marketing/area-campaign.service.js';
import { getFirebaseAdmin } from '../services/push-notification.service.js';
import { invalidateCafeReportsCache } from '../storage/reports-cache.js';
import {
  consumeSlidingWindowDeviceBudget,
  WORKER_HEARTBEAT_KEY,
  WORKER_HEARTBEAT_TTL_SECONDS,
  WORKER_LAST_SEEN_KEY,
} from '../storage/catalog-cache.js';
import { marketingBatchJobId } from './marketing-job-id.js';
import { calculateMarketingPacing } from './marketing-pacing.js';
import { deleteUnusedBrandingMedia, deleteUnusedMarketingMedia } from '../services/image-upload.service.js';
import { propagateCustomerNameToCafeRecords } from './customer-profile-name.js';
import { OUTBOX_RETENTION_INTERVAL_MS, prunePublishedOutboxEvents } from './outbox-retention.js';
import { installConsoleLogRedaction } from '../services/log-sanitizer.service.js';

installConsoleLogRedaction(console);
registerProcessCrashHandlers({ processName: 'cupback-worker' });

validateEnvironment(process.env, {
  requireSmsProvider: false,
  requireAuthSecrets: false,
  requireAllowedOrigins: false,
  requirePaymentGateway: false,
});
const DEPENDENCY_STARTUP_TIMEOUT_MS = 10_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;
const WORKER_ID = randomUUID();
const WORKER_STARTED_AT = new Date().toISOString();
let connection;
let eventsQueue;
let marketingQueue;
let customerProfileQueue;
let worker;
let marketingWorker;
let customerProfileWorker;
let heartbeatInterval;
let statsInterval;
let retentionInterval;
let stopping = false;
let retentionInFlight = false;
let outboxFailureCount = 0;
let outboxIdleDelayMs = 10_000;
let processedSinceLastLog = 0;
let loop = Promise.resolve();
let marketingLoop = Promise.resolve();
let retentionLoop = Promise.resolve();

async function writeWorkerHeartbeat() {
  if (!connection || connection.status === 'end') return;
  const nowIso = new Date().toISOString();
  const payload = JSON.stringify({
    workerId: WORKER_ID,
    pid: process.pid,
    startedAt: WORKER_STARTED_AT,
    updatedAt: nowIso,
  });
  await connection.set(WORKER_HEARTBEAT_KEY, payload, 'EX', WORKER_HEARTBEAT_TTL_SECONDS);
  await connection.set(WORKER_LAST_SEEN_KEY, nowIso, 'EX', 604_800);
}

async function logOutboxStats() {
  const processedLastMinute = processedSinceLastLog;
  processedSinceLastLog = 0;
  const rows = await prisma.$queryRawUnsafe(`
    SELECT
      COUNT(*)::int AS "pendingCount",
      COALESCE(FLOOR(EXTRACT(EPOCH FROM (NOW() - MIN(created_at))))::int, 0) AS "oldestAgeSeconds"
    FROM outbox_events
    WHERE published_at IS NULL
  `);
  const pendingCount = Number(rows[0]?.pendingCount || 0);
  const oldestAgeSeconds = Number(rows[0]?.oldestAgeSeconds || 0);
  console.log(JSON.stringify({
    event: 'worker.outbox.stats',
    timestamp: new Date().toISOString(),
    workerId: WORKER_ID,
    pid: process.pid,
    pendingCount,
    oldestAgeSeconds,
    processedLastMinute,
  }));
}

async function dispatchOutbox() {
  while (!stopping) {
    let events = [];
    try {
      // Claim a batch in one atomic statement. This avoids holding an
      // interactive transaction open while issuing one update per event.
      events = await prisma.$queryRawUnsafe(`
        WITH picked AS (
          SELECT id
          FROM outbox_events
          WHERE published_at IS NULL
            AND available_at<=NOW()
            AND (locked_at IS NULL OR locked_at<NOW()-INTERVAL '2 minutes')
          ORDER BY priority ASC,created_at ASC
          LIMIT 50
          FOR UPDATE SKIP LOCKED
        )
        UPDATE outbox_events AS event
        SET locked_at=NOW(), attempts=event.attempts+1
        FROM picked
        WHERE event.id=picked.id
        RETURNING event.id,event.seq::text AS seq,event.created_at,event.event_type,event.aggregate_id,event.priority,event.payload
      `);
      outboxFailureCount = 0;
      // P7 Cost Optimization: back off up to 5 minutes when idle so Aurora Serverless can auto-pause
      outboxIdleDelayMs = events.length ? 10_000 : Math.min(300_000, Math.max(10_000, outboxIdleDelayMs * 2));
      if (events.length) {
        // P5 Performance: enqueue in bulk and mark published in a single batch UPDATE (zero N+1)
        const orderEvents = events.filter((event) => !event.event_type.startsWith('customer.profile.'));
        const customerProfileEvents = events.filter((event) => event.event_type.startsWith('customer.profile.'));
        if (orderEvents.length) await eventsQueue.addBulk(
          orderEvents.map((event) => ({
            name: event.event_type,
            data: {
              eventId: event.id,
              ...(event.seq ? { sseId: String(event.seq) } : {}),
              ...(event.created_at ? { createdAt: new Date(event.created_at).toISOString() } : {}),
              aggregateId: event.aggregate_id,
              ...event.payload,
            },
            opts: { jobId: event.id, priority: Math.min(100, Math.max(1, Number(event.priority) || 10)) },
          })),
        );
        if (customerProfileEvents.length) await customerProfileQueue.addBulk(
          customerProfileEvents.map((event) => ({
            name: event.event_type,
            data: {
              eventId: event.id,
              ...(event.seq ? { sseId: String(event.seq) } : {}),
              ...(event.created_at ? { createdAt: new Date(event.created_at).toISOString() } : {}),
              aggregateId: event.aggregate_id,
              ...event.payload,
            },
            opts: { jobId: event.id, priority: Math.min(100, Math.max(1, Number(event.priority) || 10)) },
          })),
        );
        await prisma.$executeRawUnsafe(
          'UPDATE outbox_events SET published_at=NOW(), locked_at=NULL WHERE id=ANY($1::text[])',
          events.map((event) => event.id),
        );
        processedSinceLastLog += events.length;
      }
    } catch (error) {
      console.error('Outbox dispatch failed; events remain in PostgreSQL for retry:', error.message);
      outboxFailureCount++;
      if (events.length) {
        await prisma.$executeRawUnsafe('UPDATE outbox_events SET locked_at=NULL,available_at=NOW()+INTERVAL \'10 seconds\' WHERE id=ANY($1::text[]) AND published_at IS NULL', events.map((event) => event.id))
          .catch((recoveryError) => console.error('Outbox retry scheduling failed:', recoveryError.message));
      }
    }
    const idleDelay = outboxFailureCount
      ? Math.min(30_000, 1_000 * (2 ** Math.min(outboxFailureCount - 1, 5)))
      : events.length ? 25 : outboxIdleDelayMs;
    await new Promise((resolve) => setTimeout(resolve, idleDelay));
  }
}

const MARKETING_MAX_PER_MINUTE = Math.max(10, Number(process.env.MARKETING_MAX_PER_MINUTE || 300));
const MARKETING_CPU_LOAD_RATIO_LIMIT = Math.min(0.95, Math.max(0.3, Number(process.env.MARKETING_CPU_LOAD_RATIO_LIMIT || 0.75)));
const MARKETING_LIVE_ORDERS_PAUSE_THRESHOLD = Math.max(5, Number(process.env.MARKETING_LIVE_ORDERS_PAUSE_THRESHOLD || 60));

async function getMarketingThrottleBudget() {
  const cpuCount = Math.max(1, os.cpus()?.length || 1);
  const loadRatio = (os.loadavg()[0] || 0) / cpuCount;
  if (loadRatio >= MARKETING_CPU_LOAD_RATIO_LIMIT) {
    return { batchSize: 0, delayMs: 20_000, reason: `high_cpu_load (${loadRatio.toFixed(2)})` };
  }

  const [trafficRows, sentLastMinRows] = await Promise.all([
    prisma.$queryRawUnsafe(`
      SELECT
        (SELECT COUNT(*)::int FROM outbox_events WHERE published_at IS NULL) AS pending_outbox,
        (SELECT COUNT(*)::int FROM orders WHERE "createdAt" >= NOW() - INTERVAL '60 seconds') AS live_orders_1m
    `).catch(() => [{ pending_outbox: 0, live_orders_1m: 0 }]),
    prisma.$queryRawUnsafe(`
      SELECT COUNT(*)::int AS sent_1m
      FROM delivery_attempts
      WHERE attempted_at >= NOW() - INTERVAL '60 seconds'
    `).catch(() => [{ sent_1m: 0 }]),
  ]);

  const pendingOutbox = Number(trafficRows[0]?.pending_outbox || 0);
  const liveOrders1m = Number(trafficRows[0]?.live_orders_1m || 0);
  const sent1m = Number(sentLastMinRows[0]?.sent_1m || 0);

  // Prioritize live ordering customers and real-time order-status outbox events over marketing pushes.
  if (pendingOutbox >= 25 || liveOrders1m >= MARKETING_LIVE_ORDERS_PAUSE_THRESHOLD) {
    return { batchSize: 0, remainingDevices: 0, delayMs: 15_000, reason: `live_traffic_priority (orders_1m=${liveOrders1m}, outbox=${pendingOutbox})` };
  }

  // Peek at sliding 60s Redis device budget without consuming quota at enqueue time
  // (actual quota is consumed atomically right before FCM send inside dispatchCampaignBatch)
  const redisBudget = await consumeSlidingWindowDeviceBudget('marketing:fcm:60s', 0, MARKETING_MAX_PER_MINUTE, 60_000);
  const remainingPerMin = redisBudget !== null
    ? redisBudget.remaining
    : Math.max(0, MARKETING_MAX_PER_MINUTE - sent1m);
  if (remainingPerMin <= 0) {
    return { batchSize: 0, remainingDevices: 0, delayMs: 10_000, reason: `rate_limit_reached (${MARKETING_MAX_PER_MINUTE}/min)` };
  }

  // Pace marketing work in small waves; order/outbox traffic stays ahead of it.
  const pacing = calculateMarketingPacing({
    liveOrdersPerMinute: liveOrders1m,
    pauseThreshold: MARKETING_LIVE_ORDERS_PAUSE_THRESHOLD,
    remainingDevices: remainingPerMin,
  });
  return { ...pacing, remainingDevices: remainingPerMin };
}

async function dispatchMarketingQueue() {
  let marketingFailureCount = 0;
  let marketingIdleDelayMs = 15_000;
  let lastRecurringCheckAt = 0;
  let lastDeviceCleanupAt = 0;
  const areaCampaignService = createAreaCampaignService({ prisma });
  while (!stopping) {
    let hasWork = false;
    let throttleDelayMs = 15_000;
    try {
      const nowMs = Date.now();
      // Wall-clock 15-minute check so recurring daily campaigns never miss their scheduled hour regardless of backoff
      if (nowMs - lastRecurringCheckAt >= 15 * 60_000) {
        lastRecurringCheckAt = nowMs;
        await areaCampaignService.runDueRecurringAutoAreaCampaign().catch((err) => {
          console.error('Recurring auto-area campaign check failed:', err.message);
        });
      }
      if (nowMs - lastDeviceCleanupAt >= 6 * 3600_000) {
        lastDeviceCleanupAt = nowMs;
        await prisma.$executeRawUnsafe(`
          UPDATE customer_push_devices
          SET enabled = FALSE, updated_at = NOW()
          WHERE enabled = TRUE AND last_seen_at < NOW() - INTERVAL '120 days'
        `).catch((err) => console.error('Stale push device cleanup failed:', err.message));
      }

      // True 1-query idle check: skip all maintenance & throttle queries unless a campaign is actually due now
      const activeCampaigns = await prisma.$queryRawUnsafe(`
        SELECT 1 FROM marketing_campaigns c
        WHERE c.status IN ('scheduled','running')
          AND (c.window_start IS NULL OR c.window_start <= NOW())
          AND (c.scheduled_at IS NULL OR c.scheduled_at <= NOW())
        LIMIT 1
      `);
      if (activeCampaigns.length) {
        // A stale reservation is safe to retry because provider sending had not started.
        await prisma.$executeRawUnsafe(`
          UPDATE campaign_recipients SET status='queued',reserved_at=NULL,reason_code='STALE_RESERVATION_RECOVERED'
          WHERE status='reserved' AND reserved_at<NOW()-INTERVAL '5 minutes'
        `);
        // A stale sending state is conservatively counted as unknown; never send it twice automatically.
        const uncertain = await prisma.$queryRawUnsafe(`
          UPDATE campaign_recipients SET status='unknown',reason_code='WORKER_LOST_DURING_SEND'
          WHERE status='sending' AND reserved_at<NOW()-INTERVAL '5 minutes'
          RETURNING id
        `);
        if (uncertain.length) {
          await prisma.$executeRawUnsafe(`
            INSERT INTO marketing_exposures(id,customer_id,cafe_id,campaign_id,channel,sent_at,outcome)
            SELECT ('uncertain:' || r.id), r.customer_id, c.cafe_id, r.campaign_id, 'push', NOW(), 'unknown'
            FROM campaign_recipients r
            JOIN marketing_campaigns c ON c.id = r.campaign_id
            WHERE r.id = ANY($1::text[])
            ON CONFLICT (id) DO NOTHING
          `, uncertain.map((u) => u.id));
        }
        await prisma.$executeRawUnsafe(`
          UPDATE campaign_recipients r SET status='skipped',reason_code='CAMPAIGN_EXPIRED'
          FROM marketing_campaigns c WHERE c.id=r.campaign_id AND r.status IN ('proposed','queued','deferred')
            AND c.expires_at IS NOT NULL AND c.expires_at<=NOW()
        `);
        const expiredCampaigns = await prisma.$queryRawUnsafe(`
          UPDATE marketing_campaigns SET status='expired',updated_at=NOW()
          WHERE status IN ('scheduled','running') AND expires_at IS NOT NULL AND expires_at<=NOW()
          RETURNING id
        `);
        const completedCampaigns = await prisma.$queryRawUnsafe(`
          UPDATE marketing_campaigns c SET status='completed',updated_at=NOW()
          WHERE c.status IN ('scheduled','running')
            AND NOT EXISTS (
              SELECT 1 FROM campaign_recipients r
              WHERE r.campaign_id=c.id AND r.status IN ('proposed','queued','reserved','sending','deferred')
            )
          RETURNING c.id
        `);
        if (expiredCampaigns.length || completedCampaigns.length) {
          await invalidateCafeReportsCache('__platform_marketing__').catch(() => {});
        }

        const budget = await getMarketingThrottleBudget();
        throttleDelayMs = budget.delayMs;
        if (budget.batchSize > 0 && budget.remainingDevices > 0) {
          // Prioritize favorite cafes (both direct cafe campaigns and auto_preferred_area) and account for per-customer device count
          const due = await prisma.$queryRawUnsafe(`
            SELECT r.id, r.customer_id AS "customerId", r.campaign_id AS "campaignId",
              (fav.customer_id IS NOT NULL OR (c.cafe_id IS NULL AND EXISTS (
                SELECT 1 FROM campaign_recipient_offers cro
                JOIN customer_favorite_cafes f2 ON f2.customer_id=r.customer_id AND f2.cafe_id=cro.cafe_id
                WHERE cro.recipient_id=r.id
              ))) AS "isFavorite",
              GREATEST(1, LEAST(10, (
                SELECT COUNT(*)::int FROM customer_push_devices pd
                WHERE pd.customer_id=r.customer_id AND pd.enabled=TRUE
              ))) AS "deviceCount"
            FROM campaign_recipients r
            JOIN marketing_campaigns c ON c.id=r.campaign_id
            LEFT JOIN customer_favorite_cafes fav ON fav.customer_id=r.customer_id AND fav.cafe_id=c.cafe_id
            CROSS JOIN marketing_policy p
            WHERE p.id='global' AND p.enabled=TRUE AND r.status IN ('queued','deferred')
              AND COALESCE(r.planned_send_at,NOW())<=NOW()
              AND c.status IN ('scheduled','running')
              AND (c.window_start IS NULL OR c.window_start<=NOW())
              AND (c.scheduled_at IS NULL OR c.scheduled_at<=NOW())
              AND (c.expires_at IS NULL OR c.expires_at>NOW())
            ORDER BY "isFavorite" DESC, COALESCE(r.planned_send_at,r.created_at), r.id
            LIMIT $1
          `, budget.batchSize);

          const seenCustomers = new Set();
          const selectedDue = [];
          let plannedDevices = 0;
          for (const row of due) {
            if (seenCustomers.has(row.customerId)) continue;
            const devCnt = Math.max(1, Number(row.deviceCount || 1));
            if (selectedDue.length > 0 && plannedDevices + devCnt > budget.remainingDevices) continue;
            seenCustomers.add(row.customerId);
            selectedDue.push(row);
            plannedDevices += devCnt;
          }

          if (selectedDue.length) {
            hasWork = true;
            const grouped = new Map();
            for (const row of selectedDue) {
              const key = `${row.campaignId}:${row.isFavorite ? 'fav' : 'std'}`;
              if (!grouped.has(key)) grouped.set(key, { isFavorite: row.isFavorite, ids: [] });
              grouped.get(key).ids.push(row.id);
            }
            const jobs = [];
            for (const [, group] of grouped) {
              for (let i = 0; i < group.ids.length; i += 250) {
                const chunk = group.ids.slice(i, i + 250);
                jobs.push({
                  name: 'dispatch-batch',
                  data: { recipientIds: chunk },
                  opts: {
                    jobId: marketingBatchJobId(chunk),
                    priority: group.isFavorite ? 1 : 10,
                    removeOnComplete: true,
                    removeOnFail: true,
                  },
                });
              }
            }
            await marketingQueue.addBulk(jobs);
          }
        }
      }
      marketingFailureCount = 0;
      marketingIdleDelayMs = hasWork ? 15_000 : Math.min(300_000, Math.max(15_000, marketingIdleDelayMs * 2));
    } catch (error) {
      marketingFailureCount++;
      console.error('Marketing queue dispatch failed; recipients remain in PostgreSQL for retry:', error.message);
    }
    const idleDelay = marketingFailureCount
      ? Math.min(30_000, 1_000 * (2 ** Math.min(marketingFailureCount - 1, 5)))
      : hasWork ? throttleDelayMs : marketingIdleDelayMs;
    await new Promise((resolve) => setTimeout(resolve, idleDelay));
  }
}

async function initializeWorker() {
  await initializeWorkerDependencies({
    connectPostgres: () => prisma.$connect(),
    checkPostgres: () => prisma.$queryRawUnsafe('SELECT 1'),
    pingRedis: () => {
      connection = getRedisConnection();
      return connection.ping();
    },
    timeoutMs: DEPENDENCY_STARTUP_TIMEOUT_MS,
  });
  eventsQueue = getEventsQueue();
  await withTimeout(
    () => eventsQueue.waitUntilReady(),
    DEPENDENCY_STARTUP_TIMEOUT_MS,
    'BullMQ queue startup',
  );
  customerProfileQueue = getCustomerProfileQueue();
  await withTimeout(
    () => customerProfileQueue.waitUntilReady(),
    DEPENDENCY_STARTUP_TIMEOUT_MS,
    'Customer profile queue startup',
  );
  marketingQueue = getMarketingQueue();
  await withTimeout(() => marketingQueue.waitUntilReady(), DEPENDENCY_STARTUP_TIMEOUT_MS, 'Marketing queue startup');
  worker = new Worker('cupback-events', async (job) => {
    // The job payload is produced only from committed PostgreSQL outbox events.
    // Current consumers use this channel for best-effort realtime fanout.
    const realtimeEvent = createRealtimeEventForRedis(job.data);
    await connection.publish('cupback:committed-events', JSON.stringify(realtimeEvent));
    const event = { ...job.data, eventType: job.data.eventType || job.name };
    if (shouldSendOrderStatusNotification(event)) {
      const order = job.data.order;
      await sendOrderPushNotifications({
        orderId: order.id,
        state: order.state,
        cafeName: order.cafeName,
        customerId: order.customerId,
      });
    }
    return { delivered: true, eventId: job.data.eventId };
  }, { connection, concurrency: Number(process.env.QUEUE_CONCURRENCY || 8) });

  worker.on('failed', (job, error) => console.error('Background job failed', job?.id, error.message));
  worker.on('error', (error) => console.error('Queue worker error', error.message));
  await withTimeout(
    () => worker.waitUntilReady(),
    DEPENDENCY_STARTUP_TIMEOUT_MS,
    'BullMQ worker startup',
  );

  customerProfileWorker = new Worker('cupback-customer-profile', async (job) => {
    if (job.name === 'customer.profile.name.propagated') {
      const event = createRealtimeEventForRedis(job.data);
      await connection.publish('cupback:committed-events', JSON.stringify(event));
      return { published: true, cafeId: job.data?.cafeId };
    }
    if (job.name !== 'customer.profile.name.updated') return { skipped: true };
    const result = await propagateCustomerNameToCafeRecords(prisma, {
      eventId: job.data?.eventId,
      customerId: job.data?.customerId,
      phoneNumber: job.data?.phoneNumber,
      fullName: job.data?.fullName,
      waitUntilOrderQueueIdle: async () => {
        while (!stopping) {
          const [waiting, active] = await Promise.all([
            eventsQueue.getWaitingCount(),
            eventsQueue.getActiveCount(),
          ]);
          if (waiting === 0 && active === 0) return;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      },
    });
    return { stale: result.stale, cafeCount: result.cafeIds.length };
  }, { connection, concurrency: 1 });
  customerProfileWorker.on('failed', (job, error) => console.error('Customer profile propagation failed', job?.id, error.message));
  customerProfileWorker.on('error', (error) => console.error('Customer profile worker error', error.message));
  await withTimeout(
    () => customerProfileWorker.waitUntilReady(),
    DEPENDENCY_STARTUP_TIMEOUT_MS,
    'Customer profile worker startup',
  );

  const marketingAdmin = await getFirebaseAdmin();
  const marketingService = createMarketingDispatchService({ prisma, firebaseAdmin: marketingAdmin });
  marketingWorker = new Worker('cupback-marketing', async (job) => {
    if (job.name === 'loyalty-milestone') {
      const { customerId, cafeId, cafeName, rewardTitle, eventType } = job.data || {};
      if (!customerId || !cafeId) return { skipped: true };
      const devices = await prisma.$queryRawUnsafe(
        `SELECT push_token FROM customer_push_devices WHERE customer_id = $1 AND is_active = TRUE LIMIT 5`,
        String(customerId),
      ).catch(() => []);
      const tokens = devices.map((d) => d.push_token).filter(Boolean);
      if (!tokens.length || !marketingAdmin?.messaging) return { sent: 0 };
      const isRedeemed = eventType === 'redeemed';
      const title = isRedeemed
        ? 'تم استخدام مكافأتك بنجاح ☕'
        : `مبروك! اكتملت بطاقة ولائك في ${cafeName || 'الكافيه'} 🎁`;
      const body = isRedeemed
        ? `تم تصفير بطاقتك في ${cafeName || 'الكافيه'} وبدأت دورة أختام جديدة.`
        : `مكافأتك جاهزة الآن: ${rewardTitle || 'مشروب أو خصم خاص'}. اطلب الآن لاستردادها!`;
      await marketingAdmin.messaging().sendEachForMulticast({
        tokens,
        notification: { title, body },
        data: { type: 'loyalty_milestone', cafeId: String(cafeId), eventType: String(eventType || 'unlocked') },
      }).catch(() => {});
      return { sent: tokens.length };
    }
    if (job.name === 'record-nearby-exposure') {
      const { id, customerId, cafeId, channel = 'in_app', servedAt, outcome = 'served' } = job.data || {};
      if (!id || !customerId || !cafeId) return { skipped: true };
      await prisma.$executeRawUnsafe(`
        INSERT INTO marketing_exposures(id, customer_id, cafe_id, channel, served_at, outcome)
        VALUES($1, $2, $3, $4, COALESCE($5::timestamptz, NOW()), $6)
        ON CONFLICT (id) DO NOTHING
      `, id, customerId, cafeId, channel, servedAt || null, outcome);
      return { recorded: true, id };
    }
    if (job.name === 'media-cleanup') {
      if (job.data?.type === 'branding' && job.data?.cafeId) {
        return deleteUnusedBrandingMedia({
          cafeId: job.data.cafeId,
          previousUrls: job.data.previousUrls || [],
          nextUrls: job.data.nextUrls || [],
        });
      }
      return deleteUnusedMarketingMedia({
        previousUrls: job.data?.previousUrls || [],
        nextUrls: job.data?.nextUrls || [],
      });
    }
    if (job.name === 'studio-cache-warm') {
      const { getActiveAppConfig } = await import('../modules/platform/studio.service.js');
      await getActiveAppConfig({ includeAllThemes: false });
      return { warmed: true, section: job.data?.section || 'public_config' };
    }
    if (Array.isArray(job.data?.recipientIds)) {
      return marketingService.dispatchCampaignBatch(job.data.recipientIds);
    }
    return marketingService.dispatchRecipient(job.data.recipientId);
  }, { connection, concurrency: Math.max(1, Math.min(4, Number(process.env.MARKETING_QUEUE_CONCURRENCY || 2))) });
  marketingWorker.on('failed', (job, error) => console.error('Marketing job failed', job?.id, error.message));
  marketingWorker.on('error', (error) => console.error('Marketing queue worker error', error.message));
  await withTimeout(() => marketingWorker.waitUntilReady(), DEPENDENCY_STARTUP_TIMEOUT_MS, 'Marketing worker startup');

  await writeWorkerHeartbeat();
  heartbeatInterval = setInterval(() => {
    if (!stopping) {
      void writeWorkerHeartbeat().catch((error) => console.error('Worker heartbeat failed:', error.message));
    }
  }, 10_000);
  heartbeatInterval.unref();

  statsInterval = setInterval(() => {
    if (!stopping) {
      void logOutboxStats().catch((error) => console.error('Worker outbox stats log failed:', error.message));
    }
  }, 60_000);
  statsInterval.unref();

  retentionInterval = setInterval(() => {
    if (stopping || retentionInFlight) return;
    retentionInFlight = true;
    retentionLoop = prunePublishedOutboxEvents(prisma, {
      shouldStop: () => stopping,
    })
      .catch((error) => console.error('Outbox retention cleanup failed:', error.message))
      .finally(() => {
        retentionInFlight = false;
      });
  }, OUTBOX_RETENTION_INTERVAL_MS);
  retentionInterval.unref();

  loop = dispatchOutbox();
  marketingLoop = dispatchMarketingQueue();
}

function createWorkerShutdown() {
  return createShutdownCoordinator({
    steps: [
      {
        name: 'Outbox dispatcher',
        run: async () => {
          stopping = true;
          clearInterval(heartbeatInterval);
          clearInterval(statsInterval);
          clearInterval(retentionInterval);
          await Promise.all([loop, marketingLoop, retentionLoop]);
        },
      },
      { name: 'Marketing worker', run: () => marketingWorker?.close() },
      { name: 'Marketing queue', run: () => marketingQueue?.close() },
      { name: 'Customer profile worker', run: () => customerProfileWorker?.close() },
      { name: 'Customer profile queue', run: () => customerProfileQueue?.close() },
      { name: 'BullMQ worker', run: () => worker?.close() },
      { name: 'BullMQ queue', run: () => eventsQueue?.close() },
      {
        name: 'Redis connection',
        run: () => !connection || connection.status === 'end'
          ? Promise.resolve()
          : connection.quit(),
      },
      { name: 'Runtime store', run: closeRuntimeStore },
    ],
    timeoutMs: SHUTDOWN_TIMEOUT_MS,
    onError: (name, error) => console.error(`Worker shutdown step failed (${name}):`, error.message),
    onTimeout: (error) => {
      console.error('Worker shutdown exceeded its deadline:', error.message);
      connection?.disconnect();
      process.exit(1);
    },
  });
}

try {
  await withTimeout(initializeWorker, DEPENDENCY_STARTUP_TIMEOUT_MS * 3, 'Worker dependency startup');
} catch (error) {
  console.error('Worker startup failed:', error.message);
  connection?.disconnect();
  const cleanupSteps = [
    ['BullMQ worker', () => worker?.close()],
    ['BullMQ queue', () => eventsQueue?.close()],
    ['Runtime store', closeRuntimeStore],
  ];
  const cleanup = Promise.all(cleanupSteps.map(async ([name, run]) => {
    try {
      await run();
    } catch (cleanupError) {
      console.error(`Worker startup cleanup failed (${name}):`, cleanupError.message);
    }
  }));
  try {
    await withTimeout(cleanup, 3000, 'Worker startup cleanup');
  } catch (cleanupError) {
    console.error('Worker startup cleanup failed:', cleanupError.message);
    process.exit(1);
  }
  process.exitCode = 1;
  throw error;
}

const shutdown = createWorkerShutdown();
function handleShutdownSignal(signal) {
  shutdown(signal)
    .then(({ ok }) => {
      if (!ok) process.exitCode = 1;
    })
    .catch((error) => {
      console.error('Worker shutdown failed:', error.message);
      process.exitCode = 1;
    });
}

process.on('SIGINT', handleShutdownSignal);
process.on('SIGTERM', handleShutdownSignal);

console.log('CupBack outbox dispatcher and queue worker started.');
