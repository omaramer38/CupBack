import { customerPhoneLookupVariants } from '../services/phone-normalization.service.js';
import { randomUUID } from 'node:crypto';
import { JOB_PRIORITY } from './priority.js';

const DEFAULT_BATCH_SIZE = 250;

const RUNTIME_ORDER_UPDATE = `WITH picked AS (
  SELECT record_id,
         payload #>> '{value,cafeId}' AS "cafeId",
         payload #>> '{value,id}' AS "orderId",
         payload #>> '{value,customerPhone}' AS "customerPhone"
  FROM runtime_records
  WHERE collection = 'orders'
    AND payload @> $1::jsonb
    AND payload #>> '{value,customerName}' IS DISTINCT FROM $2
  LIMIT $3
)
UPDATE runtime_records AS target
SET payload = jsonb_set(
  jsonb_set(
    jsonb_set(target.payload, '{value,customerName}', to_jsonb($2::text), TRUE),
    '{value,customer}', to_jsonb($2::text), TRUE
  ),
  '{value,customerEn}', to_jsonb($2::text), TRUE
)
FROM picked
WHERE target.collection = 'orders' AND target.record_id = picked.record_id
RETURNING picked."cafeId" AS "cafeId", picked."orderId" AS "orderId",
          picked."customerPhone" AS "customerPhone"`;

const ORDER_ID_UPDATE = `
  UPDATE orders
  SET "customerName" = $2, "updatedAt" = NOW()
  WHERE id = ANY($1::text[])
  RETURNING "cafeId" AS "cafeId"
`;

const SNAPSHOT_UPDATES = [
  RUNTIME_ORDER_UPDATE,
  `WITH picked AS (
     SELECT id, "cafeId"
     FROM orders
     WHERE "customerPhone" = ANY($1::text[])
       AND "customerName" IS DISTINCT FROM $2
     ORDER BY "createdAt" ASC, id ASC
     LIMIT $3
   )
   UPDATE orders AS target
   SET "customerName" = $2, "updatedAt" = NOW()
   FROM picked
   WHERE target.id = picked.id
   RETURNING picked."cafeId" AS "cafeId"`,
  `WITH picked AS (
     SELECT id, cafe_id
     FROM cafe_order_records
     WHERE customer_phone = ANY($1::text[])
       AND customer_name IS DISTINCT FROM $2
     ORDER BY created_at ASC, id ASC
     LIMIT $3
   )
   UPDATE cafe_order_records AS target
   SET customer_name = $2
   FROM picked
   WHERE target.id = picked.id
   RETURNING picked.cafe_id AS "cafeId"`,
  `WITH picked AS (
     SELECT id, "cafeId"
     FROM customers
     WHERE phone = ANY($1::text[])
       AND name IS DISTINCT FROM $2
     ORDER BY id ASC
     LIMIT $3
   )
   UPDATE customers AS target
   SET name = $2, "nameEn" = $2, "updatedAt" = NOW()
   FROM picked
   WHERE target.id = picked.id
   RETURNING picked."cafeId" AS "cafeId"`,
];

export async function propagateCustomerNameToCafeRecords(prisma, {
  customerId,
  eventId,
  phoneNumber,
  fullName,
  batchSize = DEFAULT_BATCH_SIZE,
  waitUntilOrderQueueIdle = async () => {},
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const safeBatchSize = Math.max(1, Math.min(DEFAULT_BATCH_SIZE, Number(batchSize) || DEFAULT_BATCH_SIZE));
  const phones = customerPhoneLookupVariants(phoneNumber);
  const phoneVariants = new Set(phones);
  if (!customerId || !eventId || !fullName || phones.length === 0) {
    throw new TypeError('A customer ID, name, and verified phone number are required.');
  }

  const cafeIds = new Set();
  for (const statement of SNAPSHOT_UPDATES) {
    while (true) {
      await waitUntilOrderQueueIdle();
      const rows = await prisma.$transaction(async (tx) => {
        await tx.$queryRawUnsafe(`
          SELECT set_config('lock_timeout', '100ms', TRUE),
                 set_config('statement_timeout', '1500ms', TRUE)
        `);
        const account = await tx.$queryRawUnsafe(`
          SELECT full_name AS "fullName", phone_number AS "phoneNumber"
          FROM customer_accounts
          WHERE id = $1 AND full_name = $2 AND phone_number = $3
            AND status = 'active' AND deleted_at IS NULL
          FOR SHARE
        `, customerId, fullName, phoneNumber);
        if (!account.length) return null;
        const queryParams = statement === RUNTIME_ORDER_UPDATE
          ? [JSON.stringify({ value: { customerId } }), fullName, safeBatchSize]
          : [[...phoneVariants], fullName, safeBatchSize];
        const updatedRows = await tx.$queryRawUnsafe(statement, ...queryParams);
        if (statement === RUNTIME_ORDER_UPDATE) {
          for (const row of updatedRows) {
            for (const variant of customerPhoneLookupVariants(row.customerPhone)) {
              if (phoneVariants.size >= 1000) break;
              phoneVariants.add(variant);
            }
          }
        }
        const relationalRows = statement === RUNTIME_ORDER_UPDATE && updatedRows.length
          ? await tx.$queryRawUnsafe(
              ORDER_ID_UPDATE,
              updatedRows.map((row) => row.orderId).filter(Boolean),
              fullName,
            )
          : [];
        const touchedCafeIds = [...new Set([...updatedRows, ...relationalRows]
          .map((row) => row.cafeId)
          .filter((cafeId) => typeof cafeId === 'string' && cafeId))];
        if (touchedCafeIds.length) {
          await tx.$executeRawUnsafe(`
            INSERT INTO outbox_events(id, event_type, aggregate_id, priority, payload)
            SELECT event.id, 'customer.profile.name.propagated', cafe.cafe_id, $1,
                   jsonb_build_object('cafeId', cafe.cafe_id, 'action', 'customer_profile_updated')
            FROM unnest($2::text[], $3::text[]) AS cafe(cafe_id, event_id)
            ON CONFLICT(id) DO NOTHING
          `, JOB_PRIORITY.customer, touchedCafeIds, touchedCafeIds.map(() => randomUUID()));
        }
        return updatedRows;
      });
      if (rows === null) return { stale: true, cafeIds: [...cafeIds] };
      for (const row of rows) {
        if (typeof row.cafeId === 'string' && row.cafeId) cafeIds.add(row.cafeId);
      }
      if (rows.length < safeBatchSize) break;
      await sleep(40);
    }
  }
  return { stale: false, cafeIds: [...cafeIds] };
}
