-- Normalized Cafe Directory Visibility & Test Exclusion + Covering Index

ALTER TABLE cafes
  ADD COLUMN IF NOT EXISTS is_listed BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT FALSE;

-- Exclude legacy seeded/temporary test cafes from public customer directory immediately
UPDATE cafes
SET is_test = TRUE,
    is_listed = FALSE,
    "updatedAt" = NOW()
WHERE id ~ '^cafe_179[0-9]+$'
   OR name ILIKE '%تجريبي%'
   OR COALESCE("nameEn", '') ILIKE '%Test Cafe%';

CREATE INDEX IF NOT EXISTS idx_cafes_public_directory
  ON cafes (rating DESC, name ASC, id ASC)
  WHERE is_listed = TRUE AND is_test = FALSE;
