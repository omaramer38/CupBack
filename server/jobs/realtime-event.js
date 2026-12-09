export function createRealtimeEventForRedis(eventData = {}) {
  const realtimeEvent = { ...eventData };
  delete realtimeEvent.statusChanged;

  // Customer identity comes only from the committed order in the outbox payload.
  delete realtimeEvent.customerId;
  const customerId = eventData.order?.customerId;
  if (typeof customerId === 'string' && customerId.trim().length > 0) {
    realtimeEvent.customerId = customerId;
  }

  return realtimeEvent;
}
