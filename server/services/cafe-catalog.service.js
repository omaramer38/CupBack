import { syncNormalizedCatalog } from '../storage/catalog-store.js';
import { invalidateCatalogCache, publishCommittedEvent } from '../storage/catalog-cache.js';
import { insertOutboxEvent } from './sse-outbox.service.js';


/**
 * Idempotently ensures covering order indexes on catalog_products and catalog_categories.
 */
export async function ensureCafeCatalogIndexes(prisma) {
  // Indexes are applied by Prisma migrations before application startup.
  void prisma;
}

/**
 * Persist cafe open/busy/closed reception status directly in PostgreSQL
 * (single runtime_records row + cafes row + BullMQ outbox event), avoiding saveDb().
 */
export async function persistCafeStatusPostgres({
  prisma,
  cafeId,
  cafe,
  runtimeSnapshot,
  apiInstanceId,
  jobPriority = 5,
}) {
  const { menu = [], orders = [], offers = [], customers = [], ...cafeCore } = cafe;
  const cafeCorePayload = JSON.parse(JSON.stringify(cafeCore));

  const outboxSeq = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      'UPDATE cafes SET "isOpen" = $2, "statusNote" = $3, "updatedAt" = NOW() WHERE id = $1',
      cafeId,
      Boolean(cafe.status?.isOpen ?? true),
      String(cafe.status?.note || '').slice(0, 300),
    );
    await tx.runtimeRecord.upsert({
      where: { collection_recordId: { collection: 'cafes', recordId: cafeId } },
      create: { collection: 'cafes', recordId: cafeId, payload: cafeCorePayload, updatedAt: new Date() },
      update: { payload: cafeCorePayload, updatedAt: new Date() },
    });
    return insertOutboxEvent(tx, {
      eventType: 'catalog.changed',
      aggregateId: cafeId,
      priority: jobPriority,
      payload: { cafeId, action: 'status_updated', status: cafe.status, origin: apiInstanceId },
    });
  });

  if (runtimeSnapshot && typeof runtimeSnapshot.set === 'function') {
    runtimeSnapshot.set(`cafes\u0000${cafeId}`, cafeCorePayload);
  }
  await invalidateCatalogCache([cafeId]);
  await publishCommittedEvent({ ...(outboxSeq ? { sseId: outboxSeq } : {}), eventType: 'catalog.changed', cafeId, action: 'status_updated', status: cafe.status, origin: apiInstanceId });
  return { outboxSeq };
}

/**
 * Persist targeted menu/stock additions, edits, restocks, or deletions directly in PostgreSQL
 * without flattening or scanning the entire runtime state (`saveDb()`).
 */
export async function persistCafeMenuChangesPostgres({
  prisma,
  cafeId,
  cafe,
  changedProducts = [],
  removedProductIds = [],
  action = 'catalog_refresh',
  runtimeSnapshot,
  apiInstanceId,
  jobPriority = 5,
}) {
  const changedIds = changedProducts.map((p) => String(p.id));
  const cleanRemovedIds = removedProductIds.map(String);
  const menuList = Array.isArray(cafe.menu) ? cafe.menu : [];

  const outboxSeq = await prisma.$transaction(async (tx) => {
    await syncNormalizedCatalog(tx, cafeId, cafe, {
      includeCatalog: false,
      productIds: changedIds,
      removedProductIds: cleanRemovedIds,
    });

    for (const product of changedProducts) {
      const entityId = String(product.id);
      const recordId = `${cafeId}:${entityId}`;
      const pos = Math.max(0, menuList.findIndex((item) => String(item.id) === entityId));
      const payload = { position: pos, value: JSON.parse(JSON.stringify(product)) };
      await tx.runtimeRecord.upsert({
        where: { collection_recordId: { collection: 'menu', recordId } },
        create: { collection: 'menu', recordId, payload, updatedAt: new Date() },
        update: { payload, updatedAt: new Date() },
      });
    }

    if (cleanRemovedIds.length > 0) {
      const removedRecordIds = cleanRemovedIds.map((id) => `${cafeId}:${id}`);
      await tx.runtimeRecord.deleteMany({
        where: { collection: 'menu', recordId: { in: removedRecordIds } },
      });
    }

    return insertOutboxEvent(tx, {
      eventType: 'catalog.changed',
      aggregateId: cafeId,
      priority: jobPriority,
      payload: { cafeId, action, origin: apiInstanceId },
    });
  });

  if (runtimeSnapshot && typeof runtimeSnapshot.set === 'function') {
    for (const product of changedProducts) {
      const entityId = String(product.id);
      const recordId = `${cafeId}:${entityId}`;
      const pos = Math.max(0, menuList.findIndex((item) => String(item.id) === entityId));
      runtimeSnapshot.set(`menu\u0000${recordId}`, { position: pos, value: JSON.parse(JSON.stringify(product)) });
    }
    for (const id of cleanRemovedIds) {
      runtimeSnapshot.delete(`menu\u0000${cafeId}:${id}`);
    }
  }

  await invalidateCatalogCache([cafeId]);
  await publishCommittedEvent({ ...(outboxSeq ? { sseId: outboxSeq } : {}), eventType: 'catalog.changed', cafeId, action, origin: apiInstanceId });
  return { outboxSeq };
}
