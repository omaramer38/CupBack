import { prisma } from '../storage/runtime-store.js';

async function main() {
  const cols = await prisma.$queryRawUnsafe(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'cafe_offers'
  `);
  console.log('cafe_offers columns:', cols);

  const offers = await prisma.$queryRawUnsafe(`SELECT * FROM cafe_offers`);
  console.log('cafe_offers rows:', offers);

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
