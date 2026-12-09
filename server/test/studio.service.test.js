import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_APP_COPY,
  DEFAULT_HOME_CATEGORIES,
  DEFAULT_HOME_SECTIONS,
  DEFAULT_OFFERS_SCREEN_CONFIG,
  DEFAULT_REWARDS_SCREEN_CONFIG,
  DEFAULT_CAFES_SCREEN_CONFIG,
  DEFAULT_SEARCH_CONFIG,
  isBannerExpired,
  isBannerScheduledActive,
  normalizeAppCopyConfig,
  normalizeBanner,
  normalizeCafesScreenConfig,
  normalizeCategoryItems,
  normalizeHomeSections,
  normalizeOffersScreenConfig,
  normalizePinnedEntityIds,
  normalizeRewardsScreenConfig,
  normalizeSearchConfig,
  sanitizeHexColor,
  sanitizeStudioImageUrl,
} from '../modules/platform/studio.service.js';
import {
  enqueueLoyaltyNotificationJob,
  enqueueMediaCleanupJob,
  enqueueNearbyExposureJob,
  enqueueStudioCacheWarmJob,
} from '../jobs/queue.js';
import { deleteUnusedMarketingMedia } from '../services/image-upload.service.js';
import { getPublicLegalPage } from '../services/public-legal-pages.service.js';
import { listCustomerLoyaltyCards } from '../services/cafe-loyalty.service.js';

test('studio security helpers reject unsafe image URLs and malformed colors', () => {
  assert.equal(sanitizeStudioImageUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeStudioImageUrl('data:text/html,<script>'), '');
  assert.equal(sanitizeStudioImageUrl('/uploads/../secret.txt'), '');
  assert.equal(sanitizeStudioImageUrl('https://cdn.example.com/banner.webp'), 'https://cdn.example.com/banner.webp');
  assert.equal(sanitizeStudioImageUrl('/uploads/mkt_123.webp'), '/uploads/mkt_123.webp');

  assert.equal(sanitizeHexColor('#FF5500', '#000000'), '#FF5500');
  assert.equal(sanitizeHexColor('red; background:url(x)', '#000000'), '#000000');

  const normalized = normalizeBanner({
    id: 'b1',
    backgroundImageUrl: 'javascript:alert(1)',
    sideImageUrl: 'https://cdn.example.com/side.webp',
    textColor: 'expression(alert(1))',
    height: 9999,
    bgOverlayOpacity: -5,
  });
  assert.equal(normalized.backgroundImageUrl, '');
  assert.equal(normalized.sideImageUrl, 'https://cdn.example.com/side.webp');
  assert.equal(normalized.textColor, '#FFFFFF');
  assert.equal(normalized.height, 400);
  assert.equal(normalized.bgOverlayOpacity, 0);
});

test('deleteUnusedMarketingMedia removes orphaned mkt_ files without touching kept or brand files', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cupback-mkt-cleanup-'));
  try {
    const oldFile = 'mkt_111_old.webp';
    const keptFile = 'mkt_222_kept.webp';
    const brandFile = 'brand_cafe1_logo.webp';
    await Promise.all([
      fs.promises.writeFile(path.join(tmpDir, oldFile), 'old'),
      fs.promises.writeFile(path.join(tmpDir, keptFile), 'kept'),
      fs.promises.writeFile(path.join(tmpDir, brandFile), 'brand'),
    ]);

    const res = await deleteUnusedMarketingMedia({
      previousUrls: [`https://cdn.example.com/marketing/${oldFile}`, `https://cdn.example.com/marketing/${keptFile}`, `https://cdn.example.com/uploads/${brandFile}`],
      nextUrls: [`https://cdn.example.com/marketing/${keptFile}`],
      uploadDir: tmpDir,
    });

    assert.deepEqual(res.deleted, [oldFile]);
    assert.equal(fs.existsSync(path.join(tmpDir, oldFile)), false);
    assert.equal(fs.existsSync(path.join(tmpDir, keptFile)), true);
    assert.equal(fs.existsSync(path.join(tmpDir, brandFile)), true);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});

test('studio service uses 24h Redis TTL, omits allThemes from public config, and router logs studio audits', async () => {
  const studioSrc = await fs.promises.readFile(new URL('../modules/platform/studio.service.js', import.meta.url), 'utf8');
  const routerSrc = await fs.promises.readFile(new URL('../modules/platform/platform.router.js', import.meta.url), 'utf8');
  const indexSrc = await fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8');

  assert.match(studioSrc, /STUDIO_CACHE_TTL_SECONDS\s*=\s*86_400/);
  assert.match(studioSrc, /studio:public_config:v1/);
  assert.match(studioSrc, /\.\.\.\(includeAllThemes \? \{ allThemes: themes \} : \{\}\)/);
  assert.match(routerSrc, /action:\s*'studio_theme_saved'/);
  assert.match(routerSrc, /action:\s*'studio_cms_updated'/);
  assert.match(indexSrc, /allowRate\(req,\s*`app-config:/);
  assert.match(indexSrc, /res\.setHeader\('ETag',\s*etag\)/);
});

test('normalizeHomeSections preserves custom order/visibility and merges missing quick_reorder section', () => {
  const legacySaved = [
    { id: 'cafes_list', name: 'الكافيهات', title: 'مقاهينا المختارة', isVisible: true, order: 1, itemCount: 12 },
    { id: 'hero_banner', name: 'البنر', isVisible: false, order: 2 },
  ];
  const normalized = normalizeHomeSections(legacySaved);

  assert.equal(normalized[0].id, 'cafes_list');
  assert.equal(normalized[0].title, 'مقاهينا المختارة');
  assert.equal(normalized[0].itemCount, 12);
  assert.equal(normalized[1].id, 'hero_banner');
  assert.equal(normalized[1].isVisible, false);

  const quickReorder = normalized.find((s) => s.id === 'quick_reorder');
  assert.ok(quickReorder);
  assert.equal(quickReorder.isVisible, true);
  assert.equal(normalized.length, DEFAULT_HOME_SECTIONS.length);
  assert.deepEqual(normalized.map((s) => s.order), DEFAULT_HOME_SECTIONS.map((_, i) => i + 1));
});

test('PlatformAdminDashboard unwraps res.data.data when saving Studio home sections', async () => {
  const dashboardSrc = await fs.promises.readFile(
    new URL('../../cafe_owner_web/src/components/PlatformAdminDashboard.jsx', import.meta.url),
    'utf8',
  );
  assert.match(dashboardSrc, /updatePlatformCMSSection\('sections',\s*ordered\)/);
  assert.match(dashboardSrc, /res\?\.data\?\.data/);
});

test('studio normalizers validate bilingual banners, schedules, search, categories, and app copy safely', () => {
  const futureStart = new Date(Date.now() + 60_000).toISOString();
  const pastEnd = new Date(Date.now() - 60_000).toISOString();

  const b1 = normalizeBanner({
    id: 'b_bi',
    tag: 'عرض',
    tagEn: 'Deal',
    title: 'خصم 30%',
    titleEn: '30% Off',
    subtitle: 'لفترة محدودة',
    subtitleEn: 'Limited time',
    promoTextColor: '#12AB34',
    startsAt: '2026-01-01T10:00:00Z',
    endsAt: '2025-12-01T10:00:00Z', // earlier than startsAt -> cleared
  });
  assert.equal(b1.tagEn, 'Deal');
  assert.equal(b1.titleEn, '30% Off');
  assert.equal(b1.subtitleEn, 'Limited time');
  assert.equal(b1.promoTextColor, '#12AB34');
  assert.equal(b1.startsAt, '2026-01-01T10:00:00.000Z');
  assert.equal(b1.endsAt, null);

  assert.equal(isBannerScheduledActive({ isVisible: true, startsAt: futureStart, endsAt: null }), false);
  assert.equal(isBannerExpired({ isVisible: true, endsAt: pastEnd }), true);
  assert.equal(isBannerScheduledActive({ isVisible: true, startsAt: pastEnd, endsAt: futureStart }), true);

  const search = normalizeSearchConfig({
    placeholderAr: '  بحث سريع  ',
    placeholderEn: 'x'.repeat(250),
    showFilterButton: false,
  });
  assert.equal(search.placeholderAr, 'بحث سريع');
  assert.equal(search.placeholderEn.length, 120);
  assert.equal(search.showFilterButton, false);
  assert.deepEqual(normalizeSearchConfig('bad'), DEFAULT_SEARCH_CONFIG);

  const cats = normalizeCategoryItems([
    { id: 'bad id!', nameAr: 'اسبريسو', nameEn: 'Espresso' },
    { id: 'iced', nameAr: 'بارد', nameEn: 'Iced' },
    { id: 'iced', nameAr: 'مكرر', nameEn: 'Dup' },
  ]);
  assert.equal(cats.length, 2);
  assert.equal(cats[0].id, 'cat_1');
  assert.equal(cats[1].id, 'iced');
  assert.equal(normalizeCategoryItems(null, DEFAULT_HOME_CATEGORIES).length, DEFAULT_HOME_CATEGORIES.length);

  const copy = normalizeAppCopyConfig({
    brandNameAr: '  كب باك  ',
    navLabels: { homeEn: 'Start', rewardsEn: '' },
  });
  assert.equal(copy.brandNameAr, 'كب باك');
  assert.equal(copy.navLabels.homeEn, 'Start');
  assert.equal(copy.navLabels.rewardsEn, DEFAULT_APP_COPY.navLabels.rewardsEn);

  const secs = normalizeHomeSections([
    { id: 'cafes_list', title: 'كافيهات', titleEn: 'Cafes', subtitleAr: 'معتمد', subtitleEn: 'Verified', order: 1 },
  ]);
  const cafesSec = secs.find((s) => s.id === 'cafes_list');
  assert.equal(cafesSec.titleEn, 'Cafes');
  assert.equal(cafesSec.subtitleEn, 'Verified');
});

test('enqueueMediaCleanupJob pushes media-cleanup job onto BullMQ queue and falls back gracefully', async () => {
  const added = [];
  const fakeQueue = {
    async add(name, data, opts) {
      added.push({ name, data, opts });
    },
  };
  const res = await enqueueMediaCleanupJob(
    {
      type: 'marketing',
      previousUrls: ['https://cdn.example.com/mkt_old.webp'],
      nextUrls: ['https://cdn.example.com/mkt_new.webp'],
    },
    { queue: fakeQueue },
  );
  assert.equal(res.queued, true);
  assert.equal(res.via, 'bullmq');
  assert.equal(added.length, 1);
  assert.equal(added[0].name, 'media-cleanup');
  assert.deepEqual(added[0].data.previousUrls, ['https://cdn.example.com/mkt_old.webp']);

  const skipped = await enqueueMediaCleanupJob({ previousUrls: [] }, { queue: fakeQueue });
  assert.equal(skipped.queued, false);
});

test('studio normalization migration, router security allowlist, offers Redis cache, and BullMQ worker handler exist', async () => {
  const dashboardSrc = await fs.promises.readFile(
    new URL('../../cafe_owner_web/src/components/PlatformAdminDashboard.jsx', import.meta.url),
    'utf8',
  );
  assert.match(dashboardSrc, /updatePlatformCMSSection\('sections',\s*ordered\)/);
  assert.match(dashboardSrc, /res\?\.data\?\.data/);
  const migrationSql = await fs.promises.readFile(
    new URL('../prisma/migrations/20261204190000_normalized_studio_banners_and_categories/migration.sql', import.meta.url),
    'utf8',
  );
  const studioSrc = await fs.promises.readFile(new URL('../modules/platform/studio.service.js', import.meta.url), 'utf8');
  const routerSrc = await fs.promises.readFile(new URL('../modules/platform/platform.router.js', import.meta.url), 'utf8');
  const indexSrc = await fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8');
  const workerSrc = await fs.promises.readFile(new URL('../jobs/worker.js', import.meta.url), 'utf8');

  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS platform_banners/);
  assert.match(migrationSql, /target_cafe_id TEXT NULL REFERENCES cafes\(id\) ON DELETE SET NULL/);
  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS platform_categories/);
  assert.match(studioSrc, /FROM jsonb_to_recordset\(\$1::jsonb\)/);
  assert.match(studioSrc, /isTargetCafeSuspended/);
  assert.match(routerSrc, /ALLOWED_SETTINGS_TO_CMS_SECTION/);
  assert.match(routerSrc, /invalidateStudioCache\(\)/);
  assert.match(indexSrc, /__public_offers_catalog__/);
  assert.match(indexSrc, /invalidatePublicOffersCache\(\)/);
  assert.match(workerSrc, /job\.name === 'media-cleanup'/);
});

test('mobile hardening: compact cafes directory, bounded disk image cache, secure order storage, and Play release signing guard', async () => {
  const indexSrc = await fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8');
  const backendDart = await fs.promises.readFile(new URL('../../cupback_mobile/lib/core/services/backend_service.dart', import.meta.url), 'utf8');
  const imgDart = await fs.promises.readFile(new URL('../../cupback_mobile/lib/core/widgets/cached_network_image_view.dart', import.meta.url), 'utf8');
  const stateDart = await fs.promises.readFile(new URL('../../cupback_mobile/lib/core/state/app_state.dart', import.meta.url), 'utf8');
  const gradleKts = await fs.promises.readFile(new URL('../../cupback_mobile/android/app/build.gradle.kts', import.meta.url), 'utf8');

  assert.match(indexSrc, /compactMenu/);
  assert.match(backendDart, /\/cafes\?compact=true&limit=\$_compactPageSize&offset=\$offset/);
  assert.match(backendDart, /_maxDirectoryPages/);
  assert.match(backendDart, /readSecureCustomerOrdersJson/);
  assert.match(backendDart, /path\.split\('\?'\)\.first/);

  assert.match(imgDart, /_pruneCacheIfNeeded/);
  assert.match(imgDart, /cacheWidth:/);
  assert.doesNotMatch(imgDart, /Image\.network/);

  assert.doesNotMatch(stateDart, /prefs\.setString\(_orderCacheKey/);
  assert.match(stateDart, /writeSecureCustomerOrdersJson/);

  assert.match(gradleKts, /maxOf\(flutter\.targetSdkVersion,\s*36\)/);
  assert.match(gradleKts, /Release signing requires android\/key\.properties/);
});

test('normalizeOffersScreenConfig validates Admin layout controls, clamping, and bilingual defaults', () => {
  const def = normalizeOffersScreenConfig(null);
  assert.deepEqual(def, DEFAULT_OFFERS_SCREEN_CONFIG);

  const custom = normalizeOffersScreenConfig({
    layoutMode: 'list_only',
    featuredOfferId: '  offer_pinned_99  ',
    autoSelectMode: 'highest_discount',
    showNearbyCard: false,
    showPreferredAreasCard: false,
    showPromoCode: false,
    maxOffers: 999,
    pageTitleAr: 'عروض خاصة',
    pageTitleEn: 'Exclusive Deals',
  });
  assert.equal(custom.layoutMode, 'list_only');
  assert.equal(custom.featuredOfferId, 'offer_pinned_99');
  assert.equal(custom.autoSelectMode, 'highest_discount');
  assert.equal(custom.showNearbyCard, false);
  assert.equal(custom.showPreferredAreasCard, false);
  assert.equal(custom.showPromoCode, false);
  assert.equal(custom.maxOffers, 100);
  assert.equal(custom.pageTitleAr, 'عروض خاصة');
  assert.equal(custom.pageTitleEn, 'Exclusive Deals');

  const fallback = normalizeOffersScreenConfig({
    layoutMode: 'invalid_mode',
    autoSelectMode: 'bad_sort',
    maxOffers: 0,
  });
  assert.equal(fallback.layoutMode, 'featured_plus_list');
  assert.equal(fallback.autoSelectMode, 'random');
  assert.equal(fallback.maxOffers, 1);
});

test('offers hardening: targetAudience filtering, public nearby coordinates, Redis/BullMQ integration, and Flutter compliance', async () => {
  const indexSrc = await fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8');
  const offersScreenDart = await fs.promises.readFile(new URL('../../cupback_mobile/lib/screens/offers_screen.dart', import.meta.url), 'utf8');
  const nearbyCardDart = await fs.promises.readFile(new URL('../../cupback_mobile/lib/screens/nearby_offer_card.dart', import.meta.url), 'utf8');
  const workerSrc = await fs.promises.readFile(new URL('../jobs/worker.js', import.meta.url), 'utf8');
  const custRouterSrc = await fs.promises.readFile(new URL('../modules/marketing/customer-marketing.router.js', import.meta.url), 'utf8');

  assert.match(indexSrc, /\/api\/public\/nearby-cafes/);
  assert.match(indexSrc, /targetAudience/);
  assert.match(indexSrc, /pagination:\s*\{\s*limit,\s*offset,\s*hasMore\s*\}/);
  assert.match(indexSrc, /pinnedFeaturedId/);
  assert.match(custRouterSrc, /getCachedPlatformData\('marketing:cafe_coords:v1'/);
  assert.match(custRouterSrc, /__preferred_area_offers__/);
  assert.doesNotMatch(custRouterSrc, /let coordsCache/);
  assert.match(workerSrc, /job\.name === 'record-nearby-exposure'/);

  const studioSrc = await fs.promises.readFile(new URL('../modules/platform/studio.service.js', import.meta.url), 'utf8');
  assert.match(studioSrc, /listActiveOffersForStudio[\s\S]*targetAudience[\s\S]*validFrom[\s\S]*validUntil/);
  assert.match(indexSrc, /FROM cafes c[\s\S]*cafe_suspensions/);
  assert.match(indexSrc, /await (?:resolveCafeForRequest|loadCafeDirectFromPostgres)\(targetCafeId/);
  const prefScreenDart = await fs.promises.readFile(new URL('../../cupback_mobile/lib/screens/preferred_area_offers_screen.dart', import.meta.url), 'utf8');
  assert.match(prefScreenDart, /_backend\.fetchCafe\(cafeId\)/);

  const responsiveLayoutDart = await fs.promises.readFile(new URL('../../cupback_mobile/lib/core/widgets/responsive_layout.dart', import.meta.url), 'utf8');
  assert.match(offersScreenDart, /adaptiveSliverList/);
  assert.match(responsiveLayoutDart, /SliverList\.builder/);
  assert.match(offersScreenDart, /CachedAppImage/);
  assert.doesNotMatch(offersScreenDart, /Image\.network/);
  assert.doesNotMatch(nearbyCardDart, /marketingConsent/);

  const added = [];
  const res = await enqueueNearbyExposureJob(
    { id: 'exp-1', customerId: 'cust-1', cafeId: 'cafe-1', outcome: 'served' },
    { queue: { async add(name, data) { added.push({ name, data }); } } },
  );
  assert.equal(res.queued, true);
  assert.equal(res.via, 'bullmq');
  assert.equal(added[0].name, 'record-nearby-exposure');
  assert.equal(added[0].data.cafeId, 'cafe-1');
});

test('normalizeRewardsScreenConfig validates Admin loyalty CMS controls and bilingual defaults', () => {
  const def = normalizeRewardsScreenConfig(null);
  assert.deepEqual(def, DEFAULT_REWARDS_SCREEN_CONFIG);

  const custom = normalizeRewardsScreenConfig({
    showAllPartnerCafes: false,
    showSummaryCard: false,
    showFilterBar: false,
    showHowItWorks: false,
    enableQuickRedeem: false,
    pageTitleAr: '  بطاقاتي  ',
    pageTitleEn: '  My Cards  ',
  });
  assert.equal(custom.showAllPartnerCafes, false);
  assert.equal(custom.showSummaryCard, false);
  assert.equal(custom.showFilterBar, false);
  assert.equal(custom.showHowItWorks, false);
  assert.equal(custom.enableQuickRedeem, false);
  assert.equal(custom.pageTitleAr, 'بطاقاتي');
  assert.equal(custom.pageTitleEn, 'My Cards');
  assert.equal(custom.rule1Ar, DEFAULT_REWARDS_SCREEN_CONFIG.rule1Ar);
});

test('loyalty hardening: normalized ledger migration, Redis customer cache, BullMQ loyalty-milestone, and atomic reset', async () => {
  const migrationSql = await fs.promises.readFile(
    new URL('../prisma/migrations/20261206140000_normalized_loyalty_ledger_and_cycles/migration.sql', import.meta.url),
    'utf8',
  );
  const indexSrc = await fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8');
  const workerSrc = await fs.promises.readFile(new URL('../jobs/worker.js', import.meta.url), 'utf8');
  const routerSrc = await fs.promises.readFile(new URL('../modules/platform/platform.router.js', import.meta.url), 'utf8');
  const orderReadSrc = await fs.promises.readFile(new URL('../services/customer-order-read.service.js', import.meta.url), 'utf8');

  assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS loyalty_stamp_ledger/);
  assert.match(migrationSql, /uq_loyalty_ledger_order_event/);
  assert.match(migrationSql, /loyalty_program_id TEXT NULL/);
  assert.match(migrationSql, /loyalty_stamps_redeemed INT NOT NULL DEFAULT 0/);

  assert.match(indexSrc, /pathname === '\/api\/customer\/loyalty' && method === 'GET'/);
  assert.match(indexSrc, /__cust_loyalty__/);
  assert.match(indexSrc, /redeemLoyaltyRewardAtomically/);
  assert.match(indexSrc, /revertLoyaltyOrderEffects/);
  assert.match(indexSrc, /earnStamps:\s*earnStampsForThisOrder/);

  assert.match(orderReadSrc, /FROM customers cu/);
  assert.match(routerSrc, /app_rewards_screen_config:\s*'rewardsScreen'/);
  assert.match(workerSrc, /job\.name === 'loyalty-milestone'/);

  const added = [];
  const res = await enqueueLoyaltyNotificationJob(
    {
      customerId: 'cust_1',
      cafeId: 'cafe_1',
      cafeName: 'مقهى الزيتون',
      rewardTitle: 'خصم 40%',
      stampsCount: 5,
      requiredOrders: 5,
      eventType: 'unlocked',
    },
    { queue: { async add(name, data) { added.push({ name, data }); } } },
  );
  assert.equal(res.queued, true);
  assert.equal(res.via, 'bullmq');
  assert.equal(added[0].name, 'loyalty-milestone');
  assert.equal(added[0].data.eventType, 'unlocked');
});

test('public store legal pages (privacy, terms, account deletion) & iOS remote-notification mode are configured', async () => {
  const privacy = getPublicLegalPage('/privacy-policy');
  const apiPrivacy = getPublicLegalPage('/api/public/privacy-policy');
  const terms = getPublicLegalPage('/terms');
  const deletion = getPublicLegalPage('/account-deletion');
  const apiDeletion = getPublicLegalPage('/api/public/account-deletion');

  assert.ok(privacy && privacy === apiPrivacy);
  assert.match(privacy, /سياسة الخصوصية/);
  assert.match(privacy, /Privacy Policy/);
  assert.ok(terms);
  assert.match(terms, /شروط الاستخدام/);
  assert.ok(deletion && deletion === apiDeletion);
  assert.match(deletion, /حذف الحساب والبيانات/);
  assert.match(deletion, /Account &amp; Data Deletion/);
  assert.equal(getPublicLegalPage('/unknown-page'), null);

  const infoPlist = await fs.promises.readFile(new URL('../../cupback_mobile/ios/Runner/Info.plist', import.meta.url), 'utf8');
  assert.match(infoPlist, /<key>UIBackgroundModes<\/key>[\s\S]*<string>remote-notification<\/string>/);
  assert.match(infoPlist, /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
});

test('normalizeCafesScreenConfig & directory hardening exclude test cafes, optimize compact catalog, and expose Admin visibility', async () => {
  const def = normalizeCafesScreenConfig(null);
  assert.deepEqual(def, DEFAULT_CAFES_SCREEN_CONFIG);

  const custom = normalizeCafesScreenConfig({
    showSearchBar: false,
    hideClosedCafesByDefault: true,
    pageTitleAr: '  دليل الكافيهات  ',
    pageTitleEn: '  Coffee Directory  ',
  });
  assert.equal(custom.showSearchBar, false);
  assert.equal(custom.hideClosedCafesByDefault, true);
  assert.equal(custom.pageTitleAr, 'دليل الكافيهات');
  assert.equal(custom.pageTitleEn, 'Coffee Directory');

  const migrationSql = await fs.promises.readFile(
    new URL('../prisma/migrations/20261206160000_normalized_cafe_directory_visibility/migration.sql', import.meta.url),
    'utf8',
  );
  const indexSrc = await fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8');
  const routerSrc = await fs.promises.readFile(new URL('../modules/platform/platform.router.js', import.meta.url), 'utf8');
  const catalogStoreSrc = await fs.promises.readFile(new URL('../storage/catalog-store.js', import.meta.url), 'utf8');

  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS is_listed BOOLEAN NOT NULL DEFAULT TRUE/);
  assert.match(migrationSql, /ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(migrationSql, /idx_cafes_public_directory/);

  assert.match(catalogStoreSrc, /export async function readCompactDirectoryCatalog/);
  assert.match(indexSrc, /readCompactDirectoryCatalog/);
  assert.match(indexSrc, /activePublicOffer/);
  assert.match(indexSrc, /COALESCE\(c\.is_listed, TRUE\) = TRUE[\s\S]*COALESCE\(c\.is_test, FALSE\) = FALSE/);
  assert.match(routerSrc, /setCafeDirectoryVisibility/);
  assert.match(routerSrc, /visibilityMatch/);
  assert.match(routerSrc, /app_cafes_screen_config:\s*'cafesScreen'/);
});

test('studio & loyalty cost hardening: relative upload normalization, random offers default, and ordered-only loyalty cards', async () => {
  assert.equal(
    sanitizeStudioImageUrl('http://localhost:3000/uploads/mkt_999.png'),
    '/uploads/mkt_999.png',
  );
  assert.equal(
    sanitizeStudioImageUrl('http://127.0.0.1:3000/marketing/mkt_888.webp'),
    '/marketing/mkt_888.webp',
  );
  assert.equal(DEFAULT_OFFERS_SCREEN_CONFIG.autoSelectMode, 'random');
  assert.equal(DEFAULT_REWARDS_SCREEN_CONFIG.showAllPartnerCafes, false);

  let queried = false;
  const mockEmptyPrisma = {
    async $queryRawUnsafe() {
      queried = true;
      return [];
    },
  };
  const emptyResult = await listCustomerLoyaltyCards(mockEmptyPrisma, { phoneVariants: [] });
  assert.equal(queried, false);
  assert.deepEqual(emptyResult.cards, []);

  const seenSql = [];
  const mockPrisma = {
    async $queryRawUnsafe(sql) {
      seenSql.push(sql);
      return [];
    },
  };
  await listCustomerLoyaltyCards(mockPrisma, { phoneVariants: ['01012345678'] });
  assert.match(seenSql[0], /JOIN customer_balances cb ON cb\."cafeId" = c\.id/);
  assert.doesNotMatch(seenSql[0], /LEFT JOIN customer_balances cb/);

  await listCustomerLoyaltyCards(mockPrisma, {
    phoneVariants: ['01012345678'],
    includeAllPartners: true,
  });
  assert.match(seenSql[1], /LEFT JOIN customer_balances cb ON cb\."cafeId" = c\.id/);
});

test('admin curated ordering (random vs pinned_then_random) normalizes safely, uses Redis/BullMQ/SQL unnest, and wires all 3 screens', async () => {
  const cleanedIds = normalizePinnedEntityIds([
    '  cafe_1  ',
    'cafe_1',
    'bad id; DROP TABLE cafes;',
    'cafe_2',
    '../etc/passwd',
    'cafe-3',
  ]);
  assert.deepEqual(cleanedIds, ['cafe_1', 'cafe_2', 'cafe-3']);

  const offersCustom = normalizeOffersScreenConfig({
    orderMode: 'pinned_then_random',
    pinnedCount: 5,
    pinnedOfferIds: ['off_1', 'off_2', 'off_1', 'invalid space', 'off_3'],
  });
  assert.equal(offersCustom.orderMode, 'pinned_then_random');
  assert.equal(offersCustom.pinnedCount, 5);
  assert.deepEqual(offersCustom.pinnedOfferIds, ['off_1', 'off_2', 'off_3']);

  const rewardsCustom = normalizeRewardsScreenConfig({
    orderMode: 'pinned_then_random',
    pinnedCount: 999,
    pinnedCafeIds: ['cafe_a', 'cafe_b'],
  });
  assert.equal(rewardsCustom.orderMode, 'pinned_then_random');
  assert.equal(rewardsCustom.pinnedCount, 50);
  assert.deepEqual(rewardsCustom.pinnedCafeIds, ['cafe_a', 'cafe_b']);

  const cafesFallback = normalizeCafesScreenConfig({
    orderMode: 'unknown_mode',
    pinnedCount: -10,
    pinnedCafeIds: 'not-an-array',
  });
  assert.equal(cafesFallback.orderMode, 'random');
  assert.equal(cafesFallback.pinnedCount, 0);
  assert.deepEqual(cafesFallback.pinnedCafeIds, []);

  const queuedJobs = [];
  const warmRes = await enqueueStudioCacheWarmJob(
    { section: 'cafesScreen' },
    { queue: { async add(name, data, opts) { queuedJobs.push({ name, data, opts }); } } },
  );
  assert.equal(warmRes.queued, true);
  assert.equal(warmRes.via, 'bullmq');
  assert.equal(queuedJobs[0].name, 'studio-cache-warm');
  assert.equal(queuedJobs[0].data.section, 'cafesScreen');

  const [indexSrc, studioSrc, workerSrc, studioTabSrc, curatedEditorSrc, offersDart, rewardsDart, cafesDart, appStateDart] = await Promise.all([
    fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../modules/platform/studio.service.js', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../jobs/worker.js', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cafe_owner_web/src/components/studio/StudioTab.jsx', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cafe_owner_web/src/components/studio/CuratedOrderEditor.jsx', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cupback_mobile/lib/screens/offers_screen.dart', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cupback_mobile/lib/screens/rewards_screen.dart', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cupback_mobile/lib/screens/cafes_screen.dart', import.meta.url), 'utf8'),
    fs.promises.readFile(new URL('../../cupback_mobile/lib/core/state/app_state.dart', import.meta.url), 'utf8'),
  ]);

  assert.match(indexSrc, /unnest\(\$2::text\[\]\) WITH ORDINALITY AS pin\(id, pos\)/);
  assert.doesNotMatch(indexSrc, /const appConfig = offset === 0/);
  assert.match(indexSrc, /function isPublicDirectoryCafe/);
  assert.match(indexSrc, /filter\(isPublicDirectoryCafe\)/);
  assert.match(indexSrc, /تعذر تحميل دليل الكافيهات حالياً/);
  assert.match(studioSrc, /filterValidPinnedIds/);
  assert.match(workerSrc, /job\.name === 'studio-cache-warm'/);
  assert.match(studioTabSrc, /function formatStudioCafeOptionLabel/);
  assert.match(studioTabSrc, /cafe\.nameAr \|\| cafe\.name \|\| cafe\.nameEn \|\| cafe\.id/);
  assert.match(curatedEditorSrc, /function resolveDefaultItemLabel/);
  assert.match(offersDart, /activePinnedOfferIds/);
  assert.match(offersDart, /refreshAppConfig/);
  assert.match(rewardsDart, /arrangeWithPins/);
  assert.match(rewardsDart, /exitGuestMode/);
  assert.match(cafesDart, /arrangeWithPins/);
  assert.match(cafesDart, /_onSearchChanged/);
  assert.match(appStateDart, /_favoriteInFlightCafes/);
  assert.match(appStateDart, /_favoriteRequestSeq/);
});
