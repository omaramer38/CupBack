import { prisma } from '../../storage/runtime-store.js';
import { getCachedPlatformData, invalidatePlatformCache } from '../../storage/platform-cache.js';
import { invalidateCafeReportsCache } from '../../storage/reports-cache.js';
import { deleteUnusedMarketingMedia } from '../../services/image-upload.service.js';
import { getTodayCairoDate } from '../../services/cafe-offers.service.js';
import { enqueueMediaCleanupJob, enqueueStudioCacheWarmJob } from '../../jobs/queue.js';

export const STUDIO_CACHE_TTL_SECONDS = 86_400; // 24 hours; invalidated immediately on admin writes
const STUDIO_CACHE_KEYS = [
  'studio:themes:v1',
  'studio:fonts:v1',
  'studio:active_config:v1',
  'studio:public_config:v1',
  'studio:active_offers:v1',
];

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const TOKEN_KEY_RE = /^[a-zA-Z0-9_]{1,40}$/;
const RADIUS_VALUE_RE = /^\d{1,3}(?:px|rem|em|%)?$/;
const FONT_FAMILY_RE = /^[a-zA-Z0-9 _-]{1,64}$/;
const SLUG_ID_RE = /^[a-zA-Z0-9_-]{1,48}$/;
const PIN_ENTITY_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
export const MAX_PINNED_ORDER_ITEMS = 50;
const ALLOWED_SCREEN_ORDER_MODES = new Set(['random', 'pinned_then_random']);

export function normalizePinnedEntityIds(rawList, maxItems = MAX_PINNED_ORDER_ITEMS) {
  if (!Array.isArray(rawList)) return [];
  const cap = Math.max(1, Math.min(MAX_PINNED_ORDER_ITEMS, Number(maxItems) || MAX_PINNED_ORDER_ITEMS));
  const seen = new Set();
  const normalized = [];
  for (const item of rawList) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || !PIN_ENTITY_ID_RE.test(id) || seen.has(id)) continue;
    seen.add(id);
    normalized.push(id);
    if (normalized.length >= cap) break;
  }
  return normalized;
}

function normalizeScreenOrderingConfig(raw, pinnedFieldKey, defaultPinnedCount = 10) {
  const orderMode = ALLOWED_SCREEN_ORDER_MODES.has(raw?.orderMode)
    ? raw.orderMode
    : 'random';
  const pinnedCount = Math.round(clampNumber(raw?.pinnedCount, 0, MAX_PINNED_ORDER_ITEMS, defaultPinnedCount));
  const pinnedIds = normalizePinnedEntityIds(raw?.[pinnedFieldKey], MAX_PINNED_ORDER_ITEMS);
  return {
    orderMode,
    pinnedCount,
    [pinnedFieldKey]: pinnedIds,
  };
}

export function sanitizeHexColor(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : fallback;
}

export function sanitizeStudioImageUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return '';
  if (trimmed.includes('..')) return '';
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/marketing/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (
      parsed.protocol === 'http:' &&
      isLocalHost &&
      (parsed.pathname.startsWith('/uploads/') || parsed.pathname.startsWith('/marketing/'))
    ) {
      // Normalize localhost uploads to portable relative paths so DB rows survive emulator/prod moves.
      return `${parsed.pathname}${parsed.search || ''}`;
    }
    if (parsed.protocol === 'https:') return trimmed;
    if (
      parsed.protocol === 'http:' &&
      process.env.NODE_ENV !== 'production' &&
      isLocalHost
    ) {
      return trimmed;
    }
  } catch {
    return '';
  }
  return '';
}

function clampNumber(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function trimText(raw, maxLen, fallback = '') {
  if (raw === undefined || raw === null) return fallback;
  return String(raw).trim().slice(0, maxLen);
}

function normalizeIsoTimestamp(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

function extractBannerMediaUrls(banners = []) {
  const urls = [];
  for (const b of banners) {
    if (!b || typeof b !== 'object') continue;
    for (const k of ['backgroundImageUrl', 'sideImageUrl', 'imageUrl']) {
      if (typeof b[k] === 'string' && b[k].trim()) urls.push(b[k].trim());
    }
  }
  return urls;
}

function scheduleMarketingMediaCleanup(previousBanners, nextBanners) {
  const previousUrls = extractBannerMediaUrls(previousBanners);
  if (!previousUrls.length) return;
  const nextUrls = extractBannerMediaUrls(nextBanners);
  void enqueueMediaCleanupJob(
    { type: 'marketing', previousUrls, nextUrls },
    {
      fallbackRunner: ({ previousUrls: prev, nextUrls: next }) =>
        deleteUnusedMarketingMedia({ previousUrls: prev, nextUrls: next }),
    },
  );
}

export function invalidateStudioCache() {
  return invalidatePlatformCache(...STUDIO_CACHE_KEYS);
}

export async function listThemes() {
  return getCachedPlatformData('studio:themes:v1', STUDIO_CACHE_TTL_SECONDS, async () => {
    const themes = await prisma.$queryRawUnsafe(`
      WITH ranked_tokens AS (
        SELECT
          v.theme_id,
          tok.token_key,
          tok.token_value,
          ROW_NUMBER() OVER (
            PARTITION BY v.theme_id, tok.token_key
            ORDER BY v.published_at DESC NULLS LAST, v.created_at DESC, v.id DESC
          ) AS token_rank
        FROM platform_theme_versions v
        JOIN platform_theme_tokens tok ON tok.theme_version_id = v.id
        WHERE v.status = 'PUBLISHED'
      ),
      tokens_by_theme AS (
        SELECT theme_id, jsonb_object_agg(token_key, token_value) AS tokens
        FROM ranked_tokens
        WHERE token_rank = 1
        GROUP BY theme_id
      )
      SELECT
        t.id,
        t.slug,
        t.name_ar AS "nameAr",
        t.name_en AS "nameEn",
        t.font_id AS "fontId",
        t.is_default AS "isDefault",
        f.display_name AS "fontName",
        f.font_family AS "fontFamily",
        tt.tokens AS "tokens"
      FROM platform_themes t
      LEFT JOIN platform_fonts f ON f.id = t.font_id
      LEFT JOIN tokens_by_theme tt ON tt.theme_id = t.id
      ORDER BY t.is_default DESC, t.created_at ASC
    `);
    return themes;
  });
}

export async function setDefaultTheme(themeId) {
  const exists = await prisma.$queryRawUnsafe(`SELECT id FROM platform_themes WHERE id = $1`, themeId);
  if (!exists.length) throw Object.assign(new Error('الثيم غير موجود.'), { statusCode: 404 });

  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`UPDATE platform_themes SET is_default = FALSE WHERE is_default = TRUE`);
    await tx.$executeRawUnsafe(`UPDATE platform_themes SET is_default = TRUE WHERE id = $1`, themeId);
  });
  await invalidateStudioCache();
  return { success: true, activeThemeId: themeId };
}

export async function saveTheme({ id, nameAr, nameEn, slug, fontId, isDefault, tokens }) {
  const safeNameAr = trimText(nameAr, 100);
  if (!safeNameAr) {
    throw Object.assign(new Error('اسم الثيم بالعربي مطلوب.'), { statusCode: 400 });
  }
  const safeNameEn = trimText(nameEn, 100);
  const safeFontId = trimText(fontId, 64, 'font_cairo') || 'font_cairo';
  const themeId = (id && /^[a-zA-Z0-9_-]{1,64}$/.test(String(id))) ? String(id) : `theme_${Date.now()}`;
  const themeSlug = (slug && /^[a-zA-Z0-9_-]{1,64}$/.test(String(slug))) ? String(slug) : `theme-${Date.now()}`;

  return prisma.$transaction(async (tx) => {
    if (isDefault) {
      await tx.$executeRawUnsafe(`UPDATE platform_themes SET is_default = FALSE WHERE is_default = TRUE`);
    }

    await tx.$executeRawUnsafe(`
      INSERT INTO platform_themes (id, slug, name_ar, name_en, font_id, is_default, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
      ON CONFLICT (id) DO UPDATE SET
        name_ar = EXCLUDED.name_ar,
        name_en = EXCLUDED.name_en,
        font_id = EXCLUDED.font_id,
        is_default = EXCLUDED.is_default
    `, themeId, themeSlug, safeNameAr, safeNameEn, safeFontId, Boolean(isDefault));

    const [versionRow] = await tx.$queryRawUnsafe(`
      SELECT COALESCE(MAX(version_number), 0) + 1 AS "versionNumber"
      FROM platform_theme_versions
      WHERE theme_id = $1
    `, themeId);
    const versionNumber = Number(versionRow.versionNumber);
    const versionId = `ver_${themeId}_${versionNumber}`;

    await tx.$executeRawUnsafe(`
      INSERT INTO platform_theme_versions (id, theme_id, version_number, status, published_at, created_at)
      VALUES ($1, $2, $3, 'PUBLISHED', NOW(), NOW())
    `, versionId, themeId, versionNumber);

    if (tokens && typeof tokens === 'object') {
      const tokenRows = Object.entries(tokens)
        .filter(([key]) => TOKEN_KEY_RE.test(key))
        .map(([key, val]) => {
          const isRadius = key.toLowerCase().includes('radius');
          const rawVal = trimText(val, 40);
          const safeVal = isRadius
            ? (RADIUS_VALUE_RE.test(rawVal) ? rawVal : '16px')
            : sanitizeHexColor(rawVal, '#241710');
          return {
            id: `tok_${versionId}_${key}`,
            theme_version_id: versionId,
            token_group: isRadius ? 'RADIUS' : 'COLOR',
            token_key: key,
            token_value: safeVal,
          };
        });
      if (tokenRows.length > 0) {
        await tx.$executeRawUnsafe(`
          INSERT INTO platform_theme_tokens (id, theme_version_id, token_group, token_key, token_value, is_dark_variant)
          SELECT id, theme_version_id, token_group, token_key, token_value, FALSE
          FROM jsonb_to_recordset($1::jsonb) AS t(
            id text,
            theme_version_id text,
            token_group text,
            token_key text,
            token_value text
          )
          ON CONFLICT (theme_version_id, token_key, is_dark_variant) DO UPDATE SET token_value = EXCLUDED.token_value
        `, JSON.stringify(tokenRows));
      }
    }

    return { success: true, themeId, themeSlug, versionNumber };
  }).then(async (res) => {
    await invalidateStudioCache();
    return res;
  });
}

export async function deleteTheme(themeId) {
  const check = await prisma.$queryRawUnsafe(`SELECT is_default FROM platform_themes WHERE id = $1`, themeId);
  if (check[0]?.is_default) throw Object.assign(new Error('لا يمكن حذف الثيم الافتراضي للمنصة.'), { statusCode: 400 });

  await prisma.$executeRawUnsafe(`DELETE FROM platform_themes WHERE id = $1`, themeId);
  await invalidateStudioCache();
  return { success: true, deletedThemeId: themeId };
}

export async function listFonts() {
  return getCachedPlatformData('studio:fonts:v1', STUDIO_CACHE_TTL_SECONDS, async () => {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT id, display_name AS "displayName", font_family AS "fontFamily", source, google_font_name AS "googleFontName", supports_arabic AS "supportsArabic", is_system_default AS "isSystemDefault"
      FROM platform_fonts
      ORDER BY is_system_default DESC, id ASC
    `);
    return rows;
  });
}

export async function addFont({ displayName, fontFamily, googleFontName }) {
  const safeDisplayName = trimText(displayName, 80);
  const safeFontFamily = trimText(fontFamily, 64);
  const safeGoogleName = trimText(googleFontName || fontFamily, 64);
  if (!safeDisplayName || !FONT_FAMILY_RE.test(safeFontFamily) || !FONT_FAMILY_RE.test(safeGoogleName)) {
    throw Object.assign(new Error('اسم الخط أو عائلة الخط غير صالحة (استخدم أحرفاً إنجليزية وأرقاماً ومسافات فقط لاسم Google Font).'), { statusCode: 400 });
  }
  const id = `font_${Date.now()}`;
  await prisma.$executeRawUnsafe(`
    INSERT INTO platform_fonts (id, display_name, font_family, source, google_font_name, supports_arabic, is_system_default, created_at)
    VALUES ($1, $2, $3, 'GOOGLE', $4, TRUE, FALSE, NOW())
    ON CONFLICT (font_family) DO UPDATE SET display_name = EXCLUDED.display_name, google_font_name = EXCLUDED.google_font_name
  `, id, safeDisplayName, safeFontFamily, safeGoogleName);

  await invalidateStudioCache();
  return { success: true, id, fontFamily: safeFontFamily };
}

export async function deleteFont(fontId) {
  const inUse = await prisma.$queryRawUnsafe(`SELECT id FROM platform_themes WHERE font_id = $1 LIMIT 1`, fontId);
  if (inUse.length > 0) throw Object.assign(new Error('لا يمكن حذف الخط لأنه مرتبط بثيم نشط.'), { statusCode: 400 });

  await prisma.$executeRawUnsafe(`DELETE FROM platform_fonts WHERE id = $1`, fontId);
  await invalidateStudioCache();
  return { success: true, deletedFontId: fontId };
}

export const DEFAULT_HERO_BANNER = {
  id: 'banner_default',
  name: 'البنر الترويجي الافتراضي',
  isVisible: true,
  isActive: true,
  targetType: 'general', // 'general' | 'cafe'
  targetCafeId: null,
  targetCafeName: null,
  height: 170,
  backgroundType: 'gradient', // 'gradient' | 'color' | 'image'
  backgroundColor: '#2D1B13',
  bgGradientStart: '#221208',
  bgGradientEnd: '#4A2512',
  backgroundImageUrl: '',
  bgOverlayOpacity: 0.45,
  showTag: true,
  tag: 'عرض حصري اليوم',
  tagEn: "Today's Exclusive",
  tagBgColor: '#ECA062',
  tagTextColor: '#221208',
  showTitle: true,
  title: 'خصم 50% على ثاني كوب',
  titleEn: '50% Off Your 2nd Cup',
  showSubtitle: true,
  subtitle: 'على جميع مشروبات اللاتيه والإسبريسو.',
  subtitleEn: 'On all latte & espresso handcrafted drinks.',
  showPromoCode: true,
  promoCode: 'CUP50',
  promoTextColor: '#ECA062',
  textColor: '#FFFFFF',
  showSideImage: true,
  sideImageUrl: 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?w=600&auto=format&fit=crop&q=80',
  sideImageWidth: 85,
  sideImageHeight: 95,
  imageUrl: 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?w=600&auto=format&fit=crop&q=80',
  startsAt: null,
  endsAt: null,
};

export function normalizeBanner(b, fallbackId) {
  if (!b || typeof b !== 'object') return { ...DEFAULT_HERO_BANNER, id: fallbackId || 'banner_1' };
  const sideImg = sanitizeStudioImageUrl(b.sideImageUrl || b.imageUrl || '');
  const bgImg = sanitizeStudioImageUrl(b.backgroundImageUrl || '');
  const safeId = trimText(b.id, 64, fallbackId || `banner_${Date.now()}`) || fallbackId || `banner_${Date.now()}`;
  const startsAt = normalizeIsoTimestamp(b.startsAt);
  let endsAt = normalizeIsoTimestamp(b.endsAt);
  if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
    endsAt = null;
  }

  return {
    id: safeId,
    name: trimText(b.name, 100, 'بانر ترويجي') || 'بانر ترويجي',
    isVisible: b.isVisible !== false,
    isActive: Boolean(b.isActive),
    targetType: b.targetType === 'cafe' ? 'cafe' : 'general',
    targetCafeId: b.targetType === 'cafe' && b.targetCafeId ? trimText(b.targetCafeId, 64) : null,
    targetCafeName: b.targetType === 'cafe' && b.targetCafeName ? trimText(b.targetCafeName, 120) : null,
    height: Math.round(clampNumber(b.height, 80, 400, 170)),
    backgroundType: ['gradient', 'color', 'image'].includes(b.backgroundType) ? b.backgroundType : (bgImg ? 'image' : 'gradient'),
    backgroundColor: sanitizeHexColor(b.backgroundColor, '#2D1B13'),
    bgGradientStart: sanitizeHexColor(b.bgGradientStart, '#221208'),
    bgGradientEnd: sanitizeHexColor(b.bgGradientEnd, '#4A2512'),
    backgroundImageUrl: bgImg,
    bgOverlayOpacity: clampNumber(b.bgOverlayOpacity, 0, 1, 0.45),
    showTag: b.showTag !== false,
    tag: b.tag === undefined || b.tag === null ? 'عرض حصري اليوم' : trimText(b.tag, 80),
    tagEn: b.tagEn === undefined || b.tagEn === null ? '' : trimText(b.tagEn, 80),
    tagBgColor: sanitizeHexColor(b.tagBgColor, '#ECA062'),
    tagTextColor: sanitizeHexColor(b.tagTextColor, '#221208'),
    showTitle: b.showTitle !== false,
    title: b.title === undefined || b.title === null ? 'خصم 50% على ثاني كوب' : trimText(b.title, 160),
    titleEn: b.titleEn === undefined || b.titleEn === null ? '' : trimText(b.titleEn, 160),
    showSubtitle: b.showSubtitle !== false,
    subtitle: b.subtitle === undefined || b.subtitle === null ? 'على جميع مشروبات اللاتيه والإسبريسو.' : trimText(b.subtitle, 240),
    subtitleEn: b.subtitleEn === undefined || b.subtitleEn === null ? '' : trimText(b.subtitleEn, 240),
    showPromoCode: b.showPromoCode !== false,
    promoCode: b.promoCode === undefined || b.promoCode === null ? 'CUP50' : trimText(b.promoCode, 50),
    promoTextColor: sanitizeHexColor(b.promoTextColor, '#ECA062'),
    textColor: sanitizeHexColor(b.textColor, '#FFFFFF'),
    showSideImage: b.showSideImage !== false,
    sideImageUrl: sideImg,
    sideImageWidth: Math.round(clampNumber(b.sideImageWidth, 40, 250, 85)),
    sideImageHeight: Math.round(clampNumber(b.sideImageHeight, 40, 250, 95)),
    imageUrl: sideImg || bgImg || DEFAULT_HERO_BANNER.sideImageUrl,
    startsAt,
    endsAt,
    ...(b.targetCafeMissingOrSuspended !== undefined
      ? { targetCafeMissingOrSuspended: Boolean(b.targetCafeMissingOrSuspended) }
      : {}),
  };
}

export function isBannerExpired(banner, nowMs = Date.now()) {
  if (!banner || typeof banner !== 'object') return true;
  if (banner.endsAt) {
    const endMs = new Date(banner.endsAt).getTime();
    if (Number.isFinite(endMs) && endMs <= nowMs) return true;
  }
  return false;
}

export function isBannerScheduledActive(banner, nowMs = Date.now()) {
  if (!banner || banner.isVisible === false) return false;
  if (banner.startsAt) {
    const startMs = new Date(banner.startsAt).getTime();
    if (Number.isFinite(startMs) && startMs > nowMs) return false;
  }
  if (isBannerExpired(banner, nowMs)) return false;
  return true;
}

export const DEFAULT_BANNER_CONFIG = {
  mode: 'single', // 'single' | 'carousel' | 'fixed_plus_carousel' | 'carousel_plus_fixed'
  autoPlaySeconds: 4,
  fixedBannerId: null,
};

export function normalizeBannerConfig(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_BANNER_CONFIG };
  const allowedModes = new Set(['single', 'carousel', 'fixed_plus_carousel', 'carousel_plus_fixed']);
  const mode = allowedModes.has(raw.mode) ? raw.mode : 'single';
  const secs = Number.parseInt(raw.autoPlaySeconds, 10);
  const autoPlaySeconds = Number.isFinite(secs) ? Math.max(2, Math.min(15, secs)) : 4;
  const fixedBannerId = typeof raw.fixedBannerId === 'string' && raw.fixedBannerId.trim()
    ? raw.fixedBannerId.trim().slice(0, 64)
    : null;
  return { mode, autoPlaySeconds, fixedBannerId };
}

export const DEFAULT_SEARCH_CONFIG = {
  placeholderAr: 'ابحث عن قهوة، كافيه، أو مشروب...',
  placeholderEn: 'Search coffee, cafe, or drink...',
  showFilterButton: true,
};

export const DEFAULT_OFFERS_SCREEN_CONFIG = {
  layoutMode: 'featured_plus_list', // 'featured_plus_list' | 'list_only'
  featuredOfferId: null,
  autoSelectMode: 'random', // 'random' | 'latest' | 'highest_discount'
  orderMode: 'random', // 'random' | 'pinned_then_random'
  pinnedCount: 10,
  pinnedOfferIds: [],
  showNearbyCard: true,
  showPreferredAreasCard: true,
  showPromoCode: true,
  maxOffers: 60,
  pageTitleAr: 'العروض',
  pageTitleEn: 'Offers',
  featuredBadgeAr: 'عرض مميز',
  featuredBadgeEn: 'Featured Offer',
  moreOffersTitleAr: 'عروض أخرى متاحة',
  moreOffersTitleEn: 'More offers',
  openCafeButtonAr: 'افتح المقهى وشوف المنيو',
  openCafeButtonEn: 'Open café & menu',
  nearbyTitleAr: 'عرض قريب منك',
  nearbyTitleEn: 'Nearby Offer',
  nearbySubtitleAr: 'عند الضغط فقط، ويُحسب القرب على هاتفك.',
  nearbySubtitleEn: 'Only on tap, calculated on your device.',
  nearbyButtonAr: 'اعثر على الأقرب',
  nearbyButtonEn: 'Find Nearest',
  preferredAreasTitleAr: 'عروض مناطقي المفضلة',
  preferredAreasTitleEn: 'Preferred Area Offers',
  preferredAreasSubtitleAr: 'تصفح أحدث عروض الكافيهات في المناطق التي اخترتها',
  preferredAreasSubtitleEn: 'Browse the latest café offers in your favorite areas',
};

export function normalizeOffersScreenConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_OFFERS_SCREEN_CONFIG,
      pinnedOfferIds: [],
    };
  }
  const layoutMode = raw.layoutMode === 'list_only' ? 'list_only' : 'featured_plus_list';
  const autoSelectMode = ['random', 'latest', 'highest_discount'].includes(raw.autoSelectMode)
    ? raw.autoSelectMode
    : 'random';
  const featuredOfferId = typeof raw.featuredOfferId === 'string' && raw.featuredOfferId.trim()
    ? raw.featuredOfferId.trim().slice(0, 128)
    : null;
  const ordering = normalizeScreenOrderingConfig(raw, 'pinnedOfferIds', DEFAULT_OFFERS_SCREEN_CONFIG.pinnedCount);
  return {
    layoutMode,
    featuredOfferId,
    autoSelectMode,
    ...ordering,
    showNearbyCard: raw.showNearbyCard !== false,
    showPreferredAreasCard: raw.showPreferredAreasCard !== false,
    showPromoCode: raw.showPromoCode !== false,
    maxOffers: Math.round(clampNumber(raw.maxOffers, 1, 100, DEFAULT_OFFERS_SCREEN_CONFIG.maxOffers)),
    pageTitleAr: trimText(raw.pageTitleAr, 60, DEFAULT_OFFERS_SCREEN_CONFIG.pageTitleAr) || DEFAULT_OFFERS_SCREEN_CONFIG.pageTitleAr,
    pageTitleEn: trimText(raw.pageTitleEn, 60, DEFAULT_OFFERS_SCREEN_CONFIG.pageTitleEn) || DEFAULT_OFFERS_SCREEN_CONFIG.pageTitleEn,
    featuredBadgeAr: trimText(raw.featuredBadgeAr, 40, DEFAULT_OFFERS_SCREEN_CONFIG.featuredBadgeAr) || DEFAULT_OFFERS_SCREEN_CONFIG.featuredBadgeAr,
    featuredBadgeEn: trimText(raw.featuredBadgeEn, 40, DEFAULT_OFFERS_SCREEN_CONFIG.featuredBadgeEn) || DEFAULT_OFFERS_SCREEN_CONFIG.featuredBadgeEn,
    moreOffersTitleAr: trimText(raw.moreOffersTitleAr, 80, DEFAULT_OFFERS_SCREEN_CONFIG.moreOffersTitleAr) || DEFAULT_OFFERS_SCREEN_CONFIG.moreOffersTitleAr,
    moreOffersTitleEn: trimText(raw.moreOffersTitleEn, 80, DEFAULT_OFFERS_SCREEN_CONFIG.moreOffersTitleEn) || DEFAULT_OFFERS_SCREEN_CONFIG.moreOffersTitleEn,
    openCafeButtonAr: trimText(raw.openCafeButtonAr, 60, DEFAULT_OFFERS_SCREEN_CONFIG.openCafeButtonAr) || DEFAULT_OFFERS_SCREEN_CONFIG.openCafeButtonAr,
    openCafeButtonEn: trimText(raw.openCafeButtonEn, 60, DEFAULT_OFFERS_SCREEN_CONFIG.openCafeButtonEn) || DEFAULT_OFFERS_SCREEN_CONFIG.openCafeButtonEn,
    nearbyTitleAr: trimText(raw.nearbyTitleAr, 60, DEFAULT_OFFERS_SCREEN_CONFIG.nearbyTitleAr) || DEFAULT_OFFERS_SCREEN_CONFIG.nearbyTitleAr,
    nearbyTitleEn: trimText(raw.nearbyTitleEn, 60, DEFAULT_OFFERS_SCREEN_CONFIG.nearbyTitleEn) || DEFAULT_OFFERS_SCREEN_CONFIG.nearbyTitleEn,
    nearbySubtitleAr: trimText(raw.nearbySubtitleAr, 140, DEFAULT_OFFERS_SCREEN_CONFIG.nearbySubtitleAr) || DEFAULT_OFFERS_SCREEN_CONFIG.nearbySubtitleAr,
    nearbySubtitleEn: trimText(raw.nearbySubtitleEn, 140, DEFAULT_OFFERS_SCREEN_CONFIG.nearbySubtitleEn) || DEFAULT_OFFERS_SCREEN_CONFIG.nearbySubtitleEn,
    nearbyButtonAr: trimText(raw.nearbyButtonAr, 40, DEFAULT_OFFERS_SCREEN_CONFIG.nearbyButtonAr) || DEFAULT_OFFERS_SCREEN_CONFIG.nearbyButtonAr,
    nearbyButtonEn: trimText(raw.nearbyButtonEn, 40, DEFAULT_OFFERS_SCREEN_CONFIG.nearbyButtonEn) || DEFAULT_OFFERS_SCREEN_CONFIG.nearbyButtonEn,
    preferredAreasTitleAr: trimText(raw.preferredAreasTitleAr, 60, DEFAULT_OFFERS_SCREEN_CONFIG.preferredAreasTitleAr) || DEFAULT_OFFERS_SCREEN_CONFIG.preferredAreasTitleAr,
    preferredAreasTitleEn: trimText(raw.preferredAreasTitleEn, 60, DEFAULT_OFFERS_SCREEN_CONFIG.preferredAreasTitleEn) || DEFAULT_OFFERS_SCREEN_CONFIG.preferredAreasTitleEn,
    preferredAreasSubtitleAr: trimText(raw.preferredAreasSubtitleAr, 140, DEFAULT_OFFERS_SCREEN_CONFIG.preferredAreasSubtitleAr) || DEFAULT_OFFERS_SCREEN_CONFIG.preferredAreasSubtitleAr,
    preferredAreasSubtitleEn: trimText(raw.preferredAreasSubtitleEn, 140, DEFAULT_OFFERS_SCREEN_CONFIG.preferredAreasSubtitleEn) || DEFAULT_OFFERS_SCREEN_CONFIG.preferredAreasSubtitleEn,
  };
}

export const DEFAULT_REWARDS_SCREEN_CONFIG = {
  showAllPartnerCafes: false,
  showSummaryCard: true,
  showFilterBar: true,
  showHowItWorks: true,
  enableQuickRedeem: true,
  orderMode: 'random', // 'random' | 'pinned_then_random'
  pinnedCount: 10,
  pinnedCafeIds: [],
  pageTitleAr: 'بطاقات الولاء والمكافآت',
  pageTitleEn: 'Loyalty & Rewards',
  bannerBadgeAr: 'برنامج ولاء CupBack',
  bannerBadgeEn: 'CupBack Rewards',
  bannerTitleAr: 'اجمع الأكواب، واستمتع بمكافأتك',
  bannerTitleEn: 'Collect Cups, Enjoy Your Reward',
  bannerSubtitleAr: 'لكل كافيه بطاقة أختام ومكافأة خاصة تتجدد فور استخدامها.',
  bannerSubtitleEn: 'Each partner café has its own stamp card & reward that resets upon redemption.',
  redeemButtonAr: 'استبدل مكافأتك الآن 🎁',
  redeemButtonEn: 'Redeem Reward Now 🎁',
  orderNowButtonAr: 'اطلب الآن',
  orderNowButtonEn: 'Order Now',
  howItWorksTitleAr: 'كيف يعمل برنامج ولاء CupBack؟ ☕',
  howItWorksTitleEn: 'How CupBack Loyalty Works ☕',
  rule1Ar: 'اطلب قهوتك من أي كافيه شريك أو اختمها على الكاونتر، ويُسجَّل الكوب تلقائياً في بطاقتك.',
  rule1En: 'Order from any partner café or scan at the counter, and your stamp is recorded automatically.',
  rule2Ar: 'لكل كافيه بطاقة أختام مستقلة وعدد أكواب ومكافأة خاصة يحددها المقهى.',
  rule2En: 'Each café defines its own stamp card target and custom reward.',
  rule3Ar: 'عند اكتمال بطاقتك، استبدل مكافأتك مباشرة من السلة وتبدأ فوراً دورة جديدة.',
  rule3En: 'Once complete, redeem your reward right from your cart and start a fresh cycle.',
};

export function normalizeRewardsScreenConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_REWARDS_SCREEN_CONFIG,
      pinnedCafeIds: [],
    };
  }
  const ordering = normalizeScreenOrderingConfig(raw, 'pinnedCafeIds', DEFAULT_REWARDS_SCREEN_CONFIG.pinnedCount);
  return {
    showAllPartnerCafes: raw.showAllPartnerCafes === true,
    showSummaryCard: raw.showSummaryCard !== false,
    showFilterBar: raw.showFilterBar !== false,
    showHowItWorks: raw.showHowItWorks !== false,
    enableQuickRedeem: raw.enableQuickRedeem !== false,
    ...ordering,
    pageTitleAr: trimText(raw.pageTitleAr, 60, DEFAULT_REWARDS_SCREEN_CONFIG.pageTitleAr) || DEFAULT_REWARDS_SCREEN_CONFIG.pageTitleAr,
    pageTitleEn: trimText(raw.pageTitleEn, 60, DEFAULT_REWARDS_SCREEN_CONFIG.pageTitleEn) || DEFAULT_REWARDS_SCREEN_CONFIG.pageTitleEn,
    bannerBadgeAr: trimText(raw.bannerBadgeAr, 40, DEFAULT_REWARDS_SCREEN_CONFIG.bannerBadgeAr) || DEFAULT_REWARDS_SCREEN_CONFIG.bannerBadgeAr,
    bannerBadgeEn: trimText(raw.bannerBadgeEn, 40, DEFAULT_REWARDS_SCREEN_CONFIG.bannerBadgeEn) || DEFAULT_REWARDS_SCREEN_CONFIG.bannerBadgeEn,
    bannerTitleAr: trimText(raw.bannerTitleAr, 80, DEFAULT_REWARDS_SCREEN_CONFIG.bannerTitleAr) || DEFAULT_REWARDS_SCREEN_CONFIG.bannerTitleAr,
    bannerTitleEn: trimText(raw.bannerTitleEn, 80, DEFAULT_REWARDS_SCREEN_CONFIG.bannerTitleEn) || DEFAULT_REWARDS_SCREEN_CONFIG.bannerTitleEn,
    bannerSubtitleAr: trimText(raw.bannerSubtitleAr, 160, DEFAULT_REWARDS_SCREEN_CONFIG.bannerSubtitleAr) || DEFAULT_REWARDS_SCREEN_CONFIG.bannerSubtitleAr,
    bannerSubtitleEn: trimText(raw.bannerSubtitleEn, 160, DEFAULT_REWARDS_SCREEN_CONFIG.bannerSubtitleEn) || DEFAULT_REWARDS_SCREEN_CONFIG.bannerSubtitleEn,
    redeemButtonAr: trimText(raw.redeemButtonAr, 50, DEFAULT_REWARDS_SCREEN_CONFIG.redeemButtonAr) || DEFAULT_REWARDS_SCREEN_CONFIG.redeemButtonAr,
    redeemButtonEn: trimText(raw.redeemButtonEn, 50, DEFAULT_REWARDS_SCREEN_CONFIG.redeemButtonEn) || DEFAULT_REWARDS_SCREEN_CONFIG.redeemButtonEn,
    orderNowButtonAr: trimText(raw.orderNowButtonAr, 40, DEFAULT_REWARDS_SCREEN_CONFIG.orderNowButtonAr) || DEFAULT_REWARDS_SCREEN_CONFIG.orderNowButtonAr,
    orderNowButtonEn: trimText(raw.orderNowButtonEn, 40, DEFAULT_REWARDS_SCREEN_CONFIG.orderNowButtonEn) || DEFAULT_REWARDS_SCREEN_CONFIG.orderNowButtonEn,
    howItWorksTitleAr: trimText(raw.howItWorksTitleAr, 80, DEFAULT_REWARDS_SCREEN_CONFIG.howItWorksTitleAr) || DEFAULT_REWARDS_SCREEN_CONFIG.howItWorksTitleAr,
    howItWorksTitleEn: trimText(raw.howItWorksTitleEn, 80, DEFAULT_REWARDS_SCREEN_CONFIG.howItWorksTitleEn) || DEFAULT_REWARDS_SCREEN_CONFIG.howItWorksTitleEn,
    rule1Ar: trimText(raw.rule1Ar, 220, DEFAULT_REWARDS_SCREEN_CONFIG.rule1Ar) || DEFAULT_REWARDS_SCREEN_CONFIG.rule1Ar,
    rule1En: trimText(raw.rule1En, 220, DEFAULT_REWARDS_SCREEN_CONFIG.rule1En) || DEFAULT_REWARDS_SCREEN_CONFIG.rule1En,
    rule2Ar: trimText(raw.rule2Ar, 220, DEFAULT_REWARDS_SCREEN_CONFIG.rule2Ar) || DEFAULT_REWARDS_SCREEN_CONFIG.rule2Ar,
    rule2En: trimText(raw.rule2En, 220, DEFAULT_REWARDS_SCREEN_CONFIG.rule2En) || DEFAULT_REWARDS_SCREEN_CONFIG.rule2En,
    rule3Ar: trimText(raw.rule3Ar, 220, DEFAULT_REWARDS_SCREEN_CONFIG.rule3Ar) || DEFAULT_REWARDS_SCREEN_CONFIG.rule3Ar,
    rule3En: trimText(raw.rule3En, 220, DEFAULT_REWARDS_SCREEN_CONFIG.rule3En) || DEFAULT_REWARDS_SCREEN_CONFIG.rule3En,
  };
}

export const DEFAULT_CAFES_SCREEN_CONFIG = {
  showSearchBar: true,
  showFilterBar: true,
  showOpenNowFilter: true,
  showFavoritesFilter: true,
  showLoyaltyProgress: true,
  showActiveOfferBadge: true,
  showRatingBadge: true,
  hideClosedCafesByDefault: false,
  orderMode: 'random', // 'random' | 'pinned_then_random'
  pinnedCount: 10,
  pinnedCafeIds: [],
  pageTitleAr: 'الكافيهات',
  pageTitleEn: 'Cafés',
  subtitleAr: 'اعرف الكافيهات المفتوحة والعروض المتاحة',
  subtitleEn: 'Find open cafés and current offers',
  searchPlaceholderAr: 'ابحث باسم الكافيه أو الموقع...',
  searchPlaceholderEn: 'Search by café name or location...',
};

export function normalizeCafesScreenConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_CAFES_SCREEN_CONFIG,
      pinnedCafeIds: [],
    };
  }
  const ordering = normalizeScreenOrderingConfig(raw, 'pinnedCafeIds', DEFAULT_CAFES_SCREEN_CONFIG.pinnedCount);
  return {
    showSearchBar: raw.showSearchBar !== false,
    showFilterBar: raw.showFilterBar !== false,
    showOpenNowFilter: raw.showOpenNowFilter !== false,
    showFavoritesFilter: raw.showFavoritesFilter !== false,
    showLoyaltyProgress: raw.showLoyaltyProgress !== false,
    showActiveOfferBadge: raw.showActiveOfferBadge !== false,
    showRatingBadge: raw.showRatingBadge !== false,
    hideClosedCafesByDefault: raw.hideClosedCafesByDefault === true,
    ...ordering,
    pageTitleAr: trimText(raw.pageTitleAr, 60, DEFAULT_CAFES_SCREEN_CONFIG.pageTitleAr) || DEFAULT_CAFES_SCREEN_CONFIG.pageTitleAr,
    pageTitleEn: trimText(raw.pageTitleEn, 60, DEFAULT_CAFES_SCREEN_CONFIG.pageTitleEn) || DEFAULT_CAFES_SCREEN_CONFIG.pageTitleEn,
    subtitleAr: trimText(raw.subtitleAr, 120, DEFAULT_CAFES_SCREEN_CONFIG.subtitleAr) || DEFAULT_CAFES_SCREEN_CONFIG.subtitleAr,
    subtitleEn: trimText(raw.subtitleEn, 120, DEFAULT_CAFES_SCREEN_CONFIG.subtitleEn) || DEFAULT_CAFES_SCREEN_CONFIG.subtitleEn,
    searchPlaceholderAr: trimText(raw.searchPlaceholderAr, 80, DEFAULT_CAFES_SCREEN_CONFIG.searchPlaceholderAr) || DEFAULT_CAFES_SCREEN_CONFIG.searchPlaceholderAr,
    searchPlaceholderEn: trimText(raw.searchPlaceholderEn, 80, DEFAULT_CAFES_SCREEN_CONFIG.searchPlaceholderEn) || DEFAULT_CAFES_SCREEN_CONFIG.searchPlaceholderEn,
  };
}

export async function listActiveOffersForStudio() {
  const todayCairo = getTodayCairoDate();
  return getCachedPlatformData('studio:active_offers:v1', 60, async () => {
    return prisma.$queryRawUnsafe(`
      SELECT
        o.id,
        o."cafeId" AS "cafeId",
        c.name AS "cafeName",
        c."nameEn" AS "cafeNameEn",
        o.code,
        o.title,
        o."titleEn" AS "titleEn",
        o."discountType" AS "discountType",
        o."discountValue" AS "discountValue",
        o."targetAudience" AS "targetAudience",
        o."validFrom" AS "validFrom",
        o."validUntil" AS "validUntil",
        o."isActive" AS "isActive",
        o."createdAt" AS "createdAt"
      FROM cafe_offers o
      JOIN cafes c ON c.id = o."cafeId"
      WHERE o."isActive" = TRUE
        AND COALESCE(o.status, 'active') = 'active'
        AND COALESCE(o."targetAudience", 'allCustomers') IN ('all', 'allCustomers', 'all_customers', 'unspecified', '')
        AND (o."validFrom" IS NULL OR o."validFrom" = '' OR o."validFrom" <= $1)
        AND (o."validUntil" IS NULL OR o."validUntil" = '' OR o."validUntil" >= $1)
        AND NOT EXISTS (
          SELECT 1 FROM cafe_suspensions cs
          WHERE cs.cafe_id = c.id AND cs.lifted_at IS NULL
        )
      ORDER BY o."createdAt" DESC, o.id DESC
      LIMIT 250
    `, todayCairo);
  });
}

export function normalizeSearchConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_SEARCH_CONFIG };
  }
  return {
    placeholderAr: trimText(raw.placeholderAr, 120, DEFAULT_SEARCH_CONFIG.placeholderAr) || DEFAULT_SEARCH_CONFIG.placeholderAr,
    placeholderEn: trimText(raw.placeholderEn, 120, DEFAULT_SEARCH_CONFIG.placeholderEn) || DEFAULT_SEARCH_CONFIG.placeholderEn,
    showFilterButton: raw.showFilterButton !== false,
  };
}

export const DEFAULT_HOME_CATEGORIES = [
  { id: 'all', nameAr: '☕ الكل', nameEn: '☕ All' },
  { id: 'v60', nameAr: '✨ قهوة مختصة', nameEn: '✨ Specialty V60' },
  { id: 'cold_brew', nameAr: '❄️ مثلجات وكولد برو', nameEn: '❄️ Iced & Cold Brew' },
  { id: 'espresso', nameAr: '⚡ إسبريسو', nameEn: '⚡ Espresso' },
  { id: 'bakery', nameAr: '🥐 مخبوزات', nameEn: '🥐 Bakery' },
];

export const DEFAULT_DIRECTORY_FILTERS = [
  { id: 'specialty', nameAr: 'قهوة مختصة', nameEn: 'Specialty Coffee' },
  { id: 'cold_drinks', nameAr: 'مشروبات باردة', nameEn: 'Cold Drinks' },
  { id: 'espresso', nameAr: 'إسبريسو', nameEn: 'Espresso' },
  { id: 'bakery', nameAr: 'مخبوزات وحلويات', nameEn: 'Bakery & Desserts' },
];

export function normalizeCategoryItems(rawList, fallback = DEFAULT_HOME_CATEGORIES) {
  if (!Array.isArray(rawList)) return fallback.map((c) => ({ ...c }));
  const seen = new Set();
  const normalized = [];
  for (let i = 0; i < Math.min(30, rawList.length); i++) {
    const raw = rawList[i];
    if (!raw || typeof raw !== 'object') continue;
    const rawId = typeof raw.id === 'string' && SLUG_ID_RE.test(raw.id.trim())
      ? raw.id.trim()
      : `cat_${i + 1}`;
    if (seen.has(rawId)) continue;
    seen.add(rawId);
    const nameAr = trimText(raw.nameAr, 80);
    const nameEn = trimText(raw.nameEn, 80, nameAr);
    if (!nameAr && !nameEn) continue;
    normalized.push({
      id: rawId,
      nameAr: nameAr || nameEn,
      nameEn: nameEn || nameAr,
    });
  }
  return normalized.length ? normalized : fallback.map((c) => ({ ...c }));
}

export const DEFAULT_APP_COPY = {
  brandNameAr: 'CupBack',
  brandNameEn: 'CupBack',
  morningGreetingAr: 'صباح القهوة',
  morningGreetingEn: 'Coffee o’clock',
  afternoonGreetingAr: 'طاب يومك',
  afternoonGreetingEn: 'Good afternoon',
  eveningGreetingAr: 'مساء الروقان',
  eveningGreetingEn: 'Cozy evening',
  navLabels: {
    homeAr: 'الرئيسية',
    homeEn: 'Home',
    offersAr: 'العروض',
    offersEn: 'Offers',
    rewardsAr: 'المكافآت',
    rewardsEn: 'Rewards',
    cafesAr: 'المقاهي',
    cafesEn: 'Cafés',
    profileAr: 'حسابي',
    profileEn: 'Profile',
  },
};

export function normalizeAppCopyConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_APP_COPY, navLabels: { ...DEFAULT_APP_COPY.navLabels } };
  }
  const rawNav = raw.navLabels && typeof raw.navLabels === 'object' ? raw.navLabels : {};
  return {
    brandNameAr: trimText(raw.brandNameAr, 40, DEFAULT_APP_COPY.brandNameAr) || DEFAULT_APP_COPY.brandNameAr,
    brandNameEn: trimText(raw.brandNameEn, 40, DEFAULT_APP_COPY.brandNameEn) || DEFAULT_APP_COPY.brandNameEn,
    morningGreetingAr: trimText(raw.morningGreetingAr, 50, DEFAULT_APP_COPY.morningGreetingAr) || DEFAULT_APP_COPY.morningGreetingAr,
    morningGreetingEn: trimText(raw.morningGreetingEn, 50, DEFAULT_APP_COPY.morningGreetingEn) || DEFAULT_APP_COPY.morningGreetingEn,
    afternoonGreetingAr: trimText(raw.afternoonGreetingAr, 50, DEFAULT_APP_COPY.afternoonGreetingAr) || DEFAULT_APP_COPY.afternoonGreetingAr,
    afternoonGreetingEn: trimText(raw.afternoonGreetingEn, 50, DEFAULT_APP_COPY.afternoonGreetingEn) || DEFAULT_APP_COPY.afternoonGreetingEn,
    eveningGreetingAr: trimText(raw.eveningGreetingAr, 50, DEFAULT_APP_COPY.eveningGreetingAr) || DEFAULT_APP_COPY.eveningGreetingAr,
    eveningGreetingEn: trimText(raw.eveningGreetingEn, 50, DEFAULT_APP_COPY.eveningGreetingEn) || DEFAULT_APP_COPY.eveningGreetingEn,
    navLabels: {
      homeAr: trimText(rawNav.homeAr, 24, DEFAULT_APP_COPY.navLabels.homeAr) || DEFAULT_APP_COPY.navLabels.homeAr,
      homeEn: trimText(rawNav.homeEn, 24, DEFAULT_APP_COPY.navLabels.homeEn) || DEFAULT_APP_COPY.navLabels.homeEn,
      offersAr: trimText(rawNav.offersAr, 24, DEFAULT_APP_COPY.navLabels.offersAr) || DEFAULT_APP_COPY.navLabels.offersAr,
      offersEn: trimText(rawNav.offersEn, 24, DEFAULT_APP_COPY.navLabels.offersEn) || DEFAULT_APP_COPY.navLabels.offersEn,
      rewardsAr: trimText(rawNav.rewardsAr, 24, DEFAULT_APP_COPY.navLabels.rewardsAr) || DEFAULT_APP_COPY.navLabels.rewardsAr,
      rewardsEn: trimText(rawNav.rewardsEn, 24, DEFAULT_APP_COPY.navLabels.rewardsEn) || DEFAULT_APP_COPY.navLabels.rewardsEn,
      cafesAr: trimText(rawNav.cafesAr, 24, DEFAULT_APP_COPY.navLabels.cafesAr) || DEFAULT_APP_COPY.navLabels.cafesAr,
      cafesEn: trimText(rawNav.cafesEn, 24, DEFAULT_APP_COPY.navLabels.cafesEn) || DEFAULT_APP_COPY.navLabels.cafesEn,
      profileAr: trimText(rawNav.profileAr, 24, DEFAULT_APP_COPY.navLabels.profileAr) || DEFAULT_APP_COPY.navLabels.profileAr,
      profileEn: trimText(rawNav.profileEn, 24, DEFAULT_APP_COPY.navLabels.profileEn) || DEFAULT_APP_COPY.navLabels.profileEn,
    },
  };
}

export const DEFAULT_HOME_SECTIONS = [
  { id: 'hero_banner', name: 'البنر الترويجي الرئيسي', isVisible: true, order: 1 },
  { id: 'active_order', name: 'شريط تتبع الطلب النشط', isVisible: true, order: 2 },
  { id: 'quick_reorder', name: 'مشروبك المعتاد (إعادة الطلب السريع)', title: 'مشروبك المعتاد بلمسة', titleEn: 'Your Usual in One Tap', isVisible: true, order: 3 },
  { id: 'categories', name: 'تصنيفات المشروبات', isVisible: true, order: 4 },
  { id: 'loyalty_program', name: 'برنامج الولاء والختم المجاني', title: 'كوبك السادس مجاناً دائماً', titleEn: 'Your 6th Cup Is Always Free', isVisible: true, order: 5 },
  { id: 'cafes_list', name: 'قائمة الكافيهات الشريكة', title: 'اختر المقهى الأقرب إليك', titleEn: 'Featured Cafés Near You', subtitleAr: 'شركاء معتمدون', subtitleEn: 'Verified Partners', isVisible: true, order: 6, itemCount: 8 },
  { id: 'top_products', name: 'المشروبات الأكثر طلباً', title: 'الأكثر شعبية في منطقتك', titleEn: 'Trending Drinks Near You', subtitleAr: 'منتج من كل كافيه', subtitleEn: 'One per café', isVisible: true, order: 7, itemCount: 4 },
];

export function normalizeHomeSections(rawSections) {
  const defaultsById = new Map(DEFAULT_HOME_SECTIONS.map((s) => [s.id, s]));
  if (!Array.isArray(rawSections) || rawSections.length === 0) {
    return DEFAULT_HOME_SECTIONS.map((s) => ({ ...s }));
  }

  const seen = new Set();
  const normalized = [];
  rawSections.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!/^[a-z0-9_]{1,40}$/.test(rawId) || seen.has(rawId)) return;
    seen.add(rawId);
    const def = defaultsById.get(rawId) || {};
    const parsedOrder = Number.parseInt(raw.order, 10);
    const item = {
      id: rawId,
      name: trimText(raw.name, 100, def.name || rawId) || def.name || rawId,
      isVisible: raw.isVisible !== false,
      order: Number.isFinite(parsedOrder) ? parsedOrder : (idx + 1),
    };
    const nextTitle = raw.title !== undefined ? trimText(raw.title, 120) : (def.title || '');
    const nextTitleEn = raw.titleEn !== undefined ? trimText(raw.titleEn, 120) : (def.titleEn || '');
    if (nextTitle || def.title !== undefined) item.title = nextTitle || def.title || '';
    if (nextTitleEn || def.titleEn !== undefined) item.titleEn = nextTitleEn || def.titleEn || '';

    const nextSubAr = raw.subtitleAr !== undefined ? trimText(raw.subtitleAr, 80) : (def.subtitleAr || '');
    const nextSubEn = raw.subtitleEn !== undefined ? trimText(raw.subtitleEn, 80) : (def.subtitleEn || '');
    if (nextSubAr || def.subtitleAr !== undefined) item.subtitleAr = nextSubAr || def.subtitleAr || '';
    if (nextSubEn || def.subtitleEn !== undefined) item.subtitleEn = nextSubEn || def.subtitleEn || '';

    if (rawId === 'top_products' || rawId === 'cafes_list' || raw.itemCount !== undefined) {
      item.itemCount = Math.round(clampNumber(raw.itemCount, 1, 24, def.itemCount ?? 4));
    }
    normalized.push(item);
  });

  for (const def of DEFAULT_HOME_SECTIONS) {
    if (!seen.has(def.id)) {
      normalized.push({ ...def, order: normalized.length + 1 });
    }
  }

  normalized.sort((a, b) => a.order - b.order);
  return normalized.map((sec, idx) => ({ ...sec, order: idx + 1 }));
}

function mapBannerRow(row) {
  return normalizeBanner({
    id: row.id,
    name: row.name,
    isVisible: row.isVisible,
    isActive: row.isActive,
    targetType: row.targetType,
    targetCafeId: row.targetCafeId,
    targetCafeName: row.targetCafeName || row.liveCafeName || null,
    height: row.height,
    backgroundType: row.backgroundType,
    backgroundColor: row.backgroundColor,
    bgGradientStart: row.bgGradientStart,
    bgGradientEnd: row.bgGradientEnd,
    backgroundImageUrl: row.backgroundImageUrl,
    bgOverlayOpacity: row.bgOverlayOpacity,
    showTag: row.showTag,
    tag: row.tag,
    tagEn: row.tagEn,
    tagBgColor: row.tagBgColor,
    tagTextColor: row.tagTextColor,
    showTitle: row.showTitle,
    title: row.title,
    titleEn: row.titleEn,
    showSubtitle: row.showSubtitle,
    subtitle: row.subtitle,
    subtitleEn: row.subtitleEn,
    showPromoCode: row.showPromoCode,
    promoCode: row.promoCode,
    promoTextColor: row.promoTextColor,
    textColor: row.textColor,
    showSideImage: row.showSideImage,
    sideImageUrl: row.sideImageUrl,
    sideImageWidth: row.sideImageWidth,
    sideImageHeight: row.sideImageHeight,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    targetCafeMissingOrSuspended:
      row.targetType === 'cafe' &&
      (!row.liveCafeId || Boolean(row.isTargetCafeSuspended)),
  }, row.id);
}

async function readNormalizedBanners(legacySettingsMap = {}) {
  try {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        b.id,
        b.name,
        b.is_visible AS "isVisible",
        b.is_active AS "isActive",
        b.target_type AS "targetType",
        b.target_cafe_id AS "targetCafeId",
        b.target_cafe_name AS "targetCafeName",
        c.id AS "liveCafeId",
        c.name AS "liveCafeName",
        EXISTS (
          SELECT 1 FROM cafe_suspensions cs
          WHERE cs.cafe_id = b.target_cafe_id AND cs.lifted_at IS NULL
        ) AS "isTargetCafeSuspended",
        b.height,
        b.background_type AS "backgroundType",
        b.background_color AS "backgroundColor",
        b.bg_gradient_start AS "bgGradientStart",
        b.bg_gradient_end AS "bgGradientEnd",
        b.background_image_url AS "backgroundImageUrl",
        b.bg_overlay_opacity AS "bgOverlayOpacity",
        b.show_tag AS "showTag",
        b.tag,
        b.tag_en AS "tagEn",
        b.tag_bg_color AS "tagBgColor",
        b.tag_text_color AS "tagTextColor",
        b.show_title AS "showTitle",
        b.title,
        b.title_en AS "titleEn",
        b.show_subtitle AS "showSubtitle",
        b.subtitle,
        b.subtitle_en AS "subtitleEn",
        b.show_promo_code AS "showPromoCode",
        b.promo_code AS "promoCode",
        b.promo_text_color AS "promoTextColor",
        b.text_color AS "textColor",
        b.show_side_image AS "showSideImage",
        b.side_image_url AS "sideImageUrl",
        b.side_image_width AS "sideImageWidth",
        b.side_image_height AS "sideImageHeight",
        b.starts_at AS "startsAt",
        b.ends_at AS "endsAt"
      FROM platform_banners b
      LEFT JOIN cafes c ON c.id = b.target_cafe_id
      ORDER BY b.display_order ASC, b.created_at ASC
    `);
    if (rows.length > 0) {
      return rows.map(mapBannerRow);
    }
  } catch (_) {
    // Fallback below only if normalized table has not been migrated in this DB yet
  }

  if (Array.isArray(legacySettingsMap.app_banners) && legacySettingsMap.app_banners.length > 0) {
    return legacySettingsMap.app_banners.map((b, idx) => normalizeBanner(b, `banner_${idx + 1}`));
  }
  if (legacySettingsMap.app_hero_banner && typeof legacySettingsMap.app_hero_banner === 'object') {
    const fromHero = normalizeBanner(legacySettingsMap.app_hero_banner, 'banner_default');
    fromHero.isActive = true;
    return [fromHero];
  }
  return [{ ...DEFAULT_HERO_BANNER }];
}

async function saveNormalizedBanners(list) {
  const orderedRows = list.map((b, idx) => ({ ...b, display_order: idx }));
  try {
    await prisma.$transaction(async (tx) => {
      const keepIds = orderedRows.map((b) => b.id);
      if (keepIds.length > 0) {
        await tx.$executeRawUnsafe(
          `DELETE FROM platform_banners WHERE NOT (id = ANY($1::text[]))`,
          keepIds,
        );
      }
      await tx.$executeRawUnsafe(`
        INSERT INTO platform_banners (
          id, name, is_visible, is_active, target_type, target_cafe_id, target_cafe_name,
          height, background_type, background_color, bg_gradient_start, bg_gradient_end,
          background_image_url, bg_overlay_opacity,
          show_tag, tag, tag_en, tag_bg_color, tag_text_color,
          show_title, title, title_en,
          show_subtitle, subtitle, subtitle_en,
          show_promo_code, promo_code, promo_text_color, text_color,
          show_side_image, side_image_url, side_image_width, side_image_height,
          starts_at, ends_at, display_order, updated_at
        )
        SELECT
          r.id,
          r.name,
          r."isVisible",
          r."isActive",
          r."targetType",
          CASE
            WHEN r."targetType" = 'cafe' AND r."targetCafeId" IS NOT NULL
              AND EXISTS (SELECT 1 FROM cafes c WHERE c.id = r."targetCafeId")
            THEN r."targetCafeId"
            ELSE NULL
          END,
          r."targetCafeName",
          r.height,
          r."backgroundType",
          r."backgroundColor",
          r."bgGradientStart",
          r."bgGradientEnd",
          r."backgroundImageUrl",
          r."bgOverlayOpacity",
          r."showTag",
          r.tag,
          r."tagEn",
          r."tagBgColor",
          r."tagTextColor",
          r."showTitle",
          r.title,
          r."titleEn",
          r."showSubtitle",
          r.subtitle,
          r."subtitleEn",
          r."showPromoCode",
          r."promoCode",
          r."promoTextColor",
          r."textColor",
          r."showSideImage",
          r."sideImageUrl",
          r."sideImageWidth",
          r."sideImageHeight",
          NULLIF(r."startsAt", '')::timestamptz,
          NULLIF(r."endsAt", '')::timestamptz,
          r.display_order,
          NOW()
        FROM jsonb_to_recordset($1::jsonb) AS r(
          id text,
          name text,
          "isVisible" boolean,
          "isActive" boolean,
          "targetType" text,
          "targetCafeId" text,
          "targetCafeName" text,
          height integer,
          "backgroundType" text,
          "backgroundColor" text,
          "bgGradientStart" text,
          "bgGradientEnd" text,
          "backgroundImageUrl" text,
          "bgOverlayOpacity" double precision,
          "showTag" boolean,
          tag text,
          "tagEn" text,
          "tagBgColor" text,
          "tagTextColor" text,
          "showTitle" boolean,
          title text,
          "titleEn" text,
          "showSubtitle" boolean,
          subtitle text,
          "subtitleEn" text,
          "showPromoCode" boolean,
          "promoCode" text,
          "promoTextColor" text,
          "textColor" text,
          "showSideImage" boolean,
          "sideImageUrl" text,
          "sideImageWidth" integer,
          "sideImageHeight" integer,
          "startsAt" text,
          "endsAt" text,
          display_order integer
        )
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          is_visible = EXCLUDED.is_visible,
          is_active = EXCLUDED.is_active,
          target_type = EXCLUDED.target_type,
          target_cafe_id = EXCLUDED.target_cafe_id,
          target_cafe_name = EXCLUDED.target_cafe_name,
          height = EXCLUDED.height,
          background_type = EXCLUDED.background_type,
          background_color = EXCLUDED.background_color,
          bg_gradient_start = EXCLUDED.bg_gradient_start,
          bg_gradient_end = EXCLUDED.bg_gradient_end,
          background_image_url = EXCLUDED.background_image_url,
          bg_overlay_opacity = EXCLUDED.bg_overlay_opacity,
          show_tag = EXCLUDED.show_tag,
          tag = EXCLUDED.tag,
          tag_en = EXCLUDED.tag_en,
          tag_bg_color = EXCLUDED.tag_bg_color,
          tag_text_color = EXCLUDED.tag_text_color,
          show_title = EXCLUDED.show_title,
          title = EXCLUDED.title,
          title_en = EXCLUDED.title_en,
          show_subtitle = EXCLUDED.show_subtitle,
          subtitle = EXCLUDED.subtitle,
          subtitle_en = EXCLUDED.subtitle_en,
          show_promo_code = EXCLUDED.show_promo_code,
          promo_code = EXCLUDED.promo_code,
          promo_text_color = EXCLUDED.promo_text_color,
          text_color = EXCLUDED.text_color,
          show_side_image = EXCLUDED.show_side_image,
          side_image_url = EXCLUDED.side_image_url,
          side_image_width = EXCLUDED.side_image_width,
          side_image_height = EXCLUDED.side_image_height,
          starts_at = EXCLUDED.starts_at,
          ends_at = EXCLUDED.ends_at,
          display_order = EXCLUDED.display_order,
          updated_at = NOW()
      `, JSON.stringify(orderedRows));
    });
    return true;
  } catch (_) {
    return false;
  }
}

async function readNormalizedCategories(scope, legacyValue, fallback) {
  try {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT id, name_ar AS "nameAr", name_en AS "nameEn"
      FROM platform_categories
      WHERE scope = $1 AND is_active = TRUE
      ORDER BY display_order ASC, id ASC
    `, scope);
    if (rows.length > 0) return rows;
  } catch (_) {}
  return normalizeCategoryItems(legacyValue, fallback);
}

async function saveNormalizedCategories(scope, list) {
  const rows = list.map((c, idx) => ({
    id: c.id,
    scope,
    name_ar: c.nameAr,
    name_en: c.nameEn,
    display_order: idx + 1,
  }));
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `DELETE FROM platform_categories WHERE scope = $1 AND NOT (id = ANY($2::text[]))`,
        scope,
        rows.map((r) => r.id),
      );
      await tx.$executeRawUnsafe(`
        INSERT INTO platform_categories (id, scope, name_ar, name_en, display_order, is_active, updated_at)
        SELECT id, scope, name_ar, name_en, display_order, TRUE, NOW()
        FROM jsonb_to_recordset($1::jsonb) AS r(
          id text,
          scope text,
          name_ar text,
          name_en text,
          display_order integer
        )
        ON CONFLICT (scope, id) DO UPDATE SET
          name_ar = EXCLUDED.name_ar,
          name_en = EXCLUDED.name_en,
          display_order = EXCLUDED.display_order,
          is_active = TRUE,
          updated_at = NOW()
      `, JSON.stringify(rows));
    });
    return true;
  } catch (_) {
    return false;
  }
}

async function readNormalizedHomeSections(legacyValue) {
  try {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        s.section_type AS id,
        s.display_order AS "order",
        s.is_visible AS "isVisible",
        s.props AS props,
        c.title_ar AS "title",
        c.title_en AS "titleEn"
      FROM app_sections s
      JOIN app_screen_versions v ON v.id = s.screen_version_id
      JOIN app_screens scr ON scr.id = v.screen_id
      LEFT JOIN app_section_contents c ON c.section_id = s.id
      WHERE scr.screen_key = 'customer_home' AND v.status = 'PUBLISHED'
      ORDER BY s.display_order ASC
    `);
    if (rows.length > 0) {
      return normalizeHomeSections(
        rows.map((r) => ({
          id: r.id,
          name: r.props?.name || r.id,
          isVisible: r.isVisible,
          order: r.order,
          ...(r.title !== null && r.title !== undefined ? { title: r.title } : {}),
          ...(r.titleEn !== null && r.titleEn !== undefined ? { titleEn: r.titleEn } : {}),
          ...(r.props?.subtitleAr !== undefined ? { subtitleAr: r.props.subtitleAr } : {}),
          ...(r.props?.subtitleEn !== undefined ? { subtitleEn: r.props.subtitleEn } : {}),
          ...(r.props?.itemCount !== undefined ? { itemCount: r.props.itemCount } : {}),
        })),
      );
    }
  } catch (_) {}
  return normalizeHomeSections(legacyValue);
}

async function saveNormalizedHomeSections(sections) {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`
        INSERT INTO app_screens (id, screen_key, title_ar, created_at)
        VALUES ('scr_customer_home', 'customer_home', 'الشاشة الرئيسية للعميل', NOW())
        ON CONFLICT (screen_key) DO NOTHING
      `);
      let verRows = await tx.$queryRawUnsafe(`
        SELECT v.id
        FROM app_screen_versions v
        JOIN app_screens s ON s.id = v.screen_id
        WHERE s.screen_key = 'customer_home' AND v.status = 'PUBLISHED'
        ORDER BY v.version_number DESC
        LIMIT 1
      `);
      let versionId = verRows[0]?.id;
      if (!versionId) {
        versionId = 'scr_ver_customer_home_1';
        await tx.$executeRawUnsafe(`
          INSERT INTO app_screen_versions (id, screen_id, version_number, min_app_version, status, published_at, created_at)
          SELECT $1, s.id, 1, '1.0.0', 'PUBLISHED', NOW(), NOW()
          FROM app_screens s WHERE s.screen_key = 'customer_home'
          ON CONFLICT DO NOTHING
        `, versionId);
      }

      const secRows = sections.map((sec) => ({
        id: `sec_${sec.id}`,
        screen_version_id: versionId,
        section_type: sec.id,
        display_order: sec.order,
        is_visible: sec.isVisible !== false,
        props: {
          name: sec.name,
          ...(sec.itemCount !== undefined ? { itemCount: sec.itemCount } : {}),
          ...(sec.subtitleAr !== undefined ? { subtitleAr: sec.subtitleAr } : {}),
          ...(sec.subtitleEn !== undefined ? { subtitleEn: sec.subtitleEn } : {}),
        },
      }));

      await tx.$executeRawUnsafe(
        `DELETE FROM app_sections WHERE screen_version_id = $1 AND NOT (section_type = ANY($2::text[]))`,
        versionId,
        sections.map((s) => s.id),
      );

      await tx.$executeRawUnsafe(`
        INSERT INTO app_sections (id, screen_version_id, section_type, display_order, is_visible, props)
        SELECT id, screen_version_id, section_type, display_order, is_visible, props
        FROM jsonb_to_recordset($1::jsonb) AS r(
          id text,
          screen_version_id text,
          section_type text,
          display_order integer,
          is_visible boolean,
          props jsonb
        )
        ON CONFLICT (screen_version_id, section_type) DO UPDATE SET
          display_order = EXCLUDED.display_order,
          is_visible = EXCLUDED.is_visible,
          props = EXCLUDED.props
      `, JSON.stringify(secRows));

      const contentRows = sections
        .filter((s) => s.title !== undefined || s.titleEn !== undefined)
        .map((s) => ({
          id: `sec_cnt_sec_${s.id}`,
          section_id: `sec_${s.id}`,
          title_ar: trimText(s.title, 150, ''),
          title_en: trimText(s.titleEn, 150, '') || null,
          display_order: s.order,
        }));

      if (contentRows.length > 0) {
        await tx.$executeRawUnsafe(`
          INSERT INTO app_section_contents (id, section_id, title_ar, title_en, display_order)
          SELECT id, section_id, title_ar, title_en, display_order
          FROM jsonb_to_recordset($1::jsonb) AS r(
            id text,
            section_id text,
            title_ar text,
            title_en text,
            display_order integer
          )
          ON CONFLICT (id) DO UPDATE SET
            title_ar = EXCLUDED.title_ar,
            title_en = EXCLUDED.title_en,
            display_order = EXCLUDED.display_order
        `, JSON.stringify(contentRows));
      }
    });
    return true;
  } catch (_) {
    return false;
  }
}

export async function updatePlatformSettings(key, value) {
  await prisma.$executeRawUnsafe(`
    INSERT INTO platform_settings (key, value, updated_at)
    VALUES ($1, $2::jsonb, NOW())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
  `, key, JSON.stringify(value));
  await invalidateStudioCache();
  return { success: true, key, value };
}

async function filterValidPinnedIds(kind, ids = []) {
  if (!Array.isArray(ids) || !ids.length) return [];
  try {
    if (kind === 'offers') {
      const rows = await prisma.$queryRawUnsafe(`
        SELECT o.id
        FROM cafe_offers o
        JOIN cafes c ON c.id = o."cafeId"
        WHERE o.id = ANY($1::text[])
          AND o."isActive" = TRUE
          AND COALESCE(o.status, 'active') = 'active'
          AND COALESCE(o."targetAudience", 'allCustomers') IN ('all', 'allCustomers', 'all_customers', 'unspecified', '')
          AND COALESCE(c.is_listed, TRUE) = TRUE
          AND COALESCE(c.is_test, FALSE) = FALSE
          AND NOT EXISTS (
            SELECT 1 FROM cafe_suspensions cs
            WHERE cs.cafe_id = c.id AND cs.lifted_at IS NULL
          )
      `, ids);
      const valid = new Set(rows.map((r) => r.id));
      return ids.filter((id) => valid.has(id));
    }
    const rows = await prisma.$queryRawUnsafe(`
      SELECT c.id
      FROM cafes c
      WHERE c.id = ANY($1::text[])
        AND COALESCE(c.is_listed, TRUE) = TRUE
        AND COALESCE(c.is_test, FALSE) = FALSE
        AND NOT EXISTS (
          SELECT 1 FROM cafe_suspensions cs
          WHERE cs.cafe_id = c.id AND cs.lifted_at IS NULL
        )
    `, ids);
    const valid = new Set(rows.map((r) => r.id));
    return ids.filter((id) => valid.has(id));
  } catch (_) {
    // Graceful fallback if table/connection isn't reachable during offline tests
    return ids;
  }
}

function scheduleStudioConfigWarm(section) {
  void enqueueStudioCacheWarmJob(
    { section },
    { fallbackRunner: () => getActiveAppConfig({ includeAllThemes: false }) },
  );
}

export async function updateAppCMS(section, data) {
  if (section === 'bannerConfig') {
    const normalized = normalizeBannerConfig(data);
    await updatePlatformSettings('app_banner_config', normalized);
    if (normalized.fixedBannerId) {
      const existingList = await readNormalizedBanners();
      const match = existingList.find((b) => b.id === normalized.fixedBannerId);
      if (match) {
        const synced = existingList.map((b) => ({ ...b, isActive: b.id === match.id }));
        const saved = await saveNormalizedBanners(synced);
        if (!saved) {
          await updatePlatformSettings('app_banners', synced);
        }
        await invalidateStudioCache();
      }
    }
    return { success: true, key: 'app_banner_config', data: normalized };
  }

  if (section === 'banners' || (section === 'hero' && (Array.isArray(data) || Array.isArray(data?.banners)))) {
    const previousBanners = await readNormalizedBanners().catch(() => []);
    const rawList = Array.isArray(data) ? data : (data.banners || []);
    let list = rawList.slice(0, 30).map((b, idx) => normalizeBanner(b, `banner_${idx + 1}`));
    if (list.length === 0) {
      list = [{ ...DEFAULT_HERO_BANNER }];
    }
    let activeIdx = list.findIndex((b) => b.isActive);
    if (activeIdx < 0) {
      activeIdx = 0;
      list[0].isActive = true;
    }
    const activeBanner = list[activeIdx];

    const saved = await saveNormalizedBanners(list);
    if (!saved) {
      await updatePlatformSettings('app_banners', list);
    } else {
      await invalidateStudioCache();
    }
    scheduleMarketingMediaCleanup(previousBanners, list);
    return { success: true, key: 'app_banners', data: list, heroBanner: activeBanner };
  }

  if (section === 'hero') {
    const previousBanners = await readNormalizedBanners().catch(() => []);
    const single = normalizeBanner(data, 'banner_default');
    single.isActive = true;

    const bannersList = [...previousBanners];
    const existingIdx = bannersList.findIndex((b) => b.id === single.id);
    if (existingIdx >= 0) {
      bannersList.forEach((b, i) => { bannersList[i] = { ...b, isActive: b.id === single.id }; });
      bannersList[existingIdx] = single;
    } else {
      bannersList.forEach((b, i) => { bannersList[i] = { ...b, isActive: false }; });
      bannersList.unshift(single);
    }

    const saved = await saveNormalizedBanners(bannersList);
    if (!saved) {
      await updatePlatformSettings('app_banners', bannersList);
    } else {
      await invalidateStudioCache();
    }
    scheduleMarketingMediaCleanup(previousBanners, bannersList);
    return { success: true, key: 'platform_banners', data: single, banners: bannersList };
  }

  if (section === 'sections') {
    const payload = normalizeHomeSections(data);
    const saved = await saveNormalizedHomeSections(payload);
    if (!saved) {
      await updatePlatformSettings('app_home_sections', payload);
    } else {
      await invalidateStudioCache();
    }
    return { success: true, key: 'app_home_sections', data: payload };
  }

  if (section === 'categories') {
    const payload = normalizeCategoryItems(data, DEFAULT_HOME_CATEGORIES);
    const saved = await saveNormalizedCategories('home', payload);
    if (!saved) {
      await updatePlatformSettings('app_categories', payload);
    } else {
      await invalidateStudioCache();
    }
    return { success: true, key: 'app_categories', data: payload };
  }

  if (section === 'directoryFilters') {
    const payload = normalizeCategoryItems(data, DEFAULT_DIRECTORY_FILTERS);
    const saved = await saveNormalizedCategories('directory', payload);
    if (!saved) {
      await updatePlatformSettings('app_directory_filters', payload);
    } else {
      await invalidateStudioCache();
    }
    return { success: true, key: 'app_directory_filters', data: payload };
  }

  if (section === 'search') {
    const payload = normalizeSearchConfig(data);
    await updatePlatformSettings('app_search_config', payload);
    return { success: true, key: 'app_search_config', data: payload };
  }

  if (section === 'copy') {
    const payload = normalizeAppCopyConfig(data);
    await updatePlatformSettings('app_copy_config', payload);
    return { success: true, key: 'app_copy_config', data: payload };
  }

  if (section === 'offersScreen') {
    const payload = normalizeOffersScreenConfig(data);
    payload.pinnedOfferIds = await filterValidPinnedIds('offers', payload.pinnedOfferIds);
    await updatePlatformSettings('app_offers_screen_config', payload);
    await invalidateCafeReportsCache('__public_offers_catalog__').catch(() => {});
    scheduleStudioConfigWarm('offersScreen');
    return { success: true, key: 'app_offers_screen_config', data: payload };
  }

  if (section === 'rewardsScreen') {
    const payload = normalizeRewardsScreenConfig(data);
    payload.pinnedCafeIds = await filterValidPinnedIds('cafes', payload.pinnedCafeIds);
    await updatePlatformSettings('app_rewards_screen_config', payload);
    scheduleStudioConfigWarm('rewardsScreen');
    return { success: true, key: 'app_rewards_screen_config', data: payload };
  }

  if (section === 'cafesScreen') {
    const payload = normalizeCafesScreenConfig(data);
    payload.pinnedCafeIds = await filterValidPinnedIds('cafes', payload.pinnedCafeIds);
    await updatePlatformSettings('app_cafes_screen_config', payload);
    scheduleStudioConfigWarm('cafesScreen');
    return { success: true, key: 'app_cafes_screen_config', data: payload };
  }

  throw Object.assign(new Error('قسم غير مدعوم في إعدادات التطبيق.'), { statusCode: 400 });
}

export async function getActiveAppConfig({ includeAllThemes = false } = {}) {
  const cacheKey = includeAllThemes ? 'studio:active_config:v1' : 'studio:public_config:v1';
  return getCachedPlatformData(cacheKey, STUDIO_CACHE_TTL_SECONDS, async () => {
    const themes = await listThemes();
    const activeTheme = themes.find((t) => t.isDefault) || themes[0] || null;

    const settingsRows = await prisma.$queryRawUnsafe(`SELECT key, value FROM platform_settings`);
    const settingsMap = {};
    for (const row of settingsRows) {
      settingsMap[row.key] = row.value;
    }

    const allBanners = await readNormalizedBanners(settingsMap);
    const nowMs = Date.now();
    // Public mobile config omits expired banners and banners linked to suspended/deleted cafes
    const banners = includeAllThemes
      ? allBanners
      : allBanners.filter((b) => !b.targetCafeMissingOrSuspended && !isBannerExpired(b, nowMs));

    const bannerConfig = normalizeBannerConfig(settingsMap.app_banner_config);
    const scheduledActive = banners.filter((b) => isBannerScheduledActive(b, nowMs));
    const activeHero =
      (bannerConfig.fixedBannerId && scheduledActive.find((b) => b.id === bannerConfig.fixedBannerId))
      || scheduledActive.find((b) => b.isActive)
      || scheduledActive[0]
      || banners.find((b) => b.isVisible)
      || banners[0]
      || { ...DEFAULT_HERO_BANNER };

    const searchConfig = normalizeSearchConfig(settingsMap.app_search_config);
    const appCopy = normalizeAppCopyConfig(settingsMap.app_copy_config);
    const offersScreen = normalizeOffersScreenConfig(settingsMap.app_offers_screen_config);
    const rewardsScreen = normalizeRewardsScreenConfig(settingsMap.app_rewards_screen_config);
    const cafesScreen = normalizeCafesScreenConfig(settingsMap.app_cafes_screen_config);
    const categories = await readNormalizedCategories('home', settingsMap.app_categories, DEFAULT_HOME_CATEGORIES);
    const directoryFilters = await readNormalizedCategories('directory', settingsMap.app_directory_filters, DEFAULT_DIRECTORY_FILTERS);
    const sections = await readNormalizedHomeSections(settingsMap.app_home_sections);

    return {
      theme: activeTheme,
      heroBanner: activeHero,
      banners,
      bannerConfig,
      search: searchConfig,
      appCopy,
      offersScreen,
      rewardsScreen,
      cafesScreen,
      categories,
      directoryFilters,
      sections,
      ...(includeAllThemes ? { allThemes: themes } : {}),
    };
  });
}
