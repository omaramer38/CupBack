// CupBack Database Seeder (ES Module)
// Seeds PostgreSQL database from existing server/data/cupback_db.json

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const prisma = new PrismaClient();
const jsonDbPath = path.join(__dirname, '..', 'data', 'cupback_db.json');

async function main() {
  console.log('🌱 Starting CupBack Database Seeder...');

  if (!fs.existsSync(jsonDbPath)) {
    console.error('❌ Data file not found:', jsonDbPath);
    process.exit(1);
  }

  const rawData = fs.readFileSync(jsonDbPath, 'utf8');
  const data = JSON.parse(rawData);

  // 1. Seed Cafes
  console.log(`☕ Seeding ${data.cafes.length} cafes...`);
  for (const cafe of data.cafes) {
    await prisma.cafe.upsert({
      where: { id: cafe.id },
      update: {
        name: cafe.name,
        nameEn: cafe.nameEn || null,
        category: cafe.category || 'مقهى مختص',
        location: cafe.location || 'الرياض',
        phone: cafe.phone || null,
        rating: cafe.rating || 4.8,
        isOpen: cafe.isOpen ?? true,
        statusNote: cafe.statusNote || null,
        brandColorHex: cafe.brandColorHex || '#6D4C41',
        brandFont: cafe.brandFont || 'Tajawal',
        requiredOrdersForReward: cafe.requiredOrdersForReward || 5,
      },
      create: {
        id: cafe.id,
        name: cafe.name,
        nameEn: cafe.nameEn || null,
        category: cafe.category || 'مقهى مختص',
        location: cafe.location || 'الرياض',
        phone: cafe.phone || null,
        rating: cafe.rating || 4.8,
        isOpen: cafe.isOpen ?? true,
        statusNote: cafe.statusNote || null,
        brandColorHex: cafe.brandColorHex || '#6D4C41',
        brandFont: cafe.brandFont || 'Tajawal',
        requiredOrdersForReward: cafe.requiredOrdersForReward || 5,
      },
    });
  }

  // 2. Seed Products
  console.log(`🍔 Seeding ${data.products.length} products...`);
  for (const prod of data.products) {
    await prisma.product.upsert({
      where: { id: prod.id },
      update: {
        cafeId: prod.cafeId,
        name: prod.name,
        nameEn: prod.nameEn || null,
        description: prod.description || null,
        price: Number(prod.price) || 0,
        category: prod.category || 'قهوة ساخنة',
        image: prod.image || null,
        isAvailable: prod.isAvailable ?? true,
        prepTime: prod.prepTime || '5-7 دقائق',
        calories: prod.calories || 150,
      },
      create: {
        id: prod.id,
        cafeId: prod.cafeId,
        name: prod.name,
        nameEn: prod.nameEn || null,
        description: prod.description || null,
        price: Number(prod.price) || 0,
        category: prod.category || 'قهوة ساخنة',
        image: prod.image || null,
        isAvailable: prod.isAvailable ?? true,
        prepTime: prod.prepTime || '5-7 دقائق',
        calories: prod.calories || 150,
      },
    });
  }

  // 3. Seed Offers
  if (data.offers && data.offers.length > 0) {
    console.log(`🏷️ Seeding ${data.offers.length} offers...`);
    for (const off of data.offers) {
      await prisma.cafeOffer.upsert({
        where: { id: off.id },
        update: {
          cafeId: off.cafeId,
          code: off.code,
          title: off.title,
          description: off.description || null,
          discountType: off.discountType || 'percentage',
          discountValue: Number(off.discountValue) || 10,
          isActive: off.isActive ?? true,
        },
        create: {
          id: off.id,
          cafeId: off.cafeId,
          code: off.code,
          title: off.title,
          description: off.description || null,
          discountType: off.discountType || 'percentage',
          discountValue: Number(off.discountValue) || 10,
          isActive: off.isActive ?? true,
        },
      });
    }
  }

  // 4. Seed Orders
  if (data.orders && data.orders.length > 0) {
    console.log(`📦 Seeding ${data.orders.length} orders...`);
    for (const ord of data.orders) {
      await prisma.order.upsert({
        where: { id: ord.id },
        update: {
          cafeId: ord.cafeId,
          customerName: ord.customerName,
          customerPhone: ord.customerPhone || null,
          customerNotes: ord.customerNotes || null,
          total: Number(ord.amount ?? parseFloat(String(ord.total || '').replace(/[^0-9.]/g, ''))) || 0,
          subtotal: Number(ord.subtotal) || Number(ord.amount ?? parseFloat(String(ord.total || '').replace(/[^0-9.]/g, ''))) || 0,
          discount: Number(ord.discount) || 0,
          orderType: ord.orderType || 'pickup',
          paymentMethod: ord.paymentMethod || 'cash',
          status: ord.status || 'pending',
        },
        create: {
          id: ord.id,
          cafeId: ord.cafeId,
          customerName: ord.customerName,
          customerPhone: ord.customerPhone || null,
          customerNotes: ord.customerNotes || null,
          total: Number(ord.amount ?? parseFloat(String(ord.total || '').replace(/[^0-9.]/g, ''))) || 0,
          subtotal: Number(ord.subtotal) || Number(ord.amount ?? parseFloat(String(ord.total || '').replace(/[^0-9.]/g, ''))) || 0,
          discount: Number(ord.discount) || 0,
          orderType: ord.orderType || 'pickup',
          paymentMethod: ord.paymentMethod || 'cash',
          status: ord.status || 'pending',
          items: {
            create: (ord.items || []).map(item => ({
              productId: item.productId || null,
              name: item.name || 'منتج',
              quantity: Number(item.quantity) || 1,
              unitPrice: Number(item.unitPrice) || 0,
              selectedSize: item.selectedSize || null,
            })),
          },
        },
      });
    }
  }

  console.log('✅ Seeding completed successfully!');
}

main()
  .catch(e => {
    console.error('❌ Error during seeding:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
