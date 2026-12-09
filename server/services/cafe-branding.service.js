import { invalidateCatalogCache, publishCommittedEvent } from '../storage/catalog-cache.js';
import { insertOutboxEvent } from './sse-outbox.service.js';

export const MAX_GALLERY_IMAGES = 4;

export const BRANDING_PROFILE_FIELDS = new Set([
  'name', 'nameEn', 'tagline', 'taglineEn', 'statusMode', 'workingHours',
  'coverImage', 'coverHeight', 'coverOverlayOpacity', 'coverOverlayStyle',
  'logoType', 'logoValue', 'logoBg', 'logoColor', 'logoShape', 'logoSize', 'logoBorder', 'logoImage',
  'announcement', 'badges', 'showBadges', 'story', 'storyEn', 'socials', 'gallery',
]);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const STATUS_MODES = new Set(['open', 'busy', 'closed']);
const COVER_HEIGHTS = new Set(['compact', 'standard', 'tall']);
const LOGO_TYPES = new Set(['letter', 'image']);
const LOGO_SHAPES = new Set(['squircle', 'circle', 'rounded']);
const LOGO_BORDERS = new Set(['none', 'subtle', 'accent']);
const SOCIAL_KEYS = ['instagram', 'facebook', 'whatsapp', 'tiktok', 'xTwitter', 'phone', 'website', 'mapsLocation', 'mapsLocationEn'];

const cleanText = (val, maxLen) => String(val ?? '').trim().slice(0, maxLen);

/**
 * Only allow https:// URLs or local /uploads/ paths (rejects data: base64, javascript:, file:, etc.).
 */
export function isValidMediaUrl(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (trimmed.startsWith('/uploads/')) return !trimmed.includes('..');
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') && parsed.pathname.startsWith('/uploads/')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Validate and sanitize a branding payload against strict field allowlists, lengths, and URL rules.
 */
export function sanitizeBrandingPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Branding payload must be an object.' };
  }

  // Normalize legacy ambienceGallery -> gallery if gallery is not explicitly provided
  const normalizedInput = { ...body };
  if (normalizedInput.gallery === undefined && Array.isArray(normalizedInput.ambienceGallery)) {
    normalizedInput.gallery = normalizedInput.ambienceGallery;
  }

  const rawAllowed = Object.fromEntries(
    Object.entries(normalizedInput).filter(([key]) => BRANDING_PROFILE_FIELDS.has(key)),
  );
  if (Object.keys(rawAllowed).length === 0) {
    return { error: 'No supported profile fields were provided.' };
  }

  const sanitized = {};

  if (rawAllowed.name !== undefined) {
    const name = cleanText(rawAllowed.name, 120);
    if (!name) return { error: 'اسم الكافيه بالعربية مطلوب.' };
    sanitized.name = name;
  }
  if (rawAllowed.nameEn !== undefined) {
    const nameEn = cleanText(rawAllowed.nameEn, 120);
    if (!nameEn) return { error: 'اسم الكافيه بالإنجليزية مطلوب.' };
    sanitized.nameEn = nameEn;
  }
  if (rawAllowed.tagline !== undefined) sanitized.tagline = cleanText(rawAllowed.tagline, 300);
  if (rawAllowed.taglineEn !== undefined) sanitized.taglineEn = cleanText(rawAllowed.taglineEn, 300);
  if (rawAllowed.story !== undefined) sanitized.story = cleanText(rawAllowed.story, 2500);
  if (rawAllowed.storyEn !== undefined) sanitized.storyEn = cleanText(rawAllowed.storyEn, 2500);

  if (rawAllowed.statusMode !== undefined) {
    if (!STATUS_MODES.has(rawAllowed.statusMode)) return { error: 'Invalid statusMode.' };
    sanitized.statusMode = rawAllowed.statusMode;
  }
  if (rawAllowed.coverHeight !== undefined) {
    if (!COVER_HEIGHTS.has(rawAllowed.coverHeight)) return { error: 'Invalid coverHeight.' };
    sanitized.coverHeight = rawAllowed.coverHeight;
  }
  if (rawAllowed.coverOverlayOpacity !== undefined) {
    const opacity = Number(rawAllowed.coverOverlayOpacity);
    if (!Number.isFinite(opacity)) return { error: 'Invalid coverOverlayOpacity.' };
    sanitized.coverOverlayOpacity = Math.min(0.85, Math.max(0.1, opacity));
  }
  if (rawAllowed.coverOverlayStyle !== undefined) {
    sanitized.coverOverlayStyle = cleanText(rawAllowed.coverOverlayStyle, 32) || 'gradient';
  }

  if (rawAllowed.coverImage !== undefined) {
    if (rawAllowed.coverImage !== '' && !isValidMediaUrl(rawAllowed.coverImage)) {
      return { error: 'رابط صورة الغلاف غير صالح. يُسمح فقط بالصور المرفوعة أو روابط HTTPS المعتمدة.' };
    }
    sanitized.coverImage = rawAllowed.coverImage.trim();
  }
  if (rawAllowed.logoImage !== undefined) {
    if (rawAllowed.logoImage !== '' && !isValidMediaUrl(rawAllowed.logoImage)) {
      return { error: 'رابط صورة الشعار غير صالح. يُسمح فقط بالصور المرفوعة أو روابط HTTPS المعتمدة.' };
    }
    sanitized.logoImage = rawAllowed.logoImage.trim();
  }

  if (rawAllowed.logoType !== undefined) {
    sanitized.logoType = LOGO_TYPES.has(rawAllowed.logoType) ? rawAllowed.logoType : 'letter';
  }
  if (rawAllowed.logoValue !== undefined) sanitized.logoValue = cleanText(rawAllowed.logoValue, 16);
  if (rawAllowed.logoBg !== undefined) {
    if (!HEX_COLOR_RE.test(String(rawAllowed.logoBg))) return { error: 'Invalid logoBg hex color.' };
    sanitized.logoBg = String(rawAllowed.logoBg);
  }
  if (rawAllowed.logoColor !== undefined) {
    if (!HEX_COLOR_RE.test(String(rawAllowed.logoColor))) return { error: 'Invalid logoColor hex color.' };
    sanitized.logoColor = String(rawAllowed.logoColor);
  }
  if (rawAllowed.logoShape !== undefined) {
    sanitized.logoShape = LOGO_SHAPES.has(rawAllowed.logoShape) ? rawAllowed.logoShape : 'squircle';
  }
  if (rawAllowed.logoSize !== undefined) sanitized.logoSize = cleanText(rawAllowed.logoSize, 24) || 'standard';
  if (rawAllowed.logoBorder !== undefined) {
    sanitized.logoBorder = LOGO_BORDERS.has(rawAllowed.logoBorder) ? rawAllowed.logoBorder : 'none';
  }

  if (rawAllowed.showBadges !== undefined) sanitized.showBadges = Boolean(rawAllowed.showBadges);

  if (rawAllowed.workingHours !== undefined) {
    if (!rawAllowed.workingHours || typeof rawAllowed.workingHours !== 'object' || Array.isArray(rawAllowed.workingHours)) {
      return { error: 'workingHours must be an object.' };
    }
    sanitized.workingHours = {
      ar: cleanText(rawAllowed.workingHours.ar, 120),
      en: cleanText(rawAllowed.workingHours.en, 120),
    };
  }

  if (rawAllowed.announcement !== undefined) {
    if (!rawAllowed.announcement || typeof rawAllowed.announcement !== 'object' || Array.isArray(rawAllowed.announcement)) {
      return { error: 'announcement must be an object.' };
    }
    const bg = String(rawAllowed.announcement.bg || '#2d1c12');
    const color = String(rawAllowed.announcement.color || '#ffffff');
    sanitized.announcement = {
      enabled: Boolean(rawAllowed.announcement.enabled),
      text: cleanText(rawAllowed.announcement.text, 200),
      textEn: cleanText(rawAllowed.announcement.textEn, 200),
      bg: HEX_COLOR_RE.test(bg) ? bg : '#2d1c12',
      color: HEX_COLOR_RE.test(color) ? color : '#ffffff',
    };
  }

  if (rawAllowed.badges !== undefined) {
    if (!Array.isArray(rawAllowed.badges) || rawAllowed.badges.length > 12) {
      return { error: 'Badges must be an array of at most 12 items.' };
    }
    sanitized.badges = rawAllowed.badges.map((badge, idx) => ({
      id: cleanText(badge?.id || `b_${idx}`, 64),
      text: cleanText(badge?.text, 80),
      textEn: cleanText(badge?.textEn || badge?.text, 80),
      icon: cleanText(badge?.icon || '✨', 16),
      enabled: badge?.enabled !== false,
    })).filter((badge) => badge.text.length > 0);
  }

  if (rawAllowed.socials !== undefined) {
    if (!rawAllowed.socials || typeof rawAllowed.socials !== 'object' || Array.isArray(rawAllowed.socials)) {
      return { error: 'socials must be an object.' };
    }
    const socials = {};
    for (const key of SOCIAL_KEYS) {
      if (rawAllowed.socials[key] !== undefined) {
        socials[key] = cleanText(rawAllowed.socials[key], 250);
      }
    }
    sanitized.socials = socials;
  }

  if (rawAllowed.gallery !== undefined) {
    if (!Array.isArray(rawAllowed.gallery) || rawAllowed.gallery.length > MAX_GALLERY_IMAGES || rawAllowed.gallery.some((url) => !isValidMediaUrl(url))) {
      return { error: `Gallery must contain at most ${MAX_GALLERY_IMAGES} valid uploaded or HTTPS image URLs.` };
    }
    sanitized.gallery = rawAllowed.gallery.map((url) => url.trim());
  }

  return { data: sanitized };
}

/**
 * Persist cafe branding directly to PostgreSQL (cafe_appearance, cafes, single runtime_records row)
 * without triggering a full-database flattenRuntimeState / saveDb().
 */
export async function persistCafeBrandingPostgres({ prisma, cafeId, cafe, runtimeSnapshot, apiInstanceId }) {
  const { menu = [], orders = [], offers = [], customers = [], ...cafeCore } = cafe;
  const cafeCorePayload = JSON.parse(JSON.stringify(cafeCore));
  const brandingJson = JSON.stringify(cafe.branding || {});

  const outboxSeq = await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      'INSERT INTO cafe_appearance (cafe_id, config, revision, updated_at) VALUES ($1,$2::jsonb,1,NOW()) ON CONFLICT (cafe_id) DO UPDATE SET config=EXCLUDED.config, revision=cafe_appearance.revision+1, updated_at=NOW()',
      cafeId,
      brandingJson,
    );
    await tx.$executeRawUnsafe(
      'UPDATE cafes SET name=$2, "nameEn"=$3, "updatedAt"=NOW() WHERE id=$1',
      cafeId,
      cleanText(cafe.name || cafeId, 150),
      cleanText(cafe.nameEn || cafe.name || cafeId, 150),
    );
    await tx.runtimeRecord.upsert({
      where: { collection_recordId: { collection: 'cafes', recordId: cafeId } },
      create: { collection: 'cafes', recordId: cafeId, payload: cafeCorePayload, updatedAt: new Date() },
      update: { payload: cafeCorePayload, updatedAt: new Date() },
    });
    return insertOutboxEvent(tx, {
      eventType: 'catalog.changed',
      aggregateId: cafeId,
      priority: 10,
      payload: { cafeId, action: 'catalog_refresh', origin: apiInstanceId },
    });
  });

  if (runtimeSnapshot && typeof runtimeSnapshot.set === 'function') {
    runtimeSnapshot.set(`cafes\u0000${cafeId}`, cafeCorePayload);
  }
  await invalidateCatalogCache([cafeId]);
  await publishCommittedEvent({ ...(outboxSeq ? { sseId: outboxSeq } : {}), eventType: 'catalog.changed', cafeId, action: 'branding_updated', origin: apiInstanceId });
  return { outboxSeq };
}
