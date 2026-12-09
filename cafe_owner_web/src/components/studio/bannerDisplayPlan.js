export function isBannerScheduledActive(banner, nowMs = Date.now()) {
  if (!banner || banner.isVisible === false) return false;
  if (banner.targetCafeMissingOrSuspended) return false;
  if (banner.startsAt) {
    const startMs = new Date(banner.startsAt).getTime();
    if (Number.isFinite(startMs) && startMs > nowMs) return false;
  }
  if (banner.endsAt) {
    const endMs = new Date(banner.endsAt).getTime();
    if (Number.isFinite(endMs) && endMs <= nowMs) return false;
  }
  return true;
}

export function getLocalizedBannerText(banner, field, lang = 'ar') {
  if (!banner || typeof banner !== 'object') return '';
  const arVal = String(banner[field] || '').trim();
  const enVal = String(banner[`${field}En`] || '').trim();
  if (lang === 'en') return enVal || arVal;
  return arVal || enVal;
}

/**
 * Computes which banners appear in Fixed slot vs Carousel slot for all 4 display modes.
 * Note: 'carousel' mode includes ALL active scheduled visible banners (never drops fixedBannerId).
 */
export function resolveBannerDisplayPlan({
  banners = [],
  bannerConfig = {},
  nowMs = Date.now(),
  includeAllVisibleInPreview = false,
} = {}) {
  const mode = ['single', 'carousel', 'fixed_plus_carousel', 'carousel_plus_fixed'].includes(bannerConfig?.mode)
    ? bannerConfig.mode
    : 'single';

  const eligible = (Array.isArray(banners) ? banners : []).filter((b) =>
    includeAllVisibleInPreview ? b?.isVisible !== false : isBannerScheduledActive(b, nowMs),
  );

  if (eligible.length === 0) {
    return { mode, fixedBanner: null, carouselBanners: [] };
  }

  const fixedId = bannerConfig?.fixedBannerId;
  const resolvedFixed =
    (fixedId && eligible.find((b) => b.id === fixedId))
    || eligible.find((b) => b.isActive)
    || eligible[0];

  if (mode === 'single') {
    return { mode, fixedBanner: resolvedFixed, carouselBanners: [] };
  }

  if (mode === 'carousel') {
    return { mode, fixedBanner: null, carouselBanners: eligible };
  }

  if (eligible.length === 1) {
    return { mode, fixedBanner: eligible[0], carouselBanners: [] };
  }

  const carouselBanners = eligible.filter((b) => b.id !== resolvedFixed.id);
  return { mode, fixedBanner: resolvedFixed, carouselBanners };
}
