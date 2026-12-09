-- ============================================================================
-- CupBack Platform Super Admin Enterprise Schema Migration
-- Normalization, Financial Contracts, Invoices, Multi-Period Collections,
-- Daily Rollups (Zero N+1), and Server-Driven UI (Themes & Fonts)
-- ============================================================================

-- 1. CONTRACTS (عقود الاشتراكات ونسب المنصة)
CREATE TABLE IF NOT EXISTS cafe_billing_contracts (
  id TEXT PRIMARY KEY,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  branch_id TEXT NULL,
  monthly_fee_piasters BIGINT NOT NULL DEFAULT 0,
  commission_bps INTEGER NOT NULL DEFAULT 0,
  fixed_fee_per_order_piasters BIGINT NOT NULL DEFAULT 0,
  billing_cycle_day INTEGER NOT NULL DEFAULT 1 CHECK (billing_cycle_day BETWEEN 1 AND 28),
  effective_from DATE NOT NULL,
  effective_to DATE NULL,
  grace_days INTEGER NOT NULL DEFAULT 5,
  notes TEXT NULL,
  created_by_admin_id TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_contracts_cafe_effective ON cafe_billing_contracts(cafe_id, effective_from, effective_to);

-- 2. INVOICES & LINES (فواتير المطالبات وبنودها)
CREATE TABLE IF NOT EXISTS platform_invoices (
  id TEXT PRIMARY KEY,
  invoice_number VARCHAR(60) NOT NULL UNIQUE,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  due_date DATE NOT NULL,
  gross_orders_piasters BIGINT NOT NULL DEFAULT 0,
  orders_count INTEGER NOT NULL DEFAULT 0,
  subtotal_piasters BIGINT NOT NULL DEFAULT 0,
  discount_piasters BIGINT NOT NULL DEFAULT 0,
  total_due_piasters BIGINT NOT NULL DEFAULT 0,
  paid_piasters BIGINT NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'ISSUED',
  voided_at TIMESTAMPTZ NULL,
  void_reason TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_invoice_cafe_period UNIQUE (cafe_id, period_start, period_end)
);
CREATE INDEX IF NOT EXISTS idx_platform_invoices_status ON platform_invoices(cafe_id, status);

CREATE TABLE IF NOT EXISTS platform_invoice_lines (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES platform_invoices(id) ON DELETE CASCADE,
  contract_id TEXT NULL REFERENCES cafe_billing_contracts(id) ON DELETE SET NULL,
  line_type VARCHAR(30) NOT NULL,
  description VARCHAR(255) NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_amount_piasters BIGINT NOT NULL DEFAULT 0,
  total_amount_piasters BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_platform_invoice_lines_inv ON platform_invoice_lines(invoice_id);

-- 3. PAYMENTS & ALLOCATIONS (التحصيل، التخصيص، والرصيد الدائن)
CREATE TABLE IF NOT EXISTS platform_payments (
  id TEXT PRIMARY KEY,
  receipt_number VARCHAR(60) NOT NULL UNIQUE,
  idempotency_key VARCHAR(100) NOT NULL UNIQUE,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
  intended_allocation_type VARCHAR(40) NOT NULL DEFAULT 'MONTHLY_RENT',
  months_covered INTEGER NOT NULL DEFAULT 1,
  payment_method VARCHAR(30) NOT NULL DEFAULT 'CASH',
  transaction_reference VARCHAR(120) NULL,
  collected_by_admin_id TEXT NULL,
  collected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT NULL,
  reversed_amount_piasters BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_platform_payments_cafe_date ON platform_payments(cafe_id, collected_at);

CREATE TABLE IF NOT EXISTS platform_payment_allocations (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES platform_payments(id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES platform_invoices(id) ON DELETE CASCADE,
  amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_payment_invoice_alloc UNIQUE (payment_id, invoice_id)
);

CREATE TABLE IF NOT EXISTS cafe_credit_balances (
  cafe_id TEXT PRIMARY KEY REFERENCES cafes(id) ON DELETE CASCADE,
  balance_piasters BIGINT NOT NULL DEFAULT 0 CHECK (balance_piasters >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cafe_credit_ledger_entries (
  id TEXT PRIMARY KEY,
  cafe_id TEXT NOT NULL REFERENCES cafe_credit_balances(cafe_id) ON DELETE CASCADE,
  entry_type VARCHAR(40) NOT NULL,
  amount_piasters BIGINT NOT NULL,
  related_payment_id TEXT NULL,
  related_invoice_id TEXT NULL,
  notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_cafe ON cafe_credit_ledger_entries(cafe_id, created_at);

CREATE TABLE IF NOT EXISTS platform_payment_reversals (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES platform_payments(id) ON DELETE CASCADE,
  amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
  reason TEXT NOT NULL,
  reversed_by_admin_id TEXT NULL,
  reversed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. CAFE SUSPENSIONS (سجلات التجميد والتعطيل الإداري)
CREATE TABLE IF NOT EXISTS cafe_suspensions (
  id TEXT PRIMARY KEY,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  imposed_by_id TEXT NULL,
  reason TEXT NOT NULL,
  suspended_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lifted_at TIMESTAMPTZ NULL,
  lifted_by_id TEXT NULL,
  notes TEXT NULL
);
CREATE INDEX IF NOT EXISTS idx_cafe_suspensions_cafe ON cafe_suspensions(cafe_id, suspended_at);

-- 5. DAILY ROLLUPS FOR ZERO N+1 ANALYTICS (جداول التجميع اليومي)
CREATE TABLE IF NOT EXISTS cafe_daily_stats (
  id TEXT PRIMARY KEY,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  stat_date DATE NOT NULL,
  orders_count INTEGER NOT NULL DEFAULT 0,
  gross_sales_piasters BIGINT NOT NULL DEFAULT 0,
  commission_piasters BIGINT NOT NULL DEFAULT 0,
  fixed_fees_piasters BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT uq_cafe_daily_stat UNIQUE (cafe_id, stat_date)
);
CREATE INDEX IF NOT EXISTS idx_cafe_daily_stats_date ON cafe_daily_stats(stat_date);

CREATE TABLE IF NOT EXISTS product_daily_stats (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES catalog_products(id) ON DELETE CASCADE,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  stat_date DATE NOT NULL,
  units_sold INTEGER NOT NULL DEFAULT 0,
  total_sales_piasters BIGINT NOT NULL DEFAULT 0,
  CONSTRAINT uq_product_daily_stat UNIQUE (product_id, stat_date)
);
CREATE INDEX IF NOT EXISTS idx_product_daily_stats_cafe_date ON product_daily_stats(cafe_id, stat_date);

CREATE TABLE IF NOT EXISTS platform_daily_stats (
  stat_date DATE PRIMARY KEY,
  total_orders INTEGER NOT NULL DEFAULT 0,
  total_gmv_piasters BIGINT NOT NULL DEFAULT 0,
  total_commission_piasters BIGINT NOT NULL DEFAULT 0,
  total_fixed_fees_piasters BIGINT NOT NULL DEFAULT 0,
  active_cafes_count INTEGER NOT NULL DEFAULT 0
);

-- 6. FONTS, THEMES & APP SCREENS (استوديو الثيمات والخطوط والواجهات)
CREATE TABLE IF NOT EXISTS platform_fonts (
  id TEXT PRIMARY KEY,
  display_name VARCHAR(100) NOT NULL,
  font_family VARCHAR(100) NOT NULL UNIQUE,
  source VARCHAR(30) NOT NULL DEFAULT 'GOOGLE',
  google_font_name VARCHAR(100) NULL,
  supports_arabic BOOLEAN NOT NULL DEFAULT TRUE,
  is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_font_files (
  id TEXT PRIMARY KEY,
  font_id TEXT NOT NULL REFERENCES platform_fonts(id) ON DELETE CASCADE,
  weight INTEGER NOT NULL DEFAULT 400,
  style VARCHAR(20) NOT NULL DEFAULT 'normal',
  format VARCHAR(10) NOT NULL DEFAULT 'ttf',
  file_url TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS platform_themes (
  id TEXT PRIMARY KEY,
  slug VARCHAR(80) NOT NULL UNIQUE,
  name_ar VARCHAR(120) NOT NULL,
  name_en VARCHAR(120) NULL,
  font_id TEXT NULL REFERENCES platform_fonts(id) ON DELETE SET NULL,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_theme_versions (
  id TEXT PRIMARY KEY,
  theme_id TEXT NOT NULL REFERENCES platform_themes(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  published_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_theme_version UNIQUE (theme_id, version_number)
);

CREATE TABLE IF NOT EXISTS platform_theme_tokens (
  id TEXT PRIMARY KEY,
  theme_version_id TEXT NOT NULL REFERENCES platform_theme_versions(id) ON DELETE CASCADE,
  token_group VARCHAR(30) NOT NULL,
  token_key VARCHAR(50) NOT NULL,
  token_value VARCHAR(100) NOT NULL,
  is_dark_variant BOOLEAN NOT NULL DEFAULT FALSE,
  CONSTRAINT uq_theme_token_key UNIQUE (theme_version_id, token_key, is_dark_variant)
);

CREATE TABLE IF NOT EXISTS app_screens (
  id TEXT PRIMARY KEY,
  screen_key VARCHAR(60) NOT NULL UNIQUE,
  title_ar VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_screen_versions (
  id TEXT PRIMARY KEY,
  screen_id TEXT NOT NULL REFERENCES app_screens(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  min_app_version VARCHAR(20) NOT NULL DEFAULT '1.0.0',
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  published_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_screen_version UNIQUE (screen_id, version_number)
);

CREATE TABLE IF NOT EXISTS app_sections (
  id TEXT PRIMARY KEY,
  screen_version_id TEXT NOT NULL REFERENCES app_screen_versions(id) ON DELETE CASCADE,
  section_type VARCHAR(50) NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  schedule_start_at TIMESTAMPTZ NULL,
  schedule_end_at TIMESTAMPTZ NULL,
  props JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_app_sections_order ON app_sections(screen_version_id, display_order);

CREATE TABLE IF NOT EXISTS app_section_styles (
  section_id TEXT PRIMARY KEY REFERENCES app_sections(id) ON DELETE CASCADE,
  background_color VARCHAR(12) NULL,
  text_color VARCHAR(12) NULL,
  padding_vertical INTEGER NOT NULL DEFAULT 16,
  padding_horizontal INTEGER NOT NULL DEFAULT 16,
  border_radius INTEGER NOT NULL DEFAULT 12,
  custom_font_id TEXT NULL
);

CREATE TABLE IF NOT EXISTS app_section_contents (
  id TEXT PRIMARY KEY,
  section_id TEXT NOT NULL REFERENCES app_sections(id) ON DELETE CASCADE,
  title_ar VARCHAR(150) NOT NULL,
  title_en VARCHAR(150) NULL,
  image_url TEXT NULL,
  target_url VARCHAR(255) NULL,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS cafe_screen_section_overrides (
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  section_id TEXT NOT NULL REFERENCES app_sections(id) ON DELETE CASCADE,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (cafe_id, section_id)
);

CREATE TABLE IF NOT EXISTS platform_settings (
  key VARCHAR(80) PRIMARY KEY,
  value JSONB NOT NULL,
  description TEXT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. SEQUENCES FOR NUMBERING (متتاليات الترقيم)
CREATE SEQUENCE IF NOT EXISTS platform_invoice_seq START 1001;
CREATE SEQUENCE IF NOT EXISTS platform_receipt_seq START 5001;
