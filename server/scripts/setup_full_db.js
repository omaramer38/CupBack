import { prisma } from '../storage/runtime-store.js';

async function main() {
  console.log('=== Step 1: Create cafe_customer_reviews Table ===');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS cafe_customer_reviews (
      id TEXT PRIMARY KEY,
      cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NULL,
      rating INTEGER NOT NULL DEFAULT 5,
      comment TEXT NOT NULL,
      likes_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await prisma.$executeRawUnsafe(`
    CREATE INDEX IF NOT EXISTS idx_cafe_customer_reviews_cafe_id ON cafe_customer_reviews(cafe_id)
  `);

  console.log('=== Step 2: Seed Reviews for All Cafes in PostgreSQL ===');
  const cafes = await prisma.$queryRawUnsafe('SELECT id, name FROM cafes');
  
  const reviewsSeed = {
    'cafe_1': [
      { id: 'rev_c1_1', name: 'أحمد محمود', phone: '01012345678', rating: 5, comment: 'قهوة ممتازة جداً والمشروبات الساخنة بتوصل مضبوطة وسريعة.', likes: 6, date: '2026-11-15' },
      { id: 'rev_c1_2', name: 'مريم حسن', phone: '01011223344', rating: 5, comment: 'السبانش لاتيه المثلج حكاية، وخدمة استلام الطلب من الفرع سهلة ومريحة جداً.', likes: 4, date: '2026-11-12' },
      { id: 'rev_c1_3', name: 'إسلام طارق', phone: '01223344556', rating: 4, comment: 'مكان جميل وقهوة مختصة رايقة، استفدت من عرض الكوب السادس هدية مجانية.', likes: 3, date: '2026-11-08' },
      { id: 'rev_c1_4', name: 'سارة خالد', phone: '01122334455', rating: 5, comment: 'طاقم الباريستا محترم والأوردر بيستلم في الميعاد بالضبط بدون أي انتظار.', likes: 8, date: '2026-11-02' }
    ],
    'cafe_2': [
      { id: 'rev_c2_1', name: 'عمر شريف', phone: '01099887766', rating: 5, comment: 'أروما كافيه دائماً الخيار الأول للدراسة والعمل، القهوة لا يعلى عليها.', likes: 5, date: '2026-11-16' },
      { id: 'rev_c2_2', name: 'ياسمين علي', phone: '01233445566', rating: 5, comment: 'الماتشا لاتيه رائعة والخدمة سريعة ومميزة جداً.', likes: 7, date: '2026-11-10' }
    ]
  };

  for (const c of cafes) {
    const defaultList = reviewsSeed[c.id] || [
      { id: `rev_${c.id}_1`, name: 'محمد عبد الله', phone: '01022334455', rating: 5, comment: `تجربة رائعة في ${c.name} وجودة البن عالية جداً.`, likes: 4, date: '2026-11-14' },
      { id: `rev_${c.id}_2`, name: 'نور الدين', phone: '01155667788', rating: 5, comment: 'الطلب وصل في الوقت المحدد والنكهة ممتازة.', likes: 2, date: '2026-11-11' }
    ];

    for (const r of defaultList) {
      await prisma.$executeRawUnsafe(`
        INSERT INTO cafe_customer_reviews (id, cafe_id, customer_name, customer_phone, rating, comment, likes_count, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz)
        ON CONFLICT (id) DO UPDATE SET 
          rating = EXCLUDED.rating,
          comment = EXCLUDED.comment,
          likes_count = EXCLUDED.likes_count
      `, r.id, c.id, r.name, r.phone, r.rating, r.comment, r.likes, `${r.date} 14:00:00+02`);
    }
  }

  console.log('=== Step 3: Populate customers Table in PostgreSQL ===');
  // Copy or insert customers from runtime_records into customers table
  const custRecs = await prisma.$queryRawUnsafe(`SELECT * FROM runtime_records WHERE collection = 'customers'`);
  for (const row of custRecs) {
    const val = row.payload?.value || row.payload;
    const cafeId = row.record_id.split(':')[0];
    const custId = val.id || row.record_id.split(':')[1];
    await prisma.$executeRawUnsafe(`
      INSERT INTO customers (id, "cafeId", name, phone, "stampsCount", "ordersCount", "totalSpent", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        phone = EXCLUDED.phone,
        "stampsCount" = EXCLUDED."stampsCount",
        "ordersCount" = EXCLUDED."ordersCount",
        "totalSpent" = EXCLUDED."totalSpent",
        "updatedAt" = NOW()
    `, custId, cafeId, val.name, val.phone, Number(val.stampsCount || 0), Number(val.orders || 0), Number(val.totalSpent || 0));
  }

  console.log('=== Step 4: Populate cafe_offers Table in PostgreSQL ===');
  // Copy or insert offers from runtime_records into cafe_offers table
  const offerRecs = await prisma.$queryRawUnsafe(`SELECT * FROM runtime_records WHERE collection = 'offers'`);
  for (const row of offerRecs) {
    const val = row.payload?.value || row.payload;
    const cafeId = val.cafeId || row.record_id.split(':')[0];
    const offerId = val.id || row.record_id.split(':')[1];
    await prisma.$executeRawUnsafe(`
      INSERT INTO cafe_offers (id, "cafeId", code, title, description, "discountType", "discountValue", "requiredCups", scope,
        "targetCategory", "targetProductId", "targetProductName", "targetAudience", "isActive", "createdAt")
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())
      ON CONFLICT (id) DO UPDATE SET
        code = EXCLUDED.code,
        title = EXCLUDED.title,
        description = EXCLUDED.description,
        "discountType" = EXCLUDED."discountType",
        "discountValue" = EXCLUDED."discountValue",
        "requiredCups" = EXCLUDED."requiredCups",
        scope = EXCLUDED.scope,
        "targetCategory" = EXCLUDED."targetCategory",
        "targetProductId" = EXCLUDED."targetProductId",
        "targetProductName" = EXCLUDED."targetProductName",
        "targetAudience" = EXCLUDED."targetAudience",
        "isActive" = EXCLUDED."isActive"
    `, offerId, cafeId, val.code, val.title, val.desc || val.description || '', val.discountType || 'percentage', Number(val.discountValue || 0),
      Number(val.requiredCups || 0), val.scope || 'unspecified', val.targetCategory || null, val.targetProductId || null,
      val.targetProductName || null, val.targetAudience || 'unspecified', val.isActive !== false);
  }

  console.log('=== Step 5: Verify Counts in Relational Tables ===');
  const reviewCount = await prisma.$queryRawUnsafe('SELECT count(*) FROM cafe_customer_reviews');
  console.log('Total reviews in DB:', reviewCount[0].count);

  const customerCount = await prisma.$queryRawUnsafe('SELECT count(*) FROM customers');
  console.log('Total customers in DB:', customerCount[0].count);

  const offersCount = await prisma.$queryRawUnsafe('SELECT count(*) FROM cafe_offers');
  console.log('Total offers in DB:', offersCount[0].count);

  console.log('=== Synchronization Complete! ===');
  process.exit(0);
}

main().catch(err => {
  console.error('Migration Error:', err);
  process.exit(1);
});
