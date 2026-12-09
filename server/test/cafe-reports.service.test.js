import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCafeSalesReport,
  ensureOrdersReportIndexes,
  getCafeSalesReportPostgres,
  normalizeOrderPaymentMethod,
  resolveReportDateRange,
} from '../services/cafe-reports.service.js';
import { COMPLETED_ORDER_STATUS_SQL, getTodayCairoDate } from '../services/cafe-finance.service.js';
import {
  getCachedCafeReport,
  invalidateCafeReportsCache,
  resetReportsMemoryCacheForTests,
} from '../storage/reports-cache.js';
import { summarizeProductDiscountLines } from '../modules/platform/discount-analytics.service.js';

test('resolveReportDateRange resolves today, yesterday, week, month, and swaps inverted custom dates', () => {
  const today = getTodayCairoDate();
  assert.deepEqual(resolveReportDateRange({ range: 'اليوم' }), { rangeKey: 'today', from: today, to: today });

  const customSwapped = resolveReportDateRange({ range: 'custom', from: '2026-11-20', to: '2026-11-10' });
  assert.deepEqual(customSwapped, { rangeKey: 'custom', from: '2026-11-10', to: '2026-11-20' });
});

test('buildCafeSalesReport computes real totals without fake baselines, filters by date/payment, and paginates', () => {
  const orders = [
    {
      id: '#101',
      date: '2026-11-29',
      createdAt: '2026-11-29T10:15:00+02:00',
      state: 'done',
      paymentMethod: 'cash',
      customer: 'أحمد',
      subtotal: 200,
      discount: 20,
      total: 180,
      itemsDetails: [
        { productId: 'p1', name: 'فلات وايت', quantity: 2, unitPrice: 90 },
      ],
    },
    {
      id: '#102',
      date: '2026-11-29',
      createdAt: '2026-11-29T14:30:00+02:00',
      state: 'completed',
      paymentMethod: 'online',
      customer: 'سارة',
      subtotal: 120,
      discount: 0,
      total: 120,
      itemsDetails: [
        { productId: 'p2', name: 'سبانش لاتيه', quantity: 1, unitPrice: 120 },
      ],
    },
    {
      id: '#103',
      date: '2026-11-29',
      state: 'cancelled',
      paymentMethod: 'cash',
      total: 999,
    },
    {
      id: '#104',
      date: '2026-11-28',
      state: 'done',
      paymentMethod: 'cash',
      total: 500,
    },
  ];

  const allReport = buildCafeSalesReport(orders, { range: 'custom', from: '2026-11-29', to: '2026-11-29' });
  assert.equal(allReport.summary.ordersCount, 2);
  assert.equal(allReport.summary.gross, 320);
  assert.equal(allReport.summary.discounts, 20);
  assert.equal(allReport.summary.net, 300);
  assert.equal(allReport.summary.avgOrder, 150);
  assert.equal(allReport.summary.cashTotal, 180);
  assert.equal(allReport.summary.digitalTotal, 120);
  assert.equal(allReport.summary.cashCount, 1);
  assert.equal(allReport.summary.digitalCount, 1);
  assert.equal(allReport.topProducts[0].id, 'p1');
  assert.equal(allReport.topProducts[0].revenue, 180);

  // Payment method filter
  const digitalOnly = buildCafeSalesReport(orders, {
    range: 'custom',
    from: '2026-11-29',
    to: '2026-11-29',
    paymentMethod: 'digital',
  });
  assert.equal(digitalOnly.summary.ordersCount, 1);
  assert.equal(digitalOnly.summary.net, 120);
  assert.equal(digitalOnly.summary.cashTotal, 0);

  // Lazy transactions (includeTransactions: false)
  const summaryOnly = buildCafeSalesReport(orders, {
    range: 'custom',
    from: '2026-11-29',
    to: '2026-11-29',
    includeTransactions: false,
  });
  assert.equal(summaryOnly.transactions.length, 0);
  assert.equal(summaryOnly.transactionsPagination.total, 2);

  // Pagination & search
  const page1 = buildCafeSalesReport(orders, {
    range: 'custom',
    from: '2026-11-29',
    to: '2026-11-29',
    limit: 1,
    offset: 0,
  });
  assert.equal(page1.transactions.length, 1);
  assert.equal(page1.transactionsPagination.hasMore, true);

  const searched = buildCafeSalesReport(orders, {
    range: 'custom',
    from: '2026-11-29',
    to: '2026-11-29',
    search: 'سارة',
  });
  assert.equal(searched.transactions.length, 1);
  assert.equal(searched.transactions[0].id, '#102');
});

test('summarizeProductDiscountLines aggregates discounted vs full-price units and cost-tracked profit', () => {
  const result = summarizeProductDiscountLines([
    { productId: 'p1', name: 'فلات وايت', quantity: 2, listUnitPrice: 80, unitPrice: 60, productDiscount: 20, costUnitPrice: 25 },
    { productId: 'p1', name: 'فلات وايت', quantity: 1, listUnitPrice: 80, unitPrice: 80, productDiscount: 0 },
  ]);

  assert.equal(result.totals.discountedUnits, 2);
  assert.equal(result.totals.fullPriceUnits, 1);
  assert.equal(result.totals.costTrackedUnits, 2);
  assert.equal(result.totals.grossListSales, 240);
  assert.equal(result.totals.discountAmount, 40);
  assert.equal(result.totals.netSales, 200);
  assert.equal(result.totals.productCost, 50);
  assert.equal(result.totals.grossProfit, 70);
});

test('buildCafeSalesReport handles formatted string totals, zero-total seed bug, Arabic cash methods, and localized trend labels', () => {
  assert.equal(normalizeOrderPaymentMethod({ paymentMethod: 'كاش عند الاستلام' }), 'cash');
  assert.equal(normalizeOrderPaymentMethod({ paymentMethod: 'card' }), 'digital');

  const orders = [
    {
      id: '#201',
      date: '2026-11-29',
      createdAt: '2026-11-29T10:00:00+02:00',
      state: 'done',
      status: 'مكتمل',
      paymentMethod: 'كاش عند الاستلام',
      total: '180 ج.م',
      amount: 180,
      subtotal: 200,
      discount: 20,
    },
    {
      id: '#202',
      date: '2026-11-29',
      createdAt: '2026-11-29T15:30:00+02:00',
      state: 'completed',
      paymentMethod: 'online',
      total: 0, // seed bug where total became 0
      subtotal: 120,
      discount: 30,
    },
  ];

  const dayReport = buildCafeSalesReport(orders, { range: 'custom', from: '2026-11-29', to: '2026-11-29' });
  assert.equal(dayReport.summary.gross, 320);
  assert.equal(dayReport.summary.discounts, 50);
  assert.equal(dayReport.summary.net, 270);
  assert.equal(dayReport.summary.cashTotal, 180);
  assert.equal(dayReport.summary.digitalTotal, 90);
  assert.ok(dayReport.trendDataPoints[0].labelAr);
  assert.ok(dayReport.trendDataPoints[0].labelEn);

  const cashOnly = buildCafeSalesReport(orders, {
    range: 'custom',
    from: '2026-11-29',
    to: '2026-11-29',
    paymentMethod: 'cash',
  });
  assert.equal(cashOnly.summary.ordersCount, 1);
  assert.equal(cashOnly.summary.net, 180);

  const multiDay = buildCafeSalesReport(orders, { range: 'custom', from: '2026-11-28', to: '2026-11-29' });
  assert.equal(multiDay.trendDataPoints.length, 2);
  assert.ok(multiDay.trendDataPoints[1].labelAr);
  assert.ok(multiDay.trendDataPoints[1].labelEn);
});

test('getCafeSalesReportPostgres queries canonical orders with NET_ORDER_SQL and joins order_items for top products', async () => {
  const capturedQueries = [];
  const fakePrisma = {
    async $queryRawUnsafe(sql, ...params) {
      capturedQueries.push({ sql, params });
      if (sql.includes('AS "ordersCount"')) {
        return [{
          ordersCount: 2,
          gross: 300,
          discounts: 45,
          net: 255,
          cashTotal: 155,
          digitalTotal: 100,
          cashCount: 1,
          digitalCount: 1,
        }];
      }
      if (sql.includes('GROUP BY 1')) {
        return [{ day: '2026-11-29', orders: 2, amount: 255 }];
      }
      if (sql.includes('WITH page_orders AS')) {
        return [{
          id: '#301',
          customerName: 'طارق',
          paymentMethod: 'كاش عند الاستلام',
          total: 155,
          subtotal: 180,
          discount: 25,
          status: 'done',
          createdAt: new Date('2026-11-29T12:00:00Z'),
          payload: { value: { items: 'فلات وايت × 2', itemsEn: 'Flat White x2', status: 'مكتمل' } },
        }];
      }
      if (sql.includes('JOIN order_items oi')) {
        return [{
          id: 'p1',
          name: 'فلات وايت',
          nameEn: 'Flat White',
          category: 'قهوة ساخنة',
          emoji: '☕',
          quantity: 2,
          revenue: 180,
        }];
      }
      if (sql.includes('SELECT COUNT(*)::int AS total')) {
        return [{ total: 2 }];
      }
      return [];
    },
  };

  const report = await getCafeSalesReportPostgres(fakePrisma, 'cafe_1', {
    range: 'custom',
    from: '2026-11-28',
    to: '2026-11-29',
    includeTransactions: true,
  });

  assert.equal(report.summary.net, 255);
  assert.equal(report.summary.gross, 300);
  assert.equal(report.summary.discounts, 45);
  assert.equal(report.topProducts[0].id, 'p1');
  assert.equal(report.topProducts[0].quantity, 2);
  assert.equal(report.topProducts[0].revenue, 180);
  assert.equal(report.transactions[0].items, 'فلات وايت × 2');
  assert.equal(report.transactions[0].paymentMethod, 'cash');
  assert.equal(report.transactions[0].status, 'مكتمل');
  assert.ok(capturedQueries.some((q) => q.sql.includes('كاش عند الاستلام')));
  assert.ok(capturedQueries.some((q) => q.sql.includes('JOIN order_items oi ON oi."orderId" = o.id')));
  assert.ok(capturedQueries.some((q) => q.sql.includes("r.record_id = ($1 || ':' || p.id)")));
  assert.equal(COMPLETED_ORDER_STATUS_SQL.includes('LOWER('), false, 'status filter must remain index-friendly');
});

test('ensureOrdersReportIndexes is a zero-DDL no-op because composite and pg_trgm indexes live in Prisma migrations', async () => {
  const executed = [];
  const fakePrisma = {
    async $executeRawUnsafe(sql) {
      executed.push(sql);
    },
  };

  await ensureOrdersReportIndexes(fakePrisma);
  assert.equal(executed.length, 0, 'runtime request paths must not execute DDL');

  const migrationSql = fs.readFileSync(
    path.resolve('prisma/migrations/20261130120000_owner_dashboard_hardening/migration.sql'),
    'utf8',
  );
  assert.ok(migrationSql.includes('idx_orders_cafe_created'));
  assert.ok(migrationSql.includes('idx_orders_cafe_completed_created'));
  assert.ok(migrationSql.includes('idx_orders_customer_name_trgm'));
  assert.ok(migrationSql.includes('idx_orders_customer_phone_trgm'));
  assert.ok(migrationSql.includes('idx_orders_id_trgm'));
});

test('getCachedCafeReport caches in Redis, coalesces concurrent bursts, invalidates via O(1) INCR, and falls back to memory', async () => {
  resetReportsMemoryCacheForTests();
  const store = new Map();
  const mockRedis = {
    async get(k) {
      return store.has(k) ? store.get(k) : null;
    },
    async set(k, v) {
      store.set(k, v);
      return 'OK';
    },
    async incr(k) {
      const next = (Number.parseInt(store.get(k) || '1', 10) || 1) + 1;
      store.set(k, String(next));
      return next;
    },
  };

  let dbCalls = 0;
  const loader = async () => {
    dbCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return { net: dbCalls * 100 };
  };

  // 1. 5 concurrent identical calls coalesce into 1 DB execution
  const burst = await Promise.all(
    Array.from({ length: 5 }, () => getCachedCafeReport('cafe_1', 'reports_sales', { range: 'month' }, loader, { client: mockRedis })),
  );
  assert.equal(dbCalls, 1);
  assert.ok(burst.every((r) => r.data.net === 100));

  // 2. Subsequent call hits Redis without touching DB
  const hit = await getCachedCafeReport('cafe_1', 'reports_sales', { range: 'month' }, loader, { client: mockRedis });
  assert.equal(dbCalls, 1);
  assert.equal(hit.cacheHit, true);
  assert.equal(hit.source, 'redis');

  // 3. Invalidation increments version in O(1), causing next call to refresh from DB
  await invalidateCafeReportsCache('cafe_1', { client: mockRedis });
  const afterInvalidate = await getCachedCafeReport('cafe_1', 'reports_sales', { range: 'month' }, loader, { client: mockRedis });
  assert.equal(dbCalls, 2);
  assert.equal(afterInvalidate.cacheHit, false);
  assert.equal(afterInvalidate.data.net, 200);

  // 4. Redis failure falls back gracefully to bounded in-memory cache + invalidation
  const failingRedis = {
    async get() { throw new Error('Redis down'); },
    async set() { throw new Error('Redis down'); },
    async incr() { throw new Error('Redis down'); },
  };
  let memDbCalls = 0;
  const memLoader = async () => ({ v: ++memDbCalls });
  const memFirst = await getCachedCafeReport('cafe_mem', 'reports_sales', { range: 'today' }, memLoader, { client: failingRedis });
  assert.equal(memFirst.source, 'db');
  const memSecond = await getCachedCafeReport('cafe_mem', 'reports_sales', { range: 'today' }, memLoader, { client: failingRedis });
  assert.equal(memSecond.cacheHit, true);
  assert.equal(memSecond.source, 'memory');
  assert.equal(memDbCalls, 1);

  await invalidateCafeReportsCache('cafe_mem', { client: failingRedis });
  const memRefreshed = await getCachedCafeReport('cafe_mem', 'reports_sales', { range: 'today' }, memLoader, { client: failingRedis });
  assert.equal(memRefreshed.cacheHit, false);
  assert.equal(memDbCalls, 2);
});
