import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ensureCafeCatalogIndexes,
  persistCafeMenuChangesPostgres,
  persistCafeStatusPostgres,
} from '../services/cafe-catalog.service.js';
import { closeCatalogCache } from '../storage/catalog-cache.js';

test.after(async () => {
  await closeCatalogCache();
});

function createFakeCatalogPrisma() {
  const executedSql = [];
  const upserts = [];
  const deletes = [];

  const tx = {
    async $executeRawUnsafe(sql, ...params) {
      executedSql.push({ sql, params });
      return 1;
    },
    runtimeRecord: {
      async upsert(args) {
        upserts.push(args);
        return args;
      },
      async deleteMany(args) {
        deletes.push(args);
        return { count: 1 };
      },
    },
  };

  return {
    executedSql,
    upserts,
    deletes,
    async $executeRawUnsafe(sql, ...params) {
      executedSql.push({ sql, params });
      return 1;
    },
    async $transaction(fn) {
      return fn(tx);
    },
  };
}

test('ensureCafeCatalogIndexes is a zero-DDL no-op because catalog indexes are provisioned via Prisma migrations', async () => {
  const prisma = createFakeCatalogPrisma();
  await ensureCafeCatalogIndexes(prisma);
  assert.equal(prisma.executedSql.length, 0, 'runtime request paths must not execute DDL');

  const migrationSql = fs.readFileSync(
    path.resolve('prisma/migrations/20261130120000_owner_dashboard_hardening/migration.sql'),
    'utf8',
  );
  assert.ok(migrationSql.includes('idx_catalog_products_cafe_order'));
  assert.ok(migrationSql.includes('idx_catalog_categories_cafe_order'));
});

test('persistCafeStatusPostgres updates cafes, single runtime_records row, and outbox_events without saveDb()', async () => {
  const prisma = createFakeCatalogPrisma();
  const snapshot = new Map();
  const cafe = {
    id: 'cafe_1',
    name: 'مقهى الاختبار',
    status: { isOpen: false, stateKey: 'closed', note: 'مغلق للصيانة' },
    menu: [],
    orders: [],
    offers: [],
    customers: [],
  };

  await persistCafeStatusPostgres({
    prisma,
    cafeId: 'cafe_1',
    cafe,
    runtimeSnapshot: snapshot,
    apiInstanceId: 'inst_test',
    jobPriority: 5,
  });

  assert.ok(prisma.executedSql.some((q) => q.sql.includes('UPDATE cafes SET "isOpen" = $2')));
  assert.equal(prisma.upserts.length, 1);
  assert.deepEqual(prisma.upserts[0].where, {
    collection_recordId: { collection: 'cafes', recordId: 'cafe_1' },
  });
  assert.ok(prisma.executedSql.some((q) => q.sql.includes('INSERT INTO outbox_events') && q.params[1] === 'catalog.changed'));
  assert.equal(snapshot.has('cafes\u0000cafe_1'), true);
});

test('persistCafeMenuChangesPostgres updates only changed/removed menu rows and emits outbox_events', async () => {
  const prisma = createFakeCatalogPrisma();
  const snapshot = new Map([
    ['menu\u0000cafe_1:prod_old', { position: 0, value: { id: 'prod_old' } }],
  ]);
  const productA = {
    id: 'prod_1',
    cafeId: 'cafe_1',
    name: 'لاتيه',
    nameEn: 'Latte',
    category: 'قهوة ساخنة',
    priceVal: 75,
    stock: true,
    isAvailable: true,
  };
  const cafe = {
    id: 'cafe_1',
    name: 'مقهى الاختبار',
    menu: [productA],
    orders: [],
    offers: [],
    customers: [],
  };

  await persistCafeMenuChangesPostgres({
    prisma,
    cafeId: 'cafe_1',
    cafe,
    changedProducts: [productA],
    removedProductIds: ['prod_old'],
    action: 'product_updated',
    runtimeSnapshot: snapshot,
    apiInstanceId: 'inst_test',
    jobPriority: 5,
  });

  assert.ok(prisma.upserts.some((u) => u.where.collection_recordId.recordId === 'cafe_1:prod_1'));
  assert.equal(prisma.deletes.length, 1);
  assert.deepEqual(prisma.deletes[0].where.recordId.in, ['cafe_1:prod_old']);
  assert.equal(snapshot.has('menu\u0000cafe_1:prod_1'), true);
  assert.equal(snapshot.has('menu\u0000cafe_1:prod_old'), false);
  assert.ok(prisma.executedSql.some((q) => q.sql.includes('INSERT INTO outbox_events') && q.params[1] === 'catalog.changed'));
});

import { readNormalizedCatalog } from '../storage/catalog-store.js';

test('readNormalizedCatalog uses set-based CTEs and strips duplicate inline prices from paid options', async () => {
  let capturedSql = '';
  const mockPrisma = {
    async $queryRawUnsafe(sql) {
      capturedSql = sql;
      return [{
        id: 'prod_1',
        cafe_id: 'cafe_1',
        name_ar: 'فلات وايت',
        name_en: 'Flat White',
        description: '',
        image_url: '',
        price_piasters: 7800,
        cost_piasters: 2500,
        is_available: true,
        display_order: 0,
        metadata: { legacyId: 'p1' },
        category_ar: 'قهوة ساخنة',
        category_en: 'Hot Coffee',
        sizes: [{ id: 'v1', name: 'سنجل', nameEn: 'Single', price: 78, isDefault: true }],
        configured_options: {
          milk: [{ id: 'm1', name: 'حليب شوفان نباتي (+15 ج.م)', nameEn: 'Oat Milk (+15 EGP)', extraPrice: 15 }],
          sugar: [{ id: 's1', name: 'سكر دايت ستيفيا', nameEn: 'Stevia', extraPrice: 5 }],
          extras: [],
        },
      }];
    },
  };
  const map = await readNormalizedCatalog(mockPrisma, ['cafe_1']);
  assert.ok(capturedSql.includes('WITH cafe_products AS'));
  assert.ok(capturedSql.includes('variant_agg AS'));
  assert.ok(capturedSql.includes('option_agg AS'));
  const menu = map.get('cafe_1');
  assert.equal(menu.length, 1);
  assert.equal(menu[0].milkOptions[0].name, 'حليب شوفان نباتي');
  assert.equal(menu[0].milkOptions[0].nameEn, 'Oat Milk');
  assert.equal(menu[0].sugarOptions[0].extraPrice, 5);
});
