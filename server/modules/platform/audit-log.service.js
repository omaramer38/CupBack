import { prisma as defaultPrisma } from '../../storage/runtime-store.js';

function extractClientIp(req) {
  const forwarded = req?.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim().slice(0, 45);
  }
  const remote = req?.socket?.remoteAddress || req?.connection?.remoteAddress || null;
  return remote ? String(remote).slice(0, 45) : null;
}

export async function recordAdminAudit({
  actorAdminId = null,
  cafeId = null,
  action,
  resourceType,
  resourceId,
  oldValues = null,
  newValues = null,
  req = null,
  prisma = defaultPrisma,
} = {}) {
  if (!action || !resourceType || !resourceId) return false;
  try {
    const ipAddress = extractClientIp(req);
    const userAgent = typeof req?.headers?.['user-agent'] === 'string'
      ? req.headers['user-agent'].slice(0, 500)
      : null;
    const enrichedNew = newValues && typeof newValues === 'object'
      ? { ...newValues, _adminId: actorAdminId || null }
      : { value: newValues ?? null, _adminId: actorAdminId || null };

    await prisma.$executeRawUnsafe(`
      INSERT INTO audit_logs (
        actor_user_id, cafe_id, action, resource_type, resource_id,
        old_values, new_values, ip_address, user_agent, created_at
      ) VALUES (NULL, $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, NOW())
    `,
    cafeId ? String(cafeId) : null,
    String(action).slice(0, 100),
    String(resourceType).slice(0, 100),
    String(resourceId).slice(0, 100),
    oldValues ? JSON.stringify(oldValues) : null,
    JSON.stringify(enrichedNew),
    ipAddress,
    userAgent);
    return true;
  } catch (err) {
    console.warn('[AdminAudit] Failed to write audit_logs:', err.message);
    return false;
  }
}

export async function listAdminAuditLogs({ action = null, cafeId = null, limit = 20, offset = 0, prisma = defaultPrisma } = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20));
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
  const params = [];
  const clauses = [];

  if (action && action !== 'ALL') {
    params.push(String(action).trim());
    clauses.push(`al.action = $${params.length}`);
  }
  if (cafeId && cafeId !== 'ALL') {
    params.push(String(cafeId).trim());
    clauses.push(`al.cafe_id = $${params.length}`);
  }
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  params.push(safeLimit, safeOffset);

  return prisma.$queryRawUnsafe(`
    SELECT
      al.id::text AS id,
      al.cafe_id AS "cafeId",
      c.name AS "cafeName",
      al.action,
      al.resource_type AS "resourceType",
      al.resource_id AS "resourceId",
      al.old_values AS "oldValues",
      al.new_values AS "newValues",
      al.ip_address AS "ipAddress",
      al.created_at AS "createdAt"
    FROM audit_logs al
    LEFT JOIN cafes c ON c.id = al.cafe_id
    ${whereSql}
    ORDER BY al.created_at DESC
    LIMIT $${params.length - 1} OFFSET $${params.length}
  `, ...params);
}

export async function globalPlatformSearch({ query, prisma = defaultPrisma } = {}) {
  const q = typeof query === 'string' ? query.trim() : '';
  if (q.length < 3) {
    return { cafes: [], invoices: [], payments: [], campaigns: [] };
  }
  const escapedQuery = q.slice(0, 80).replace(/[\\%_]/g, '\\$&');
  const pattern = `%${escapedQuery}%`;

  const [cafes, invoices, payments, campaigns] = await Promise.all([
    prisma.$queryRawUnsafe(`
      SELECT id, name AS "nameAr", "nameEn", phone
      FROM cafes
      WHERE name ILIKE $1 OR "nameEn" ILIKE $1 OR phone ILIKE $1 OR id ILIKE $1
      ORDER BY name ASC LIMIT 5
    `, pattern).catch(() => []),
    prisma.$queryRawUnsafe(`
      SELECT i.id, i.invoice_number AS "invoiceNumber", i.cafe_id AS "cafeId", c.name AS "cafeName",
             i.total_due_piasters::numeric / 100 AS "totalDue", i.status
      FROM platform_invoices i
      JOIN cafes c ON c.id = i.cafe_id
      WHERE i.invoice_number ILIKE $1 OR c.name ILIKE $1
      ORDER BY i.period_start DESC LIMIT 5
    `, pattern).catch(() => []),
    prisma.$queryRawUnsafe(`
      SELECT p.id, p.receipt_number AS "receiptNumber", p.cafe_id AS "cafeId", c.name AS "cafeName",
             p.amount_piasters::numeric / 100 AS amount, COALESCE(p.is_reversed, FALSE) AS "isReversed"
      FROM platform_payments p
      JOIN cafes c ON c.id = p.cafe_id
      WHERE p.receipt_number ILIKE $1 OR p.transaction_reference ILIKE $1 OR c.name ILIKE $1
      ORDER BY p.collected_at DESC LIMIT 5
    `, pattern).catch(() => []),
    prisma.$queryRawUnsafe(`
      SELECT mc.id, mc.title, mc.cafe_id AS "cafeId", c.name AS "cafeName", mc.status
      FROM marketing_campaigns mc
      JOIN cafes c ON c.id = mc.cafe_id
      WHERE mc.title ILIKE $1 OR mc.title_en ILIKE $1 OR c.name ILIKE $1
      ORDER BY mc.created_at DESC LIMIT 5
    `, pattern).catch(() => []),
  ]);

  return { cafes, invoices, payments, campaigns };
}
