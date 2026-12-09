import { getCustomerFromRequest } from '../auth/customer-session.js';

export const CUSTOMER_PUSH_DEVICE_ID_PATTERN = /^[a-zA-Z0-9_-]{8,128}$/;

function response(status, error) {
  return {
    status,
    body: { success: false, error },
  };
}

export async function registerCustomerPushDeviceFromRequest({
  req,
  customerAuthService,
  readBody,
  body,
  queryRaw,
  allowRate,
}) {
  const customer = await getCustomerFromRequest(req, customerAuthService);
  if (!customer) return response(401, 'Customer authentication is required.');
  if (!await allowRate(req, `push-register:${customer.id}`, 12, 60_000)) {
    return response(429, 'محاولات تسجيل كثيرة.');
  }

  const input = readBody ? await readBody() : body || {};
  const deviceId = typeof input.deviceId === 'string' ? input.deviceId.trim() : '';
  const pushToken = typeof input.pushToken === 'string' ? input.pushToken.trim() : '';
  const platform = typeof input.platform === 'string'
    ? input.platform.trim().toLowerCase()
    : 'android';
  if (!CUSTOMER_PUSH_DEVICE_ID_PATTERN.test(deviceId) || pushToken.length < 20 || pushToken.length > 4096) {
    return response(400, 'بيانات جهاز الإشعارات غير صالحة.');
  }

  let rows;
  try {
    rows = await queryRaw(`
      INSERT INTO customer_push_devices(
        device_id,customer_id,customer_phone,push_token,platform,enabled,last_seen_at,updated_at
      )
      VALUES($1,$2,$3,$4,$5,true,NOW(),NOW())
      ON CONFLICT(device_id) DO UPDATE SET
        customer_id=EXCLUDED.customer_id,
        customer_phone=EXCLUDED.customer_phone,
        push_token=EXCLUDED.push_token,
        platform=EXCLUDED.platform,
        enabled=true,
        last_seen_at=NOW(),
        updated_at=NOW()
      WHERE customer_push_devices.customer_id=EXCLUDED.customer_id
        AND customer_push_devices.customer_id IS NOT NULL
      RETURNING device_id AS "deviceId"
    `, deviceId, customer.id, customer.phoneNumber, pushToken, platform);
  } catch (error) {
    if (error?.code === '23505') {
      return response(409, 'جهاز الإشعارات أو رمزه مسجل لحساب آخر.');
    }
    throw error;
  }

  if (!rows.length) return response(409, 'لا يمكن نقل ملكية جهاز الإشعارات أو المطالبة بجهاز غير مرتبط.');
  return { status: 200, body: { success: true } };
}

export async function deleteCustomerPushDeviceFromRequest({
  req,
  customerAuthService,
  deviceId,
  queryRaw,
  allowRate,
}) {
  const customer = await getCustomerFromRequest(req, customerAuthService);
  if (!customer) return response(401, 'Customer authentication is required.');
  if (!await allowRate(req, `push-delete:${customer.id}`, 12, 60_000)) {
    return response(429, 'محاولات حذف كثيرة.');
  }
  if (!CUSTOMER_PUSH_DEVICE_ID_PATTERN.test(deviceId)) return response(404, 'جهاز الإشعارات غير موجود.');

  const rows = await queryRaw(
    'DELETE FROM customer_push_devices WHERE device_id = $1 AND customer_id = $2 RETURNING device_id',
    deviceId,
    customer.id,
  );
  if (!rows.length) return response(404, 'جهاز الإشعارات غير موجود.');
  return { status: 200, body: { success: true } };
}
