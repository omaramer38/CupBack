-- ============================================================================
-- CupBack Normalized Studio Architecture Migration
-- Replaces JSONB blobs in platform_settings for banners, categories, and
-- home screen sections with proper 3NF relational tables & foreign keys.
-- ============================================================================

-- 1. NORMALIZED HERO BANNERS TABLE (مع مفتاح أجنبي للكافيه وجدولة زمنية وترجمة ثنائية اللغة)
CREATE TABLE IF NOT EXISTS platform_banners (
  id TEXT PRIMARY KEY,
  name VARCHAR(100) NOT NULL DEFAULT 'بانر ترويجي',
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  target_type VARCHAR(20) NOT NULL DEFAULT 'general' CHECK (target_type IN ('general', 'cafe')),
  target_cafe_id TEXT NULL REFERENCES cafes(id) ON DELETE SET NULL,
  target_cafe_name VARCHAR(120) NULL,
  height INTEGER NOT NULL DEFAULT 170 CHECK (height BETWEEN 80 AND 400),
  background_type VARCHAR(20) NOT NULL DEFAULT 'gradient' CHECK (background_type IN ('gradient', 'color', 'image')),
  background_color VARCHAR(16) NOT NULL DEFAULT '#2D1B13',
  bg_gradient_start VARCHAR(16) NOT NULL DEFAULT '#221208',
  bg_gradient_end VARCHAR(16) NOT NULL DEFAULT '#4A2512',
  background_image_url TEXT NOT NULL DEFAULT '',
  bg_overlay_opacity DOUBLE PRECISION NOT NULL DEFAULT 0.45 CHECK (bg_overlay_opacity >= 0 AND bg_overlay_opacity <= 1),
  show_tag BOOLEAN NOT NULL DEFAULT TRUE,
  tag VARCHAR(80) NOT NULL DEFAULT 'عرض حصري اليوم',
  tag_en VARCHAR(80) NOT NULL DEFAULT '',
  tag_bg_color VARCHAR(16) NOT NULL DEFAULT '#ECA062',
  tag_text_color VARCHAR(16) NOT NULL DEFAULT '#221208',
  show_title BOOLEAN NOT NULL DEFAULT TRUE,
  title VARCHAR(160) NOT NULL DEFAULT '',
  title_en VARCHAR(160) NOT NULL DEFAULT '',
  show_subtitle BOOLEAN NOT NULL DEFAULT TRUE,
  subtitle VARCHAR(240) NOT NULL DEFAULT '',
  subtitle_en VARCHAR(240) NOT NULL DEFAULT '',
  show_promo_code BOOLEAN NOT NULL DEFAULT TRUE,
  promo_code VARCHAR(50) NOT NULL DEFAULT '',
  promo_text_color VARCHAR(16) NOT NULL DEFAULT '#ECA062',
  text_color VARCHAR(16) NOT NULL DEFAULT '#FFFFFF',
  show_side_image BOOLEAN NOT NULL DEFAULT TRUE,
  side_image_url TEXT NOT NULL DEFAULT '',
  side_image_width INTEGER NOT NULL DEFAULT 85 CHECK (side_image_width BETWEEN 40 AND 250),
  side_image_height INTEGER NOT NULL DEFAULT 95 CHECK (side_image_height BETWEEN 40 AND 250),
  starts_at TIMESTAMPTZ NULL,
  ends_at TIMESTAMPTZ NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_platform_banners_order
  ON platform_banners (is_visible, display_order, created_at);
CREATE INDEX IF NOT EXISTS idx_platform_banners_target_cafe
  ON platform_banners (target_cafe_id)
  WHERE target_cafe_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_platform_banners_schedule
  ON platform_banners (starts_at, ends_at)
  WHERE is_visible = TRUE;

-- 2. NORMALIZED CATEGORIES & DIRECTORY FILTERS (تصنيفات الرئيسية ودليل الكافيهات)
CREATE TABLE IF NOT EXISTS platform_categories (
  id VARCHAR(48) NOT NULL,
  scope VARCHAR(24) NOT NULL CHECK (scope IN ('home', 'directory')),
  name_ar VARCHAR(80) NOT NULL,
  name_en VARCHAR(80) NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (scope, id)
);

CREATE INDEX IF NOT EXISTS idx_platform_categories_scope_order
  ON platform_categories (scope, is_active, display_order);

-- 3. ENSURE PUBLISHED HOME SCREEN CONTAINER IN EXISTING app_screens / app_screen_versions
INSERT INTO app_screens (id, screen_key, title_ar, created_at)
VALUES ('scr_customer_home', 'customer_home', 'الشاشة الرئيسية للعميل', NOW())
ON CONFLICT (screen_key) DO NOTHING;

INSERT INTO app_screen_versions (id, screen_id, version_number, min_app_version, status, published_at, created_at)
SELECT 'scr_ver_customer_home_1', s.id, 1, '1.0.0', 'PUBLISHED', NOW(), NOW()
FROM app_screens s
WHERE s.screen_key = 'customer_home'
  AND NOT EXISTS (
    SELECT 1 FROM app_screen_versions v WHERE v.screen_id = s.id AND v.status = 'PUBLISHED'
  );

-- Ensure 1:1 section header row lookup constraint on app_sections(screen_version_id, section_type)
CREATE UNIQUE INDEX IF NOT EXISTS uq_app_sections_ver_type
  ON app_sections (screen_version_id, section_type);

-- 4. IDEMPOTENT BACKFILL FROM LEGACY JSONB ROWS IN platform_settings
DO $$
DECLARE
  v_banners JSONB;
  v_hero JSONB;
  v_home_cats JSONB;
  v_dir_filters JSONB;
  v_sections JSONB;
  v_ver_id TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM platform_banners LIMIT 1) THEN
    SELECT value INTO v_banners FROM platform_settings WHERE key = 'app_banners' LIMIT 1;
    SELECT value INTO v_hero FROM platform_settings WHERE key = 'app_hero_banner' LIMIT 1;

    IF v_banners IS NULL AND v_hero IS NOT NULL AND jsonb_typeof(v_hero) = 'object' THEN
      v_banners := jsonb_build_array(v_hero);
    END IF;

    IF v_banners IS NOT NULL AND jsonb_typeof(v_banners) = 'array' THEN
      INSERT INTO platform_banners (
        id, name, is_visible, is_active, target_type, target_cafe_id, target_cafe_name,
        height, background_type, background_color, bg_gradient_start, bg_gradient_end,
        background_image_url, bg_overlay_opacity, show_tag, tag, tag_en, tag_bg_color, tag_text_color,
        show_title, title, title_en, show_subtitle, subtitle, subtitle_en,
        show_promo_code, promo_code, promo_text_color, text_color,
        show_side_image, side_image_url, side_image_width, side_image_height,
        display_order, created_at, updated_at
      )
      SELECT
        COALESCE(NULLIF(trim(elem->>'id'), ''), 'banner_' || ordinality),
        LEFT(COALESCE(NULLIF(trim(elem->>'name'), ''), 'بانر ترويجي'), 100),
        COALESCE((elem->>'isVisible')::boolean, TRUE),
        COALESCE((elem->>'isActive')::boolean, ordinality = 1),
        CASE WHEN elem->>'targetType' = 'cafe' THEN 'cafe' ELSE 'general' END,
        CASE
          WHEN elem->>'targetType' = 'cafe' AND NULLIF(trim(elem->>'targetCafeId'), '') IS NOT NULL
            AND EXISTS (SELECT 1 FROM cafes c WHERE c.id = trim(elem->>'targetCafeId'))
          THEN trim(elem->>'targetCafeId')
          ELSE NULL
        END,
        NULLIF(LEFT(trim(COALESCE(elem->>'targetCafeName', '')), 120), ''),
        LEAST(400, GREATEST(80, COALESCE((elem->>'height')::int, 170))),
        CASE WHEN elem->>'backgroundType' IN ('gradient', 'color', 'image') THEN elem->>'backgroundType' ELSE 'gradient' END,
        LEFT(COALESCE(NULLIF(elem->>'backgroundColor', ''), '#2D1B13'), 16),
        LEFT(COALESCE(NULLIF(elem->>'bgGradientStart', ''), '#221208'), 16),
        LEFT(COALESCE(NULLIF(elem->>'bgGradientEnd', ''), '#4A2512'), 16),
        COALESCE(elem->>'backgroundImageUrl', ''),
        LEAST(1.0, GREATEST(0.0, COALESCE((elem->>'bgOverlayOpacity')::double precision, 0.45))),
        COALESCE((elem->>'showTag')::boolean, TRUE),
        LEFT(COALESCE(elem->>'tag', 'عرض حصري اليوم'), 80),
        LEFT(COALESCE(elem->>'tagEn', ''), 80),
        LEFT(COALESCE(NULLIF(elem->>'tagBgColor', ''), '#ECA062'), 16),
        LEFT(COALESCE(NULLIF(elem->>'tagTextColor', ''), '#221208'), 16),
        COALESCE((elem->>'showTitle')::boolean, TRUE),
        LEFT(COALESCE(elem->>'title', ''), 160),
        LEFT(COALESCE(elem->>'titleEn', ''), 160),
        COALESCE((elem->>'showSubtitle')::boolean, TRUE),
        LEFT(COALESCE(elem->>'subtitle', ''), 240),
        LEFT(COALESCE(elem->>'subtitleEn', ''), 240),
        COALESCE((elem->>'showPromoCode')::boolean, TRUE),
        LEFT(COALESCE(elem->>'promoCode', ''), 50),
        LEFT(COALESCE(NULLIF(elem->>'promoTextColor', ''), '#ECA062'), 16),
        LEFT(COALESCE(NULLIF(elem->>'textColor', ''), '#FFFFFF'), 16),
        COALESCE((elem->>'showSideImage')::boolean, TRUE),
        COALESCE(NULLIF(elem->>'sideImageUrl', ''), COALESCE(elem->>'imageUrl', '')),
        LEAST(250, GREATEST(40, COALESCE((elem->>'sideImageWidth')::int, 85))),
        LEAST(250, GREATEST(40, COALESCE((elem->>'sideImageHeight')::int, 95))),
        ordinality - 1,
        NOW(),
        NOW()
      FROM jsonb_array_elements(v_banners) WITH ORDINALITY AS t(elem, ordinality)
      ON CONFLICT (id) DO NOTHING;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM platform_categories WHERE scope = 'home' LIMIT 1) THEN
    SELECT value INTO v_home_cats FROM platform_settings WHERE key = 'app_categories' LIMIT 1;
    IF v_home_cats IS NOT NULL AND jsonb_typeof(v_home_cats) = 'array' THEN
      INSERT INTO platform_categories (id, scope, name_ar, name_en, display_order, is_active, updated_at)
      SELECT
        LEFT(COALESCE(NULLIF(trim(elem->>'id'), ''), 'cat_' || ordinality), 48),
        'home',
        LEFT(COALESCE(NULLIF(trim(elem->>'nameAr'), ''), 'تصنيف'), 80),
        LEFT(COALESCE(NULLIF(trim(elem->>'nameEn'), ''), COALESCE(elem->>'nameAr', 'Category')), 80),
        ordinality,
        TRUE,
        NOW()
      FROM jsonb_array_elements(v_home_cats) WITH ORDINALITY AS t(elem, ordinality)
      ON CONFLICT (scope, id) DO NOTHING;
    END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM platform_categories WHERE scope = 'directory' LIMIT 1) THEN
    SELECT value INTO v_dir_filters FROM platform_settings WHERE key = 'app_directory_filters' LIMIT 1;
    IF v_dir_filters IS NOT NULL AND jsonb_typeof(v_dir_filters) = 'array' THEN
      INSERT INTO platform_categories (id, scope, name_ar, name_en, display_order, is_active, updated_at)
      SELECT
        LEFT(COALESCE(NULLIF(trim(elem->>'id'), ''), 'dir_' || ordinality), 48),
        'directory',
        LEFT(COALESCE(NULLIF(trim(elem->>'nameAr'), ''), 'تصنيف'), 80),
        LEFT(COALESCE(NULLIF(trim(elem->>'nameEn'), ''), COALESCE(elem->>'nameAr', 'Category')), 80),
        ordinality,
        TRUE,
        NOW()
      FROM jsonb_array_elements(v_dir_filters) WITH ORDINALITY AS t(elem, ordinality)
      ON CONFLICT (scope, id) DO NOTHING;
    END IF;
  END IF;

  SELECT v.id INTO v_ver_id
  FROM app_screen_versions v
  JOIN app_screens s ON s.id = v.screen_id
  WHERE s.screen_key = 'customer_home' AND v.status = 'PUBLISHED'
  ORDER BY v.version_number DESC
  LIMIT 1;

  IF v_ver_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app_sections WHERE screen_version_id = v_ver_id LIMIT 1) THEN
    SELECT value INTO v_sections FROM platform_settings WHERE key = 'app_home_sections' LIMIT 1;
    IF v_sections IS NOT NULL AND jsonb_typeof(v_sections) = 'array' THEN
      INSERT INTO app_sections (id, screen_version_id, section_type, display_order, is_visible, props)
      SELECT
        'sec_' || LEFT(COALESCE(NULLIF(trim(elem->>'id'), ''), 's_' || ordinality), 40),
        v_ver_id,
        LEFT(COALESCE(NULLIF(trim(elem->>'id'), ''), 's_' || ordinality), 50),
        COALESCE((elem->>'order')::int, ordinality),
        COALESCE((elem->>'isVisible')::boolean, TRUE),
        jsonb_strip_nulls(jsonb_build_object(
          'name', COALESCE(elem->>'name', elem->>'id'),
          'itemCount', (elem->>'itemCount')::int,
          'subtitleAr', elem->>'subtitleAr',
          'subtitleEn', elem->>'subtitleEn'
        ))
      FROM jsonb_array_elements(v_sections) WITH ORDINALITY AS t(elem, ordinality)
      ON CONFLICT (screen_version_id, section_type) DO NOTHING;

      INSERT INTO app_section_contents (id, section_id, title_ar, title_en, display_order)
      SELECT
        'sec_cnt_' || sec.id,
        sec.id,
        LEFT(COALESCE(NULLIF(trim(elem->>'title'), ''), ''), 150),
        NULLIF(LEFT(trim(COALESCE(elem->>'titleEn', '')), 150), ''),
        sec.display_order
      FROM jsonb_array_elements(v_sections) WITH ORDINALITY AS t(elem, ordinality)
      JOIN app_sections sec
        ON sec.screen_version_id = v_ver_id
       AND sec.section_type = LEFT(COALESCE(NULLIF(trim(elem->>'id'), ''), 's_' || ordinality), 50)
      WHERE COALESCE(trim(elem->>'title'), '') <> '' OR COALESCE(trim(elem->>'titleEn'), '') <> ''
      ON CONFLICT (id) DO NOTHING;
    END IF;
  END IF;
END $$;
