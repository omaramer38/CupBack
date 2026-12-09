-- Additive normalized catalog and transactional outbox. Legacy runtime_records are retained.
CREATE TABLE IF NOT EXISTS catalog_categories (
  id TEXT PRIMARY KEY,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name_ar VARCHAR(100) NOT NULL,
  name_en VARCHAR(100) NOT NULL DEFAULT '',
  normalized_key VARCHAR(220) NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT uq_catalog_category_cafe_key UNIQUE (cafe_id, normalized_key),
  CONSTRAINT uq_catalog_category_id_cafe UNIQUE (id, cafe_id)
);
CREATE TABLE IF NOT EXISTS catalog_products (
  id TEXT PRIMARY KEY,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE ON UPDATE CASCADE,
  category_id TEXT NOT NULL,
  name_ar VARCHAR(150) NOT NULL,
  name_en VARCHAR(150) NOT NULL DEFAULT '',
  description TEXT,
  image_url TEXT,
  price_piasters BIGINT NOT NULL CHECK (price_piasters >= 0),
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT fk_catalog_product_cafe_category FOREIGN KEY (category_id, cafe_id)
    REFERENCES catalog_categories(id, cafe_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT uq_catalog_product_id_cafe UNIQUE (id, cafe_id)
);
CREATE INDEX IF NOT EXISTS idx_catalog_product_browse ON catalog_products(cafe_id, category_id, is_available, display_order);
CREATE TABLE IF NOT EXISTS catalog_variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES catalog_products(id) ON DELETE CASCADE,
  name_ar VARCHAR(100) NOT NULL,
  name_en VARCHAR(100) NOT NULL DEFAULT '',
  price_piasters BIGINT NOT NULL CHECK (price_piasters >= 0),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_catalog_variant_order ON catalog_variants(product_id, display_order);
CREATE TABLE IF NOT EXISTS catalog_option_groups (
  id TEXT PRIMARY KEY,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  kind VARCHAR(24) NOT NULL CHECK (kind IN ('sugar','milk','extras')),
  name_ar VARCHAR(100) NOT NULL,
  name_en VARCHAR(100) NOT NULL DEFAULT '',
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  min_selections INTEGER NOT NULL DEFAULT 0 CHECK (min_selections >= 0),
  max_selections INTEGER NOT NULL DEFAULT 1 CHECK (max_selections >= min_selections)
);
CREATE INDEX IF NOT EXISTS idx_catalog_option_group_cafe_kind ON catalog_option_groups(cafe_id, kind);
CREATE TABLE IF NOT EXISTS catalog_options (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES catalog_option_groups(id) ON DELETE CASCADE,
  name_ar VARCHAR(100) NOT NULL,
  name_en VARCHAR(100) NOT NULL DEFAULT '',
  price_piasters BIGINT NOT NULL DEFAULT 0,
  display_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_catalog_option_order ON catalog_options(group_id, display_order);
CREATE TABLE IF NOT EXISTS catalog_product_option_groups (
  product_id TEXT NOT NULL REFERENCES catalog_products(id) ON DELETE CASCADE,
  group_id TEXT NOT NULL REFERENCES catalog_option_groups(id) ON DELETE CASCADE,
  display_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (product_id, group_id)
);
CREATE TABLE IF NOT EXISTS cafe_appearance (
  cafe_id TEXT PRIMARY KEY REFERENCES cafes(id) ON DELETE CASCADE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS outbox_events (
  id TEXT PRIMARY KEY,
  event_type VARCHAR(80) NOT NULL,
  aggregate_id VARCHAR(255) NOT NULL,
  priority INTEGER NOT NULL DEFAULT 10 CHECK (priority BETWEEN 1 AND 100),
  payload JSONB NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_outbox_dispatch ON outbox_events(published_at, available_at, priority, created_at);
