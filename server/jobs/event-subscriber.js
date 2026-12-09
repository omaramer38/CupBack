import Redis from 'ioredis';
import { getRedisUrl } from '../config/environment.js';

export function subscribeCommittedEvents(onEvent) {
  const subscriber = new Redis(getRedisUrl(), {
    lazyConnect: true,
    retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
  });
  subscriber.on('error', (error) => console.warn('Realtime Redis is unavailable; local SSE remains active:', error.message));
  subscriber.on('message', (_channel, message) => {
    try { onEvent(JSON.parse(message)); } catch { /* Ignore malformed internal messages. */ }
  });
  subscriber.connect()
    .then(() => subscriber.subscribe('cupback:committed-events'))
    .catch((error) => {
      console.warn('Realtime event subscription could not connect:', error.message);
    });
  return subscriber;
}
