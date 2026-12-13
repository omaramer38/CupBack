import Redis from 'ioredis';
import { createHash } from 'node:crypto';
import { getRedisUrl } from '../config/environment.js';

const MAX_MEMORY_CATALOG_ENTRIES = 300;
const MEMORY_FALLBACK_TTL_MS = 30_000;

let redisClient;
let redisRetryAt = 0;
let connectPromise = null;
const memoryFallback = new Map();
const inFlightRequests = new Map();

function setMemoryCatalogBounded(key, value) {
  if (memoryFallback.size >= MAX_MEMORY_CATALOG_ENTRIES) {
    const oldestKey = memoryFallback.keys().next().value;
    if (oldestKey !== undefined) memoryFallback.delete(oldestKey);
  }
  memoryFallback.set(key, { value, expiresAt: Date.now() + MEMORY_FALLBACK_TTL_MS });
}
function getClient() {
  if (redisClient) return redisClient;
  redisClient = new Redis(getRedisUrl(), {
    lazyConnect: true,
    commandTimeout: 200,
    maxRetriesPerRequest: 0,
    retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
  });
  redisClient.on('error', (error) => console.warn('Catalog cache unavailable; PostgreSQL fallback is active:', error.message));
  return redisClient;
}

async function ensureConnection() {
  if (Date.now() < redisRetryAt) throw new Error('Redis retry is temporarily paused.');
  const client = getClient();
  if (client.status === 'ready') return client;
  try {
    if (client.status === 'wait' || client.status === 'connecting') {
      if (!connectPromise) {
        let timer;
        connectPromise = (async () => {
          try {
            if (client.status === 'wait') {
              await Promise.race([
                client.connect(),
                new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Redis connection timed out.')), 1000); timer.unref?.(); }),
              ]);
            } else if (client.status === 'connecting') {
              await new Promise((resolve, reject) => {
                const onReady = () => { cleanup(); resolve(); };
                const onError = (err) => { cleanup(); reject(err || new Error('Redis connection failed.')); };
                const cleanup = () => {
                  clearTimeout(timer);
                  client.off('ready', onReady);
                  client.off('error', onError);
                  client.off('end', onError);
                };
                timer = setTimeout(() => { cleanup(); reject(new Error('Redis connection timed out.')); }, 1000);
                timer.unref?.();
                client.once('ready', onReady);
                client.once('error', onError);
                client.once('end', onError);
              });
            }
          } finally {
            clearTimeout(timer);
            connectPromise = null;
          }
        })();
      }
      await connectPromise;
    }
    if (client.status !== 'ready') throw new Error('Redis is unavailable.');
    return client;
  } catch (error) {
    redisRetryAt = Date.now() + 1500;
    throw error;
  }
}

export async function getCachedCatalog(cafeId, loader) {
  const key = `cupback:v1:catalog:${cafeId}`;
  try {
    const client = await ensureConnection();
    const cached = await client.get(key);
    if (cached) return JSON.parse(cached);
  } catch {
    const mem = memoryFallback.get(key);
    if (mem && Date.now() < mem.expiresAt) return mem.value;
    if (mem) memoryFallback.delete(key);
  }

  let promise = inFlightRequests.get(key);
  if (!promise) {
    promise = Promise.resolve()
      .then(() => loader())
      .then(async (catalog) => {
        try {
          const client = await ensureConnection();
          await client.set(key, JSON.stringify(catalog), 'EX', Math.max(5, Number(process.env.CATALOG_CACHE_TTL_SECONDS) || 60));
        } catch {
          setMemoryCatalogBounded(key, catalog);
        }
        return catalog;
      })
      .finally(() => {
        inFlightRequests.delete(key);
      });
    inFlightRequests.set(key, promise);
  }
  return promise;
}

export async function invalidateCatalogCache(cafeIds) {
  if (!cafeIds.length) return;
  const cacheIds = cafeIds.flatMap((id) => [String(id), `pricing:${id}`]);
  for (const cacheId of cacheIds) {
    const key = `cupback:v1:catalog:${cacheId}`;
    memoryFallback.delete(key);
    inFlightRequests.delete(key);
  }
  try {
    const client = await ensureConnection();
    await client.del(...cacheIds.map((cacheId) => `cupback:v1:catalog:${cacheId}`));
  } catch { /* Short TTL bounds stale cache if Redis is unavailable. */ }
}

export async function consumeSharedRateLimit(key, limit, windowMs) {
  try {
    const client = await ensureConnection();
    const safeKey = createHash('sha256').update(String(key)).digest('hex');
    const count = await client.eval(
      "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]); end; return n",
      1, `cupback:rate:${safeKey}`, Math.max(1000, Number(windowMs) || 1000),
    );
    return Number(count) <= limit;
  } catch {
    return null;
  }
}

/**
 * Atomically reserves up to `requestedCount` units from a shared Redis per-window quota across all workers.
 * Returns { granted, remaining } or null if Redis is unavailable.
 */
export async function consumeSharedTokenBudget(key, requestedCount, limit, windowMs) {
  try {
    const client = await ensureConnection();
    const safeKey = createHash('sha256').update(String(key)).digest('hex');
    const reqCount = Math.max(0, Math.floor(Number(requestedCount) || 0));
    const maxLimit = Math.max(1, Math.floor(Number(limit) || 1));
    const ttlMs = Math.max(1000, Number(windowMs) || 60000);
    const res = await client.eval(
      `local cur = tonumber(redis.call('GET', KEYS[1]) or '0')
       local limit = tonumber(ARGV[1])
       local req = tonumber(ARGV[2])
       if cur >= limit then return {0, 0} end
       if req <= 0 then return {0, limit - cur} end
       local grant = math.min(req, limit - cur)
       local next = redis.call('INCRBY', KEYS[1], grant)
       if next == grant then redis.call('PEXPIRE', KEYS[1], ARGV[3]) end
       return {grant, math.max(0, limit - next)}`,
      1, `cupback:budget:${safeKey}`, maxLimit, reqCount, ttlMs,
    );
    return { granted: Number(res?.[0] || 0), remaining: Number(res?.[1] || 0) };
  } catch {
    return null;
  }
}

/**
 * True sliding-window ZSET rate limiter / budget in Redis across all workers.
 * Pass requestedCount = 0 to peek at remaining capacity without consuming quota.
 * Returns { granted, remaining, members } or null if Redis is unavailable.
 */
export async function consumeSlidingWindowDeviceBudget(key, requestedCount, limit, windowMs = 60_000) {
  try {
    const client = await ensureConnection();
    const safeKey = createHash('sha256').update(String(key)).digest('hex');
    const zkey = `cupback:swbudget:${safeKey}`;
    const reqCount = Math.max(0, Math.floor(Number(requestedCount) || 0));
    const maxLimit = Math.max(1, Math.floor(Number(limit) || 1));
    const winMs = Math.max(1000, Number(windowMs) || 60_000);
    const nowMs = Date.now();
    const prefix = `${nowMs}:${Math.random().toString(36).slice(2, 10)}`;

    const res = await client.eval(
      `local zkey = KEYS[1]
       local nowMs = tonumber(ARGV[1])
       local winMs = tonumber(ARGV[2])
       local maxLimit = tonumber(ARGV[3])
       local reqCount = tonumber(ARGV[4])
       local prefix = ARGV[5]
       redis.call('ZREMRANGEBYSCORE', zkey, '-inf', nowMs - winMs)
       local cur = redis.call('ZCARD', zkey)
       if cur >= maxLimit then return {0, 0} end
       local avail = maxLimit - cur
       if reqCount <= 0 then return {0, avail} end
       local grant = math.min(reqCount, avail)
       for i = 1, grant do
         redis.call('ZADD', zkey, nowMs, prefix .. ':' .. i)
       end
       redis.call('PEXPIRE', zkey, winMs + 5000)
       return {grant, math.max(0, avail - grant)}`,
      1, zkey, nowMs, winMs, maxLimit, reqCount, prefix,
    );
    const granted = Number(res?.[0] || 0);
    const remaining = Number(res?.[1] || 0);
    const members = [];
    for (let i = 1; i <= granted; i++) members.push(`${prefix}:${i}`);
    return { granted, remaining, zkey, members };
  } catch {
    return null;
  }
}

export async function refundSlidingWindowDeviceBudget(zkey, members = []) {
  if (!zkey || !Array.isArray(members) || !members.length) return;
  try {
    const client = await ensureConnection();
    await client.zrem(zkey, ...members);
  } catch {
    // Non-blocking: sliding window entries expire naturally within 60s
  }
}

const MAX_MEMORY_IDEMPOTENCY_ENTRIES = 1000;
const memoryIdempotencyCache = new Map();

export async function acquireDistributedOrderLock(lockKey, ttlMs = 15_000) {
  const safeTtl = Math.max(2000, Math.min(60_000, Number(ttlMs) || 15_000));
  const fullKey = `cupback:v1:order_lock:${String(lockKey)}`;
  const token = `${Date.now()}:${Math.random().toString(36).slice(2, 12)}`;
  try {
    const client = await ensureConnection();
    const ok = await client.set(fullKey, token, 'PX', safeTtl, 'NX');
    return { acquired: ok === 'OK', unavailable: false, token, source: 'redis', fullKey };
  } catch {
    return { acquired: false, unavailable: true, token: null, source: 'redis', fullKey };
  }
}

export async function releaseDistributedOrderLock(lockHandle) {
  if (!lockHandle?.acquired || !lockHandle.fullKey || !lockHandle.token) return;
  try {
    const client = await ensureConnection();
    await client.eval(
      "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
      1,
      lockHandle.fullKey,
      lockHandle.token,
    );
  } catch {
    // Lock auto-expires by PX TTL
  }
}

export async function getCachedOrderIdempotencyResult(scopeKey, idempotencyKey) {
  if (!scopeKey || !idempotencyKey) return null;
  const fullKey = `cupback:v1:order_idem:${String(scopeKey)}:${String(idempotencyKey)}`;
  try {
    const client = await ensureConnection();
    const raw = await client.get(fullKey);
    return raw ? JSON.parse(raw) : null;
  } catch {
    const entry = memoryIdempotencyCache.get(fullKey);
    if (entry && Date.now() < entry.expiresAt) return entry.value;
    if (entry) memoryIdempotencyCache.delete(fullKey);
    return null;
  }
}

export async function setCachedOrderIdempotencyResult(scopeKey, idempotencyKey, orderPayload, ttlSeconds = 180) {
  if (!scopeKey || !idempotencyKey || !orderPayload) return;
  const safeTtl = Math.max(15, Math.min(900, Number(ttlSeconds) || 180));
  const fullKey = `cupback:v1:order_idem:${String(scopeKey)}:${String(idempotencyKey)}`;
  try {
    const client = await ensureConnection();
    await client.set(fullKey, JSON.stringify(orderPayload), 'EX', safeTtl);
  } catch {
    if (memoryIdempotencyCache.size >= MAX_MEMORY_IDEMPOTENCY_ENTRIES) {
      const oldest = memoryIdempotencyCache.keys().next().value;
      if (oldest !== undefined) memoryIdempotencyCache.delete(oldest);
    }
    memoryIdempotencyCache.set(fullKey, {
      value: orderPayload,
      expiresAt: Date.now() + safeTtl * 1000,
    });
  }
}

export async function publishCommittedEvent(event) {
  try {
    const client = await ensureConnection();
    await client.publish('cupback:committed-events', JSON.stringify(event || {}));
  } catch {
    // The PostgreSQL outbox remains the durable fallback when Redis is unavailable.
  }
}

export const WORKER_HEARTBEAT_KEY = 'cupback:v1:worker:heartbeat';
export const WORKER_LAST_SEEN_KEY = 'cupback:v1:worker:last_seen';
export const WORKER_HEARTBEAT_TTL_SECONDS = 30;

export function parseWorkerHeartbeat(rawHeartbeat, rawLastSeen = null, nowMs = Date.now()) {
  if (rawHeartbeat) {
    try {
      const parsed = JSON.parse(rawHeartbeat);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const refMs = Date.parse(parsed.updatedAt || parsed.startedAt || '');
        const ageSeconds = Number.isFinite(refMs)
          ? Math.max(0, Math.floor((nowMs - refMs) / 1000))
          : 0;
        return {
          present: true,
          ageSeconds,
          workerId: parsed.workerId || null,
          pid: parsed.pid ?? null,
          startedAt: parsed.startedAt || null,
        };
      }
    } catch {
      // Malformed heartbeat payload must not be reported as a live worker.
    }
  }
  const lastSeenMs = rawLastSeen ? Date.parse(rawLastSeen) : Number.NaN;
  const ageSeconds = Number.isFinite(lastSeenMs)
    ? Math.max(0, Math.floor((nowMs - lastSeenMs) / 1000))
    : null;
  return { present: false, ageSeconds };
}

export async function readWorkerHeartbeat() {
  try {
    const client = await ensureConnection();
    const [rawHeartbeat, rawLastSeen] = await client.mget(
      WORKER_HEARTBEAT_KEY,
      WORKER_LAST_SEEN_KEY,
    );
    return parseWorkerHeartbeat(rawHeartbeat, rawLastSeen, Date.now());
  } catch {
    return { present: false, ageSeconds: null };
  }
}

export async function pingCatalogRedis() {
  const client = await ensureConnection();
  return client.ping();
}

const STAFF_AUTH_CACHE_PREFIX = 'cupback:v1:staff_auth:';

export async function getCachedStaffAuth(cafeId, userId) {
  if (!cafeId || !userId) return null;
  try {
    const client = await ensureConnection();
    const raw = await client.get(`${STAFF_AUTH_CACHE_PREFIX}${String(cafeId)}:${String(userId)}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function setCachedStaffAuth(cafeId, userId, value, ttlSeconds = 15) {
  if (!cafeId || !userId || !value) return;
  try {
    const client = await ensureConnection();
    const safeTtl = Math.max(1, Math.min(60, Number(ttlSeconds) || 15));
    await client.set(
      `${STAFF_AUTH_CACHE_PREFIX}${String(cafeId)}:${String(userId)}`,
      JSON.stringify(value),
      'EX',
      safeTtl,
    );
  } catch {
    // Redis unavailable; next request queries PostgreSQL directly.
  }
}

export async function deleteCachedStaffAuth(cafeId, userId) {
  if (!cafeId || !userId) return;
  try {
    const client = await ensureConnection();
    await client.del(`${STAFF_AUTH_CACHE_PREFIX}${String(cafeId)}:${String(userId)}`);
  } catch {
    // Best-effort; if Redis was down, no cached entry exists or it expires within 15s.
  }
}

export async function closeCatalogCache() {
  if (redisClient && redisClient.status !== 'end') await redisClient.quit();
}
