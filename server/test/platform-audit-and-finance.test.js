import test from 'node:test';
import assert from 'node:assert/strict';
import { recordAdminAudit, globalPlatformSearch } from '../modules/platform/audit-log.service.js';
import { listAllCafes } from '../modules/platform/cafes.service.js';

test('recordAdminAudit inserts into audit_logs with adminId, old/new values, and IP', async () => {
  let capturedSql = '';
  let capturedParams = [];
  const mockPrisma = {
    async $executeRawUnsafe(sql, ...params) {
      capturedSql = sql;
      capturedParams = params;
      return 1;
    },
  };
  const ok = await recordAdminAudit({
    actorAdminId: 'admin-42',
    cafeId: 'cafe-1',
    action: 'payment_reversed',
    resourceType: 'platform_payment',
    resourceId: 'pay-99',
    oldValues: { amount: 500 },
    newValues: { isReversed: true },
    req: { headers: { 'x-forwarded-for': '197.50.1.2, 10.0.0.1', 'user-agent': 'CupBackAdmin/1.0' } },
    prisma: mockPrisma,
  });

  assert.equal(ok, true);
  assert.match(capturedSql, /INSERT INTO audit_logs/);
  assert.equal(capturedParams[0], 'cafe-1');
  assert.equal(capturedParams[1], 'payment_reversed');
  assert.equal(capturedParams[2], 'platform_payment');
  assert.equal(capturedParams[3], 'pay-99');
  assert.deepEqual(JSON.parse(capturedParams[4]), { amount: 500 });
  assert.deepEqual(JSON.parse(capturedParams[5]), { isReversed: true, _adminId: 'admin-42' });
  assert.equal(capturedParams[6], '197.50.1.2');
});

test('globalPlatformSearch skips queries under 3 chars and queries all 4 entities for longer input', async () => {
  const empty = await globalPlatformSearch({ query: 'a', prisma: {} });
  assert.deepEqual(empty, { cafes: [], invoices: [], payments: [], campaigns: [] });
  const tooShort = await globalPlatformSearch({ query: 'ab', prisma: {} });
  assert.deepEqual(tooShort, { cafes: [], invoices: [], payments: [], campaigns: [] });

  let queryCount = 0;
  const mockPrisma = {
    async $queryRawUnsafe(sql, param) {
      queryCount++;
      assert.equal(param, '%زيتون%');
      if (sql.includes('FROM cafes')) return [{ id: 'c1', nameAr: 'مقهى الزيتون' }];
      return [];
    },
  };
  const res = await globalPlatformSearch({ query: 'زيتون', prisma: mockPrisma });
  assert.equal(queryCount, 4);
  assert.equal(res.cafes.length, 1);
  assert.equal(res.cafes[0].nameAr, 'مقهى الزيتون');
});

test('globalPlatformSearch treats LIKE wildcard characters as literal text', async () => {
  const params = [];
  const mockPrisma = {
    async $queryRawUnsafe(_sql, pattern) { params.push(pattern); return []; },
  };
  await globalPlatformSearch({ query: String.raw`abc%_\def`, prisma: mockPrisma });
  assert.equal(params.length, 4);
  assert.ok(params.every((pattern) => pattern === String.raw`%abc\%\_\\def%`));
});

test('listAllCafes removes unused payment/settlement scans and avoids runtime DDL', async () => {
  const sql = await import('node:fs').then((fs) =>
    fs.readFileSync(new URL('../modules/platform/cafes.service.js', import.meta.url), 'utf8'));
  assert.doesNotMatch(sql, /pay_agg/);
  assert.doesNotMatch(sql, /settle_agg/);
  assert.doesNotMatch(sql, /CREATE TABLE IF NOT EXISTS/);
  assert.doesNotMatch(sql, /ensurePlatformScaleSchema\(\)/);
});
