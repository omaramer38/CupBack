import { randomUUID } from 'node:crypto';
import { hashPassword } from '../auth/security.js';
import { prisma, closeRuntimeStore } from '../storage/runtime-store.js';

const email = String(process.env.PLATFORM_ADMIN_EMAIL || '').trim().toLowerCase();
const password = process.env.PLATFORM_ADMIN_PASSWORD || '';
const displayName = String(process.env.PLATFORM_ADMIN_NAME || '').trim();

async function main() {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Set a valid PLATFORM_ADMIN_EMAIL.');
  if (password.length < 12 || password.length > 256) throw new Error('PLATFORM_ADMIN_PASSWORD must be 12 to 256 characters.');
  if (!displayName || displayName.length > 150) throw new Error('Set PLATFORM_ADMIN_NAME (max 150 characters).');
  const passwordHash = await hashPassword(password);
  await prisma.$executeRawUnsafe(
    'INSERT INTO platform_admin_accounts(id,email,display_name,password_hash,is_active,created_at,updated_at) VALUES($1,$2,$3,$4,TRUE,NOW(),NOW()) ON CONFLICT(email) DO UPDATE SET display_name=EXCLUDED.display_name,password_hash=EXCLUDED.password_hash,is_active=TRUE,updated_at=NOW()',
    randomUUID(), email, displayName, passwordHash,
  );
  console.log(`Platform administrator ready: ${email}`);
}

main().catch((error) => { console.error('Platform admin bootstrap failed:', error.message); process.exitCode = 1; }).finally(closeRuntimeStore);
