import { createOwnerSession } from '../auth/security.js';

async function main() {
  const token = createOwnerSession({ id: 'admin_1', cafeId: 'ALL', role: 'platform_admin' });
  const res = await fetch('http://localhost:3000/api/platform/cafes/cafe_1/deep-dive', {
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });
  const json = await res.json();
  console.log('Deep dive API status:', res.status);
  console.log('Deep dive API data keys:', Object.keys(json.data || {}));
  console.log('Total sales:', json.data?.cafe?.totalSales);
  console.log('Platform revenue:', json.data?.cafe?.platformRevenue);
  console.log('Products:', json.data?.products?.length);
  console.log('Customers:', json.data?.customers?.length);
  console.log('Offers:', json.data?.offers?.length);
  console.log('Reviews:', json.data?.reviews?.length);
  console.log('Payments:', json.data?.payments?.length);
  console.log('Storage:', json.data?.storageUsage);
  process.exit(0);
}

main().catch(err => {
  console.error('Fetch error:', err);
  process.exit(1);
});
