-- CupBack Initial Database Migration (PostgreSQL)
-- Equivalent to Laravel's `database/migrations/xxxx_create_tables.php`

-- 1. Create cafes table
CREATE TABLE IF NOT EXISTS "cafes" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameEn" TEXT,
    "category" TEXT NOT NULL DEFAULT 'مقهى مختص',
    "location" TEXT NOT NULL DEFAULT 'الرياض',
    "phone" TEXT,
    "rating" DOUBLE PRECISION NOT NULL DEFAULT 4.8,
    "isOpen" BOOLEAN NOT NULL DEFAULT true,
    "statusNote" TEXT,
    "brandColorHex" TEXT NOT NULL DEFAULT '#6D4C41',
    "brandFont" TEXT NOT NULL DEFAULT 'Tajawal',
    "requiredOrdersForReward" INTEGER NOT NULL DEFAULT 5,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cafes_pkey" PRIMARY KEY ("id")
);

-- 2. Create products table
CREATE TABLE IF NOT EXISTS "products" (
    "id" TEXT NOT NULL,
    "cafeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameEn" TEXT,
    "description" TEXT,
    "price" DOUBLE PRECISION NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'قهوة ساخنة',
    "image" TEXT,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "prepTime" TEXT DEFAULT '5-7 دقائق',
    "calories" INTEGER DEFAULT 150,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- 3. Create orders table
CREATE TABLE IF NOT EXISTS "orders" (
    "id" TEXT NOT NULL,
    "cafeId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT,
    "customerNotes" TEXT,
    "total" DOUBLE PRECISION NOT NULL,
    "subtotal" DOUBLE PRECISION NOT NULL,
    "discount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "orderType" TEXT NOT NULL DEFAULT 'pickup',
    "paymentMethod" TEXT NOT NULL DEFAULT 'cash',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- 4. Create order_items table
CREATE TABLE IF NOT EXISTS "order_items" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "selectedSize" TEXT,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- 5. Create cafe_offers table
CREATE TABLE IF NOT EXISTS "cafe_offers" (
    "id" TEXT NOT NULL,
    "cafeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "discountType" TEXT NOT NULL DEFAULT 'percentage',
    "discountValue" DOUBLE PRECISION NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cafe_offers_pkey" PRIMARY KEY ("id")
);

-- 6. Create customers table
CREATE TABLE IF NOT EXISTS "customers" (
    "id" TEXT NOT NULL,
    "cafeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "stampsCount" INTEGER NOT NULL DEFAULT 0,
    "ordersCount" INTEGER NOT NULL DEFAULT 0,
    "totalSpent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- Indexes for high-speed multi-tenant queries
CREATE INDEX IF NOT EXISTS "products_cafeId_idx" ON "products"("cafeId");
CREATE INDEX IF NOT EXISTS "orders_cafeId_idx" ON "orders"("cafeId");
CREATE INDEX IF NOT EXISTS "orders_status_idx" ON "orders"("status");
CREATE INDEX IF NOT EXISTS "order_items_orderId_idx" ON "order_items"("orderId");
CREATE INDEX IF NOT EXISTS "cafe_offers_cafeId_idx" ON "cafe_offers"("cafeId");
CREATE INDEX IF NOT EXISTS "customers_cafeId_idx" ON "customers"("cafeId");
CREATE INDEX IF NOT EXISTS "customers_phone_idx" ON "customers"("phone");

-- Foreign key constraints with CASCADE
ALTER TABLE "products" ADD CONSTRAINT "products_cafeId_fkey" FOREIGN KEY ("cafeId") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_cafeId_fkey" FOREIGN KEY ("cafeId") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cafe_offers" ADD CONSTRAINT "cafe_offers_cafeId_fkey" FOREIGN KEY ("cafeId") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customers" ADD CONSTRAINT "customers_cafeId_fkey" FOREIGN KEY ("cafeId") REFERENCES "cafes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
