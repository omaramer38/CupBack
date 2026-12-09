import { prisma } from '../storage/runtime-store.js';

async function main() {
  const cols = await prisma.$queryRawUnsafe(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'customers'
  `);
  console.log('customers columns:', cols);

  const rows = await prisma.$queryRawUnsafe(`SELECT * FROM customers LIMIT 5`);
  console.log('customers rows:', rows);

  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
