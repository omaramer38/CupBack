ALTER TABLE catalog_products ADD COLUMN IF NOT EXISTS cost_piasters BIGINT NOT NULL DEFAULT 0 CHECK (cost_piasters >= 0);
