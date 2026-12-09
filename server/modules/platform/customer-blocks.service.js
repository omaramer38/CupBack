import { createHash, randomUUID } from 'crypto';
import { prisma as defaultPrisma } from '../../storage/runtime-store.js';
import {
  getCachedPlatformData,
  getPlatformCacheVersion,
  invalidatePlatformCache,
} from '../../storage/platform-cache.js';
import { canonicalizeEgyptianPhone, customerPhoneLookupVariants } from '../../services/phone-normalization.service.js';

const BLOCK_CACHE_TTL_SECONDS = 300;
const HIGH_RISK_CACHE_NAMESPACE = 'cust_high_risk';
const HIGH_RISK_CACHE_TTL_SECONDS = 45;
const MAX_FALLBACK_BLOCKS = 500;
const memoryFallbackBlocks = new Map();

export async function invalidateHighRiskModerationCache() {
  await invalidatePlatformCache(`${HIGH_RISK_CACHE_NAMESPACE}:*`);
}

export function normalizeBlockPhoneKey(rawPhone) {
  if (typeof rawPhone !== 'string') return '';
  const trimmed = rawPhone.trim();
  if (!trimmed) return '';
  const canonical = canonicalizeEgyptianPhone(trimmed);
  if (canonical) return canonical;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 20) return '';
  return digits.slice(-12);
}

function resolveLookupVariants(rawPhone) {
  const trimmed = typeof rawPhone === 'string' ? rawPhone.trim() : '';
  const variants = new Set(customerPhoneLookupVariants(trimmed));
  if (trimmed) variants.add(trimmed);
  const canonical = canonicalizeEgyptianPhone(trimmed);
  if (canonical) variants.add(canonical);
  return [...variants];
}

function getBlockCacheKey(phoneKey) {
  return `cust_block:${phoneKey}`;
}

export async function isCustomerPhoneBlocked(rawPhone, { prisma = defaultPrisma, useCache = true } = {}) {
  const phoneKey = normalizeBlockPhoneKey(String(rawPhone || ''));
  if (!phoneKey) return { blocked: false, reason: null, phoneKey: '' };

  if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== 'postgres') {
    const entry = memoryFallbackBlocks.get(phoneKey);
    return entry
      ? { blocked: true, reason: entry.reason, phoneKey }
      : { blocked: false, reason: null, phoneKey };
  }

  const loader = async () => {
    try {
      const rows = await prisma.$queryRawUnsafe(
        `SELECT reason, blocked_by_admin_id AS "blockedByAdminId", created_at AS "createdAt"
         FROM platform_customer_blocks
         WHERE phone_key = $1 AND is_active = TRUE
         LIMIT 1`,
        phoneKey,
      );
      if (rows.length > 0) {
        return {
          blocked: true,
          reason: String(rows[0].reason || ''),
          blockedAt: rows[0].createdAt || null,
        };
      }
      return { blocked: false, reason: null, blockedAt: null };
    } catch {
      const entry = memoryFallbackBlocks.get(phoneKey);
      return entry
        ? { blocked: true, reason: entry.reason, blockedAt: entry.createdAt }
        : { blocked: false, reason: null, blockedAt: null };
    }
  };

  if (!useCache) {
    const res = await loader();
    return { ...res, phoneKey };
  }

  const cached = await getCachedPlatformData(getBlockCacheKey(phoneKey), BLOCK_CACHE_TTL_SECONDS, loader);
  return {
    blocked: Boolean(cached?.blocked),
    reason: cached?.reason || null,
    blockedAt: cached?.blockedAt || null,
    phoneKey,
  };
}

export async function blockCustomer(
  { phone, customerName = '', reason = '', adminId = null } = {},
  { prisma = defaultPrisma } = {},
) {
  const cleanPhone = String(phone || '').trim();
  const phoneKey = normalizeBlockPhoneKey(cleanPhone);
  if (!phoneKey) {
    throw Object.assign(new Error('رقم الموبايل غير صالح للحظر.'), { statusCode: 400 });
  }
  const cleanReason = String(reason || '').trim().slice(0, 400) || 'عدم استلام الطلب أو مخالفة سياسة الاستخدام';
  const cleanName = String(customerName || '').trim().slice(0, 150);
  const variants = resolveLookupVariants(cleanPhone);

  if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== 'postgres') {
    if (memoryFallbackBlocks.size >= MAX_FALLBACK_BLOCKS) {
      memoryFallbackBlocks.delete(memoryFallbackBlocks.keys().next().value);
    }
    const record = {
      id: `blk_${randomUUID()}`,
      phoneKey,
      phoneNumber: cleanPhone,
      customerName: cleanName,
      reason: cleanReason,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    memoryFallbackBlocks.set(phoneKey, record);
    await invalidatePlatformCache(getBlockCacheKey(phoneKey), `${HIGH_RISK_CACHE_NAMESPACE}:*`);
    return record;
  }

  const result = await prisma.$transaction(async (tx) => {
    const matchingAccounts = variants.length
      ? await tx.$queryRawUnsafe(
          `SELECT id, full_name AS "fullName", phone_number AS "phoneNumber"
           FROM customer_accounts
           WHERE phone_number = ANY($1::text[]) AND deleted_at IS NULL`,
          variants,
        )
      : [];
    const accountIds = matchingAccounts.map((a) => a.id);
    const primaryAccount = matchingAccounts[0] || null;
    const resolvedName = cleanName || primaryAccount?.fullName || '';
    const resolvedPhone = primaryAccount?.phoneNumber || cleanPhone;
    const blockId = `blk_${randomUUID()}`;

    const upserted = await tx.$queryRawUnsafe(
      `INSERT INTO platform_customer_blocks (
         id, phone_key, phone_number, customer_account_id, customer_name,
         reason, blocked_by_admin_id, is_active, created_at, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, NOW(), NOW())
       ON CONFLICT (phone_key) WHERE is_active = TRUE
       DO UPDATE SET
         reason = EXCLUDED.reason,
         customer_name = COALESCE(NULLIF(EXCLUDED.customer_name, ''), platform_customer_blocks.customer_name),
         customer_account_id = COALESCE(EXCLUDED.customer_account_id, platform_customer_blocks.customer_account_id),
         blocked_by_admin_id = EXCLUDED.blocked_by_admin_id,
         updated_at = NOW()
       RETURNING id, phone_key AS "phoneKey", phone_number AS "phoneNumber",
                 customer_account_id AS "customerAccountId", customer_name AS "customerName",
                 reason, is_active AS "isActive", created_at AS "createdAt"`,
      blockId,
      phoneKey,
      resolvedPhone.slice(0, 20),
      primaryAccount?.id || null,
      resolvedName,
      cleanReason,
      adminId ? String(adminId) : null,
    );

    if (accountIds.length > 0) {
      await tx.$executeRawUnsafe(
        `UPDATE customer_accounts SET status = 'blocked', updated_at = NOW() WHERE id = ANY($1::text[])`,
        accountIds,
      );
      await tx.$executeRawUnsafe(
        `UPDATE customer_sessions SET revoked_at = NOW() WHERE customer_id = ANY($1::text[]) AND revoked_at IS NULL`,
        accountIds,
      );
    }

    return upserted[0];
  });

  await invalidatePlatformCache(getBlockCacheKey(phoneKey), `${HIGH_RISK_CACHE_NAMESPACE}:*`);
  return result;
}

export async function unblockCustomer(
  { blockId = '', phone = '', adminId = null } = {},
  { prisma = defaultPrisma } = {},
) {
  const cleanBlockId = String(blockId || '').trim();
  const cleanPhone = String(phone || '').trim();
  const phoneKey = normalizeBlockPhoneKey(cleanPhone);

  if (!cleanBlockId && !phoneKey) {
    throw Object.assign(new Error('يجب تحديد معرّف الحظر أو رقم الموبايل لفك الحظر.'), { statusCode: 400 });
  }

  if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== 'postgres') {
    let removedKey = phoneKey;
    if (!removedKey && cleanBlockId) {
      for (const [k, v] of memoryFallbackBlocks) {
        if (v.id === cleanBlockId) {
          removedKey = k;
          break;
        }
      }
    }
    if (removedKey) {
      memoryFallbackBlocks.delete(removedKey);
      await invalidatePlatformCache(getBlockCacheKey(removedKey), `${HIGH_RISK_CACHE_NAMESPACE}:*`);
    }
    return { unblocked: Boolean(removedKey), phoneKey: removedKey || null };
  }

  const updated = await prisma.$transaction(async (tx) => {
    const deactivated = await tx.$queryRawUnsafe(
      `UPDATE platform_customer_blocks
       SET is_active = FALSE,
           unblocked_at = NOW(),
           unblocked_by_admin_id = $3,
           updated_at = NOW()
       WHERE is_active = TRUE
         AND (
           ($1::text <> '' AND id = $1::text)
           OR ($2::text <> '' AND phone_key = $2::text)
         )
       RETURNING id, phone_key AS "phoneKey", phone_number AS "phoneNumber", customer_account_id AS "customerAccountId"`,
      cleanBlockId,
      phoneKey,
      adminId ? String(adminId) : null,
    );

    const affectedKeys = new Set();
    const variantSet = new Set();
    const accountIds = new Set();

    if (phoneKey) affectedKeys.add(phoneKey);
    for (const p of resolveLookupVariants(cleanPhone)) variantSet.add(p);

    for (const row of deactivated) {
      if (row.phoneKey) affectedKeys.add(row.phoneKey);
      if (row.customerAccountId) accountIds.add(row.customerAccountId);
      for (const p of resolveLookupVariants(row.phoneNumber || '')) variantSet.add(p);
    }

    const variants = [...variantSet];
    const ids = [...accountIds];
    if (ids.length > 0 || variants.length > 0) {
      await tx.$executeRawUnsafe(
        `UPDATE customer_accounts
         SET status = 'active', updated_at = NOW()
         WHERE status = 'blocked'
           AND deleted_at IS NULL
           AND (
             (cardinality($1::text[]) > 0 AND id = ANY($1::text[]))
             OR (cardinality($2::text[]) > 0 AND phone_number = ANY($2::text[]))
           )`,
        ids,
        variants,
      );
    }

    return {
      unblocked: deactivated.length > 0 || ids.length > 0 || variants.length > 0,
      affectedKeys: [...affectedKeys],
      unblockedCount: deactivated.length,
    };
  });

  if (updated.affectedKeys.length > 0) {
    await invalidatePlatformCache(
      ...updated.affectedKeys.map((k) => getBlockCacheKey(k)),
      `${HIGH_RISK_CACHE_NAMESPACE}:*`,
    );
  } else if (updated.unblocked) {
    await invalidatePlatformCache(`${HIGH_RISK_CACHE_NAMESPACE}:*`);
  }

  return { unblocked: updated.unblocked, unblockedCount: updated.unblockedCount };
}

export async function listPlatformCustomersForModeration(
  { search = '', filter = 'all', limit = 25, offset = 0, useCache = true } = {},
  { prisma = defaultPrisma } = {},
) {
  const safeLimit = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 25));
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
  const cleanSearch = String(search || '').trim();
  const cleanFilter = ['all', 'blocked', 'high_risk'].includes(filter) ? filter : 'all';

  if (process.env.STORAGE_DRIVER && process.env.STORAGE_DRIVER !== 'postgres') {
    const items = [...memoryFallbackBlocks.values()];
    return { customers: items.slice(safeOffset, safeOffset + safeLimit), totalCount: items.length };
  }

  if (cleanFilter === 'blocked') {
    const params = [];
    const where = ['b.is_active = TRUE'];
    if (cleanSearch) {
      params.push(`%${cleanSearch}%`);
      where.push(`(b.phone_number ILIKE $1 OR b.customer_name ILIKE $1 OR COALESCE(ca.full_name, '') ILIKE $1)`);
    }
    const whereSql = where.join(' AND ');
    const [rows, countRows] = await Promise.all([
      prisma.$queryRawUnsafe(
        `SELECT
           b.id AS "blockId",
           b.phone_key AS "phoneKey",
           b.phone_number AS "phoneNumber",
           COALESCE(NULLIF(ca.full_name, ''), b.customer_name, 'عميل CupBack') AS "fullName",
           b.customer_account_id AS "customerAccountId",
           b.reason,
           b.created_at AS "blockedAt",
           TRUE AS "isBlocked"
         FROM platform_customer_blocks b
         LEFT JOIN customer_accounts ca ON ca.id = b.customer_account_id AND ca.deleted_at IS NULL
         WHERE ${whereSql}
         ORDER BY b.created_at DESC, b.id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        ...params,
        safeLimit,
        safeOffset,
      ),
      prisma.$queryRawUnsafe(
        `SELECT COUNT(*)::int AS total
         FROM platform_customer_blocks b
         LEFT JOIN customer_accounts ca ON ca.id = b.customer_account_id AND ca.deleted_at IS NULL
         WHERE ${whereSql}`,
        ...params,
      ),
    ]);

    const enriched = await attachOrderStatsForPagedCustomers(prisma, rows);
    return { customers: enriched, totalCount: Number(countRows[0]?.total || 0) };
  }

  if (cleanFilter === 'high_risk') {
    const runHighRiskQuery = async () => {
      const params = [];
      const searchClauses = [];
      if (cleanSearch) {
        params.push(`%${cleanSearch}%`);
        searchClauses.push(`(ca.full_name ILIKE $1 OR ca.phone_number ILIKE $1)`);
      }
      const extraSearchSql = searchClauses.length ? `WHERE ${searchClauses.join(' AND ')}` : '';
      const limitParam = params.length + 1;
      const offsetParam = params.length + 2;

      // Drive from partial index idx_orders_rejected_nonpos_phone_created (rejected non-POS orders only)
      // and compute totalCount via window function in a single round-trip.
      const rows = await prisma.$queryRawUnsafe(
        `WITH recent_rejected AS (
           SELECT
             o."customerPhone" AS "customerPhone",
             COUNT(*)::int AS "rejectedOrders",
             MAX(o."createdAt") AS "lastRejectedAt"
           FROM orders o
           WHERE o.status = 'rejected'
             AND COALESCE(o."orderType", '') <> 'pos'
             AND o."createdAt" >= NOW() - INTERVAL '90 days'
             AND o."customerPhone" IS NOT NULL
             AND o."customerPhone" <> ''
           GROUP BY o."customerPhone"
         )
         SELECT
           ca.id AS "customerAccountId",
           ca.full_name AS "fullName",
           ca.phone_number AS "phoneNumber",
           ca.status,
           ca.created_at AS "createdAt",
           b.id AS "blockId",
           b.reason,
           b.created_at AS "blockedAt",
           (b.id IS NOT NULL OR ca.status = 'blocked') AS "isBlocked",
           rr."rejectedOrders" AS "rejectedOrders",
           COUNT(*) OVER()::int AS "totalCount"
         FROM recent_rejected rr
         JOIN customer_accounts ca
           ON ca.phone_number = rr."customerPhone"
           AND ca.deleted_at IS NULL
         LEFT JOIN platform_customer_blocks b
           ON b.is_active = TRUE
           AND (
             b.customer_account_id = ca.id
             OR b.phone_number = ca.phone_number
           )
         ${extraSearchSql}
         ORDER BY rr."rejectedOrders" DESC, rr."lastRejectedAt" DESC, ca.id DESC
         LIMIT $${limitParam} OFFSET $${offsetParam}`,
        ...params,
        safeLimit,
        safeOffset,
      );

      const totalCount = rows.length > 0 ? Number(rows[0].totalCount || 0) : 0;
      const cleanedRows = rows.map(({ totalCount: _tc, ...rest }) => rest);
      const enriched = await attachOrderStatsForPagedCustomers(prisma, cleanedRows);
      return { customers: enriched, totalCount };
    };

    if (!useCache) {
      return runHighRiskQuery();
    }

    const version = await getPlatformCacheVersion(HIGH_RISK_CACHE_NAMESPACE);
    const searchDigest = createHash('sha1').update(cleanSearch.slice(0, 100).toLowerCase()).digest('hex').slice(0, 16);
    const cacheKey = `${HIGH_RISK_CACHE_NAMESPACE}:v${version}:l${safeLimit}:o${safeOffset}:s${searchDigest}`;
    return getCachedPlatformData(cacheKey, HIGH_RISK_CACHE_TTL_SECONDS, runHighRiskQuery);
  }

  const params = [];
  const where = ['ca.deleted_at IS NULL'];
  if (cleanSearch) {
    params.push(`%${cleanSearch}%`);
    where.push(`(ca.full_name ILIKE $1 OR ca.phone_number ILIKE $1)`);
  }
  const whereSql = where.join(' AND ');

  const [rows, countRows] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT
         ca.id AS "customerAccountId",
         ca.full_name AS "fullName",
         ca.phone_number AS "phoneNumber",
         ca.status,
         ca.created_at AS "createdAt",
         b.id AS "blockId",
         b.reason,
         b.created_at AS "blockedAt",
         (b.id IS NOT NULL OR ca.status = 'blocked') AS "isBlocked"
       FROM customer_accounts ca
       LEFT JOIN platform_customer_blocks b
         ON b.is_active = TRUE
         AND (
           b.customer_account_id = ca.id
           OR b.phone_number = ca.phone_number
         )
       WHERE ${whereSql}
       ORDER BY (b.id IS NOT NULL OR ca.status = 'blocked') DESC, ca.created_at DESC, ca.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      ...params,
      safeLimit,
      safeOffset,
    ),
    prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS total FROM customer_accounts ca WHERE ${whereSql}`,
      ...params,
    ),
  ]);

  const enriched = await attachOrderStatsForPagedCustomers(prisma, rows);
  return { customers: enriched, totalCount: Number(countRows[0]?.total || 0) };
}

async function attachOrderStatsForPagedCustomers(prisma, rows) {
  if (!rows.length) return [];
  const allVariants = new Set();
  for (const row of rows) {
    for (const v of resolveLookupVariants(row.phoneNumber || '')) {
      allVariants.add(v);
    }
  }
  const variantArray = [...allVariants];
  const statsByKey = new Map();

  if (variantArray.length > 0) {
    const statRows = await prisma.$queryRawUnsafe(
      `SELECT
         o."customerPhone" AS "customerPhone",
         COUNT(*)::int AS "totalOrders",
         COUNT(*) FILTER (WHERE o.status IN ('done', 'completed'))::int AS "completedOrders",
         COUNT(*) FILTER (WHERE o.status = 'rejected')::int AS "rejectedOrders",
         MAX(o."createdAt") AS "lastOrderAt"
       FROM orders o
       WHERE o."customerPhone" = ANY($1::text[])
         AND COALESCE(o."orderType", '') <> 'pos'
       GROUP BY o."customerPhone"`,
      variantArray,
    ).catch(() => []);

    for (const s of statRows) {
      const k = normalizeBlockPhoneKey(String(s.customerPhone || ''));
      if (!k) continue;
      const prev = statsByKey.get(k) || { totalOrders: 0, completedOrders: 0, rejectedOrders: 0, lastOrderAt: null };
      const lastOrderAt = (!prev.lastOrderAt || (s.lastOrderAt && new Date(s.lastOrderAt) > new Date(prev.lastOrderAt)))
        ? s.lastOrderAt
        : prev.lastOrderAt;
      statsByKey.set(k, {
        totalOrders: prev.totalOrders + Number(s.totalOrders || 0),
        completedOrders: prev.completedOrders + Number(s.completedOrders || 0),
        rejectedOrders: prev.rejectedOrders + Number(s.rejectedOrders || 0),
        lastOrderAt,
      });
    }
  }

  return rows.map((r) => {
    const k = r.phoneKey || normalizeBlockPhoneKey(r.phoneNumber || '');
    const st = statsByKey.get(k) || { totalOrders: 0, completedOrders: 0, rejectedOrders: 0, lastOrderAt: null };
    return {
      ...r,
      phoneKey: k,
      ...st,
    };
  });
}
