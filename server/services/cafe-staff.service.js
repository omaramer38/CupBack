import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { hashPassword, isKnownInsecurePassword } from '../auth/security.js';
import { canonicalizeEgyptianPhone } from './phone-normalization.service.js';

export const STAFF_PERMISSIONS_CATALOG = [
  { key: 'orders', label: 'الطلبات', labelEn: 'Orders', desc: 'قبول/رفض وتحديث مراحل التحضير', descEn: 'Accept/reject & update prep stages', sensitive: false },
  { key: 'cash_confirm', label: 'تأكيد الكاش', labelEn: 'Cash Confirm', desc: 'تأكيد استلام النقدية عند التسليم', descEn: 'Confirm cash collection at pickup', sensitive: false },
  { key: 'stock', label: 'توفر المخزون', labelEn: 'Stock Status', desc: 'تبديل متوفر / نفد مؤقتاً للأصناف', descEn: 'Toggle item availability', sensitive: false },
  { key: 'menu', label: 'إدارة المنيو', labelEn: 'Menu & Prices', desc: 'إضافة وتعديل الأصناف والأسعار', descEn: 'Add/edit menu items & pricing', sensitive: false },
  { key: 'customers', label: 'العملاء والعروض', labelEn: 'Customers & Offers', desc: 'عرض دليل العملاء ومنح خصومات', descEn: 'View customer CRM & grant perks', sensitive: false },
  { key: 'customer_block', label: 'حظر العملاء', labelEn: 'Block Patrons', desc: 'حظر/إلغاء حظر عميل داخل الكافيه', descEn: 'Block or unblock cafe patrons', sensitive: true },
  { key: 'reports', label: 'تقارير المبيعات', labelEn: 'Sales Reports', desc: 'استعراض وتصدير تقارير الأداء', descEn: 'View & export financial reports', sensitive: true },
  { key: 'payroll', label: 'الرواتب والدفعات', labelEn: 'Payroll Access', desc: 'الاطلاع على الرواتب وتسجيل الدفعات', descEn: 'View salaries & log cash payments', sensitive: true },
];

export const ALLOWED_PERMISSION_KEYS = new Set(STAFF_PERMISSIONS_CATALOG.map((p) => p.key));

export const ROLE_PRESETS = {
  cafe_manager: {
    label: 'مدير فرع',
    labelEn: 'Branch Manager',
    perms: ['orders', 'cash_confirm', 'stock', 'menu', 'customers', 'reports'],
  },
  barista: {
    label: 'باريستا',
    labelEn: 'Barista',
    perms: ['orders', 'stock'],
  },
  cashier: {
    label: 'كاشير',
    labelEn: 'Cashier',
    perms: ['orders', 'cash_confirm'],
  },
  custom: {
    label: 'دور مخصص',
    labelEn: 'Custom Role',
    perms: ['orders'],
  },
};

const ALLOWED_ROLE_KEYS = new Set(['cafe_manager', 'barista', 'cashier', 'custom']);
const ALLOWED_STATUSES = new Set(['active', 'invited', 'suspended']);
const INVITE_TTL_HOURS = 72;
const STAFF_AUTH_CACHE_TTL_MS = 15_000;
const STAFF_AUTH_CACHE_MAX_ENTRIES = 5_000;
const staffAuthCacheByPrisma = new WeakMap();

function getStaffAuthCacheMap(prisma) {
  if (!prisma || typeof prisma !== 'object') return null;
  let map = staffAuthCacheByPrisma.get(prisma);
  if (!map) {
    map = new Map();
    staffAuthCacheByPrisma.set(prisma, map);
  }
  return map;
}

export function invalidateStaffAuthCache(prisma, userId, cafeId = null) {
  const map = getStaffAuthCacheMap(prisma);
  if (!map || !userId) return;
  const uid = String(userId);
  if (cafeId) {
    map.delete(`${String(cafeId)}:${uid}`);
    return;
  }
  for (const key of map.keys()) {
    if (key.endsWith(`:${uid}`)) map.delete(key);
  }
}

let staffSchemaInitialized = false;

export function resetCafeStaffSchemaCache() {
  staffSchemaInitialized = false;
}

export async function ensureCafeStaffSchema(prisma) {
  // Tables, permissions and indexes are installed by Prisma migrations.
  void prisma;
  staffSchemaInitialized = true;
}

export function hashInviteToken(rawToken) {
  return createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export function sanitizePermissionKeys(input) {
  if (!Array.isArray(input)) return [];
  const unique = new Set();
  for (const raw of input) {
    const key = String(raw || '').trim();
    if (ALLOWED_PERMISSION_KEYS.has(key)) unique.add(key);
  }
  return [...unique];
}

export function maskPhoneNumber(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return phone || '';
  return `${digits.slice(0, 3)} •••• ${digits.slice(-4)}`;
}

function formatStaffRow(row, permissions = []) {
  return {
    id: row.id,
    cafeId: row.cafeId,
    userId: row.userId,
    name: row.fullName || '',
    nameEn: row.displayNameEn || row.fullName || '',
    phone: row.phoneNumber || '',
    maskedPhone: maskPhoneNumber(row.phoneNumber),
    email: row.email || '',
    roleKey: row.roleKey || 'barista',
    roleLabel: row.roleTitle || 'باريستا',
    roleLabelEn: row.roleTitleEn || 'Barista',
    status: row.status || (row.isActive ? 'active' : 'suspended'),
    isActive: Boolean(row.isActive),
    permissions,
    joinedAt: row.joinedAt || row.createdAt || null,
    lastActivityAt: row.lastActivityAt || null,
  };
}

async function resolveActorUserId(prisma, actorUserId) {
  if (!actorUserId) return null;
  const rows = await prisma.$queryRawUnsafe(
    `SELECT id FROM users WHERE id = $1 LIMIT 1`,
    String(actorUserId),
  );
  return rows[0]?.id || null;
}

export async function writeStaffAuditLog(prisma, {
  actorUserId = null,
  cafeId,
  action,
  resourceType = 'cafe_staff',
  resourceId,
  oldValues = null,
  newValues = null,
  ipAddress = null,
  userAgent = null,
}) {
  if (!prisma?.$executeRawUnsafe || !cafeId || !action || !resourceId) return;
  const validActorId = await resolveActorUserId(prisma, actorUserId);
  await prisma.$executeRawUnsafe(
    `INSERT INTO audit_logs
       (actor_user_id, cafe_id, action, resource_type, resource_id, old_values, new_values, ip_address, user_agent, created_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, NOW())`,
    validActorId,
    String(cafeId),
    String(action).slice(0, 100),
    String(resourceType).slice(0, 100),
    String(resourceId).slice(0, 100),
    oldValues ? JSON.stringify(oldValues) : null,
    newValues ? JSON.stringify(newValues) : null,
    ipAddress ? String(ipAddress).slice(0, 45) : null,
    userAgent ? String(userAgent).slice(0, 500) : null,
  );
}

export async function getStaffAuthContext(prisma, userId, cafeId, { bypassCache = false } = {}) {
  const cacheMap = !bypassCache ? getStaffAuthCacheMap(prisma) : null;
  const cacheKey = `${String(cafeId)}:${String(userId)}`;
  const now = Date.now();
  if (cacheMap) {
    const cached = cacheMap.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.value;
    }
  }

  await ensureCafeStaffSchema(prisma);
  const rows = await prisma.$queryRawUnsafe(
    `SELECT cs.id AS "staffId",
            cs.cafe_id AS "cafeId",
            cs.user_id AS "userId",
            cs.role_key AS "roleKey",
            cs.role_title AS "roleTitle",
            cs.role_title_en AS "roleTitleEn",
            cs.status,
            cs.is_active AS "isActive",
            u.full_name AS "displayName",
            u.status AS "userStatus"
     FROM cafe_staff cs
     JOIN users u ON u.id = cs.user_id
     WHERE cs.user_id = $1
       AND cs.cafe_id = $2
       AND cs.deleted_at IS NULL
     LIMIT 1`,
    String(userId),
    String(cafeId),
  );
  const staff = rows[0];
  if (!staff || !staff.isActive || staff.status !== 'active' || staff.userStatus !== 'active') {
    return null;
  }

  let permissions = [];
  if (staff.roleKey === 'owner') {
    permissions = STAFF_PERMISSIONS_CATALOG.map((p) => p.key);
  } else {
    const permRows = await prisma.$queryRawUnsafe(
      `SELECT p.name
       FROM cafe_staff_permissions csp
       JOIN permissions p ON p.id = csp.permission_id
       WHERE csp.staff_id = $1`,
      staff.staffId,
    );
    permissions = permRows.map((r) => r.name).filter((k) => ALLOWED_PERMISSION_KEYS.has(k));
  }

  const result = {
    staffId: staff.staffId,
    cafeId: staff.cafeId,
    userId: staff.userId,
    roleKey: staff.roleKey,
    roleTitle: staff.roleTitle,
    roleTitleEn: staff.roleTitleEn,
    displayName: staff.displayName,
    permissions,
  };
  if (cacheMap) {
    if (cacheMap.size >= STAFF_AUTH_CACHE_MAX_ENTRIES) {
      for (const [k, v] of cacheMap.entries()) {
        if (v.expiresAt <= now) cacheMap.delete(k);
      }
      if (cacheMap.size >= STAFF_AUTH_CACHE_MAX_ENTRIES) {
        const oldestKey = cacheMap.keys().next().value;
        if (oldestKey !== undefined) cacheMap.delete(oldestKey);
      }
    }
    cacheMap.set(cacheKey, { value: result, expiresAt: now + STAFF_AUTH_CACHE_TTL_MS });
  }
  return result;
}

export async function listCafeStaff(prisma, cafeId, options = {}) {
  await ensureCafeStaffSchema(prisma);
  const status = options.status && ALLOWED_STATUSES.has(options.status) ? options.status : 'all';
  const roleKey = options.roleKey && ALLOWED_ROLE_KEYS.has(options.roleKey) ? options.roleKey : 'all';
  const search = typeof options.search === 'string' ? options.search.trim() : '';
  const page = Math.max(1, Math.min(1000, Number(options.page) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(options.pageSize) || 25));
  const offset = (page - 1) * pageSize;

  const whereClauses = ['cs.cafe_id = $1', 'cs.deleted_at IS NULL'];
  const params = [String(cafeId)];

  if (status !== 'all') {
    params.push(status);
    whereClauses.push(`cs.status = $${params.length}`);
  }
  if (roleKey !== 'all') {
    params.push(roleKey);
    whereClauses.push(`cs.role_key = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    const idx = params.length;
    whereClauses.push(
      `(u.full_name ILIKE $${idx} OR COALESCE(cs.display_name_en, '') ILIKE $${idx} OR u.phone_number ILIKE $${idx} OR COALESCE(u.email, '') ILIKE $${idx} OR cs.role_title ILIKE $${idx})`,
    );
  }

  const whereSql = whereClauses.join(' AND ');
  const listSql = `
    SELECT cs.id,
           cs.cafe_id AS "cafeId",
           cs.user_id AS "userId",
           cs.role_key AS "roleKey",
           cs.role_title AS "roleTitle",
           cs.role_title_en AS "roleTitleEn",
           cs.display_name_en AS "displayNameEn",
           cs.status,
           cs.is_active AS "isActive",
           cs.joined_at AS "joinedAt",
           cs.last_activity_at AS "lastActivityAt",
           cs.created_at AS "createdAt",
           u.full_name AS "fullName",
           u.phone_number AS "phoneNumber",
           u.email
    FROM cafe_staff cs
    JOIN users u ON u.id = cs.user_id
    WHERE ${whereSql}
    ORDER BY cs.created_at DESC, cs.id ASC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2}
  `;
  const rows = await prisma.$queryRawUnsafe(listSql, ...params, pageSize, offset);

  const summaryRows = await prisma.$queryRawUnsafe(
    `SELECT
       COUNT(*)::int AS "totalCount",
       COUNT(*) FILTER (WHERE cs.status = 'active')::int AS "activeCount",
       COUNT(*) FILTER (WHERE cs.status = 'invited')::int AS "invitedCount",
       COUNT(*) FILTER (WHERE cs.status = 'suspended')::int AS "suspendedCount"
     FROM cafe_staff cs
     WHERE cs.cafe_id = $1 AND cs.deleted_at IS NULL`,
    String(cafeId),
  );

  const filteredCountRows = await prisma.$queryRawUnsafe(
    `SELECT COUNT(*)::int AS "total"
     FROM cafe_staff cs
     JOIN users u ON u.id = cs.user_id
     WHERE ${whereSql}`,
    ...params,
  );

  const staffIds = rows.map((r) => r.id);
  const permsByStaff = new Map();

  if (staffIds.length > 0) {
    const permRows = await prisma.$queryRawUnsafe(
      `SELECT csp.staff_id AS "staffId", p.name
       FROM cafe_staff_permissions csp
       JOIN permissions p ON p.id = csp.permission_id
       WHERE csp.staff_id = ANY($1::text[])`,
      staffIds,
    );
    for (const pr of permRows) {
      if (!permsByStaff.has(pr.staffId)) permsByStaff.set(pr.staffId, []);
      permsByStaff.get(pr.staffId).push(pr.name);
    }
  }

  const summary = summaryRows[0] || {
    totalCount: 0,
    activeCount: 0,
    invitedCount: 0,
    suspendedCount: 0,
  };
  const totalFiltered = filteredCountRows[0]?.total ?? rows.length;

  return {
    items: rows.map((r) => formatStaffRow(r, permsByStaff.get(r.id) || [])),
    summary,
    pagination: {
      page,
      pageSize,
      total: totalFiltered,
      totalPages: Math.max(1, Math.ceil(totalFiltered / pageSize)),
    },
  };
}

async function replaceStaffPermissions(prisma, staffId, permissionKeys, grantedByUserId = null) {
  await prisma.$executeRawUnsafe(
    `DELETE FROM cafe_staff_permissions WHERE staff_id = $1`,
    String(staffId),
  );
  if (permissionKeys.length === 0) return;

  await prisma.$executeRawUnsafe(
    `INSERT INTO cafe_staff_permissions (staff_id, permission_id, granted_by_user_id, created_at)
     SELECT $1, p.id, $2, NOW()
     FROM permissions p
     WHERE p.guard_name = 'api' AND p.name = ANY($3::text[])
     ON CONFLICT (staff_id, permission_id) DO NOTHING`,
    String(staffId),
    grantedByUserId ? String(grantedByUserId) : null,
    permissionKeys,
  );
}

export async function createOrInviteCafeStaff(prisma, cafeId, payload = {}, actor = {}) {
  await ensureCafeStaffSchema(prisma);

  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!name) {
    return { statusCode: 400, error: 'اسم الموظف مطلوب.' };
  }
  const nameEn = typeof payload.nameEn === 'string' && payload.nameEn.trim() ? payload.nameEn.trim() : name;

  const phoneCanonical = canonicalizeEgyptianPhone(payload.phone || '');
  if (!phoneCanonical) {
    return { statusCode: 400, error: 'رقم الموبايل المصري غير صحيح (مثال: 01012345678).' };
  }

  const email = typeof payload.email === 'string' && payload.email.trim()
    ? payload.email.trim().toLowerCase().slice(0, 254)
    : null;

  const roleKey = ALLOWED_ROLE_KEYS.has(payload.roleKey) ? payload.roleKey : 'barista';
  const preset = ROLE_PRESETS[roleKey] || ROLE_PRESETS.custom;
  const roleTitle = typeof payload.roleLabel === 'string' && payload.roleLabel.trim()
    ? payload.roleLabel.trim().slice(0, 80)
    : preset.label;
  const roleTitleEn = typeof payload.roleLabelEn === 'string' && payload.roleLabelEn.trim()
    ? payload.roleLabelEn.trim().slice(0, 80)
    : preset.labelEn;

  const permissions = sanitizePermissionKeys(payload.permissions);
  if (permissions.length === 0) {
    return { statusCode: 400, error: 'يجب اختيار صلاحية واحدة على الأقل للموظف.' };
  }

  const isInvite = payload.mode === 'invite' || payload.status === 'invited';
  const status = isInvite ? 'invited' : (ALLOWED_STATUSES.has(payload.status) ? payload.status : 'active');
  const isActive = status === 'active';

  let passwordHash;
  if (typeof payload.password === 'string' && payload.password.length > 0) {
    if (payload.password.length < 12) {
      return { statusCode: 400, error: 'كلمة مرور الموظف يجب أن لا تقل عن 12 حرفاً.' };
    }
    passwordHash = await hashPassword(payload.password);
  } else {
    passwordHash = await hashPassword(randomBytes(24).toString('base64url'));
  }

  const existingUsers = await prisma.$queryRawUnsafe(
    `SELECT id, full_name AS "fullName", phone_number AS "phoneNumber", email
     FROM users
     WHERE phone_number = $1
     LIMIT 1`,
    phoneCanonical,
  );
  let userId = existingUsers[0]?.id;

  if (!userId) {
    userId = randomUUID();
    await prisma.$executeRawUnsafe(
      `INSERT INTO users (id, full_name, phone_number, email, password_hash, status, preferred_locale, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'ar', NOW(), NOW())`,
      userId,
      name,
      phoneCanonical,
      email,
      passwordHash,
      isActive ? 'active' : 'active',
    );
  } else {
    if (typeof payload.password === 'string' && payload.password.length > 0) {
      await prisma.$executeRawUnsafe(
        `UPDATE users SET full_name = $1, email = COALESCE($2, email), password_hash = $3, updated_at = NOW() WHERE id = $4`,
        name,
        email,
        passwordHash,
        userId,
      );
    } else {
      await prisma.$executeRawUnsafe(
        `UPDATE users SET full_name = $1, email = COALESCE($2, email), updated_at = NOW() WHERE id = $3`,
        name,
        email,
        userId,
      );
    }
  }

  const otherCafeStaff = await prisma.$queryRawUnsafe(
    `SELECT cafe_id AS "cafeId" FROM cafe_staff WHERE user_id = $1 AND cafe_id <> $2 AND deleted_at IS NULL LIMIT 1`,
    userId,
    String(cafeId),
  );
  if (otherCafeStaff[0]) {
    return { statusCode: 409, error: 'هذا الموظف مسجل بالفعل في كافيه آخر. ينتمي الباريستا لكافيه واحد فقط.' };
  }

  const existingStaff = await prisma.$queryRawUnsafe(
    `SELECT id, deleted_at AS "deletedAt" FROM cafe_staff WHERE cafe_id = $1 AND user_id = $2 LIMIT 1`,
    String(cafeId),
    userId,
  );
  if (existingStaff[0] && !existingStaff[0].deletedAt) {
    return { statusCode: 409, error: 'هذا الرقم مسجل بالفعل ضمن فريق عمل هذا الكافيه.' };
  }

  const staffId = existingStaff[0]?.id || randomUUID();
  const validActorId = await resolveActorUserId(prisma, actor.userId);

  if (existingStaff[0]) {
    await prisma.$executeRawUnsafe(
      `UPDATE cafe_staff
       SET role_key = $1, role_title = $2, role_title_en = $3, display_name_en = $4,
           status = $5, is_active = $6, deleted_at = NULL, invited_by_user_id = $7,
           joined_at = NOW(), updated_at = NOW()
       WHERE id = $8`,
      roleKey,
      roleTitle,
      roleTitleEn,
      nameEn,
      status,
      isActive,
      validActorId,
      staffId,
    );
  } else {
    await prisma.$executeRawUnsafe(
      `INSERT INTO cafe_staff
         (id, cafe_id, user_id, role_key, role_title, role_title_en, display_name_en, status, is_active, joined_at, invited_by_user_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW(), $10, NOW(), NOW())`,
      staffId,
      String(cafeId),
      userId,
      roleKey,
      roleTitle,
      roleTitleEn,
      nameEn,
      status,
      isActive,
      validActorId,
    );
  }

  await replaceStaffPermissions(prisma, staffId, permissions, validActorId);

  let inviteToken = null;
  let inviteExpiresAt = null;
  if (isInvite) {
    inviteToken = randomBytes(24).toString('base64url');
    const tokenHash = hashInviteToken(inviteToken);
    inviteExpiresAt = new Date(Date.now() + INVITE_TTL_HOURS * 60 * 60 * 1000);
    await prisma.$executeRawUnsafe(
      `INSERT INTO staff_invitations
         (id, cafe_id, staff_id, phone_number, token_hash, expires_at, invited_by_user_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      randomUUID(),
      String(cafeId),
      staffId,
      phoneCanonical,
      tokenHash,
      inviteExpiresAt,
      validActorId,
    );
  }

  invalidateStaffAuthCache(prisma, userId, cafeId);

  await writeStaffAuditLog(prisma, {
    actorUserId: actor.userId,
    cafeId,
    action: isInvite ? 'staff_invited' : 'staff_added',
    resourceId: staffId,
    newValues: { name, phone: phoneCanonical, roleKey, status, permissions },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  const listed = await listCafeStaff(prisma, cafeId, { page: 1, pageSize: 100 });
  const created = listed.items.find((item) => item.id === staffId) || null;
  return {
    statusCode: 201,
    staff: created,
    inviteToken,
    inviteExpiresAt: inviteExpiresAt ? inviteExpiresAt.toISOString() : null,
  };
}

export async function updateCafeStaff(prisma, cafeId, staffId, payload = {}, actor = {}) {
  await ensureCafeStaffSchema(prisma);
  const existingRows = await prisma.$queryRawUnsafe(
    `SELECT cs.*, u.full_name AS "fullName", u.phone_number AS "phoneNumber", u.email
     FROM cafe_staff cs
     JOIN users u ON u.id = cs.user_id
     WHERE cs.id = $1 AND cs.cafe_id = $2 AND cs.deleted_at IS NULL
     LIMIT 1`,
    String(staffId),
    String(cafeId),
  );
  const current = existingRows[0];
  if (!current) return { statusCode: 404, error: 'الموظف غير موجود في هذا الكافيه.' };
  if (current.role_key === 'owner' && payload.status && payload.status !== 'active') {
    return { statusCode: 403, error: 'لا يمكن إيقاف حساب مالك الكافيه الأساسي.' };
  }

  const nextName = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : current.fullName;
  const nextNameEn = typeof payload.nameEn === 'string' && payload.nameEn.trim() ? payload.nameEn.trim() : (current.display_name_en || nextName);
  const nextEmail = payload.email !== undefined
    ? (typeof payload.email === 'string' && payload.email.trim() ? payload.email.trim().toLowerCase().slice(0, 254) : null)
    : current.email;

  let nextPhone = current.phoneNumber;
  if (payload.phone !== undefined && String(payload.phone).trim() && !String(payload.phone).includes('••••')) {
    const normalized = canonicalizeEgyptianPhone(payload.phone);
    if (!normalized) return { statusCode: 400, error: 'رقم الموبايل المصري غير صحيح.' };
    if (normalized !== current.phoneNumber) {
      const existingPhoneUser = await prisma.$queryRawUnsafe(
        `SELECT id FROM users WHERE phone_number = $1 AND id <> $2 LIMIT 1`,
        normalized,
        current.user_id,
      );
      if (existingPhoneUser.length) {
        return { statusCode: 409, error: 'رقم الموبايل مسجل بالفعل لمستخدم آخر.' };
      }
    }
    nextPhone = normalized;
  }

  const nextRoleKey = current.role_key === 'owner'
    ? 'owner'
    : (ALLOWED_ROLE_KEYS.has(payload.roleKey) ? payload.roleKey : current.role_key);
  const preset = ROLE_PRESETS[nextRoleKey] || ROLE_PRESETS.custom;
  const nextRoleTitle = typeof payload.roleLabel === 'string' && payload.roleLabel.trim()
    ? payload.roleLabel.trim().slice(0, 80)
    : (payload.roleKey ? preset.label : current.role_title);
  const nextRoleTitleEn = typeof payload.roleLabelEn === 'string' && payload.roleLabelEn.trim()
    ? payload.roleLabelEn.trim().slice(0, 80)
    : (payload.roleKey ? preset.labelEn : current.role_title_en);

  const nextStatus = payload.status && ALLOWED_STATUSES.has(payload.status) ? payload.status : current.status;
  const nextIsActive = nextStatus === 'active';

  let nextPasswordHash = null;
  if (payload.password !== undefined && payload.password !== null && String(payload.password).length > 0) {
    if (typeof payload.password !== 'string' || payload.password.length < 12 || payload.password.length > 256 || isKnownInsecurePassword(payload.password)) {
      return { statusCode: 400, error: 'كلمة مرور الموظف يجب أن تكون بين 12 و256 حرفاً وآمنة.' };
    }
    nextPasswordHash = await hashPassword(payload.password);
  }

  if (nextPasswordHash) {
    await prisma.$executeRawUnsafe(
      `UPDATE users SET full_name = $1, phone_number = $2, email = $3, password_hash = $4, updated_at = NOW() WHERE id = $5`,
      nextName,
      nextPhone,
      nextEmail,
      nextPasswordHash,
      current.user_id,
    );
  } else {
    await prisma.$executeRawUnsafe(
      `UPDATE users SET full_name = $1, phone_number = $2, email = $3, updated_at = NOW() WHERE id = $4`,
      nextName,
      nextPhone,
      nextEmail,
      current.user_id,
    );
  }

  await prisma.$executeRawUnsafe(
    `UPDATE cafe_staff
     SET role_key = $1, role_title = $2, role_title_en = $3, display_name_en = $4,
         status = $5, is_active = $6, updated_at = NOW()
     WHERE id = $7 AND cafe_id = $8`,
    nextRoleKey,
    nextRoleTitle,
    nextRoleTitleEn,
    nextNameEn,
    nextStatus,
    nextIsActive,
    String(staffId),
    String(cafeId),
  );

  let nextPerms = null;
  if (Array.isArray(payload.permissions) && current.role_key !== 'owner') {
    nextPerms = sanitizePermissionKeys(payload.permissions);
    if (nextPerms.length === 0) {
      return { statusCode: 400, error: 'يجب اختيار صلاحية واحدة على الأقل.' };
    }
    const validActorId = await resolveActorUserId(prisma, actor.userId);
    await replaceStaffPermissions(prisma, staffId, nextPerms, validActorId);
  }

  await writeStaffAuditLog(prisma, {
    actorUserId: actor.userId,
    cafeId,
    action: payload.status && payload.status !== current.status ? 'staff_status_changed' : 'staff_updated',
    resourceId: staffId,
    oldValues: { status: current.status, roleKey: current.role_key },
    newValues: { status: nextStatus, roleKey: nextRoleKey, permissions: nextPerms },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  invalidateStaffAuthCache(prisma, current.user_id, cafeId);

  const listed = await listCafeStaff(prisma, cafeId, { page: 1, pageSize: 100 });
  const updated = listed.items.find((item) => item.id === staffId) || null;
  return { statusCode: 200, staff: updated };
}

export async function removeCafeStaff(prisma, cafeId, staffId, actor = {}) {
  await ensureCafeStaffSchema(prisma);
  const existingRows = await prisma.$queryRawUnsafe(
    `SELECT id, user_id AS "userId", role_key AS "roleKey"
     FROM cafe_staff
     WHERE id = $1 AND cafe_id = $2 AND deleted_at IS NULL
     LIMIT 1`,
    String(staffId),
    String(cafeId),
  );
  const current = existingRows[0];
  if (!current) return { statusCode: 404, error: 'الموظف غير موجود.' };
  if (current.roleKey === 'owner') {
    return { statusCode: 403, error: 'لا يمكن إزالة حساب مالك الكافيه.' };
  }
  if (actor.userId && current.userId === actor.userId) {
    return { statusCode: 403, error: 'لا يمكنك حذف حسابك أثناء تسجيل الدخول.' };
  }

  await prisma.$executeRawUnsafe(
    `UPDATE cafe_staff
     SET deleted_at = NOW(), is_active = FALSE, status = 'suspended', updated_at = NOW()
     WHERE id = $1 AND cafe_id = $2`,
    String(staffId),
    String(cafeId),
  );

  await writeStaffAuditLog(prisma, {
    actorUserId: actor.userId,
    cafeId,
    action: 'staff_removed',
    resourceId: staffId,
    oldValues: { roleKey: current.roleKey },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  invalidateStaffAuthCache(prisma, current.userId, cafeId);

  return { statusCode: 200, removed: true, userId: current.userId };
}

export async function acceptStaffInvitation(prisma, { token, password }) {
  await ensureCafeStaffSchema(prisma);
  if (typeof token !== 'string' || token.trim().length < 16) {
    return { statusCode: 400, error: 'رمز الدعوة غير صالح.' };
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    return { statusCode: 400, error: 'كلمة المرور يجب أن تكون بين 12 و 256 حرفاً.' };
  }

  const tokenHash = hashInviteToken(token.trim());
  const rows = await prisma.$queryRawUnsafe(
    `SELECT inv.id AS "inviteId", inv.cafe_id AS "cafeId", inv.staff_id AS "staffId",
            inv.expires_at AS "expiresAt", inv.accepted_at AS "acceptedAt",
            cs.user_id AS "userId"
     FROM staff_invitations inv
     JOIN cafe_staff cs ON cs.id = inv.staff_id
     WHERE inv.token_hash = $1 AND cs.deleted_at IS NULL
     LIMIT 1`,
    tokenHash,
  );
  const inv = rows[0];
  if (!inv) return { statusCode: 404, error: 'رابط الدعوة غير موجود.' };
  if (inv.acceptedAt) return { statusCode: 409, error: 'تم استخدام رابط الدعوة مسبقاً.' };
  if (new Date(inv.expiresAt).getTime() <= Date.now()) {
    return { statusCode: 410, error: 'انتهت صلاحية رابط الدعوة.' };
  }

  const passwordHash = await hashPassword(password);
  await prisma.$executeRawUnsafe(
    `UPDATE users SET password_hash = $1, status = 'active', updated_at = NOW() WHERE id = $2`,
    passwordHash,
    inv.userId,
  );
  await prisma.$executeRawUnsafe(
    `UPDATE cafe_staff SET status = 'active', is_active = TRUE, joined_at = NOW(), updated_at = NOW() WHERE id = $1`,
    inv.staffId,
  );
  await prisma.$executeRawUnsafe(
    `UPDATE staff_invitations SET accepted_at = NOW() WHERE id = $1`,
    inv.inviteId,
  );

  invalidateStaffAuthCache(prisma, inv.userId, inv.cafeId);

  await writeStaffAuditLog(prisma, {
    actorUserId: inv.userId,
    cafeId: inv.cafeId,
    action: 'staff_invite_accepted',
    resourceId: inv.staffId,
  });

  return { statusCode: 200, cafeId: inv.cafeId, staffId: inv.staffId };
}

export async function getStaffActivityLog(prisma, cafeId, staffId, options = {}) {
  await ensureCafeStaffSchema(prisma);
  const staffRows = await prisma.$queryRawUnsafe(
    `SELECT id, user_id AS "userId" FROM cafe_staff WHERE id = $1 AND cafe_id = $2 AND deleted_at IS NULL LIMIT 1`,
    String(staffId),
    String(cafeId),
  );
  const staff = staffRows[0];
  if (!staff) return { statusCode: 404, error: 'الموظف غير موجود.' };

  const limit = Math.max(1, Math.min(100, Number(options.pageSize) || 30));
  const logs = await prisma.$queryRawUnsafe(
    `SELECT id::text, action, resource_type AS "resourceType", resource_id AS "resourceId",
            new_values AS "newValues", created_at AS "createdAt"
     FROM audit_logs
     WHERE cafe_id = $1
       AND (actor_user_id = $2 OR resource_id = $3)
     ORDER BY created_at DESC
     LIMIT $4`,
    String(cafeId),
    staff.userId,
    String(staffId),
    limit,
  );

  return {
    statusCode: 200,
    items: logs.map((row) => ({
      id: row.id,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      details: row.newValues || null,
      createdAt: row.createdAt,
    })),
  };
}
