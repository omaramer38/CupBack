-- Normalized Platform Areas, Cafe Onboarding Pipeline, and Alert Acknowledgements

CREATE TABLE IF NOT EXISTS platform_areas (
  id TEXT PRIMARY KEY,
  name_ar VARCHAR(100) NOT NULL,
  name_en VARCHAR(100) NOT NULL DEFAULT '',
  city_name_ar VARCHAR(100) NOT NULL DEFAULT 'كفر الشيخ',
  city_name_en VARCHAR(100) NOT NULL DEFAULT 'Kafr El-Sheikh',
  normalized_key VARCHAR(220) NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_platform_areas_active ON platform_areas(is_active, display_order);

ALTER TABLE cafes
  ADD COLUMN IF NOT EXISTS area_id TEXT NULL REFERENCES platform_areas(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_cafes_area_id ON cafes(area_id);

INSERT INTO platform_areas (id, name_ar, name_en, city_name_ar, city_name_en, normalized_key, is_active, display_order)
VALUES ('area_kafr_main', 'وسط البلد', 'Downtown', 'كفر الشيخ', 'Kafr El-Sheikh', 'كفر الشيخ:وسط البلد', TRUE, 1)
ON CONFLICT (normalized_key) DO NOTHING;

UPDATE cafes
SET area_id = 'area_kafr_main'
WHERE area_id IS NULL;

CREATE TABLE IF NOT EXISTS cafe_onboarding_applications (
  id TEXT PRIMARY KEY,
  cafe_name_ar VARCHAR(150) NOT NULL,
  cafe_name_en VARCHAR(150) NOT NULL DEFAULT '',
  category VARCHAR(80) NOT NULL DEFAULT 'مقهى مختص',
  area_id TEXT NULL REFERENCES platform_areas(id) ON DELETE SET NULL,
  address_details VARCHAR(255) NOT NULL DEFAULT '',
  cafe_phone VARCHAR(25) NOT NULL,
  owner_name VARCHAR(150) NOT NULL,
  owner_phone VARCHAR(25) NOT NULL,
  owner_password_hash VARCHAR(255) NOT NULL,
  commercial_reg_no VARCHAR(80) NULL,
  tax_card_no VARCHAR(80) NULL,
  proposed_monthly_fee_piasters BIGINT NOT NULL DEFAULT 150000,
  proposed_commission_bps INTEGER NOT NULL DEFAULT 300,
  proposed_fixed_fee_piasters BIGINT NOT NULL DEFAULT 200,
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  review_notes TEXT NULL,
  reviewed_by_id TEXT NULL,
  reviewed_at TIMESTAMPTZ NULL,
  created_cafe_id TEXT NULL REFERENCES cafes(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_onboarding_apps_status ON cafe_onboarding_applications(status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_onboarding_active_owner_phone
  ON cafe_onboarding_applications(owner_phone)
  WHERE status IN ('pending', 'under_review');

CREATE TABLE IF NOT EXISTS platform_alert_acks (
  alert_key VARCHAR(160) PRIMARY KEY,
  alert_type VARCHAR(50) NOT NULL,
  acknowledged_by_id TEXT NULL,
  acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_platform_alert_acks_expiry ON platform_alert_acks(expires_at);

ALTER TABLE platform_payments
  ADD COLUMN IF NOT EXISTS is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS reversal_reason TEXT NULL;
