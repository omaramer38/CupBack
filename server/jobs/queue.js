import { Queue } from 'bullmq';
import Redis from 'ioredis';
import { getRedisUrl } from '../config/environment.js';
export { JOB_PRIORITY, priorityForRole } from './priority.js';

let connection;
let eventsQueue;
let marketingQueue;
let customerProfileQueue;
export function getRedisConnection() {
  return connection ||= new Redis(getRedisUrl(), {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
  });
}
export function getEventsQueue() {
  return eventsQueue ||= new Queue('cupback-events', {
    connection: getRedisConnection(),
    defaultJobOptions: {
      attempts: 8,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: { age: 86400, count: 10000 },
      removeOnFail: false,
    },
  });
}

// Marketing work has its own queue so campaign load cannot consume order-event capacity.
export function getMarketingQueue() {
  return marketingQueue ||= new Queue('cupback-marketing', {
    connection: getRedisConnection(),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: { age: 86400, count: 10000 },
      removeOnFail: false,
    },
  });
}

export function getCustomerProfileQueue() {
  return customerProfileQueue ||= new Queue('cupback-customer-profile', {
    connection: getRedisConnection(),
    defaultJobOptions: {
      attempts: 8,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: { age: 86400, count: 5000 },
      removeOnFail: { age: 604800, count: 1000 },
    },
  });
}

// Priority is always assigned by trusted server-side authentication, never by request data.

export async function enqueueMediaCleanupJob(payload = {}, { queue = null, fallbackRunner = null } = {}) {
  const previousUrls = Array.isArray(payload.previousUrls) ? payload.previousUrls.filter(Boolean) : [];
  if (!previousUrls.length) return { queued: false, reason: 'no_previous_urls' };
  const normalizedPayload = {
    type: payload.type === 'branding' ? 'branding' : 'marketing',
    cafeId: payload.cafeId ? String(payload.cafeId) : null,
    previousUrls,
    nextUrls: Array.isArray(payload.nextUrls) ? payload.nextUrls.filter(Boolean) : [],
  };

  if (process.env.NODE_ENV !== 'test' || queue) {
    try {
      const targetQueue = queue || getMarketingQueue();
      await targetQueue.add('media-cleanup', normalizedPayload, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: true,
        removeOnFail: { age: 86400, count: 500 },
      });
      return { queued: true, via: 'bullmq' };
    } catch (err) {
      if (typeof fallbackRunner !== 'function') {
        return { queued: false, error: err?.message || 'queue_unavailable' };
      }
    }
  }

  if (typeof fallbackRunner === 'function') {
    setImmediate(() => {
      void Promise.resolve(fallbackRunner(normalizedPayload)).catch(() => {});
    });
    return { queued: true, via: 'inline_fallback' };
  }
  return { queued: false, reason: 'skipped' };
}

export async function enqueueNearbyExposureJob(
  payload = {},
  { queue = null, fallbackRunner = null } = {},
) {
  const customerId = typeof payload.customerId === 'string' ? payload.customerId.trim() : '';
  const cafeId = typeof payload.cafeId === 'string' ? payload.cafeId.trim() : '';
  if (!customerId || !cafeId) return { queued: false, reason: 'invalid_payload' };

  const normalizedPayload = {
    id: String(payload.id || '').trim() || undefined,
    customerId,
    cafeId,
    channel: payload.channel === 'push' ? 'push' : 'in_app',
    servedAt: payload.servedAt instanceof Date ? payload.servedAt.toISOString() : (payload.servedAt || new Date().toISOString()),
    outcome: typeof payload.outcome === 'string' ? payload.outcome : 'served',
  };

  if (process.env.NODE_ENV !== 'test' || queue) {
    try {
      const targetQueue = queue || getMarketingQueue();
      await targetQueue.add('record-nearby-exposure', normalizedPayload, {
        jobId: normalizedPayload.id ? `nearby:${normalizedPayload.id}` : undefined,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
        removeOnFail: { age: 86400, count: 500 },
      });
      return { queued: true, via: 'bullmq' };
    } catch (err) {
      if (typeof fallbackRunner !== 'function') {
        return { queued: false, error: err?.message || 'queue_unavailable' };
      }
    }
  }

  if (typeof fallbackRunner === 'function') {
    await Promise.resolve(fallbackRunner(normalizedPayload));
    return { queued: true, via: 'inline_fallback' };
  }
  return { queued: false, reason: 'skipped' };
}

export async function enqueueLoyaltyNotificationJob(
  payload = {},
  { queue = null } = {},
) {
  const cafeId = typeof payload.cafeId === 'string' ? payload.cafeId.trim() : '';
  const customerId = typeof payload.customerId === 'string' ? payload.customerId.trim() : '';
  if (!cafeId || !customerId) return { queued: false, reason: 'invalid_payload' };

  const normalizedPayload = {
    customerId,
    cafeId,
    cafeName: String(payload.cafeName || '').slice(0, 120),
    cafeNameEn: String(payload.cafeNameEn || '').slice(0, 120),
    rewardTitle: String(payload.rewardTitle || '').slice(0, 120),
    rewardTitleEn: String(payload.rewardTitleEn || '').slice(0, 120),
    stampsCount: Number(payload.stampsCount || 0),
    requiredOrders: Number(payload.requiredOrders || 6),
    eventType: payload.eventType === 'redeemed' ? 'redeemed' : 'unlocked',
  };

  if (process.env.NODE_ENV !== 'test' || queue) {
    try {
      const targetQueue = queue || getMarketingQueue();
      await targetQueue.add('loyalty-milestone', normalizedPayload, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true,
        removeOnFail: { age: 86400, count: 500 },
      });
      return { queued: true, via: 'bullmq' };
    } catch (err) {
      return { queued: false, error: err?.message || 'queue_unavailable' };
    }
  }
  return { queued: false, reason: 'skipped_in_test' };
}

export async function enqueueStudioCacheWarmJob(
  payload = {},
  { queue = null, fallbackRunner = null } = {},
) {
  const section = typeof payload.section === 'string'
    ? payload.section.trim().slice(0, 48)
    : 'public_config';
  const normalizedPayload = {
    section: section || 'public_config',
    requestedAt: new Date().toISOString(),
  };

  if (process.env.NODE_ENV !== 'test' || queue) {
    try {
      const targetQueue = queue || getMarketingQueue();
      // Coalesce burst Studio saves within a 5s window via deterministic jobId.
      const windowBucket = Math.floor(Date.now() / 5000);
      await targetQueue.add('studio-cache-warm', normalizedPayload, {
        jobId: `studio-warm:${normalizedPayload.section}:${windowBucket}`,
        attempts: 2,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: true,
        removeOnFail: { age: 3600, count: 100 },
      });
      return { queued: true, via: 'bullmq' };
    } catch (err) {
      if (typeof fallbackRunner !== 'function') {
        return { queued: false, error: err?.message || 'queue_unavailable' };
      }
    }
  }

  if (typeof fallbackRunner === 'function') {
    setImmediate(() => {
      void Promise.resolve(fallbackRunner(normalizedPayload)).catch(() => {});
    });
    return { queued: true, via: 'inline_fallback' };
  }
  return { queued: false, reason: 'skipped' };
}
