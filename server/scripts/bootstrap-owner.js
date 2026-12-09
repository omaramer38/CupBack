import { randomUUID } from 'node:crypto';
import { prisma, readRuntimeState } from '../storage/runtime-store.js';
import { hashPassword, normalizeOwnerPhone } from '../auth/security.js';

const phone = normalizeOwnerPhone(process.env.OWNER_PHONE);
const password = process.env.OWNER_PASSWORD || '';
const displayName = (process.env.OWNER_NAME || '').trim();
const cafeId = (process.env.OWNER_CAFE_ID || '').trim();

try {
  if (!phone || password.length < 12 || password.length > 256 ||
      !displayName || displayName.length > 150 ||
      !/^[a-zA-Z0-9_-]{1,80}$/.test(cafeId)) {
    throw new Error('Set OWNER_PHONE, OWNER_PASSWORD (12+ characters), OWNER_NAME, and OWNER_CAFE_ID in server/.env.');
  }

  const runtime = await readRuntimeState();
  if (!Object.hasOwn(runtime.state.cafes, cafeId)) {
    throw new Error(`OWNER_CAFE_ID "${cafeId}" does not exist in the current cafe data.`);
  }

  const passwordHash = await hashPassword(password);
  const rows = await prisma.$queryRawUnsafe(
    'INSERT INTO cafe_owner_accounts (id, phone, display_name, cafe_id, password_hash, role, is_active, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, TRUE, NOW(), NOW()) ON CONFLICT (phone) DO UPDATE SET display_name = EXCLUDED.display_name, cafe_id = EXCLUDED.cafe_id, password_hash = EXCLUDED.password_hash, role = EXCLUDED.role, is_active = TRUE, updated_at = NOW() RETURNING phone, display_name AS "displayName", cafe_id AS "cafeId"',
    randomUUID(), phone, displayName, cafeId, passwordHash, 'cafe_owner',
  );
  const account = rows[0];
  process.stdout.write(`Owner account ready for ${account.cafeId} (${account.phone}).\n`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
