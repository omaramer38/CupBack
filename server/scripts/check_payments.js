import { prisma } from '../storage/runtime-store.js';

async function main() {
  const payments = await prisma.$queryRawUnsafe(`
    SELECT id, receipt_number, cafe_id, amount_piasters, payment_method, intended_allocation_type, created_at 
    FROM platform_payments 
    ORDER BY created_at DESC 
    LIMIT 5
  `);
  console.log('platform_payments:', payments);
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
