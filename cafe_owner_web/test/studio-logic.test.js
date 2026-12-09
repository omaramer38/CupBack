import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getLocalizedBannerText,
  isBannerScheduledActive,
  resolveBannerDisplayPlan,
} from '../src/components/studio/bannerDisplayPlan.js';

const b1 = { id: 'b1', isVisible: true, isActive: true, title: 'عنوان 1', titleEn: 'Title 1' };
const b2 = { id: 'b2', isVisible: true, isActive: false, title: 'عنوان 2', titleEn: 'Title 2' };
const b3 = { id: 'b3', isVisible: false, isActive: false, title: 'مخفي', titleEn: 'Hidden' };

test('resolveBannerDisplayPlan fixes carousel mode to show all active slides instead of dropping fixedBannerId', () => {
  const plan = resolveBannerDisplayPlan({
    banners: [b1, b2, b3],
    bannerConfig: { mode: 'carousel', fixedBannerId: 'b1' },
  });
  assert.equal(plan.mode, 'carousel');
  assert.equal(plan.fixedBanner, null);
  assert.deepEqual(
    plan.carouselBanners.map((b) => b.id),
    ['b1', 'b2'],
  );
});

test('resolveBannerDisplayPlan separates fixed and carousel banners cleanly in combined modes and falls back for 1 banner', () => {
  const fixedPlus = resolveBannerDisplayPlan({
    banners: [b1, b2],
    bannerConfig: { mode: 'fixed_plus_carousel', fixedBannerId: 'b2' },
  });
  assert.equal(fixedPlus.fixedBanner.id, 'b2');
  assert.deepEqual(fixedPlus.carouselBanners.map((b) => b.id), ['b1']);

  const singleOnly = resolveBannerDisplayPlan({
    banners: [b1, b2],
    bannerConfig: { mode: 'single', fixedBannerId: 'b2' },
  });
  assert.equal(singleOnly.fixedBanner.id, 'b2');
  assert.equal(singleOnly.carouselBanners.length, 0);

  const oneSlideCombined = resolveBannerDisplayPlan({
    banners: [b1],
    bannerConfig: { mode: 'carousel_plus_fixed', fixedBannerId: 'b1' },
  });
  assert.equal(oneSlideCombined.fixedBanner.id, 'b1');
  assert.equal(oneSlideCombined.carouselBanners.length, 0);
});

test('isBannerScheduledActive filters expired, future-scheduled, and suspended-cafe banners', () => {
  const now = Date.parse('2026-12-04T18:00:00Z');
  assert.equal(
    isBannerScheduledActive({ isVisible: true, startsAt: '2026-12-04T19:00:00Z' }, now),
    false,
  );
  assert.equal(
    isBannerScheduledActive({ isVisible: true, endsAt: '2026-12-04T17:00:00Z' }, now),
    false,
  );
  assert.equal(
    isBannerScheduledActive({ isVisible: true, targetCafeMissingOrSuspended: true }, now),
    false,
  );
  assert.equal(
    isBannerScheduledActive(
      { isVisible: true, startsAt: '2026-12-04T17:00:00Z', endsAt: '2026-12-04T19:00:00Z' },
      now,
    ),
    true,
  );
});

test('getLocalizedBannerText picks customer selected language with clean fallback', () => {
  assert.equal(getLocalizedBannerText(b1, 'title', 'ar'), 'عنوان 1');
  assert.equal(getLocalizedBannerText(b1, 'title', 'en'), 'Title 1');
  assert.equal(getLocalizedBannerText({ title: 'عربي فقط', titleEn: '' }, 'title', 'en'), 'عربي فقط');
});
