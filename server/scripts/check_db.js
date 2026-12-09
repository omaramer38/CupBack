import { prisma } from '../storage/runtime-store.js';

async function main() {
  const cafeId = 'cafe_1';
  console.log('=== Checking DB for cafe_1 ===');
  
  const cafe = await prisma.$queryRawUnsafe('SELECT * FROM cafes WHERE id = $1', cafeId);
  console.log('Cafe:', cafe);

  const daily = await prisma.$queryRawUnsafe('SELECT * FROM cafe_daily_stats WHERE cafe_id = $1', cafeId);
  console.log('Daily stats:', daily);

  const products = await prisma.$queryRawUnsafe('SELECT count(*) FROM catalog_products WHERE cafe_id = $1', cafeId);
  console.log('Catalog products:', products);

  const runtimeRecs = await prisma.$queryRawUnsafe("SELECT collection, count(*) FROM runtime_records WHERE record_id LIKE $1 || ':%' GROUP BY collection", cafeId);
  console.log('Runtime records for cafe_1:', runtimeRecs);

  const payments = await prisma.$queryRawUnsafe('SELECT * FROM platform_payments WHERE cafe_id = $1', cafeId);
  console.log('Platform payments count:', payments.length);

  const settlements = await prisma.$queryRawUnsafe('SELECT * FROM cafe_order_settlements WHERE cafe_id = $1', cafeId);
  console.log('Settlements count:', settlements.length);

  const tables = await prisma.$queryRawUnsafe("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name");
  console.log('All DB tables:', tables.map(t => t.table_name));

  process.exit(0);
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
