import Redis from 'ioredis';
import { getRedisUrl } from '../config/environment.js';

let redisClient;
let redisRetryAt = 0;
const memoryFallback = new Map();
const versionFallback = new Map();
const inFlightPlatformRequests = new Map();
const MAX_MEMORY_FALLBACK_ENTRIES = 500;

function setMemoryFallback(key, value, expiresAt) {
  if (memoryFallback.size >= MAX_MEMORY_FALLBACK_ENTRIES && !memoryFallback.has(key)) {
    const now = Date.now();
    for (const [entryKey, entry] of memoryFallback) {
      if (now >= entry.expiresAt) memoryFallback.delete(entryKey);
      if (memoryFallback.size < MAX_MEMORY_FALLBACK_ENTRIES) break;
    }
    if (memoryFallback.size >= MAX_MEMORY_FALLBACK_ENTRIES) memoryFallback.delete(memoryFallback.keys().next().value);
  }
  memoryFallback.set(key, { value, expiresAt });
}

function getClient() {
  if (redisClient) return redisClient;
  redisClient = new Redis(getRedisUrl(), {
    lazyConnect: true,
    commandTimeout: 200,
    maxRetriesPerRequest: 0,
    retryStrategy: process.env.NODE_ENV === 'test' ? null : (attempt) => Math.min(attempt * 500, 5000)
  });
  redisClient.on('error', () => {});
  return redisClient;
}

async function ensureConnection() {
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
          })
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

export async function getCachedPlatformData(key, ttlSeconds, loader) {
  const fullKey = `cupback:v1:platform:${key}`;
  try {
    const client = await ensureConnection();
    const cached = await client.get(fullKey);
    if (cached) return JSON.parse(cached);
  } catch {
    const mem = memoryFallback.get(fullKey);
    if (mem && Date.now() < mem.expiresAt) return mem.value;
  }

  let promise = inFlightPlatformRequests.get(fullKey);
  if (!promise) {
    promise = Promise.resolve()
      .then(() => loader())
      .then(async (fresh) => {
        const safeTtl = Math.max(5, Number(ttlSeconds) || 30);
        try {
          const client = await ensureConnection();
          await client.set(fullKey, JSON.stringify(fresh), 'EX', safeTtl);
        } catch {
          setMemoryFallback(fullKey, fresh, Date.now() + safeTtl * 1000);
        }
        return fresh;
      })
      .finally(() => {
        inFlightPlatformRequests.delete(fullKey);
      });
    inFlightPlatformRequests.set(fullKey, promise);
  }
  return promise;
}

export async function getPlatformCacheVersion(namespace) {
  const versionKey = `cupback:v1:platform:__version:${namespace}`;
  try {
    const client = await ensureConnection();
    const version = await client.get(versionKey);
    return version || '0';
  } catch {
    return String(versionFallback.get(namespace) || 0);
  }
}

export async function invalidatePlatformCache(...keys) {
  if (!keys.length) return;
  const wildcardNamespaces = keys.filter((key) => key.endsWith(':*')).map((key) => key.slice(0, -2));
  const directKeys = keys.filter((key) => !key.endsWith(':*'));
  for (const namespace of wildcardNamespaces) {
    versionFallback.set(namespace, (versionFallback.get(namespace) || 0) + 1);
    const prefix = `cupback:v1:platform:${namespace}:`;
    for (const key of memoryFallback.keys()) if (key.startsWith(prefix)) memoryFallback.delete(key);
  }
  const fullKeys = directKeys.map((key) => `cupback:v1:platform:${key}`);
  for (const key of fullKeys) memoryFallback.delete(key);
  try {
    const client = await ensureConnection();
    const operations = [];
    for (const namespace of wildcardNamespaces) operations.push(client.incr(`cupback:v1:platform:__version:${namespace}`));
    if (fullKeys.length) operations.push(client.del(...fullKeys));
    await Promise.all(operations);
  } catch {
    // Short TTL bounds stale cache if Redis is unavailable
  }
}

export function closePlatformCache() {
  redisClient?.disconnect();
  redisClient = undefined;
  redisRetryAt = 0;
}
