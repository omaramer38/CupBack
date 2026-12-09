import { customerPhoneLookupVariants } from './phone-normalization.service.js';

/**
 * Serializes concurrent checkouts for the same customer phone inside a PostgreSQL transaction
 * so two simultaneous devices/requests with different idempotencyKeys can never create two active orders.
 */
export async function assertSingleActiveOrderAtomically(
  tx,
  { customerPhone, enforceSingleActiveOrder = true } = {},
) {
  if (!enforceSingleActiveOrder) return;
  const rawPhone = typeof customerPhone === 'string' ? customerPhone.trim() : '';
  if (!rawPhone) return;

  const phoneVariants = customerPhoneLookupVariants(rawPhone);
  const lookupPhones = phoneVariants.length ? phoneVariants : [rawPhone];
  const lockKey = [...new Set(lookupPhones)].sort().join(',');

  await tx.$queryRawUnsafe(
    `SELECT pg_advisory_xact_lock(hashtext('active_order'), hashtext($1))::text AS acquired`,
    lockKey,
  );

  const activeRows = await tx.$queryRawUnsafe(
    `SELECT 1 FROM orders
     WHERE "customerPhone" = ANY($1::text[])
       AND COALESCE("orderType", '') <> 'pos'
       AND NULLIF("idempotencyKey", '') IS NOT NULL
       AND id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
       AND status IN ('new', 'preparing', 'ready')
     LIMIT 1`,
    lookupPhones,
  );
  if (activeRows.length > 0) {
    throw Object.assign(
      new Error('لديك طلب نشط حاليًا. استلم الطلب أولًا قبل إنشاء طلب جديد.'),
      { statusCode: 409, code: 'active_order_exists' },
    );
  }
}

/**
 * Acquires deterministic advisory locks inside the checkout transaction for both:
 * 1) Global offer usage cap (`maxUses`), and
 * 2) Per-customer offer cap (`maxPerUser`).
 * Fixed lock order prevents deadlocks across concurrent requests.
 */
export async function assertOfferUsageLimitsAtomically(
  tx,
  { cafeId, offerId, customerPhone, offerMaxUses = 0, offerMaxPerUser = 0 } = {},
) {
  if (!offerId) return;
  const maxUses = Number(offerMaxUses || 0);
  const maxPerUser = Number(offerMaxPerUser || 0);

  if (maxUses > 0) {
    await tx.$queryRawUnsafe(
      'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))::text AS acquired',
      String(cafeId),
      `offer_global:${offerId}`,
    );
    const globalUsageRows = await tx.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS count FROM orders
       WHERE "cafeId" = $1 AND "offerId" = $2 AND status <> 'rejected'`,
      cafeId,
      offerId,
    );
    if (Number(globalUsageRows[0]?.count || 0) >= maxUses) {
      throw Object.assign(
        new Error('انتهى الحد الأقصى الإجمالي لاستخدام هذا العرض.'),
        { statusCode: 409, isOfferValidationError: true },
      );
    }
  }

  if (maxPerUser > 0 && customerPhone) {
    const phoneVariants = customerPhoneLookupVariants(customerPhone);
    const lookupPhones = phoneVariants.length ? phoneVariants : [customerPhone];
    await tx.$queryRawUnsafe(
      'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))::text AS acquired',
      String(cafeId),
      `offer:${offerId}:${[...new Set(lookupPhones)].sort().join(',')}`,
    );
    const usageRows = await tx.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS count FROM orders
       WHERE "cafeId" = $1 AND "offerId" = $2 AND "customerPhone" = ANY($3::text[])
         AND COALESCE(status, 'new') NOT IN ('cancelled', 'canceled', 'rejected')`,
      cafeId,
      offerId,
      lookupPhones,
    );
    if (Number(usageRows[0]?.count || 0) >= maxPerUser) {
      throw Object.assign(
        new Error('لقد وصلت للحد الأقصى لاستخدام هذا العرض.'),
        { statusCode: 409, isOfferValidationError: true },
      );
    }
  }
}
