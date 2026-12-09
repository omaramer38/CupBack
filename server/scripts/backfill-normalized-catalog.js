import { prisma, inflateRuntimeState, closeRuntimeStore } from '../storage/runtime-store.js';
import { syncNormalizedCatalog, readNormalizedCatalog } from '../storage/catalog-store.js';

async function main() {
  const legacyRows = await prisma.runtimeRecord.findMany({ orderBy: [{ collection: 'asc' }, { recordId: 'asc' }] });
  const state = inflateRuntimeState(legacyRows);
  const cafeIds = Object.keys(state.cafes);
  const expectedProducts = cafeIds.reduce((total, cafeId) => total + (state.cafes[cafeId].menu || []).length, 0);
  const currentCounts = await prisma.$queryRawUnsafe(
    'SELECT (SELECT COUNT(*) FROM catalog_categories WHERE cafe_id=ANY($1::text[]))::int AS categories,(SELECT COUNT(*) FROM catalog_products WHERE cafe_id=ANY($1::text[]))::int AS products,(SELECT COUNT(*) FROM catalog_variants v JOIN catalog_products p ON p.id=v.product_id WHERE p.cafe_id=ANY($1::text[]))::int AS variants,(SELECT COUNT(*) FROM catalog_option_groups WHERE cafe_id=ANY($1::text[]))::int AS option_groups,(SELECT COUNT(*) FROM catalog_options o JOIN catalog_option_groups g ON g.id=o.group_id WHERE g.cafe_id=ANY($1::text[]))::int AS options,(SELECT COUNT(*) FROM cafe_appearance WHERE cafe_id=ANY($1::text[]))::int AS appearances',
    cafeIds,
  );
  const existing = currentCounts[0];
  const expectedVariants = cafeIds.reduce((sum, id) => sum + (state.cafes[id].menu || []).reduce((c, p) => c + (p.sizes || []).length, 0), 0);
  const expectedGroups = cafeIds.reduce((sum, id) => sum + (state.cafes[id].menu || []).reduce((c, p) => c + ['sugarOptions','milkOptions','extras'].filter((field) => Array.isArray(p[field]) && p[field].length).length, 0), 0);
  const expectedOptions = cafeIds.reduce((sum, id) => sum + (state.cafes[id].menu || []).reduce((c, p) => c + ['sugarOptions','milkOptions','extras'].reduce((n, field) => n + (Array.isArray(p[field]) ? p[field].length : 0), 0), 0), 0);
  const expectedCategories = cafeIds.reduce((sum, id) => sum + new Set((state.cafes[id].menu || []).map((p) => String(p.category || 'أخرى').trim().normalize('NFKC').toLocaleLowerCase('ar').replace(/[\u064B-\u065F\u0670]/g, '').replace(/\s+/g, ' '))).size, 0);
  const forced = process.argv.includes('--force');
  const countsMatch = Number(existing.categories) === expectedCategories && Number(existing.products) === expectedProducts && Number(existing.variants) === expectedVariants && Number(existing.option_groups) === expectedGroups && Number(existing.options) === expectedOptions && Number(existing.appearances) === cafeIds.length;
  if (forced || !countsMatch) {
    await prisma.$transaction(async (tx) => {
      for (const [cafeId, cafe] of Object.entries(state.cafes)) await syncNormalizedCatalog(tx, cafeId, cafe);
    });
  }
  const result = await prisma.$queryRawUnsafe(
    'SELECT (SELECT COUNT(*) FROM catalog_categories WHERE cafe_id=ANY($1::text[]))::int AS categories,(SELECT COUNT(*) FROM catalog_products WHERE cafe_id=ANY($1::text[]))::int AS products,(SELECT COUNT(*) FROM catalog_variants v JOIN catalog_products p ON p.id=v.product_id WHERE p.cafe_id=ANY($1::text[]))::int AS variants,(SELECT COUNT(*) FROM catalog_option_groups WHERE cafe_id=ANY($1::text[]))::int AS option_groups',
    cafeIds,
  );
  const publicReadModel = await readNormalizedCatalog(prisma, cafeIds);
  const readableProducts = [...publicReadModel.values()].reduce((sum, menu) => sum + menu.length, 0);
  if (Number(result[0]?.products) !== expectedProducts || readableProducts !== expectedProducts) throw new Error(`Catalog backfill mismatch: expected ${expectedProducts} products, stored ${result[0]?.products}, readable ${readableProducts}.`);
  console.log(JSON.stringify({ success: true, cafes: cafeIds.length, ...result[0], expectedProducts, backfillApplied: forced || !countsMatch, legacyRecordsPreserved: true }, null, 2));
}

main().catch((error) => { console.error('Catalog backfill failed:', error.message); process.exitCode = 1; }).finally(closeRuntimeStore);
