import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSseReconnectDelayMs,
  subscribeToRealtimeEvents,
} from '../src/utils/api.js';

test('computeSseReconnectDelayMs uses exponential backoff with jitter capped at 30s + jitter', () => {
  assert.equal(computeSseReconnectDelayMs(0, () => 0.25), 1250);
  assert.equal(computeSseReconnectDelayMs(1, () => 0.5), 2500);
  assert.equal(computeSseReconnectDelayMs(2, () => 0.1), 4100);
  assert.equal(computeSseReconnectDelayMs(3, () => 0), 8000);
  assert.equal(computeSseReconnectDelayMs(5, () => 0.999), 30999);
  assert.equal(computeSseReconnectDelayMs(10, () => 0), 30000);
});

test('subscribeToRealtimeEvents does not call close() inside onerror when native EventSource is reconnecting', () => {
  const created = [];
  class FakeEventSource {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    constructor(url, opts) {
      this.url = url;
      this.opts = opts;
      this.readyState = FakeEventSource.CONNECTING;
      this.closeCalls = 0;
      this.listeners = new Map();
      created.push(this);
    }
    addEventListener(type, fn) {
      this.listeners.set(type, fn);
    }
    close() {
      this.closeCalls += 1;
      this.readyState = FakeEventSource.CLOSED;
    }
  }

  let sessionChecks = 0;
  const received = [];
  const unsubscribe = subscribeToRealtimeEvents((evt) => received.push(evt), {
    EventSource: FakeEventSource,
    url: 'http://localhost:3000/api/events',
    checkSession: async () => { sessionChecks += 1; },
    random: () => 0.5,
  });

  assert.equal(created.length, 1);
  const es = created[0];
  es.readyState = FakeEventSource.CONNECTING;
  es.onerror();

  assert.equal(es.closeCalls, 0, 'onerror must not close EventSource while CONNECTING so Last-Event-ID is preserved');
  assert.equal(sessionChecks, 1);
  assert.equal(created.length, 1);

  es.listeners.get('resync')({ data: JSON.stringify({ reason: 'outside_time_window' }) });
  assert.deepEqual(received, [{ reason: 'outside_time_window', type: 'resync' }]);

  unsubscribe();
  assert.equal(es.closeCalls, 1);
});

test('subscribeToRealtimeEvents reconnects with exponential backoff + jitter when EventSource is CLOSED', async () => {
  const created = [];
  const scheduledDelays = [];
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const timers = new Map();
  let nextId = 1;

  globalThis.setTimeout = (fn, delay) => {
    const id = nextId++;
    scheduledDelays.push(delay);
    timers.set(id, fn);
    return id;
  };
  globalThis.clearTimeout = (id) => {
    timers.delete(id);
  };

  class FakeEventSource {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSED = 2;
    constructor(url) {
      this.url = url;
      this.readyState = FakeEventSource.CLOSED;
      created.push(this);
    }
    addEventListener() {}
    close() {}
  }

  let unsubscribe = () => {};
  try {
    unsubscribe = subscribeToRealtimeEvents(() => {}, {
      EventSource: FakeEventSource,
      url: 'http://localhost:3000/api/events',
      checkSession: async () => {},
      random: () => 0.25,
    });

    assert.equal(created.length, 1);
    created[0].onerror();
    assert.deepEqual(scheduledDelays, [1250]);

    const firstCb = [...timers.values()][0];
    timers.clear();
    firstCb();
    assert.equal(created.length, 2);

    created[1].onerror();
    assert.deepEqual(scheduledDelays, [1250, 2250]);

    const secondCb = [...timers.values()][0];
    timers.clear();
    secondCb();
    assert.equal(created.length, 3);

    // onopen resets exponential backoff counter
    created[2].onopen();
    created[2].onerror();
    assert.deepEqual(scheduledDelays, [1250, 2250, 1250]);
  } finally {
    unsubscribe();
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test('subscribeToRealtimeEvents checkpoints lastEventTs alongside seq, sends both on reconnect, and dedupes by seq', () => {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  const timers = new Map();
  let nextId = 1;
  globalThis.setTimeout = (fn) => {
    const id = nextId++;
    timers.set(id, fn);
    return id;
  };
  globalThis.clearTimeout = (id) => timers.delete(id);

  const created = [];
  const delivered = [];
  class FakeEventSource {
    static CLOSED = 2;
    constructor(url) {
      this.url = url;
      this.readyState = 2;
      created.push(this);
    }
    addEventListener() {}
    close() {}
  }

  let unsubscribe = () => {};
  try {
    unsubscribe = subscribeToRealtimeEvents((data) => delivered.push(data), {
      EventSource: FakeEventSource,
      url: 'http://localhost:3000/api/events',
      checkSession: async () => {},
      random: () => 0,
    });

    // Client receives seq 102 with createdAt first
    created[0].onmessage({
      lastEventId: '102',
      data: JSON.stringify({ orderId: 'ord_t2', createdAt: '2026-12-09T17:30:00.000Z' }),
    });
    assert.equal(delivered.length, 1);

    // Reconnect after CLOSED passes lastEventId=102 and lastEventTs
    created[0].onerror();
    const cb = [...timers.values()][0];
    timers.clear();
    cb();
    assert.equal(created.length, 2);
    assert.match(created[1].url, /lastEventId=102/);
    assert.match(created[1].url, /lastEventTs=2026-12-09T17%3A30%3A00\.000Z/);

    // Replay returns out-of-order T1 (101) and duplicate T2 (102): 101 delivered, 102 deduped
    created[1].onmessage({
      lastEventId: '101',
      data: JSON.stringify({ orderId: 'ord_t1', createdAt: '2026-12-09T17:29:59.000Z' }),
    });
    created[1].onmessage({
      lastEventId: '102',
      data: JSON.stringify({ orderId: 'ord_t2', createdAt: '2026-12-09T17:30:00.000Z' }),
    });
    assert.deepEqual(delivered.map((d) => d.orderId), ['ord_t2', 'ord_t1']);
  } finally {
    unsubscribe();
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});
