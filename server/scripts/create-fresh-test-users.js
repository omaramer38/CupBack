import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { prisma, closeRuntimeStore } from '../storage/runtime-store.js';
import { hashPassword, normalizeOwnerPhone } from '../auth/security.js';

function generatePassword() {
  return `${randomBytes(5).toString('hex').toUpperCase()}-${randomBytes(5).toString('hex')}`;
}

function csvCell(value) {
  const text = String(value ?? '');
  return `"${text.replaceAll('"', '""')}"`;
}

async function main() {
  const cafeId = 'cafe_1';
  const cafe = await prisma.$queryRawUnsafe('SELECT id, name AS "nameAr" FROM cafes WHERE id = $1 LIMIT 1', cafeId);
  if (!cafe[0]) throw new Error(`Cafe "${cafeId}" does not exist.`);

  const adminPassword = generatePassword();
  const ownerPassword = generatePassword();
  const baristaPassword = generatePassword();
  const adminEmail = 'test-admin@cupback.local';
  const ownerPhone = '01070000001';
  const baristaPhone = '01080000001';
  const customerPhone = '01090000001';

  await prisma.$executeRawUnsafe(
    `INSERT INTO platform_admin_accounts (id, email, display_name, password_hash, is_active, created_at, updated_at)
     VALUES ($1, $2, $3, $4, TRUE, NOW(), NOW())
     ON CONFLICT (email) DO UPDATE SET
       display_name = EXCLUDED.display_name,
       password_hash = EXCLUDED.password_hash,
       is_active = TRUE,
       updated_at = NOW()`,
    randomUUID(),
    adminEmail,
    'Fresh Test Admin',
    await hashPassword(adminPassword),
  );

  const normalizedOwnerPhone = normalizeOwnerPhone(ownerPhone);
  await prisma.$executeRawUnsafe(
    `INSERT INTO cafe_owner_accounts (id, phone, display_name, cafe_id, password_hash, role, is_active, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'cafe_owner', TRUE, NOW(), NOW())
     ON CONFLICT (phone) DO UPDATE SET
       display_name = EXCLUDED.display_name,
       cafe_id = EXCLUDED.cafe_id,
       password_hash = EXCLUDED.password_hash,
       role = 'cafe_owner',
       is_active = TRUE,
       updated_at = NOW()`,
    randomUUID(),
    normalizedOwnerPhone,
    'Fresh Test Cafe Owner',
    cafeId,
    await hashPassword(ownerPassword),
  );

  await prisma.$executeRawUnsafe(
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name VARCHAR(150) NOT NULL,
      phone_number VARCHAR(20) NOT NULL UNIQUE,
      email VARCHAR(255) UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      preferred_locale VARCHAR(5) NOT NULL DEFAULT 'ar',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ
    )`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TABLE IF NOT EXISTS cafe_staff (
      id TEXT PRIMARY KEY,
      cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_title VARCHAR(50) NOT NULL DEFAULT 'staff',
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (cafe_id, user_id)
    )`,
  );

  const baristaId = randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO users (id, full_name, phone_number, email, password_hash, status, preferred_locale, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'active', 'ar', NOW(), NOW())
     ON CONFLICT (phone_number) DO UPDATE SET
       full_name = EXCLUDED.full_name,
       email = EXCLUDED.email,
       password_hash = EXCLUDED.password_hash,
       status = 'active',
       deleted_at = NULL,
       updated_at = NOW()
     RETURNING id`,
    baristaId,
    'Fresh Test Barista',
    baristaPhone,
    'test-barista@cupback.local',
    await hashPassword(baristaPassword),
  );
  const baristaRows = await prisma.$queryRawUnsafe(
    'SELECT id FROM users WHERE phone_number = $1 LIMIT 1',
    baristaPhone,
  );
  await prisma.$executeRawUnsafe(
    `INSERT INTO cafe_staff (id, cafe_id, user_id, role_title, is_active, created_at, updated_at)
     VALUES ($1, $2, $3, 'barista', TRUE, NOW(), NOW())
     ON CONFLICT (cafe_id, user_id) DO UPDATE SET
       role_title = 'barista',
       is_active = TRUE,
       updated_at = NOW()`,
    randomUUID(),
    cafeId,
    baristaRows[0].id,
  );

  await prisma.$executeRawUnsafe(
    `INSERT INTO customer_accounts (id, full_name, phone_number, phone_verified_at, status, created_at, updated_at)
     VALUES ($1, $2, $3, NULL, 'active', NOW(), NOW())
     ON CONFLICT (phone_number) DO UPDATE SET
       full_name = EXCLUDED.full_name,
       status = 'active',
       deleted_at = NULL,
       updated_at = NOW()`,
    randomUUID(),
    'Fresh Test Client',
    customerPhone,
  );

  const rows = [
    ['role', 'name', 'login', 'password_or_method', 'cafe_id', 'cafe_name'],
    ['platform_admin', 'Fresh Test Admin', adminEmail, adminPassword, '', 'CupBack Platform'],
    ['cafe_owner', 'Fresh Test Cafe Owner', normalizedOwnerPhone, ownerPassword, cafeId, cafe[0].nameAr],
    ['barista', 'Fresh Test Barista', baristaPhone, baristaPassword, cafeId, cafe[0].nameAr],
    ['customer', 'Fresh Test Client', customerPhone, 'OTP only', '', ''],
  ];
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
  const outputPath = path.resolve(process.cwd(), 'fresh-test-users.csv');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, '\ufeff' + csv, 'utf8');

  console.log(`Created 4 fresh test roles for cafe ${cafeId}.`);
  console.log(`Credentials CSV: ${outputPath}`);
}

main()
  .catch((error) => {
    console.error(`Failed to create test users: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(closeRuntimeStore);
