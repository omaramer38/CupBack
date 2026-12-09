import { randomUUID } from 'node:crypto';
import { prisma, closeRuntimeStore } from '../storage/runtime-store.js';
import { hashPassword, isKnownInsecurePassword, normalizeOwnerPhone } from '../auth/security.js';

const seedPassword = process.env.SEED_ACCOUNTS_PASSWORD || '';

async function main() {
  if (process.env.NODE_ENV === 'production' || process.env.ENABLE_DEMO_ACCOUNTS !== 'true') {
    throw new Error('Demo account seeding is disabled. Set ENABLE_DEMO_ACCOUNTS=true only in a local development environment.');
  }
  if (seedPassword.length < 12 || seedPassword.length > 256 || isKnownInsecurePassword(seedPassword)) {
    throw new Error('Set SEED_ACCOUNTS_PASSWORD to a unique password with at least 12 characters.');
  }
  const passwordHash = await hashPassword(seedPassword);

  // 1. Platform Super Admin (مالك المنصة)
  const superAdminEmail = 'admin@cupback.com';
  await prisma.$executeRawUnsafe(
    `INSERT INTO platform_admin_accounts (id, email, display_name, password_hash, is_active, created_at, updated_at)
     VALUES ($1, $2, $3, $4, TRUE, NOW(), NOW())
     ON CONFLICT (email) DO UPDATE SET
       display_name = EXCLUDED.display_name,
       password_hash = EXCLUDED.password_hash,
       is_active = TRUE,
       updated_at = NOW()`,
    randomUUID(),
    superAdminEmail,
    'مالك المنصة (Super Admin)',
    passwordHash
  );
  console.log(`✅ Super Admin ready: ${superAdminEmail}`);

  // 2. Cafe Owners (أصحاب الكافيهات الـ 4)
  const cafeOwners = [
    {
      cafeId: 'cafe_1',
      cafeName: 'مقهى الزيتون',
      phone: '01012345671',
      displayName: 'طارق عبد الله (كابتن طارق - الزيتون)'
    },
    {
      cafeId: 'cafe_2',
      cafeName: 'كافيه أروما (Aroma)',
      phone: '01011112222',
      displayName: 'م. محمد (أروما كافيه)'
    },
    {
      cafeId: 'cafe_3',
      cafeName: 'مقهى البلدة',
      phone: '01022223333',
      displayName: 'أ. محمود (مقهى البلدة)'
    },
    {
      cafeId: 'cafe_4',
      cafeName: 'روسترز هب (Roasters)',
      phone: '01033334444',
      displayName: 'شريف كمال (روسترز هب)'
    }
  ];

  for (const owner of cafeOwners) {
    const normalizedPhone = normalizeOwnerPhone(owner.phone);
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
      normalizedPhone,
      owner.displayName,
      owner.cafeId,
      passwordHash
    );
    console.log(`✅ Owner for [${owner.cafeName}] (${owner.phone})`);
  }

  console.log('\n🎉 All local demo accounts successfully provisioned!');
}

main()
  .catch((err) => {
    console.error('❌ Failed to seed accounts:', err.message);
    process.exitCode = 1;
  })
  .finally(closeRuntimeStore);
