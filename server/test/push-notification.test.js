import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import {
  buildOrderPushPayload,
  shouldSendOrderStatusNotification,
  sendOrderPushNotifications,
} from '../services/push-notification.service.js';
import { isOrderTerminal, canPlaceOrder, validateOrderStatusTransition } from '../services/order-state.service.js';
import { validateCafeReview } from '../services/cafe-review.service.js';

test('builds a stable push payload for preparing orders', () => {
  const payload = buildOrderPushPayload({
    orderId: 'order-123',
    state: 'preparing',
    cafeName: 'مقهى الزيتون',
  });
  assert.equal(payload.notification.title, 'طلبك جاري التحضير');
  assert.equal(payload.notification.body, 'مقهى الزيتون بدأ تجهيز طلبك');
  assert.equal(payload.data.orderId, 'order-123');
  assert.equal(payload.data.state, 'preparing');
  assert.equal(payload.data.screen, 'order_tracking');
});

test('customer status pushes require an actual supported order status transition', () => {
  assert.equal(shouldSendOrderStatusNotification({
    eventType: 'order.updated',
    statusChanged: false,
    order: { state: 'ready' },
  }), false);
  assert.equal(shouldSendOrderStatusNotification({
    eventType: 'order.updated',
    statusChanged: true,
    order: { state: 'ready' },
  }), true);
  assert.equal(shouldSendOrderStatusNotification({
    eventType: 'order.created',
    statusChanged: true,
    order: { state: 'preparing' },
  }), false);
  assert.equal(shouldSendOrderStatusNotification({
    eventType: 'order.updated',
    statusChanged: true,
    order: { state: 'rejected' },
  }), true);
});

test('push delivery targets only devices owned by the order customer ID', async () => {
  const sentTokens = [];
  let sendCalls = 0;
  let queryArgs;
  const result = await sendOrderPushNotifications({
    orderId: 'order-123',
    state: 'ready',
    cafeName: 'Cafe',
    customerId: 'customer-a',
    firebaseAdmin: {
      messaging: () => ({
        async sendEachForMulticast(message) {
          sendCalls++;
          sentTokens.push(...message.tokens);
          assert.deepEqual(message.apns, { payload: { aps: { sound: 'default' } } });
          return { successCount: message.tokens.length, responses: message.tokens.map(() => ({ success: true })) };
        },
      }),
    },
    prismaClient: {
      async $queryRawUnsafe(sql, ...args) {
        assert.match(sql, /customer_id = \$1/);
        assert.doesNotMatch(sql, /customer_phone/);
        queryArgs = args;
        return [{ pushToken: 'customer-a-device-token', deviceId: 'device-a' }];
      },
      async $executeRawUnsafe() {},
    },
  });

  assert.deepEqual(queryArgs, ['customer-a']);
  assert.deepEqual(sentTokens, ['customer-a-device-token']);
  assert.equal(sendCalls, 1);
  assert.deepEqual(result, { sent: 1 });
});

test('invalid token cleanup is scoped to the unchanged device token', async () => {
  const staleToken = 'customer-a-stale-device-token';
  let cleanupArgs;
  const result = await sendOrderPushNotifications({
    orderId: 'order-123',
    state: 'ready',
    customerId: 'customer-a',
    firebaseAdmin: {
      messaging: () => ({
        async sendEachForMulticast() {
          return { successCount: 0, responses: [{ success: false, error: Object.assign(new Error('Unregistered token'), {
            code: 'messaging/registration-token-not-registered',
          }) }] };
        },
      }),
    },
    prismaClient: {
      async $queryRawUnsafe() {
        return [{ pushToken: staleToken, deviceId: 'device-a' }];
      },
      async $executeRawUnsafe(sql, ...args) {
        assert.match(sql, /jsonb_to_recordset/);
        assert.match(sql, /d\.push_token=x\.push_token/);
        cleanupArgs = args;
      },
    },
  });

  assert.deepEqual(cleanupArgs, [JSON.stringify([{ device_id: 'device-a', push_token: staleToken }]), 'customer-a']);
  assert.deepEqual(result, { sent: 0 });
});

test('unrelated not-found errors do not disable customer devices', async () => {
  let cleanupCalled = false;
  const sendError = Object.assign(new Error('Resource not found'), {
    code: 'messaging/not-found',
  });

  await assert.rejects(
    () => sendOrderPushNotifications({
      orderId: 'order-123',
      state: 'ready',
      customerId: 'customer-a',
      firebaseAdmin: {
        messaging: () => ({
        async sendEachForMulticast() {
          return { successCount: 0, responses: [{ success: false, error: sendError }] };
          },
        }),
      },
      prismaClient: {
        async $queryRawUnsafe() {
          return [{ pushToken: 'customer-a-device-token', deviceId: 'device-a' }];
        },
        async $executeRawUnsafe() {
          cleanupCalled = true;
        },
      },
    }),
    (error) => error === sendError,
  );
  assert.equal(cleanupCalled, false);
});

test('push delivery skips orders without a stable customer ID', async () => {
  let queried = false;
  const result = await sendOrderPushNotifications({
    orderId: 'order-123',
    state: 'ready',
    customerPhone: '01012345678',
    prismaClient: {
      async $queryRawUnsafe() {
        queried = true;
        return [];
      },
    },
    firebaseAdmin: { messaging: () => ({ async send() {} }) },
  });

  assert.deepEqual(result, { sent: 0, skipped: 'missing_customer_id' });
  assert.equal(queried, false);
});

test('allows only one non-terminal order for a customer', () => {
  assert.equal(canPlaceOrder([]), true);
  const activeAppOrder = {
    id: '39f03942-8da2-4ce6-b51f-dd7016760e94',
    idempotencyKey: '39f03942-8da2-4ce6-b51f-dd7016760e94',
    state: 'ready',
  };
  assert.equal(canPlaceOrder([activeAppOrder]), false);
  assert.equal(canPlaceOrder([{ ...activeAppOrder, state: 'done' }]), true);
  assert.equal(isOrderTerminal({ state: 'rejected' }), true);
});

test('order status transitions reject backward and terminal-state changes', () => {
  assert.deepEqual(validateOrderStatusTransition('new', 'preparing'), { valid: true });
  assert.deepEqual(validateOrderStatusTransition('preparing', 'ready'), { valid: true });
  assert.deepEqual(validateOrderStatusTransition('ready', 'done'), { valid: true });
  assert.deepEqual(validateOrderStatusTransition('preparing', 'new'), { valid: false, code: 'invalid_transition' });
  assert.deepEqual(validateOrderStatusTransition('done', 'preparing'), { valid: false, code: 'terminal_state' });
  assert.deepEqual(validateOrderStatusTransition('rejected', 'ready'), { valid: false, code: 'terminal_state' });
});

test('accepts completed order reviews with or without an optional comment', () => {
  assert.equal(validateCafeReview({ order: { state: 'done' }, rating: 5, comment: 'Great', customerPhone: '01012345678', orderPhone: '01012345678' }).valid, true);
  assert.equal(validateCafeReview({ order: { state: 'done' }, rating: 5, comment: '', customerPhone: '01012345678', orderPhone: '01012345678' }).valid, true);
  assert.equal(validateCafeReview({ order: { state: 'ready' }, rating: 5, comment: 'Great', customerPhone: '01012345678', orderPhone: '01012345678' }).valid, false);
  assert.equal(validateCafeReview({ order: { state: 'done' }, rating: 0, comment: 'Great', customerPhone: '01012345678', orderPhone: '01012345678' }).valid, false);
});

test('initializes Firebase Admin from server-only service-account configuration', async () => {
  const previousCredential = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
    type: 'service_account',
    project_id: 'cupback-99607',
    private_key_id: 'test-key-id',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    client_email: 'firebase-adminsdk-test@cupback-99607.iam.gserviceaccount.com',
    client_id: '1234567890',
    token_uri: 'https://oauth2.googleapis.com/token',
  });

  try {
    const result = await sendOrderPushNotifications({
      orderId: 'order-123',
      state: 'ready',
      customerId: 'customer-a',
      prismaClient: {
        async $queryRawUnsafe() {
          return [];
        },
      },
    });
    assert.deepEqual(result, { sent: 0, skipped: 'no_devices' });
  } finally {
    if (previousCredential === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = previousCredential;
    const { deleteApp, getApps } = await import('firebase-admin/app');
    await Promise.all(getApps().map((app) => deleteApp(app)));
  }
});

