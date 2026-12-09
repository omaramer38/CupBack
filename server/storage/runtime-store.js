import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { syncNormalizedCatalog, readNormalizedCatalog, readNormalizedAppearance } from './catalog-store.js';
import { invalidateCatalogCache } from './catalog-cache.js';
import { getDatabaseUrl } from '../config/environment.js';
import { insertOutboxEvent } from '../services/sse-outbox.service.js';

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localEnvPath = path.join(serverDir, '.env');
if (fs.existsSync(localEnvPath)) {
  for (const line of fs.readFileSync(localEnvPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]] !== undefined) continue;
    let value = match[2];
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[match[1]] = value;
  }
}

const { PrismaClient } = await import('@prisma/client');
const prismaDatabaseUrl = process.env.DATABASE_URL ? getDatabaseUrl(process.env) : undefined;
export const prisma = prismaDatabaseUrl
  ? new PrismaClient({ datasources: { db: { url: prismaDatabaseUrl } } })
  : new PrismaClient();
export const API_INSTANCE_ID = randomUUID();

export function createOrderOutboxPayload({ cafeId, action, order, statusChanged, origin } = {}) {
  const payload = { cafeId, action, order, statusChanged, origin };
  if (typeof order?.customerId === 'string' && order.customerId.trim().length > 0) {
    payload.customerId = order.customerId;
  }
  return payload;
}

export function getRuntimeStartupLimits(env = process.env) {
  const bounded = (name, fallback, max) => {
    const parsed = Number.parseInt(env[name] || '', 10);
    return Number.isFinite(parsed) ? Math.max(0, Math.min(max, parsed)) : fallback;
  };
  return {
    ordersPerCafe: bounded('RUNTIME_STARTUP_ORDERS_PER_CAFE', 100, 500),
    customersPerCafe: bounded('RUNTIME_STARTUP_CUSTOMERS_PER_CAFE', 150, 500),
    offersPerCafe: bounded('RUNTIME_STARTUP_OFFERS_PER_CAFE', 50, 200),
  };
}

function plainCopy(value) {
  return JSON.parse(JSON.stringify(value));
}

export function flattenRuntimeState(state) {
  const records = new Map();
  records.set('meta\u0000root', {
    collection: 'meta',
    recordId: 'root',
    payload: plainCopy(state.meta || {}),
  });

  for (const [cafeId, cafe] of Object.entries(state.cafes || {})) {
    const { menu = [], orders = [], offers = [], customers = [], ...cafeCore } = cafe;
    records.set(`cafes\u0000${cafeId}`, {
      collection: 'cafes',
      recordId: cafeId,
      payload: plainCopy(cafeCore),
    });

    for (const [collection, values] of Object.entries({ menu, orders, offers, customers })) {
      values.forEach((value, position) => {
        const entityId = value?.id ?? value?.customerId ?? `row-${position}`;
        const recordId = `${cafeId}:${String(entityId)}`;
        const stablePosition = collection === 'orders'
          ? (Number.isFinite(Date.parse(value?.createdAt)) ? -Date.parse(value.createdAt) : 0)
          : position;
        records.set(`${collection}\u0000${recordId}`, {
          collection,
          recordId,
          payload: { position: stablePosition, value: plainCopy(value) },
        });
      });
    }
  }
  return records;
}

export function inflateRuntimeState(rows) {
  const state = { cafes: {}, meta: {} };
  const listsByCafe = new Map();
  for (const row of rows) {
    if (row.collection === 'meta') {
      state.meta = row.payload;
      continue;
    }
    if (row.collection === 'cafes') {
      state.cafes[row.recordId] = { ...row.payload, menu: [], orders: [], offers: [], customers: [] };
      continue;
    }
    if (!['menu', 'orders', 'offers', 'customers'].includes(row.collection)) continue;
    const separator = row.recordId.indexOf(':');
    if (separator < 1) continue;
    const cafeId = row.recordId.slice(0, separator);
    const record = row.payload;
    const key = `${cafeId}\u0000${row.collection}`;
    const list = listsByCafe.get(key) || [];
    list.push({ position: record.position ?? 0, value: record.value });
    listsByCafe.set(key, list);
  }

  for (const [key, records] of listsByCafe) {
    const separator = key.indexOf('\u0000');
    const cafeId = key.slice(0, separator);
    const collection = key.slice(separator + 1);
    const cafe = state.cafes[cafeId];
    if (cafe) cafe[collection] = records.sort((a, b) => a.position - b.position).map((item) => item.value);
  }
  return state;
}

export async function readRuntimeState() {
  const limits = getRuntimeStartupLimits();
  const rows = await prisma.$queryRawUnsafe(`
    WITH ranked AS (
      SELECT collection, record_id AS "recordId", payload, updated_at AS "updatedAt",
             ROW_NUMBER() OVER (
               PARTITION BY collection, split_part(record_id, ':', 1)
               ORDER BY (payload->>'position')::bigint ASC NULLS LAST, record_id ASC
             ) AS row_number
      FROM runtime_records
      WHERE collection IN ('meta', 'cafes', 'orders', 'offers', 'customers')
    )
    SELECT collection, "recordId", payload, "updatedAt"
    FROM ranked
    WHERE collection NOT IN ('orders', 'offers', 'customers')
       OR (collection = 'orders' AND row_number <= ${limits.ordersPerCafe})
       OR (collection = 'offers' AND row_number <= ${limits.offersPerCafe})
       OR (collection = 'customers' AND row_number <= ${limits.customersPerCafe})
    ORDER BY collection ASC, "recordId" ASC
  `);
  const state = inflateRuntimeState(rows);
  const cafeIds = Object.keys(state.cafes);
  const [counts, legacyMenuCounts] = await Promise.all([
    prisma.$queryRawUnsafe('SELECT cafe_id, COUNT(*)::int AS products FROM catalog_products WHERE cafe_id=ANY($1::text[]) GROUP BY cafe_id', cafeIds),
    prisma.$queryRawUnsafe("SELECT split_part(record_id, ':', 1) AS cafe_id, COUNT(*)::int AS products FROM runtime_records WHERE collection = 'menu' AND split_part(record_id, ':', 1) = ANY($1::text[]) GROUP BY 1", cafeIds),
  ]);
  const normalizedCounts = new Map(counts.map((row) => [row.cafe_id, row.products]));
  const legacyCounts = new Map(legacyMenuCounts.map((row) => [row.cafe_id, row.products]));
  const missingCatalog = cafeIds.some((cafeId) => (legacyCounts.get(cafeId) || 0) > 0 && (normalizedCounts.get(cafeId) || 0) === 0);
  if (missingCatalog) throw new Error('Normalized catalog is missing or out of sync. Run `npm --prefix server run db:backfill-catalog` before starting the API.');
  const catalog = await readNormalizedCatalog(prisma, Object.keys(state.cafes));
  const appearance = await readNormalizedAppearance(prisma, Object.keys(state.cafes));
  if (appearance.size !== cafeIds.length) throw new Error('Cafe appearance settings are missing from PostgreSQL. Run `npm --prefix server run db:backfill-catalog` before starting the API.');
  for (const [cafeId, menu] of catalog) state.cafes[cafeId].menu = menu;
  for (const [cafeId, branding] of appearance) state.cafes[cafeId].branding = branding;
  return { state, snapshot: new Map(rows.map((row) => [`${row.collection}\u0000${row.recordId}`, row.payload])) };
}

export async function writeRuntimeState(state, previousSnapshot, jobPriority = 10) {
  const current = flattenRuntimeState(state);
  const changed = [...current.values()].filter((record) => {
    const prior = previousSnapshot.get(`${record.collection}\u0000${record.recordId}`);
    return JSON.stringify(prior) !== JSON.stringify(record.payload);
  });
  const removed = [...previousSnapshot.keys()].filter((key) => !current.has(key));

  await prisma.$transaction(async (tx) => {
    for (const record of changed) {
      await tx.runtimeRecord.upsert({
        where: { collection_recordId: { collection: record.collection, recordId: record.recordId } },
        create: { ...record, updatedAt: new Date() },
        update: { payload: record.payload, updatedAt: new Date() },
      });
    }
    for (const key of removed) {
      const [collection, recordId] = key.split('\u0000');
      await tx.runtimeRecord.deleteMany({ where: { collection, recordId } });
    }
    const profileCafeIds = new Set();
    const catalogChanges = new Map();
    const catalogChange = (cafeId) => {
      if (!catalogChanges.has(cafeId)) catalogChanges.set(cafeId, { changed: new Set(), removed: new Set() });
      return catalogChanges.get(cafeId);
    };
    for (const record of changed) {
      if (record.collection === 'cafes') profileCafeIds.add(record.recordId);
      else if (record.collection === 'menu') {
        const separator = record.recordId.indexOf(':');
        if (separator > 0) catalogChange(record.recordId.slice(0, separator)).changed.add(record.recordId.slice(separator + 1));
      }
    }
    for (const key of removed) {
      const [collection, recordId] = key.split('\u0000');
      if (collection === 'menu') {
        const separator = recordId.indexOf(':');
        if (separator > 0) catalogChange(recordId.slice(0, separator)).removed.add(recordId.slice(separator + 1));
      }
    }
    for (const cafeId of profileCafeIds) {
      const cafe = state.cafes[cafeId];
      if (cafe) await syncNormalizedCatalog(tx, cafeId, cafe, { includeCatalog: false });
    }
    const affectedCatalogCafeIds = new Set([...profileCafeIds, ...catalogChanges.keys()]);
    for (const cafeId of affectedCatalogCafeIds) {
      const cafe = state.cafes[cafeId];
      if (cafe && catalogChanges.has(cafeId)) {
        const { changed: changedIds, removed: removedIds } = catalogChanges.get(cafeId);
        await syncNormalizedCatalog(tx, cafeId, cafe, { includeCatalog: false, productIds: [...changedIds], removedProductIds: [...removedIds] });
      }
    }
    for (const cafeId of affectedCatalogCafeIds) {
      const cafe = state.cafes[cafeId];
      if (cafe) {
        await insertOutboxEvent(tx, {
          eventType: 'catalog.changed',
          aggregateId: cafeId,
          priority: jobPriority,
          payload: { cafeId, action: 'catalog_refresh', origin: API_INSTANCE_ID },
        });
      }
    }
    for (const record of changed.filter((entry) => entry.collection === 'orders')) {
      const cafeId = record.recordId.slice(0, record.recordId.indexOf(':'));
      const prior = previousSnapshot.get(`orders\u0000${record.recordId}`);
      const order = record.payload?.value;
      if (!cafeId || !order) continue;
      const isNew = !prior;
      const statusChanged = !isNew && prior?.payload?.value?.state !== order.state;
      await insertOutboxEvent(tx, {
        eventType: isNew ? 'order.created' : 'order.updated',
        aggregateId: order.id || record.recordId,
        priority: isNew ? 10 : jobPriority,
        payload: createOrderOutboxPayload({ cafeId, action: isNew ? 'new_order' : 'order_status_updated', order, statusChanged, origin: API_INSTANCE_ID }),
      });
    }
  });

  const updatedCafeIds = new Set(changed.filter((record) => record.collection === 'cafes').map((record) => record.recordId));
  changed.filter((record) => record.collection === 'menu').forEach((record) => updatedCafeIds.add(record.recordId.slice(0, record.recordId.indexOf(':'))));
  removed.filter((key) => key.startsWith('menu\u0000')).forEach((key) => updatedCafeIds.add(key.split('\u0000')[1].split(':')[0]));
  await invalidateCatalogCache([...updatedCafeIds]);

  return current;
}

export async function closeRuntimeStore() {
  const { closeCatalogCache } = await import('./catalog-cache.js');
  const results = await Promise.allSettled([closeCatalogCache(), prisma.$disconnect()]);
  const failures = results
    .filter((result) => result.status === 'rejected')
    .map((result) => result.reason);
  if (failures.length) {
    throw new AggregateError(failures, 'Runtime store shutdown failed.');
  }
}
