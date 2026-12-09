import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ensureCafeFinanceIndexes,
  getCafeFinanceSummary,
  listCafeFinanceOrders,
  listCafePlatformInvoices,
  parseMonthRange,
} from '../services/cafe-finance.service.js';
import { requiresCafeOwnerAuthentication } from '../services/cafe-reviews.service.js';

function createInMemoryFinancePrisma() {
  const state = {
    orders: [],
    contracts: [],
    invoices: [],
  };

  return {
    state,
    async $queryRawUnsafe(sql, ...params) {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('SELECT COUNT(*)::int AS "ordersCount"')) {
        const [cafeId, startTs, endTs] = params;
        const start = new Date(startTs).getTime();
        const end = new Date(endTs).getTime();
        const matched = state.orders.filter((o) => {
          const t = new Date(o.createdAt).getTime();
          return o.cafeId === cafeId && ['done', 'completed'].includes(o.status) && t >= start && t < end;
        });
        return [{
          ordersCount: matched.length,
          netSales: matched.reduce((s, o) => s + Number(o.total || 0), 0),
          totalDiscounts: matched.reduce((s, o) => s + Number(o.discount || 0), 0),
          cashSales: matched.filter((o) => (o.paymentMethod || 'cash').toLowerCase() === 'cash').reduce((s, o) => s + Number(o.total || 0), 0),
          onlineSales: matched.filter((o) => (o.paymentMethod || 'cash').toLowerCase() !== 'cash').reduce((s, o) => s + Number(o.total || 0), 0),
        }];
      }

      if (normalized.startsWith('SELECT id, "customerName"')) {
        const [cafeId, startTs, endTs, limit, offset] = params;
        const start = new Date(startTs).getTime();
        const end = new Date(endTs).getTime();
        const matched = state.orders.filter((o) => {
          const t = new Date(o.createdAt).getTime();
          return o.cafeId === cafeId && ['done', 'completed'].includes(o.status) && t >= start && t < end;
        });
        return matched.slice(offset, offset + limit).map((o) => ({
          id: o.id,
          customerName: o.customerName || 'عميل',
          subtotal: o.subtotal ?? o.total,
          discount: o.discount || 0,
          total: o.total,
          paymentMethod: o.paymentMethod || 'cash',
          status: o.status,
          createdAt: '2026-11-20 14:00',
        }));
      }

      if (normalized.startsWith('SELECT COUNT(*)::int AS total FROM orders')) {
        const [cafeId, startTs, endTs] = params;
        const start = new Date(startTs).getTime();
        const end = new Date(endTs).getTime();
        const matched = state.orders.filter((o) => {
          const t = new Date(o.createdAt).getTime();
          return o.cafeId === cafeId && ['done', 'completed'].includes(o.status) && t >= start && t < end;
        });
        return [{ total: matched.length }];
      }

      if (normalized.startsWith('SELECT commission_bps::int AS "commissionBps"')) {
        const [cafeId] = params;
        const found = state.contracts.find((c) => c.cafeId === cafeId);
        return found ? [found] : [];
      }

      if (normalized.startsWith('SELECT COALESCE(SUM(total_due_piasters - paid_piasters), 0)::bigint AS "outstandingPiasters"')) {
        const [cafeId] = params;
        const total = state.invoices
          .filter((i) => i.cafeId === cafeId && i.status !== 'VOID')
          .reduce((s, i) => s + (i.totalDuePiasters - i.paidPiasters), 0n);
        return [{ outstandingPiasters: total }];
      }

      if (normalized.startsWith('SELECT id, invoice_number AS "invoiceNumber"')) {
        const [cafeId] = params;
        return state.invoices
          .filter((i) => i.cafeId === cafeId && i.status !== 'VOID')
          .map((i) => ({
            id: i.id,
            invoiceNumber: i.invoiceNumber,
            periodStart: i.periodStart,
            periodEnd: i.periodEnd,
            dueDate: i.dueDate,
            ordersCount: i.ordersCount,
            grossOrdersPiasters: i.grossOrdersPiasters,
            totalDuePiasters: i.totalDuePiasters,
            paidPiasters: i.paidPiasters,
            status: i.status,
          }));
      }

      return [];
    },
  };
}

test('parseMonthRange computes half-open date bounds including December year rollover', () => {
  assert.deepEqual(parseMonthRange('2026-11'), {
    monthKey: '2026-11',
    monthStart: '2026-11-01',
    nextMonthStart: '2026-12-01',
  });
  assert.deepEqual(parseMonthRange('2026-12'), {
    monthKey: '2026-12',
    monthStart: '2026-12-01',
    nextMonthStart: '2027-01-01',
  });
});

test('getCafeFinanceSummary supports both done and completed orders and computes commission & cafe net share', async () => {
  const prisma = createInMemoryFinancePrisma();
  prisma.state.orders.push(
    { id: '#1', cafeId: 'cafe_1', status: 'done', total: 1000, discount: 50, paymentMethod: 'cash', createdAt: '2026-11-10T10:00:00Z' },
    { id: '#2', cafeId: 'cafe_1', status: 'completed', total: 500, discount: 0, paymentMethod: 'online', createdAt: '2026-11-11T10:00:00Z' },
    { id: '#3', cafeId: 'cafe_1', status: 'rejected', total: 9999, discount: 0, paymentMethod: 'cash', createdAt: '2026-11-11T10:00:00Z' },
    { id: '#4', cafeId: 'cafe_2', status: 'done', total: 5000, discount: 0, paymentMethod: 'cash', createdAt: '2026-11-11T10:00:00Z' },
  );
  prisma.state.contracts.push({
    cafeId: 'cafe_1',
    commissionBps: 1000, // 10%
    fixedFeePerOrderPiasters: 500n, // 5 EGP/order -> 10 EGP for 2 orders
    monthlyFeePiasters: 150000n, // 1500 EGP
  });
  prisma.state.invoices.push({
    id: 'inv-1',
    cafeId: 'cafe_1',
    invoiceNumber: 'INV-2026-11',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    dueDate: '2026-12-05',
    ordersCount: 2,
    grossOrdersPiasters: 150000n,
    status: 'ISSUED',
    totalDuePiasters: 20000n,
    paidPiasters: 5000n, // 150 EGP open
  });

  const summary = await getCafeFinanceSummary(prisma, 'cafe_1', { month: '2026-11' });
  assert.equal(summary.ordersCount, 2);
  assert.equal(summary.netSales, 1500);
  assert.equal(summary.cashSales, 1000);
  assert.equal(summary.onlineSales, 500);
  assert.equal(summary.commissionRate, 10);
  assert.equal(summary.fixedFeePerOrder, 5);
  assert.equal(summary.monthlySubscriptionFee, 1500);
  assert.equal(summary.platformCommission, 160); // 10% of 1500 (150) + 2*5 (10)
  assert.equal(summary.cafeNetEarnings, 1340); // 1500 - 160
  assert.equal(summary.outstandingPlatformDue, 150);

  const ordersRes = await listCafeFinanceOrders(prisma, 'cafe_1', { month: '2026-11' });
  assert.equal(ordersRes.items.length, 2);
  assert.equal(ordersRes.items[0].platformFee, 105); // 10% of 1000 + 5
  assert.equal(ordersRes.items[0].cafeNet, 895);

  const invoicesRes = await listCafePlatformInvoices(prisma, 'cafe_1');
  assert.equal(invoicesRes.items.length, 1);
  assert.equal(invoicesRes.items[0].remaining, 150);
});

test('finance routes require authentication', () => {
  assert.equal(requiresCafeOwnerAuthentication('finance/summary', 'GET'), true);
  assert.equal(requiresCafeOwnerAuthentication('finance/orders', 'GET'), true);
  assert.equal(requiresCafeOwnerAuthentication('finance/invoices', 'GET'), true);
});

test('ensureCafeFinanceIndexes is a zero-DDL no-op because finance indexes are provisioned via Prisma migrations', async () => {
  const executed = [];
  const prisma = {
    async $executeRawUnsafe(sql) {
      executed.push(sql);
      return 1;
    },
  };
  await ensureCafeFinanceIndexes(prisma);
  assert.equal(executed.length, 0, 'runtime request paths must not execute DDL');

  const migrationSql = fs.readFileSync(
    path.resolve('prisma/migrations/20261130120000_owner_dashboard_hardening/migration.sql'),
    'utf8',
  );
  assert.ok(migrationSql.includes('idx_platform_invoices_cafe_period'));
  assert.ok(migrationSql.includes('idx_billing_contracts_cafe_active'));
});
