import { createHash } from 'node:crypto';

const stableId = (prefix, value) => `${prefix}_${createHash('sha256').update(String(value)).digest('hex').slice(0, 32)}`;
const clean = (value, limit = 100) => String(value ?? '').trim().slice(0, limit);
const normalizeKey = (value) => clean(value, 100).normalize('NFKC').toLocaleLowerCase('ar').replace(/[\u064B-\u065F\u0670]/g, '').replace(/\s+/g, ' ');
const money = (value) => BigInt(Math.max(0, Math.round(Number(value || 0) * 100)));

function optionLabel(option) {
  return clean(option?.name || option?.label || option?.nameEn || option?.labelEn || 'اختيار');
}

function cleanOptionDisplayText(text, extraPrice) {
  const cleaned = clean(text, 100);
  if (!cleaned || Number(extraPrice || 0) <= 0) return cleaned;
  return cleaned
    .replace(/\s*\(\s*\+?\s*\d+(?:\.\d+)?\s*(?:ج\.?م\.?|EGP|جنيه)\s*\)\s*$/i, '')
    .trim() || cleaned;
}

export async function syncNormalizedCatalog(tx, cafeId, cafe, { includeCatalog = true, productIds: changedProductIds = [], removedProductIds = [] } = {}) {
  await tx.$executeRawUnsafe(
    'INSERT INTO cafes (id, name, "nameEn", category, location, phone, rating, "brandColorHex", "brandFont", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW()) ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, "nameEn"=EXCLUDED."nameEn", category=EXCLUDED.category, location=EXCLUDED.location, phone=EXCLUDED.phone, rating=EXCLUDED.rating, "brandColorHex"=EXCLUDED."brandColorHex", "brandFont"=EXCLUDED."brandFont", "updatedAt"=NOW()',
    cafeId, clean(cafe.name || cafe.nameAr || cafeId, 150), clean(cafe.nameEn, 150), clean(cafe.category || 'مقهى مختص'), clean(cafe.location || ''), clean(cafe.phone || ''), Number(cafe.rating || 0), clean(cafe.branding?.primaryColor || '#6D4C41', 10), clean(cafe.branding?.fontFamily || 'Tajawal', 50),
  );

  await tx.$executeRawUnsafe(
    'INSERT INTO cafe_appearance (cafe_id, config, revision, updated_at) VALUES ($1,$2::jsonb,1,NOW()) ON CONFLICT (cafe_id) DO UPDATE SET config=EXCLUDED.config, revision=cafe_appearance.revision+1, updated_at=NOW()',
    cafeId, JSON.stringify(cafe.branding || {}),
  );

  const requestedProducts = new Set(changedProductIds.map(String));
  const menu = includeCatalog ? (cafe.menu || []) : (cafe.menu || []).filter((product) => requestedProducts.has(String(product.id)));
  const categories = new Map();
  for (const [position, product] of menu.entries()) {
    const nameAr = clean(product.category || 'أخرى');
    const key = normalizeKey(nameAr);
    if (!categories.has(key)) categories.set(key, { id: stableId('cat', `${cafeId}:${key}`), key, nameAr, nameEn: clean(product.categoryEn), position });
  }
  const categoryIds = [...categories.values()].map((category) => category.id);
  for (const category of categories.values()) {
    await tx.$executeRawUnsafe(
      'INSERT INTO catalog_categories(id,cafe_id,name_ar,name_en,normalized_key,display_order) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(cafe_id,normalized_key) DO UPDATE SET name_ar=EXCLUDED.name_ar,name_en=EXCLUDED.name_en,display_order=EXCLUDED.display_order',
      category.id, cafeId, category.nameAr, category.nameEn, category.key, category.position,
    );
  }

  const normalizedProductIds = [];
  const usedGroups = new Set();
  for (const [position, product] of menu.entries()) {
    const legacyProductId = clean(product.id || stableId('product', `${cafeId}:${position}:${product.name}`), 120);
    const productId = stableId('prod', `${cafeId}:${legacyProductId}`);
    normalizedProductIds.push(productId);
    const categoryKey = normalizeKey(product.category || 'أخرى');
    const categoryId = categories.get(categoryKey).id;
    const metadata = { ...product };
    for (const field of ['id', 'cafeId', 'name', 'nameEn', 'category', 'categoryEn', 'desc', 'descEn', 'image', 'priceVal', 'price', 'costVal', 'internalNotes', 'stock', 'isAvailable', 'sizes', 'sugarOptions', 'milkOptions', 'extras']) delete metadata[field];
    metadata.legacyId = legacyProductId;
    await tx.$executeRawUnsafe(
      'INSERT INTO catalog_products(id,cafe_id,category_id,name_ar,name_en,description,image_url,price_piasters,cost_piasters,is_available,display_order,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) ON CONFLICT(id) DO UPDATE SET cafe_id=EXCLUDED.cafe_id,category_id=EXCLUDED.category_id,name_ar=EXCLUDED.name_ar,name_en=EXCLUDED.name_en,description=EXCLUDED.description,image_url=EXCLUDED.image_url,price_piasters=EXCLUDED.price_piasters,cost_piasters=EXCLUDED.cost_piasters,is_available=EXCLUDED.is_available,display_order=EXCLUDED.display_order,metadata=EXCLUDED.metadata',
      productId, cafeId, categoryId, clean(product.name, 150), clean(product.nameEn || product.name, 150), clean(product.desc || product.description || '', 4000), clean(product.image || '', 2048), money(product.priceVal), money(product.costVal), Boolean(product.isAvailable ?? product.stock ?? true), position, JSON.stringify(metadata),
    );
    await tx.$executeRawUnsafe('DELETE FROM catalog_variants WHERE product_id=$1', productId);
    const sizes = Array.isArray(product.sizes) ? product.sizes : [];
    for (const [sizePosition, size] of sizes.entries()) {
      await tx.$executeRawUnsafe(
        'INSERT INTO catalog_variants(id,product_id,name_ar,name_en,price_piasters,is_default,display_order) VALUES($1,$2,$3,$4,$5,$6,$7)',
      stableId('var', `${productId}:${sizePosition}:${optionLabel(size)}`), productId, clean(size.name || size.label || optionLabel(size)), clean(size.nameEn || size.labelEn), money(size.price ?? size.extraPrice ?? product.priceVal), Boolean(size.isDefault || (sizePosition === 0 && !sizes.some((entry) => entry.isDefault))), sizePosition,
      );
    }

    await tx.$executeRawUnsafe('DELETE FROM catalog_product_option_groups WHERE product_id=$1', productId);
    for (const kind of ['sugar', 'milk', 'extras']) {
      const options = Array.isArray(product[`${kind === 'extras' ? 'extras' : `${kind}Options`}`]) ? product[`${kind === 'extras' ? 'extras' : `${kind}Options`}`] : [];
      if (!options.length) continue;
      const groupName = kind === 'sugar' ? 'السكر' : kind === 'milk' ? 'نوع الحليب' : 'الإضافات';
      const groupId = stableId('grp', `${cafeId}:${kind}:${productId}`);
      usedGroups.add(groupId);
      await tx.$executeRawUnsafe('INSERT INTO catalog_option_groups(id,cafe_id,kind,name_ar,name_en) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET name_ar=EXCLUDED.name_ar,name_en=EXCLUDED.name_en', groupId, cafeId, kind, groupName, kind);
      const actualGroupId = groupId;
      await tx.$executeRawUnsafe('INSERT INTO catalog_product_option_groups(product_id,group_id,display_order) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', productId, actualGroupId, kind === 'sugar' ? 0 : kind === 'milk' ? 1 : 2);
      await tx.$executeRawUnsafe('DELETE FROM catalog_options WHERE group_id=$1', actualGroupId);
      for (const [optionPosition, option] of options.entries()) {
        const extraAmount = Number(option.extraPrice ?? option.price ?? 0);
        const cleanNameAr = cleanOptionDisplayText(option.name || option.label || optionLabel(option), extraAmount);
        const cleanNameEn = cleanOptionDisplayText(option.nameEn || option.labelEn || '', extraAmount);
        await tx.$executeRawUnsafe(
          'INSERT INTO catalog_options(id,group_id,name_ar,name_en,price_piasters,display_order) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO UPDATE SET name_ar=EXCLUDED.name_ar,name_en=EXCLUDED.name_en,price_piasters=EXCLUDED.price_piasters,display_order=EXCLUDED.display_order',
          stableId('opt', `${actualGroupId}:${optionPosition}:${cleanNameAr}`), actualGroupId, cleanNameAr, cleanNameEn, money(extraAmount), optionPosition,
        );
      }
    }
  }
  if (includeCatalog) {
    await tx.$executeRawUnsafe('DELETE FROM catalog_products WHERE cafe_id=$1 AND NOT (id = ANY($2::text[]))', cafeId, normalizedProductIds);
    await tx.$executeRawUnsafe('DELETE FROM catalog_categories WHERE cafe_id=$1 AND NOT (id = ANY($2::text[]))', cafeId, categoryIds);
    if (usedGroups.size) await tx.$executeRawUnsafe('DELETE FROM catalog_option_groups WHERE cafe_id=$1 AND NOT (id = ANY($2::text[]))', cafeId, [...usedGroups]);
    else await tx.$executeRawUnsafe('DELETE FROM catalog_option_groups WHERE cafe_id=$1', cafeId);
  } else {
    for (const legacyId of removedProductIds) {
      const id = stableId('prod', `${cafeId}:${legacyId}`);
      await tx.$executeRawUnsafe('DELETE FROM catalog_products WHERE cafe_id=$1 AND id=$2', cafeId, id);
    }
    await tx.$executeRawUnsafe('DELETE FROM catalog_categories c WHERE c.cafe_id=$1 AND NOT EXISTS (SELECT 1 FROM catalog_products p WHERE p.category_id=c.id AND p.cafe_id=c.cafe_id)', cafeId);
    await tx.$executeRawUnsafe('DELETE FROM catalog_option_groups g WHERE g.cafe_id=$1 AND NOT EXISTS (SELECT 1 FROM catalog_product_option_groups pg WHERE pg.group_id=g.id)', cafeId);
  }
}

export async function readNormalizedCatalog(prisma, cafeIds) {
  if (!cafeIds.length) return new Map();
  const results = await prisma.$queryRawUnsafe(
    `WITH cafe_products AS (
       SELECT p.id, p.cafe_id, p.name_ar, p.name_en, p.description, p.image_url,
              p.price_piasters, p.cost_piasters, p.is_available, p.display_order, p.metadata,
              c.name_ar AS category_ar, c.name_en AS category_en
       FROM catalog_products p
       JOIN catalog_categories c ON c.id = p.category_id AND c.cafe_id = p.cafe_id
       WHERE p.cafe_id = ANY($1::text[])
     ),
     variant_agg AS (
       SELECT v.product_id,
              jsonb_agg(
                jsonb_build_object(
                  'id', v.id,
                  'name', v.name_ar,
                  'nameEn', v.name_en,
                  'price', v.price_piasters::numeric / 100,
                  'isDefault', v.is_default
                )
                ORDER BY v.display_order
              ) AS sizes
       FROM catalog_variants v
       JOIN cafe_products cp ON cp.id = v.product_id
       GROUP BY v.product_id
     ),
     option_kind_agg AS (
       SELECT pg.product_id, g.kind,
              jsonb_agg(
                jsonb_build_object(
                  'id', o.id,
                  'name', o.name_ar,
                  'nameEn', o.name_en,
                  'extraPrice', o.price_piasters::numeric / 100
                )
                ORDER BY o.display_order
              ) AS options
       FROM catalog_product_option_groups pg
       JOIN cafe_products cp ON cp.id = pg.product_id
       JOIN catalog_option_groups g ON g.id = pg.group_id
       JOIN catalog_options o ON o.group_id = g.id
       GROUP BY pg.product_id, g.kind
     ),
     option_agg AS (
       SELECT product_id, jsonb_object_agg(kind, options) AS configured_options
       FROM option_kind_agg
       GROUP BY product_id
     )
     SELECT cp.*,
            COALESCE(va.sizes, '[]'::jsonb) AS sizes,
            COALESCE(oa.configured_options, '{}'::jsonb) AS configured_options
     FROM cafe_products cp
     LEFT JOIN variant_agg va ON va.product_id = cp.id
     LEFT JOIN option_agg oa ON oa.product_id = cp.id
     ORDER BY cp.cafe_id, cp.display_order`,
    cafeIds,
  );
  const normalizeOptionsList = (list) => (Array.isArray(list) ? list : []).map((opt) => ({
    ...opt,
    name: cleanOptionDisplayText(opt?.name, opt?.extraPrice),
    nameEn: cleanOptionDisplayText(opt?.nameEn, opt?.extraPrice),
  }));
  const byCafe = new Map(cafeIds.map((id) => [id, []]));
  for (const row of results) {
    const { legacyId, ...metadata } = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    const configured = row.configured_options || {};
    byCafe.get(row.cafe_id)?.push({
      ...metadata,
      id: legacyId || row.id,
      cafeId: row.cafe_id,
      name: row.name_ar,
      nameEn: row.name_en,
      category: row.category_ar,
      categoryEn: row.category_en,
      desc: row.description || '',
      image: row.image_url || '',
      priceVal: Number(row.price_piasters) / 100,
      price: `${Number(row.price_piasters) / 100} ج.م`,
      costVal: Number(row.cost_piasters) / 100,
      isAvailable: row.is_available,
      stock: row.is_available,
      sizes: row.sizes,
      sugarOptions: normalizeOptionsList(configured.sugar),
      milkOptions: normalizeOptionsList(configured.milk),
      extras: normalizeOptionsList(configured.extras),
    });
  }
  return byCafe;
}

export async function readNormalizedAppearance(prisma, cafeIds) {
  if (!cafeIds.length) return new Map();
  const rows = await prisma.$queryRawUnsafe('SELECT cafe_id,config FROM cafe_appearance WHERE cafe_id=ANY($1::text[])', cafeIds);
  return new Map(rows.map((row) => {
    const rawConfig = row.config && typeof row.config === 'object' ? { ...row.config } : {};
    if (!Array.isArray(rawConfig.gallery) && Array.isArray(rawConfig.ambienceGallery)) {
      rawConfig.gallery = rawConfig.ambienceGallery;
    }
    delete rawConfig.ambienceGallery;
    return [row.cafe_id, rawConfig];
  }));
}

/**
 * Lightweight catalog reader for /api/cafes?compact=true:
 * avoids fetching all variants/options of every menu item across the entire platform.
 */
export async function readCompactDirectoryCatalog(prisma, cafeIds, featuredProductByCafe = new Map()) {
  if (!Array.isArray(cafeIds) || !cafeIds.length) return new Map();

  const aggRows = await prisma.$queryRawUnsafe(`
    SELECT
      p.cafe_id AS "cafeId",
      COUNT(*)::int AS "menuCount",
      COALESCE(ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(TRIM(c.name_ar), '')), NULL), ARRAY[]::text[]) AS "categoriesAr",
      COALESCE(ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(TRIM(c.name_en), '')), NULL), ARRAY[]::text[]) AS "categoriesEn"
    FROM catalog_products p
    JOIN catalog_categories c ON c.id = p.category_id AND c.cafe_id = p.cafe_id
    WHERE p.cafe_id = ANY($1::text[])
    GROUP BY p.cafe_id
  `, cafeIds);

  const featuredLegacyIds = [];
  for (const cafeId of cafeIds) {
    const fId = featuredProductByCafe?.get?.(cafeId);
    if (fId) featuredLegacyIds.push(`${cafeId}::${String(fId)}`);
  }

  const productRows = await prisma.$queryRawUnsafe(`
    SELECT DISTINCT ON (p.cafe_id)
      p.id,
      p.cafe_id AS "cafeId",
      p.name_ar,
      p.name_en,
      p.description,
      p.image_url,
      p.price_piasters,
      p.is_available,
      p.metadata,
      c.name_ar AS category_ar,
      c.name_en AS category_en
    FROM catalog_products p
    JOIN catalog_categories c ON c.id = p.category_id AND c.cafe_id = p.cafe_id
    WHERE p.cafe_id = ANY($1::text[])
    ORDER BY
      p.cafe_id,
      ((p.cafe_id || '::' || COALESCE(p.metadata->>'legacyId', p.id)) = ANY($2::text[])) DESC,
      p.is_available DESC,
      p.display_order ASC
  `, cafeIds, featuredLegacyIds);

  const featuredMap = new Map();
  for (const row of productRows) {
    const { legacyId, ...metadata } = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
    featuredMap.set(row.cafeId, {
      ...metadata,
      id: legacyId || row.id,
      cafeId: row.cafeId,
      name: row.name_ar,
      nameEn: row.name_en,
      category: row.category_ar,
      categoryEn: row.category_en,
      desc: row.description || '',
      image: row.image_url || '',
      priceVal: Number(row.price_piasters) / 100,
      price: `${Number(row.price_piasters) / 100} ج.م`,
      isAvailable: row.is_available,
      stock: row.is_available,
      sizes: [],
      sugarOptions: [],
      milkOptions: [],
      extras: [],
    });
  }

  const result = new Map();
  for (const cafeId of cafeIds) {
    result.set(cafeId, { menuCount: 0, menuCategories: [], compactMenu: [] });
  }
  for (const agg of aggRows) {
    const categoriesSet = new Set([
      ...(Array.isArray(agg.categoriesAr) ? agg.categoriesAr : []),
      ...(Array.isArray(agg.categoriesEn) ? agg.categoriesEn : []),
    ]);
    const featured = featuredMap.get(agg.cafeId);
    result.set(agg.cafeId, {
      menuCount: Number(agg.menuCount || 0),
      menuCategories: [...categoriesSet],
      compactMenu: featured ? [featured] : [],
    });
  }
  return result;
}
