import { prisma } from '../storage/runtime-store.js';

async function main() {
  const cafeId = 'cafe_1';
  const customers = await prisma.$queryRawUnsafe("SELECT * FROM runtime_records WHERE collection = 'customers' AND record_id LIKE $1 || ':%'", cafeId);
  console.log('Customers in runtime_records:', JSON.stringify(customers, null, 2));

  const offers = await prisma.$queryRawUnsafe("SELECT * FROM runtime_records WHERE collection = 'offers' AND record_id LIKE $1 || ':%'", cafeId);
  console.log('Offers in runtime_records:', JSON.stringify(offers, null, 2));

  const appearance = await prisma.$queryRawUnsafe("SELECT * FROM cafe_appearance WHERE cafe_id = $1", cafeId);
  console.log('Appearance config:', JSON.stringify(appearance, null, 2));

  const payments = await prisma.$queryRawUnsafe("SELECT * FROM platform_payments WHERE cafe_id = $1 ORDER BY created_at DESC", cafeId);
  console.log('Platform payments:', JSON.stringify(payments, null, 2));

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
