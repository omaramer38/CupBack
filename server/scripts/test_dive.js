import { getCafeDeepDive } from '../modules/platform/cafes.service.js';

async function main() {
  const data = await getCafeDeepDive('cafe_1');
  console.log('--- Deep Dive for cafe_1 ---');
  console.log('cafe.totalSales:', data.cafe.totalSales);
  console.log('cafe.platformRevenue:', data.cafe.platformRevenue);
  console.log('products count:', data.products.length);
  console.log('customers count:', data.customers.length);
  console.log('offers count:', data.offers.length);
  console.log('monthlyEarnings:', data.monthlyEarnings);
  console.log('reviews count:', data.reviews.length);
  console.log('payments count:', data.payments.length);
  console.log('storageUsage:', data.storageUsage);
  process.exit(0);
}

main().catch(err => {
  console.error('Error in deep dive:', err);
  process.exit(1);
});
