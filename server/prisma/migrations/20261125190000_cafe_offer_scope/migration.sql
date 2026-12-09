ALTER TABLE cafe_offers
  ADD COLUMN IF NOT EXISTS "requiredCups" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'unspecified',
  ADD COLUMN IF NOT EXISTS "targetCategory" TEXT,
  ADD COLUMN IF NOT EXISTS "targetProductId" TEXT,
  ADD COLUMN IF NOT EXISTS "targetProductName" TEXT,
  ADD COLUMN IF NOT EXISTS "targetAudience" TEXT NOT NULL DEFAULT 'unspecified';

CREATE INDEX IF NOT EXISTS idx_cafe_offers_public_directory
  ON cafe_offers ("cafeId", "isActive", "createdAt" DESC);

-- Preserve the known seed offers' actual meaning when upgrading existing data.
UPDATE cafe_offers
SET scope = 'specificCategory',
    "targetCategory" = 'مشروبات باردة',
    "targetAudience" = 'allCustomers'
WHERE code = 'COLD20'
  AND title = 'خصم 20% على المشروبات الباردة'
  AND scope = 'unspecified';

UPDATE cafe_offers
SET "requiredCups" = 6,
    scope = 'entireMenu',
    "targetAudience" = 'allCustomers'
WHERE code = 'FREE6TH'
  AND title = 'الكوب السادس هدية مجانية'
  AND scope = 'unspecified';
