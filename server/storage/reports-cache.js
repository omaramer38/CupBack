import Redis from 'ioredis';
import { createHash } from 'node:crypto';
import { getRedisUrl } from '../config/environment.js';

const MAX_MEMORY_ENTRIES = 500;
const DEFAULT_TTL_SECONDS = 30;

let redisClient;
let redisRetryAt = 0;
const memoryVersionFallback = new Map();
const memoryCacheFallback = new Map();
const inFlightRequests = new Map();

function getClient() {
  if (redisClient) return redisClient;
  redisClient = new Redis(getRedisUrl(), {
    lazyConnect: true,
    commandTimeout: 200,
    maxRetriesPerRequest: 0,
    retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
  });
  redisClient.on('error', () => {});
  return redisClient;
}

async function ensureConnection(customClient) {
  if (customClient) return customClient;
  if (Date.now() < redisRetryAt) throw new Error('Redis retry paused');
  const client = getClient();
  try {
    if (client.status === 'wait') {
      let timer;
      try {
        await Promise.race([
          client.connect(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Redis timeout')), 250);
            timer.unref?.();
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    }
    if (client.status !== 'ready') throw new Error('Redis unavailable');
    return client;
  } catch (err) {
    redisRetryAt = Date.now() + 1500;
    throw err;
  }
}

function setMemoryCacheBounded(key, value, ttlSeconds) {
  if (memoryCacheFallback.size >= MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCacheFallback.keys().next().value;
    if (oldestKey !== undefined) memoryCacheFallback.delete(oldestKey);
  }
  memoryCacheFallback.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

function hashQueryOptions(options = {}) {
  const normalized = Object.keys(options)
    .sort()
    .reduce((acc, k) => {
      if (options[k] !== undefined && options[k] !== null && options[k] !== '') {
        acc[k] = options[k];
      }
      return acc;
    }, {});
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex').slice(0, 24);
}

async function getCafeCacheVersion(cafeId, customClient) {
  const verKey = `cupback:v1:cafe_rep_ver:${String(cafeId)}`;
  try {
    const client = await ensureConnection(customClient);
    const raw = await client.get(verKey);
    const parsed = Number.parseInt(raw || '1', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  } catch {
    return memoryVersionFallback.get(String(cafeId)) || 1;
  }
}

/**
 * Cache cafe report/finance responses using:
 * 1) O(1) versioned keys in Redis (no KEYS/SCAN) with bounded in-memory fallback.
 * 2) Single-flight request coalescing so concurrent bursts share one DB query.
 */
export async function getCachedCafeReport(
  cafeId,
  namespace,
  queryOptions,
  loader,
  { ttlSeconds = DEFAULT_TTL_SECONDS, client: customClient } = {},
) {
  const safeCafeId = String(cafeId || '');
  const safeTtl = Math.max(5, Math.min(300, Number(ttlSeconds) || DEFAULT_TTL_SECONDS));
  const version = await getCafeCacheVersion(safeCafeId, customClient);
  const queryHash = hashQueryOptions(queryOptions);
  const cacheKey = `cupback:v1:${namespace}:${safeCafeId}:v${version}:${queryHash}`;

  // 1. Try Redis first, then bounded in-memory fallback
  try {
    const client = await ensureConnection(customClient);
    const raw = await client.get(cacheKey);
    if (raw) {
      return { data: JSON.parse(raw), cacheHit: true, source: 'redis' };
    }
  } catch {
    const mem = memoryCacheFallback.get(cacheKey);
    if (mem && Date.now() < mem.expiresAt) {
      return { data: mem.value, cacheHit: true, source: 'memory' };
    }
    if (mem) memoryCacheFallback.delete(cacheKey);
  }

  // 2. Single-flight coalescing across concurrent identical calls
  let promise = inFlightRequests.get(cacheKey);
  if (!promise) {
    promise = Promise.resolve()
      .then(() => loader())
      .then(async (fresh) => {
        try {
          const client = await ensureConnection(customClient);
          await client.set(cacheKey, JSON.stringify(fresh), 'EX', safeTtl);
        } catch {
          setMemoryCacheBounded(cacheKey, fresh, safeTtl);
        }
        return fresh;
      })
      .finally(() => {
        inFlightRequests.delete(cacheKey);
      });
    inFlightRequests.set(cacheKey, promise);
  }

  const data = await promise;
  return { data, cacheHit: false, source: 'db' };
}

/**
 * Atomically bumps the cafe's report/finance cache version in O(1).
 * Uses INCR rather than SCAN/DEL so multi-instance invalidation never blocks Redis.
 */
export async function invalidateCafeReportsCache(cafeId, { client: customClient } = {}) {
  const safeCafeId = String(cafeId || '');
  if (!safeCafeId) return;

  const prevLocal = memoryVersionFallback.get(safeCafeId) || 1;
  memoryVersionFallback.set(safeCafeId, prevLocal + 1);

  for (const key of inFlightRequests.keys()) {
    if (key.includes(`:${safeCafeId}:v`)) {
      inFlightRequests.delete(key);
    }
  }

  const verKey = `cupback:v1:cafe_rep_ver:${safeCafeId}`;
  try {
    const client = await ensureConnection(customClient);
    if (typeof client.incr === 'function') {
      await client.incr(verKey);
    } else {
      const next = (Number.parseInt(await client.get(verKey) || '1', 10) || 1) + 1;
      await client.set(verKey, String(next), 'EX', 86400);
    }
  } catch {
    // Short TTL + bumped local fallback version remain safe when Redis is offline
  }
}

export function resetReportsMemoryCacheForTests() {
  memoryVersionFallback.clear();
  memoryCacheFallback.clear();
  inFlightRequests.clear();
}

export async function closeReportsCache() {
  if (redisClient && redisClient.status !== 'end') {
    await redisClient.quit();
  }
}
