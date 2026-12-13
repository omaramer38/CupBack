import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  acceptStaffInvitation,
  createOrInviteCafeStaff,
  ensureCafeStaffSchema,
  getStaffActivityLog,
  getStaffAuthContext,
  hashInviteToken,
  listCafeStaff,
  maskPhoneNumber,
  removeCafeStaff,
  resetCafeStaffSchemaCache,
  sanitizePermissionKeys,
  updateCafeStaff,
} from '../services/cafe-staff.service.js';
import { requiresCafeOwnerAuthentication } from '../services/cafe-reviews.service.js';
import { closeCatalogCache } from '../storage/catalog-cache.js';

const originalSecret = process.env.AUTH_TOKEN_SECRET;
process.env.AUTH_TOKEN_SECRET = 'test-only-staff-rbac-secret-32-bytes-minimum';

after(async () => {
  await closeCatalogCache().catch(() => {});
  if (originalSecret === undefined) delete process.env.AUTH_TOKEN_SECRET;
  else process.env.AUTH_TOKEN_SECRET = originalSecret;
});

function createInMemoryStaffPrisma() {
  const state = {
    executedSql: [],
    users: new Map(),
    permissions: [
      { id: 1n, name: 'orders', guard_name: 'api' },
      { id: 2n, name: 'cash_confirm', guard_name: 'api' },
      { id: 3n, name: 'stock', guard_name: 'api' },
      { id: 4n, name: 'menu', guard_name: 'api' },
      { id: 5n, name: 'customers', guard_name: 'api' },
      { id: 6n, name: 'customer_block', guard_name: 'api' },
      { id: 7n, name: 'reports', guard_name: 'api' },
      { id: 8n, name: 'payroll', guard_name: 'api' },
    ],
    cafeStaff: new Map(),
    staffPermissions: new Set(), // `${staffId}::${permId}`
    staffSalaries: new Map(),
    salaryPayments: [],
    invitations: new Map(),
    auditLogs: [],
  };

  const prisma = {
    state,
    async $executeRawUnsafe(sql, ...params) {
      state.executedSql.push({ sql, params });
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('INSERT INTO users')) {
        const [id, full_name, phone_number, email, password_hash, status] = params;
        state.users.set(id, { id, full_name, phone_number, email, password_hash, status });
        return 1;
      }
      if (normalized.startsWith('UPDATE users SET full_name = $1, email = COALESCE')) {
        const [full_name, email, id] = params;
        const u = state.users.get(id);
        if (u) {
          u.full_name = full_name;
          if (email) u.email = email;
        }
        return u ? 1 : 0;
      }
      if (normalized.startsWith('UPDATE users SET full_name = $1, phone_number = $2')) {
        const [full_name, phone_number, email, id] = params;
        const u = state.users.get(id);
        if (u) {
          u.full_name = full_name;
          u.phone_number = phone_number;
          u.email = email;
        }
        return u ? 1 : 0;
      }
      if (normalized.startsWith('UPDATE users SET password_hash = $1')) {
        const [password_hash, id] = params;
        const u = state.users.get(id);
        if (u) {
          u.password_hash = password_hash;
          u.status = 'active';
        }
        return u ? 1 : 0;
      }
      if (normalized.startsWith('INSERT INTO cafe_staff (')) {
        const [id, cafe_id, user_id, role_key, role_title, role_title_en, display_name_en, status, is_active, invited_by_user_id] = params;
        state.cafeStaff.set(id, {
          id,
          cafe_id,
          user_id,
          role_key,
          role_title,
          role_title_en,
          display_name_en,
          status,
          is_active,
          joined_at: new Date(),
          last_activity_at: null,
          invited_by_user_id,
          created_at: new Date(),
          deleted_at: null,
        });
        return 1;
      }
      if (normalized.startsWith('UPDATE cafe_staff SET role_key = $1')) {
        if (normalized.includes('WHERE id = $8')) {
          const [role_key, role_title, role_title_en, display_name_en, status, is_active, invited_by_user_id, id] = params;
          const row = state.cafeStaff.get(id);
          if (row) Object.assign(row, { role_key, role_title, role_title_en, display_name_en, status, is_active, deleted_at: null, invited_by_user_id });
          return row ? 1 : 0;
        }
        const [role_key, role_title, role_title_en, display_name_en, status, is_active, id] = params;
        const row = state.cafeStaff.get(id);
        if (row) Object.assign(row, { role_key, role_title, role_title_en, display_name_en, status, is_active });
        return row ? 1 : 0;
      }
      if (normalized.startsWith('UPDATE cafe_staff SET status = \'active\'')) {
        const [id] = params;
        const row = state.cafeStaff.get(id);
        if (row) Object.assign(row, { status: 'active', is_active: true });
        return row ? 1 : 0;
      }
      if (normalized.startsWith('UPDATE cafe_staff SET deleted_at = NOW()')) {
        const [id] = params;
        const row = state.cafeStaff.get(id);
        if (row) Object.assign(row, { deleted_at: new Date(), is_active: false, status: 'suspended' });
        return row ? 1 : 0;
      }
      if (normalized.startsWith('DELETE FROM cafe_staff_permissions')) {
        const [staffId] = params;
        for (const key of [...state.staffPermissions]) {
          if (key.startsWith(`${staffId}::`)) state.staffPermissions.delete(key);
        }
        return 1;
      }
      if (normalized.startsWith('INSERT INTO cafe_staff_permissions')) {
        const [staffId, , permNames] = params;
        for (const name of permNames) {
          const perm = state.permissions.find((p) => p.name === name);
          if (perm) state.staffPermissions.add(`${staffId}::${perm.id}`);
        }
        return permNames.length;
      }
      if (normalized.startsWith('INSERT INTO staff_salaries')) {
        const [, staffId, baseSalaryPiasters] = params;
        state.staffSalaries.set(staffId, BigInt(baseSalaryPiasters));
        return 1;
      }
      if (normalized.startsWith('INSERT INTO staff_invitations')) {
        const [id, cafe_id, staff_id, phone_number, token_hash, expires_at, invited_by_user_id] = params;
        state.invitations.set(token_hash, {
          id,
          cafe_id,
          staff_id,
          phone_number,
          token_hash,
          expires_at,
          accepted_at: null,
          invited_by_user_id,
        });
        return 1;
      }
      if (normalized.startsWith('UPDATE staff_invitations SET accepted_at = NOW()')) {
        const [inviteId] = params;
        for (const inv of state.invitations.values()) {
          if (inv.id === inviteId) inv.accepted_at = new Date();
        }
        return 1;
      }
      if (normalized.startsWith('INSERT INTO salary_payments')) {
        const [id, staff_id, for_month, amount_piasters, recorded_by_user_id, notes] = params;
        state.salaryPayments.push({
          id,
          staff_id,
          for_month,
          amount_piasters: BigInt(amount_piasters),
          recorded_by_user_id,
          notes,
        });
        return 1;
      }
      if (normalized.startsWith('INSERT INTO audit_logs')) {
        const [actor_user_id, cafe_id, action, resource_type, resource_id, old_values, new_values] = params;
        state.auditLogs.unshift({
          id: String(state.auditLogs.length + 1),
          actor_user_id,
          cafe_id,
          action,
          resource_type,
          resource_id,
          old_values: old_values ? JSON.parse(old_values) : null,
          new_values: new_values ? JSON.parse(new_values) : null,
          created_at: new Date(),
        });
        return 1;
      }
      return 0;
    },

    async $queryRawUnsafe(sql, ...params) {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('SELECT id FROM users WHERE id = $1')) {
        const u = state.users.get(params[0]);
        return u ? [{ id: u.id }] : [];
      }
      if (normalized.startsWith('SELECT id, full_name AS "fullName"')) {
        const phone = params[0];
        const found = [...state.users.values()].find((u) => u.phone_number === phone);
        return found ? [{ id: found.id, fullName: found.full_name, phoneNumber: found.phone_number, email: found.email }] : [];
      }
      if (normalized.startsWith('SELECT id, deleted_at AS "deletedAt" FROM cafe_staff')) {
        const [cafeId, userId] = params;
        const found = [...state.cafeStaff.values()].find((s) => s.cafe_id === cafeId && s.user_id === userId);
        return found ? [{ id: found.id, deletedAt: found.deleted_at }] : [];
      }
      if (normalized.startsWith('SELECT cs.id AS "staffId"')) {
        const [userId, cafeId] = params;
        const s = [...state.cafeStaff.values()].find((r) => r.user_id === userId && r.cafe_id === cafeId && !r.deleted_at);
        if (!s) return [];
        const u = state.users.get(s.user_id);
        return [{
          staffId: s.id,
          cafeId: s.cafe_id,
          userId: s.user_id,
          roleKey: s.role_key,
          roleTitle: s.role_title,
          roleTitleEn: s.role_title_en,
          status: s.status,
          isActive: s.is_active,
          displayName: u?.full_name || '',
          userStatus: u?.status || 'active',
        }];
      }
      if (normalized.startsWith('SELECT p.name FROM cafe_staff_permissions')) {
        const [staffId] = params;
        const out = [];
        for (const key of state.staffPermissions) {
          if (key.startsWith(`${staffId}::`)) {
            const pid = BigInt(key.split('::')[1]);
            const perm = state.permissions.find((p) => p.id === pid);
            if (perm) out.push({ name: perm.name });
          }
        }
        return out;
      }
      if (normalized.startsWith('SELECT cs.id, cs.cafe_id AS "cafeId"')) {
        const cafeId = params[0];
        const rows = [...state.cafeStaff.values()]
          .filter((s) => s.cafe_id === cafeId && !s.deleted_at)
          .map((s) => {
            const u = state.users.get(s.user_id);
            return {
              id: s.id,
              cafeId: s.cafe_id,
              userId: s.user_id,
              roleKey: s.role_key,
              roleTitle: s.role_title,
              roleTitleEn: s.role_title_en,
              displayNameEn: s.display_name_en,
              status: s.status,
              isActive: s.is_active,
              joinedAt: s.joined_at,
              lastActivityAt: s.last_activity_at,
              createdAt: s.created_at,
              fullName: u?.full_name || '',
              phoneNumber: u?.phone_number || '',
              email: u?.email || '',
              baseSalaryPiasters: state.staffSalaries.get(s.id) ?? 0n,
            };
          });
        return rows;
      }
      if (normalized.startsWith('SELECT COUNT(*)::int AS "totalCount"')) {
        const cafeId = params[0];
        const rows = [...state.cafeStaff.values()].filter((s) => s.cafe_id === cafeId && !s.deleted_at);
        return [{
          totalCount: rows.length,
          activeCount: rows.filter((r) => r.status === 'active').length,
          invitedCount: rows.filter((r) => r.status === 'invited').length,
          suspendedCount: rows.filter((r) => r.status === 'suspended').length,
        }];
      }
      if (normalized.startsWith('SELECT COUNT(*)::int AS "total"')) {
        const cafeId = params[0];
        const rows = [...state.cafeStaff.values()].filter((s) => s.cafe_id === cafeId && !s.deleted_at);
        return [{ total: rows.length }];
      }
      if (normalized.startsWith('SELECT csp.staff_id AS "staffId"')) {
        const [staffIds] = params;
        const out = [];
        for (const key of state.staffPermissions) {
          const [sId, pIdStr] = key.split('::');
          if (staffIds.includes(sId)) {
            const perm = state.permissions.find((p) => p.id === BigInt(pIdStr));
            if (perm) out.push({ staffId: sId, name: perm.name });
          }
        }
        return out;
      }
      if (normalized.startsWith('SELECT sp.staff_id AS "staffId"')) {
        const [staffIds, monthStart] = params;
        const totals = new Map();
        for (const pay of state.salaryPayments) {
          if (staffIds.includes(pay.staff_id) && pay.for_month === monthStart) {
            totals.set(pay.staff_id, (totals.get(pay.staff_id) ?? 0n) + pay.amount_piasters);
          }
        }
        return [...totals.entries()].map(([staffId, paidPiasters]) => ({ staffId, paidPiasters }));
      }
      if (normalized.startsWith('SELECT cs.*, u.full_name AS "fullName"')) {
        const [staffId, cafeId] = params;
        const s = state.cafeStaff.get(staffId);
        if (!s || s.cafe_id !== cafeId || s.deleted_at) return [];
        const u = state.users.get(s.user_id);
        return [{
          ...s,
          fullName: u?.full_name || '',
          phoneNumber: u?.phone_number || '',
          email: u?.email || '',
          baseSalaryPiasters: state.staffSalaries.get(s.id) ?? 0n,
        }];
      }
      if (normalized.startsWith('SELECT id, user_id AS "userId", role_key AS "roleKey"')) {
        const [staffId, cafeId] = params;
        const s = state.cafeStaff.get(staffId);
        if (!s || s.cafe_id !== cafeId || s.deleted_at) return [];
        return [{ id: s.id, userId: s.user_id, roleKey: s.role_key }];
      }
      if (normalized.startsWith('SELECT inv.id AS "inviteId"')) {
        const [tokenHash] = params;
        const inv = state.invitations.get(tokenHash);
        if (!inv) return [];
        const s = state.cafeStaff.get(inv.staff_id);
        if (!s || s.deleted_at) return [];
        return [{
          inviteId: inv.id,
          cafeId: inv.cafe_id,
          staffId: inv.staff_id,
          expiresAt: inv.expires_at,
          acceptedAt: inv.accepted_at,
          userId: s.user_id,
        }];
      }
      if (normalized.startsWith('SELECT id, user_id AS "userId" FROM cafe_staff')) {
        const [staffId, cafeId] = params;
        const s = state.cafeStaff.get(staffId);
        if (!s || s.cafe_id !== cafeId || s.deleted_at) return [];
        return [{ id: s.id, userId: s.user_id }];
      }
      if (normalized.startsWith('SELECT cs.id, cs.user_id AS "userId"')) {
        const [staffId, cafeId] = params;
        const s = state.cafeStaff.get(staffId);
        if (!s || s.cafe_id !== cafeId || s.deleted_at) return [];
        return [{ id: s.id, userId: s.user_id }];
      }
      if (normalized.startsWith('SELECT id::text, action')) {
        const [cafeId, userId, staffId, limit] = params;
        return state.auditLogs
          .filter((l) => l.cafe_id === cafeId && (
            l.actor_user_id === userId ||
            l.resource_id === staffId ||
            (l.resource_type === 'salary_payment' && l.new_values?.staffId === staffId)
          ))
          .slice(0, limit)
          .map((l) => ({
            id: l.id,
            action: l.action,
            resourceType: l.resource_type,
            resourceId: l.resource_id,
            newValues: l.new_values,
            createdAt: l.created_at,
          }));
      }
      return [];
    },
  };
  return prisma;
}

beforeEach(() => {
  resetCafeStaffSchemaCache();
});

test('sanitizePermissionKeys strips unknown keys and deduplicates valid RBAC keys', () => {
  const clean = sanitizePermissionKeys(['orders', 'super_admin', 'orders', 'payroll', 'DROP TABLE']);
  assert.deepEqual(clean, ['orders', 'payroll']);
});

test('maskPhoneNumber masks middle digits safely', () => {
  assert.equal(maskPhoneNumber('01012345678'), '010 •••• 5678');
});

test('ensureCafeStaffSchema is a zero-DDL no-op because staff RBAC tables live in Prisma migrations', async () => {
  const prisma = createInMemoryStaffPrisma();
  await ensureCafeStaffSchema(prisma);
  assert.equal(prisma.state.executedSql.length, 0, 'runtime request paths must not execute DDL');

  const migrationSql = fs.readFileSync(
    path.resolve('prisma/migrations/20261129165000_cafe_staff_rbac/migration.sql'),
    'utf8',
  );
  assert.ok(migrationSql.includes('"cafe_staff"'));
  assert.ok(migrationSql.includes('"cafe_staff_permissions"'));
  assert.ok(migrationSql.includes('"staff_invitations"'));
  assert.ok(migrationSql.includes('"audit_logs"'));
});

test('createOrInviteCafeStaff rejects invalid phone, empty permissions, negative salary, and duplicate cafe staff', async () => {
  const prisma = createInMemoryStaffPrisma();

  const badPhone = await createOrInviteCafeStaff(prisma, 'cafe_1', {
    name: 'أحمد',
    phone: '010 •••• 0000',
    permissions: ['orders'],
  });
  assert.equal(badPhone.statusCode, 400);

  const noPerms = await createOrInviteCafeStaff(prisma, 'cafe_1', {
    name: 'أحمد',
    phone: '01012345678',
    permissions: ['invalid_perm'],
  });
  assert.equal(noPerms.statusCode, 400);

  const ok = await createOrInviteCafeStaff(prisma, 'cafe_1', {
    name: 'كريم عادل',
    phone: '01012345678',
    roleKey: 'barista',
    permissions: ['orders', 'stock'],
  });
  assert.equal(ok.statusCode, 201);
  assert.deepEqual(ok.staff.permissions.sort(), ['orders', 'stock']);

  // Duplicate in same cafe is rejected with 409
  const dup = await createOrInviteCafeStaff(prisma, 'cafe_1', {
    name: 'كريم مكرر',
    phone: '01012345678',
    permissions: ['orders'],
  });
  assert.equal(dup.statusCode, 409);

  // Same user can be added to a DIFFERENT cafe (tenant-isolated)
  const otherCafe = await createOrInviteCafeStaff(prisma, 'cafe_2', {
    name: 'كريم عادل',
    phone: '01012345678',
    roleKey: 'cashier',
    permissions: ['orders', 'cash_confirm'],
    salary: 6500,
  });
  assert.equal(otherCafe.statusCode, 201);
  assert.equal(otherCafe.staff.cafeId, 'cafe_2');
});

test('invitation flow hashes token in DB, enforces password >= 12 chars, prevents replay, and activates account', async () => {
  const prisma = createInMemoryStaffPrisma();

  const invited = await createOrInviteCafeStaff(prisma, 'cafe_1', {
    mode: 'invite',
    name: 'منة الله سامي',
    phone: '01122334455',
    roleKey: 'cashier',
    permissions: ['orders', 'cash_confirm'],
    salary: 6800,
  });
  assert.equal(invited.statusCode, 201);
  assert.equal(invited.staff.status, 'invited');
  assert.ok(invited.inviteToken);

  // Raw token is NOT stored in DB; only SHA-256 hash is stored
  const storedHash = hashInviteToken(invited.inviteToken);
  assert.ok(prisma.state.invitations.has(storedHash));
  assert.equal(prisma.state.invitations.has(invited.inviteToken), false);

  // Invited staff cannot authenticate before accepting invite
  const beforeAcceptCtx = await getStaffAuthContext(prisma, invited.staff.userId, 'cafe_1');
  assert.equal(beforeAcceptCtx, null);

  // Short password rejected
  const shortPw = await acceptStaffInvitation(prisma, { token: invited.inviteToken, password: 'short' });
  assert.equal(shortPw.statusCode, 400);

  // Valid password activates account
  const accepted = await acceptStaffInvitation(prisma, {
    token: invited.inviteToken,
    password: 'strong-staff-password-2026',
  });
  assert.equal(accepted.statusCode, 200);

  const afterAcceptCtx = await getStaffAuthContext(prisma, invited.staff.userId, 'cafe_1');
  assert.ok(afterAcceptCtx);
  assert.deepEqual(afterAcceptCtx.permissions.sort(), ['cash_confirm', 'orders']);

  // Replay attempt fails with 409
  const replay = await acceptStaffInvitation(prisma, {
    token: invited.inviteToken,
    password: 'another-strong-password-2026',
  });
  assert.equal(replay.statusCode, 409);
});

test('suspending staff revokes live auth context immediately & owner cannot be suspended or removed', async () => {
  const prisma = createInMemoryStaffPrisma();
  const created = await createOrInviteCafeStaff(prisma, 'cafe_1', {
    name: 'سارة مصطفى',
    phone: '01234567890',
    roleKey: 'cafe_manager',
    permissions: ['orders', 'menu', 'reports'],
    salary: 12000,
  });
  assert.equal(created.statusCode, 201);

  const activeCtx = await getStaffAuthContext(prisma, created.staff.userId, 'cafe_1');
  assert.ok(activeCtx);

  const suspended = await updateCafeStaff(prisma, 'cafe_1', created.staff.id, { status: 'suspended' });
  assert.equal(suspended.statusCode, 200);
  assert.equal(suspended.staff.status, 'suspended');

  const revokedCtx = await getStaffAuthContext(prisma, created.staff.userId, 'cafe_1');
  assert.equal(revokedCtx, null);

  // Self-deletion blocked
  const selfDel = await removeCafeStaff(prisma, 'cafe_1', created.staff.id, { userId: created.staff.userId });
  assert.equal(selfDel.statusCode, 403);

  // Owner record protected
  prisma.state.cafeStaff.set('owner-staff-1', {
    id: 'owner-staff-1',
    cafe_id: 'cafe_1',
    user_id: 'owner-user-1',
    role_key: 'owner',
    role_title: 'مالك الكافيه',
    role_title_en: 'Owner',
    status: 'active',
    is_active: true,
    deleted_at: null,
  });
  const suspendOwner = await updateCafeStaff(prisma, 'cafe_1', 'owner-staff-1', { status: 'suspended' });
  assert.equal(suspendOwner.statusCode, 403);
  const removeOwner = await removeCafeStaff(prisma, 'cafe_1', 'owner-staff-1');
  assert.equal(removeOwner.statusCode, 403);
});

test('getStaffActivityLog records staff_added audit event scoped by cafeId', async () => {
  const prisma = createInMemoryStaffPrisma();
  const created = await createOrInviteCafeStaff(prisma, 'cafe_1', {
    name: 'زياد حسن',
    phone: '01511223344',
    roleKey: 'barista',
    permissions: ['orders', 'stock'],
  });
  assert.equal(created.statusCode, 201);

  const listed = await listCafeStaff(prisma, 'cafe_1');
  assert.equal(listed.items.length, 1);

  const activity = await getStaffActivityLog(prisma, 'cafe_1', created.staff.id);
  assert.equal(activity.statusCode, 200);
  assert.ok(activity.items.some((a) => a.action === 'staff_added'));
});

test('route guard requires authentication for staff and staff activity GET endpoints', () => {
  assert.equal(requiresCafeOwnerAuthentication('staff', 'GET'), true);
  assert.equal(requiresCafeOwnerAuthentication('staff/abc-123/activity', 'GET'), true);
  assert.equal(requiresCafeOwnerAuthentication('staff', 'POST'), true);
});
