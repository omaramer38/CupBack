import { prisma } from '../storage/runtime-store.js';

let firebaseAdmin = null;
const INVALID_FCM_TOKEN_CODES = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered',
]);

function isInvalidFcmRegistrationToken(error) {
  const code = error?.errorInfo?.code || error?.code || '';
  if (INVALID_FCM_TOKEN_CODES.has(code)) return true;

  // Firebase Admin reports malformed registration tokens as invalid-argument.
  // Only disable the device when Firebase explicitly identifies the token as
  // invalid; invalid-argument can also describe a malformed message payload.
  return code === 'messaging/invalid-argument' &&
    /registration token is not a valid fcm registration token/i.test(error?.message || '');
}

export async function getFirebaseAdmin() {
  if (firebaseAdmin) return firebaseAdmin;
  const credentialJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS && !credentialJson) return null;
  const [appSdk, messagingSdk] = await Promise.all([
    import('firebase-admin/app'),
    import('firebase-admin/messaging'),
  ]);
  let app = appSdk.getApps().find((registeredApp) => registeredApp.name === '[DEFAULT]');
  if (!app) {
    if (credentialJson) {
      const credential = JSON.parse(credentialJson);
      app = appSdk.initializeApp({
        credential: appSdk.cert(credential),
      });
    } else {
      app = appSdk.initializeApp({
        credential: appSdk.applicationDefault(),
      });
    }
  }
  const messaging = messagingSdk.getMessaging(app);
  firebaseAdmin = { messaging: () => messaging };
  return firebaseAdmin;
}

export function buildOrderPushPayload({ orderId, state, cafeName }) {
  const normalizedCafe = cafeName?.trim() || 'المقهى';
  if (state === 'preparing') {
    return {
      notification: {
        title: 'طلبك جاري التحضير',
        body: `${normalizedCafe} بدأ تجهيز طلبك`,
      },
      data: { orderId: String(orderId), state: 'preparing', screen: 'order_tracking' },
    };
  }
  if (state === 'ready') {
    return {
      notification: {
        title: 'طلبك جاهز للاستلام',
        body: `طلبك من ${normalizedCafe} جاهز الآن`,
      },
      data: { orderId: String(orderId), state: 'ready', screen: 'order_tracking' },
    };
  }
  if (state === 'rejected') {
    return {
      notification: {
        title: 'تم رفض طلبك',
        body: `${normalizedCafe} اعتذر عن تنفيذ طلبك`,
      },
      data: { orderId: String(orderId), state: 'rejected', screen: 'order_tracking' },
    };
  }
  return {
    notification: {
      title: 'تم استلام طلبك',
      body: `تم إكمال طلبك من ${normalizedCafe}`,
    },
    data: { orderId: String(orderId), state: 'done', screen: 'order_tracking' },
  };
}

export function shouldSendOrderStatusNotification(event = {}) {
  return event.eventType === 'order.updated' &&
    event.statusChanged === true &&
    ['preparing', 'ready', 'done', 'rejected'].includes(event.order?.state);
}

export async function sendOrderPushNotifications({
  orderId,
  state,
  cafeName,
  customerId,
  firebaseAdmin,
  prismaClient = prisma,
}) {
  if (typeof customerId !== 'string' || !customerId) {
    return { sent: 0, skipped: 'missing_customer_id' };
  }
  const admin = firebaseAdmin || await getFirebaseAdmin();
  if (!admin) return { sent: 0, skipped: 'firebase_not_configured' };

  const devices = await prismaClient.$queryRawUnsafe(
    `SELECT push_token AS "pushToken", device_id AS "deviceId"
     FROM customer_push_devices
     WHERE customer_id = $1
       AND enabled = true
     LIMIT 20`,
    customerId,
  );
  if (!devices.length) return { sent: 0, skipped: 'no_devices' };

  const payload = buildOrderPushPayload({ orderId, state, cafeName });
  const result = await admin.messaging().sendEachForMulticast({
    tokens: devices.map((device) => device.pushToken),
    notification: payload.notification,
    data: payload.data,
    android: {
      priority: 'high',
      ttl: 86400,
      notification: { channelId: 'cupback_order_updates', priority: 'max', sound: 'default' },
    },
    apns: { payload: { aps: { sound: 'default' } } },
  });
  let sent = result.successCount || 0;
  let firstUnexpectedError = null;
  const invalidDevices = [];
  result.responses.forEach((response, index) => {
    if (response.success) return;
    const error = response.error;
    if (isInvalidFcmRegistrationToken(error)) {
      invalidDevices.push({ device_id: devices[index].deviceId, push_token: devices[index].pushToken });
    } else if (!firstUnexpectedError) {
      firstUnexpectedError = error;
    }
  });
  if (invalidDevices.length) {
    await prismaClient.$executeRawUnsafe(`
      UPDATE customer_push_devices d
      SET enabled=false, updated_at=NOW()
      FROM jsonb_to_recordset($1::jsonb) AS x(device_id text, push_token text)
      WHERE d.device_id=x.device_id AND d.customer_id=$2 AND d.push_token=x.push_token
    `, JSON.stringify(invalidDevices), customerId);
  }
  if (sent === 0 && firstUnexpectedError) {
    throw firstUnexpectedError;
  }
  return { sent };
}
