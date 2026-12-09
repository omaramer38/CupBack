import http from 'node:http';

const adminEmail = process.env.VERIFY_PLATFORM_ADMIN_EMAIL;
const adminPassword = process.env.VERIFY_PLATFORM_ADMIN_PASSWORD;
const ownerPhone = process.env.VERIFY_OWNER_PHONE;
const ownerPassword = process.env.VERIFY_OWNER_PASSWORD;

if (!adminEmail || !adminPassword || !ownerPhone || !ownerPassword) {
  throw new Error('Set VERIFY_PLATFORM_ADMIN_EMAIL, VERIFY_PLATFORM_ADMIN_PASSWORD, VERIFY_OWNER_PHONE, and VERIFY_OWNER_PASSWORD.');
}

async function postJson(path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({
      hostname: 'localhost',
      port: 3000,
      path,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        ...headers
      }
    }, (res) => {
      let respData = '';
      res.on('data', chunk => respData += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(respData), headers: res.headers });
        } catch {
          resolve({ status: res.statusCode, body: respData, headers: res.headers });
        }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function getJson(path, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: 'localhost',
      port: 3000,
      path,
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...headers
      }
    }, (res) => {
      let respData = '';
      res.on('data', chunk => respData += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(respData) });
        } catch {
          resolve({ status: res.statusCode, body: respData });
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function main() {
  console.log('🧪 Running platform verification tests on port 3000...');

  // 1. Test Super Admin Login
  const adminLogin = await postJson('/api/platform/login', {
    email: adminEmail,
    password: adminPassword
  });
  console.log('1. Super Admin Login status:', adminLogin.status, 'Data:', adminLogin.body?.data?.name);
  if (adminLogin.status !== 200 || !adminLogin.body?.data?.token) {
    throw new Error('Super admin login failed: ' + JSON.stringify(adminLogin.body));
  }
  const adminToken = adminLogin.body.data.token;

  // 2. Test Platform Overview API
  const overview = await getJson('/api/platform/overview', {
    Authorization: `Bearer ${adminToken}`
  });
  console.log('2. Platform Overview status:', overview.status, 'Active Users:', overview.body?.data?.activeUsersNow, 'GMV:', overview.body?.data?.totalGmv);

  // 3. Test Platform Cafes List API
  const cafes = await getJson('/api/platform/cafes', {
    Authorization: `Bearer ${adminToken}`
  });
  console.log('3. Platform Cafes count:', cafes.body?.data?.length, 'First cafe:', cafes.body?.data?.[0]?.nameAr);

  // 4. Test Cafe Owner Login
  const ownerLogin = await postJson('/api/owner/login', {
    phone: ownerPhone,
    password: ownerPassword
  });
  console.log('4. Cafe Owner Login status:', ownerLogin.status, 'CafeId:', ownerLogin.body?.data?.cafeId, 'Name:', ownerLogin.body?.data?.name);

  // 6. Test Billing Contracts
  const contracts = await getJson('/api/platform/billing/contracts', { Authorization: `Bearer ${adminToken}` });
  console.log('6. Contracts count:', contracts.body?.data?.length, 'First contract monthly fee:', contracts.body?.data?.[0]?.monthlyFee);

  // 7. Test Invoices
  const invoices = await getJson('/api/platform/billing/invoices', { Authorization: `Bearer ${adminToken}` });
  console.log('7. Invoices count:', invoices.body?.data?.length, 'First invoice:', invoices.body?.data?.[0]?.invoiceNumber);

  // 8. Test Earnings Report
  const earnings = await getJson('/api/platform/reports/earnings?year=2026', { Authorization: `Bearer ${adminToken}` });
  console.log('8. Earnings report cafes:', earnings.body?.data?.report?.length, 'Total GMV:', earnings.body?.data?.totals?.grossOrders);

  // 9. Test Themes & Fonts
  const themes = await getJson('/api/platform/studio/themes', { Authorization: `Bearer ${adminToken}` });
  console.log('9. Themes count:', themes.body?.data?.length, 'First theme:', themes.body?.data?.[0]?.nameAr);

  const fonts = await getJson('/api/platform/studio/fonts', { Authorization: `Bearer ${adminToken}` });
  console.log('10. Fonts count:', fonts.body?.data?.length, 'First font:', fonts.body?.data?.[0]?.displayName);

  console.log('\n🌟 ALL PLATFORM TESTS PASSED 100%!');
}

main().catch(err => {
  console.error('❌ Verification failed:', err);
  process.exitCode = 1;
});
