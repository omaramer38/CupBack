import { getCustomerFromRequest } from '../auth/customer-session.js';
import { normalizeOwnerPhone } from '../auth/security.js';

const CUSTOMER_PHONE_SUFFIX_SQL = `
  right(
    regexp_replace(
      COALESCE(r.payload #>> '{value,customerPhone}', r.payload #>> '{value,phone}'),
      '[^0-9]',
      '',
      'g'
    ),
    9
  )
`;

function customerOrderResponse(order, cafeId, cafeName) {
  return {
    id: order.id,
    cafeId: cafeId || order.cafeId,
    cafeName: cafeName || order.cafeName,
    state: order.state,
    status: order.status,
    orderType: order.orderType,
    total: order.total,
    amount: order.amount,
    subtotal: order.subtotal,
    discount: order.discount,
    createdAt: order.createdAt,
    completedAt: order.completedAt || null,
    items: order.items,
    itemsDetails: order.itemsDetails,
    customerNotes: order.customerNotes,
    rejectionReason: order.rejectionReason,
  };
}

export async function getCustomerOrderById(queryRaw, orderId, customerId) {
  const cleanOrderId = typeof orderId === 'string'
    ? orderId.trim().replace(/^#/, '')
    : '';
  if (!cleanOrderId || typeof customerId !== 'string' || !customerId) return null;

  const rows = await queryRaw(`
    SELECT
      r.payload->'value' AS "order",
      COALESCE(r.payload #>> '{value,cafeId}', split_part(r.record_id, ':', 1)) AS "cafeId",
      COALESCE(r.payload #>> '{value,cafeName}', c.payload #>> '{name}') AS "cafeName"
    FROM runtime_records r
    LEFT JOIN runtime_records c
      ON c.collection = 'cafes'
      AND c.record_id = COALESCE(r.payload #>> '{value,cafeId}', split_part(r.record_id, ':', 1))
    WHERE r.collection = 'orders'
      AND r.payload @> jsonb_build_object('value', jsonb_build_object('id', $1))
      AND r.payload #>> '{value,customerId}' = $2
    LIMIT 1
  `, cleanOrderId, customerId);
  const row = rows[0];
  return row ? customerOrderResponse(row.order, row.cafeId, row.cafeName) : null;
}

export async function authorizeCustomerOrderRead(
  req,
  customerAuthService,
  resolveOrder,
  orderId,
) {
  const customer = await getCustomerFromRequest(req, customerAuthService);
  if (!customer) return { status: 401, order: null };
  const order = await resolveOrder(orderId, customer.id);
  return order
    ? { status: 200, order }
    : { status: 404, order: null };
}

export function getCustomerOrderFromMemory(cafes, orderId, customerId) {
  const cleanOrderId = typeof orderId === 'string'
    ? orderId.trim().replace(/^#/, '')
    : '';
  if (!cleanOrderId || typeof customerId !== 'string' || !customerId) return null;

  for (const [cafeId, cafe] of Object.entries(cafes || {})) {
    const order = cafe.orders?.find((item) =>
      String(item.id).replace(/^#/, '') === cleanOrderId &&
      item.customerId === customerId,
    );
    if (order) return customerOrderResponse(order, cafeId, cafe.name);
  }
  return null;
}

export async function getCustomerOrderHistory(queryRaw, customerPhone, customerId = null) {
  const phone = normalizeOwnerPhone(customerPhone);
  if (!phone) return [];
  const ownershipSql = customerId
    ? `(
        r.payload @> jsonb_build_object('value', jsonb_build_object('customerId', $2::text))
        OR (
          NULLIF(r.payload #>> '{value,customerId}', '') IS NULL
          AND ${CUSTOMER_PHONE_SUFFIX_SQL} = right($1, 9)
        )
      )`
    : `${CUSTOMER_PHONE_SUFFIX_SQL} = right($1, 9)`;

  const rows = await queryRaw(`
    SELECT
      r.payload->'value' AS "order",
      COALESCE(r.payload #>> '{value,cafeId}', split_part(r.record_id, ':', 1)) AS "cafeId",
      COALESCE(r.payload #>> '{value,cafeName}', c.payload #>> '{name}') AS "cafeName"
    FROM runtime_records r
    LEFT JOIN runtime_records c
      ON c.collection = 'cafes'
      AND c.record_id = COALESCE(r.payload #>> '{value,cafeId}', split_part(r.record_id, ':', 1))
    WHERE r.collection = 'orders'
      AND ${ownershipSql}
    ORDER BY r.payload #>> '{value,createdAt}' DESC
    LIMIT 2
  `, phone, ...(customerId ? [customerId] : []));

  return rows.map(({ order, cafeId, cafeName }) => ({
    id: order.id,
    cafeId,
    cafeName: cafeName || order.cafeName,
    state: order.state,
    status: order.status,
    orderType: order.orderType,
    total: order.total,
    amount: order.amount,
    createdAt: order.createdAt,
    completedAt: order.completedAt || null,
    items: order.items,
  }));
}

export async function getCustomerOrderSnapshot(queryRaw, customerPhone, customerId = null) {
  const phone = normalizeOwnerPhone(customerPhone);
  if (!phone) return { history: [], loyaltySummary: [] };
  const ownershipSql = customerId
    ? `(
        r.payload @> jsonb_build_object('value', jsonb_build_object('customerId', $2::text))
        OR (
          NULLIF(r.payload #>> '{value,customerId}', '') IS NULL
          AND ${CUSTOMER_PHONE_SUFFIX_SQL} = right($1, 9)
        )
      )`
    : `${CUSTOMER_PHONE_SUFFIX_SQL} = right($1, 9)`;

  const rows = await queryRaw(`
    WITH customer_orders AS MATERIALIZED (
      SELECT
        r.payload->'value' AS "order",
        COALESCE(r.payload #>> '{value,cafeId}', split_part(r.record_id, ':', 1)) AS "cafeId",
        COALESCE(r.payload #>> '{value,cafeName}', c.payload #>> '{name}') AS "cafeName"
      FROM runtime_records r
      LEFT JOIN runtime_records c
        ON c.collection = 'cafes'
        AND c.record_id = COALESCE(r.payload #>> '{value,cafeId}', split_part(r.record_id, ':', 1))
      WHERE r.collection = 'orders'
        AND ${ownershipSql}
    ), recent_orders AS (
      SELECT *
      FROM customer_orders
      ORDER BY "order"->>'createdAt' DESC
      LIMIT 2
    ), loyalty AS (
      SELECT
        cu."cafeId",
        MAX(COALESCE(cu."stampsCount", 0))::int AS "orderCount"
      FROM customers cu
      WHERE right(regexp_replace(COALESCE(cu.phone, ''), '[^0-9]', '', 'g'), 9) = right($1, 9)
        AND NOT EXISTS (
          SELECT 1 FROM cafe_suspensions cs
          WHERE cs.cafe_id = cu."cafeId" AND cs.lifted_at IS NULL
        )
      GROUP BY cu."cafeId"
    )
    SELECT
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'order', recent_orders."order",
          'cafeId', recent_orders."cafeId",
          'cafeName', recent_orders."cafeName"
        ) ORDER BY recent_orders."order"->>'createdAt' DESC)
        FROM recent_orders
      ), '[]'::jsonb) AS history,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'cafeId', loyalty."cafeId",
          'orderCount', loyalty."orderCount"
        ))
        FROM loyalty
      ), '[]'::jsonb) AS "loyaltySummary"
  `, phone, ...(customerId ? [customerId] : []));

  const row = rows[0] || {};
  const parseJson = (value) => typeof value === 'string' ? JSON.parse(value) : value;
  const history = (parseJson(row.history) || []).map(({ order, cafeId, cafeName }) =>
    customerOrderResponse(order, cafeId, cafeName),
  );
  return {
    history,
    loyaltySummary: parseJson(row.loyaltySummary) || [],
  };
}

export async function getCustomerActiveOrder(queryRaw, customerPhone, customerId = null) {
  const phone = normalizeOwnerPhone(customerPhone);
  if (!phone) return null;
  const ownershipSql = customerId
    ? `(
        NULLIF(r.payload #>> '{value,customerId}', '') = $2
        OR (
          NULLIF(r.payload #>> '{value,customerId}', '') IS NULL
          AND ${CUSTOMER_PHONE_SUFFIX_SQL} = right($1, 9)
        )
      )`
    : `${CUSTOMER_PHONE_SUFFIX_SQL} = right($1, 9)`;

  const rows = await queryRaw(`
    SELECT r.payload->'value' AS "order"
    FROM runtime_records r
    WHERE r.collection = 'orders'
      AND ${ownershipSql}
      AND COALESCE(r.payload #>> '{value,orderType}', '') <> 'pos'
      AND NULLIF(r.payload #>> '{value,idempotencyKey}', '') IS NOT NULL
      AND COALESCE(r.payload #>> '{value,id}', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      AND lower(COALESCE(r.payload #>> '{value,state}', '')) NOT IN ('done', 'completed', 'rejected', 'cancelled')
      AND COALESCE(r.payload #>> '{value,status}', '') NOT IN ('مكتمل', 'مرفوض', 'ملغي')
    ORDER BY r.payload #>> '{value,createdAt}' DESC
    LIMIT 1
  `, phone, ...(customerId ? [customerId] : []));

  return rows[0]?.order || null;
}
