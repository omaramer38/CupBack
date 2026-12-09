import http from 'node:http';
import { isIP } from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRuntimeState, writeRuntimeState, closeRuntimeStore, prisma, API_INSTANCE_ID, createOrderOutboxPayload } from './storage/runtime-store.js';
import {
  SSE_REPLAY_MAX_EVENTS,
  SSE_REPLAY_OVERLAP_MS,
  SSE_REPLAY_WINDOW_MS,
  SSE_SHUTDOWN_RETRY_MS,
  filterAuthorizedReplayEvents,
  formatSseMessage,
  insertOutboxEvent,
  parseLastEventId,
  parseLastEventTimestamp,
  parseOutboxSeq,
  queryOutboxReplay,
} from './services/sse-outbox.service.js';
import { randomUUID, createHash } from 'node:crypto';
import { OWNER_COOKIE_NAME, OWNER_SESSION_MAX_AGE, assertSessionSecretConfigured, createOwnerSession, getOwnerSessionFromRequest as getOwnerSession, isKnownInsecurePassword, verifyPassword, normalizeOwnerPhone } from './auth/security.js';
import { getCustomerBearerToken, getCustomerFromRequest as authenticateCustomerRequest } from './auth/customer-session.js';
import { PrismaCustomerAuthRepository } from './services/customer-auth.repository.js';
import { CustomerAuthError, CustomerAuthService } from './services/customer-auth.service.js';
import { createSmsProvider } from './services/sms/sms-provider.factory.js';
import { validateEnvironment } from './config/environment.js';
import { createHealthService } from './services/health.service.js';
import {
  createShutdownCoordinator,
  registerProcessCrashHandlers,
  withTimeout,
} from './services/lifecycle.service.js';
import { subscribeCommittedEvents } from './jobs/event-subscriber.js';
import {
  getCachedCatalog,
  invalidateCatalogCache,
  consumeSharedRateLimit,
  pingCatalogRedis,
  readWorkerHeartbeat,
  publishCommittedEvent,
  acquireDistributedOrderLock,
  releaseDistributedOrderLock,
  getCachedOrderIdempotencyResult,
  setCachedOrderIdempotencyResult,
} from './storage/catalog-cache.js';
import { getCachedCafeReport, invalidateCafeReportsCache, closeReportsCache } from './storage/reports-cache.js';
import { getCachedPlatformData, getPlatformCacheVersion, invalidatePlatformCache, closePlatformCache } from './storage/platform-cache.js';
import { readNormalizedCatalog, readNormalizedAppearance, readCompactDirectoryCatalog } from './storage/catalog-store.js';
import { JOB_PRIORITY, priorityForRole, enqueueMediaCleanupJob, enqueueLoyaltyNotificationJob } from './jobs/queue.js';
import { handlePlatformRoute } from './modules/platform/platform.router.js';
import { listAreas } from './modules/platform/areas.service.js';
import { submitCafeApplication } from './modules/platform/onboarding.service.js';
import { summarizeProductDiscountLines } from './modules/platform/discount-analytics.service.js';
import { recordCustomerPulse } from './modules/platform/analytics.service.js';
import { decrementProductDailyStats, upsertProductDailyStats } from './services/product-daily-stats.service.js';
import { handleCustomerMarketingRoute } from './modules/marketing/customer-marketing.router.js';
import { handlePlatformMarketingRoute } from './modules/marketing/platform-marketing.router.js';
import { createCustomerMarketingService } from './services/customer-marketing.service.js';
import { createPlatformMarketingService } from './modules/marketing/platform-marketing.service.js';
import { createMarketingCampaignService } from './modules/marketing/campaign.service.js';
import { getActiveAppConfig, invalidateStudioCache } from './modules/platform/studio.service.js';
import { recordDevopsRequest } from './modules/platform/devops.service.js';
import { sendJson, setCorsHeaders } from './services/http-response.service.js';
import { deleteUnusedBrandingMedia, uploadCompressedImage } from './services/image-upload.service.js';
import { sanitizeBrandingPayload, persistCafeBrandingPostgres } from './services/cafe-branding.service.js';
import {
  ensureCafeCatalogIndexes,
  persistCafeMenuChangesPostgres,
  persistCafeStatusPostgres,
} from './services/cafe-catalog.service.js';
import {
  buildCafeSalesReport,
  ensureOrdersReportIndexes,
  extractOrderCairoDate,
  getCafeDiscountAnalyticsPostgres,
  getCafeSalesReportPostgres,
  isCompletedOrder,
  resolveReportDateRange,
} from './services/cafe-reports.service.js';
import { canPlaceOrder, isCustomerAppOrder, isOrderTerminal, validateOrderStatusTransition } from './services/order-state.service.js';
import { validateCafeReview } from './services/cafe-review.service.js';
import {
  ensureCafeReviewsSchema,
  findOrderForCustomerReview,
  getCafeReviewPage,
  getPublicCafeLatestComments,
  parseReviewFilters,
  parseReviewPagination,
  replyToCafeReview,
  reportCafeReview,
  requiresCafeOwnerAuthentication,
} from './services/cafe-reviews.service.js';
import {
  authorizeOwnerEventStream,
  authorizeCustomerEventStream,
  isSyncEventAuthorizedForContext,
} from './services/live-event-access.service.js';
import {
  CUSTOMER_PUSH_DEVICE_ID_PATTERN,
  deleteCustomerPushDeviceFromRequest,
  registerCustomerPushDeviceFromRequest,
} from './services/customer-push-device.service.js';
import {
  authorizeCustomerOrderRead,
  getCustomerActiveOrder,
  getCustomerOrderById,
  getCustomerOrderFromMemory,
  getCustomerOrderSnapshot,
} from './services/customer-order-read.service.js';
import { isCustomerOrderOwnedBy } from './services/customer-access.service.js';
import { getPublicLegalPage } from './services/public-legal-pages.service.js';
import {
  invalidateHighRiskModerationCache,
  isCustomerPhoneBlocked,
} from './modules/platform/customer-blocks.service.js';
import {
  assertOfferUsageLimitsAtomically,
  assertSingleActiveOrderAtomically,
} from './services/order-atomicity.service.js';
import { customerPhoneLookupVariants } from './services/phone-normalization.service.js';
import {
  deleteCafeOffer,
  getCustomerCafeOfferEligibilityStats,
  getTodayCairoDate,
  isPublicOfferAudience,
  listCafeOffersWithStats,
  toggleCafeOffer,
  upsertCafeOffer,
  validateAndPriceCafeOffer,
} from './services/cafe-offers.service.js';
import {
  deleteCafeLoyaltyProgram,
  getPrimaryLoyaltyProgramForCafe,
  listCafeLoyaltyProgramsWithStats,
  listCustomerLoyaltyCards,
  recordLoyaltyLedgerEntry,
  redeemLoyaltyRewardAtomically,
  revertLoyaltyOrderEffects,
  setPrimaryCafeLoyaltyProgram,
  toggleCafeLoyaltyProgram,
  upsertCafeLoyaltyProgram,
  validateAndPriceLoyaltyReward,
} from './services/cafe-loyalty.service.js';
import {
  applyCafeCustomerDiscount,
  consumeCustomerPersonalDiscount,
  createCafeCustomer,
  ensureCafeCustomersSchema,
  exportCafeCustomers,
  getCafeCustomerRecentOrders,
  getCafeCustomersPage,
  getCustomerPersonalDiscountForCafe,
  parseCustomerQueryParams,
  recordCafeStampInDb,
  removeCafeCustomerDiscount,
  upsertCafeCustomerFromOrder,
} from './services/cafe-customers.service.js';
import {
  STAFF_PERMISSIONS_CATALOG,
  acceptStaffInvitation,
  createOrInviteCafeStaff,
  getStaffActivityLog,
  getStaffAuthContext,
  listCafeStaff,
  removeCafeStaff,
  updateCafeStaff,
} from './services/cafe-staff.service.js';
import {
  ensureCafeFinanceIndexes,
  getCafeFinanceSummary,
  listCafeFinanceOrders,
  listCafePlatformInvoices,
} from './services/cafe-finance.service.js';
import {
  canAccessCafeReviews,
  loadCafeOrdersFromPostgres,
  loadStaffScopedDashboardData,
  resolveCafeRoutePermission,
} from './services/cafe-rbac.service.js';

registerProcessCrashHandlers({ processName: 'cupback-api' });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_FILE = path.join(__dirname, 'data', 'cupback_db.json');
const environmentConfig = validateEnvironment(process.env);
assertSessionSecretConfigured();
const PORT = environmentConfig.port;
const STARTUP_TIMEOUT_MS = 10_000;
const SHUTDOWN_TIMEOUT_MS = environmentConfig.shutdownTimeoutMs;
const STORAGE_DRIVER = environmentConfig.storageDriver;
if (environmentConfig.nodeEnv === 'production' && environmentConfig.trustedProxyHops === 0) {
  console.warn('[Config Warning] TRUSTED_PROXY_HOPS is 0 in production; rate limits will key on socket remoteAddress.');
}
const configuredOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
const allowedOrigins = new Set(configuredOrigins.length
  ? configuredOrigins
  : ['http://localhost:5173', 'http://127.0.0.1:5173']);
const requestLimits = new Map();
const idempotentOrders = new Map();
const MAX_SSE_CLIENTS = Math.max(100, Number(process.env.MAX_SSE_CLIENTS) || 5000);
const smsProvider = await createSmsProvider();
const customerAuthService = new CustomerAuthService({
  repository: new PrismaCustomerAuthRepository(prisma),
  smsProvider,
  otpHashSecret: process.env.OTP_HASH_SECRET,
  environment: process.env.NODE_ENV,
});
const customerMarketingService = createCustomerMarketingService({ prisma });
const platformMarketingService = createPlatformMarketingService({ prisma });
const marketingCampaignService = createMarketingCampaignService({ prisma });
const healthService = createHealthService({
  checkPostgres: () => prisma.$queryRawUnsafe('SELECT 1'),
  checkRedis: pingCatalogRedis,
  checkWorkerHeartbeat: readWorkerHeartbeat,
});

function publicCustomer(user) {
  return {
    id: user.id,
    name: user.fullName,
    phone: user.phoneNumber,
    phoneVerified: Boolean(user.phoneVerifiedAt),
    createdAt: user.createdAt,
  };
}

function sendCustomerAuthError(res, error) {
  if (error instanceof CustomerAuthError) {
    return sendJson(res, error.statusCode, {
      success: false,
      code: error.code,
      error: error.message,
    });
  }
  throw error;
}

const ALL_OWNER_PERMISSIONS = STAFF_PERMISSIONS_CATALOG.map((p) => p.key);

// S4 Security: 30s TTL cache for suspension & owner account active status to enforce revocations without per-request DB overhead
const cafeAccessStatusCache = new Map();
const CAFE_ACCESS_CACHE_TTL_MS = 30_000;

async function getCafeAccessBlockReason(cafeId, accountId, role) {
  if (STORAGE_DRIVER !== 'postgres') return null;
  const cacheKey = `${cafeId}:${role}:${accountId || ''}`;
  const now = Date.now();
  const cached = cafeAccessStatusCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.reason;
  }
  let reason = null;
  try {
    const suspRows = await prisma.$queryRawUnsafe(
      `SELECT 1 FROM cafe_suspensions WHERE cafe_id = $1 AND lifted_at IS NULL LIMIT 1`,
      cafeId,
    );
    if (suspRows.length > 0) {
      reason = 'تم إيقاف هذا الكافيه مؤقتاً من إدارة المنصة.';
    } else if (role === 'cafe_owner' && accountId) {
      const ownerRows = await prisma.$queryRawUnsafe(
        `SELECT is_active AS "isActive" FROM cafe_owner_accounts WHERE id = $1 LIMIT 1`,
        accountId,
      );
      if (ownerRows.length > 0 && !ownerRows[0].isActive) {
        reason = 'تم إيقاف حساب مالك الكافيه.';
      }
    }
  } catch {
    return null;
  }
  cafeAccessStatusCache.set(cacheKey, { reason, expiresAt: now + CAFE_ACCESS_CACHE_TTL_MS });
  if (cafeAccessStatusCache.size > 2000) {
    for (const [k, v] of cafeAccessStatusCache.entries()) {
      if (v.expiresAt <= now) cafeAccessStatusCache.delete(k);
    }
  }
  return reason;
}

async function requireCafeOwner(req, res, cafeId) {
  const session = getOwnerSession(req);
  if (!session) { sendJson(res, 401, { success: false, error: 'تسجيل دخول صاحب الكافيه مطلوب.' }); return null; }
  if (!['cafe_owner', 'cafe_staff'].includes(session.role)) { sendJson(res, 403, { success: false, error: 'هذا الإجراء خاص بإدارة الكافيه.' }); return null; }
  if (session.cafeId !== cafeId) { sendJson(res, 403, { success: false, error: 'غير مصرح بإدارة هذا الكافيه.' }); return null; }
  const blockReason = await getCafeAccessBlockReason(cafeId, session.sub, session.role);
  if (blockReason) { sendJson(res, 403, { success: false, error: blockReason }); return null; }
  return session;
}

async function requireCafePermission(req, res, cafeId, permissionKey = null, { ownerOnly = false } = {}) {
  const session = await requireCafeOwner(req, res, cafeId);
  if (!session) return null;
  if (session.role === 'cafe_owner') {
    return { ...session, roleKey: 'owner', permissions: ALL_OWNER_PERMISSIONS };
  }
  if (ownerOnly) {
    sendJson(res, 403, { success: false, error: 'هذا الإجراء متاح لمالك الكافيه فقط.' });
    return null;
  }
  if (STORAGE_DRIVER !== 'postgres') {
    sendJson(res, 403, { success: false, error: 'صلاحيات الموظفين تتطلب اتصال قاعدة البيانات.' });
    return null;
  }
  const authCtx = await getStaffAuthContext(prisma, session.sub, cafeId);
  if (!authCtx) {
    sendJson(res, 401, { success: false, error: 'حساب الموظف غير نشط أو تم إيقافه.' });
    return null;
  }
  if (permissionKey && !authCtx.permissions.includes(permissionKey)) {
    sendJson(res, 403, { success: false, error: 'ليست لديك صلاحية لتنفيذ هذا الإجراء.' });
    return null;
  }
  return { ...session, roleKey: authCtx.roleKey, roleTitle: authCtx.roleTitle, permissions: authCtx.permissions };
}

function resolveClientIp(req) {
  const remoteAddress = req?.socket?.remoteAddress || 'unknown';
  const rawHops = process.env.TRUSTED_PROXY_HOPS;
  const parsedHops = rawHops === undefined || rawHops === null || String(rawHops).trim() === ''
    ? environmentConfig.trustedProxyHops
    : Number.parseInt(String(rawHops).trim(), 10);
  const trustedProxyHops = Number.isFinite(parsedHops) ? Math.max(0, Math.min(5, parsedHops)) : 1;
  const rawForwarded = req?.headers?.['x-forwarded-for'];
  const forwarded = typeof rawForwarded === 'string'
    ? rawForwarded.split(',').map((value) => value.trim()).filter(Boolean)
    : Array.isArray(rawForwarded)
      ? rawForwarded.flatMap((value) => String(value).split(',')).map((value) => value.trim()).filter(Boolean)
      : [];
  // Proxy headers are trusted only up to the configured trusted hop count (default 1).
  const forwardedIp = trustedProxyHops > 0 && forwarded.length >= trustedProxyHops
    ? forwarded[forwarded.length - trustedProxyHops]
    : '';
  return forwardedIp && isIP(forwardedIp) ? forwardedIp : remoteAddress;
}

async function allowRate(req, key, max, windowMs) {
  const now = Date.now();
  const ip = resolveClientIp(req);
  const bucketKey = key.endsWith(`:${ip}`) ? key : `${key}:${ip}`;
  const shared = await consumeSharedRateLimit(bucketKey, max, windowMs);
  if (shared !== null) return shared;
  const entry = requestLimits.get(bucketKey);
  if (!entry || now >= entry.until) requestLimits.set(bucketKey, { count: 1, until: now + windowMs });
  else if (++entry.count > max) return false;
  if (requestLimits.size > 5000) for (const [k, v] of requestLimits) if (now >= v.until) requestLimits.delete(k);
  return true;
}

function publicProduct(product) {
  const {
    costVal,
    internalNotes,
    customColor,
    customFont,
    customBadge,
    customBadgeEn,
    customBadgeColor,
    cardBorderHighlight,
    ...safe
  } = product || {};
  return safe;
}

function customerCacheKeyFromPhone(phoneOrKey) {
  const raw = String(phoneOrKey || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/[^0-9]/g, '');
  return digits.length >= 7 ? digits.slice(-9) : raw;
}

async function invalidateCustomerLoyaltyCache(customerPhoneOrKey = null) {
  const key = customerCacheKeyFromPhone(customerPhoneOrKey);
  if (key) {
    return invalidateCafeReportsCache(`__cust_loyalty__:${key}`).catch(() => {});
  }
  return invalidatePlatformCache('loyalty_programs:*').catch(() => {});
}

function invalidateCustomerPersonalDiscountCache(customerPhoneOrKey = null) {
  const key = customerCacheKeyFromPhone(customerPhoneOrKey);
  if (key) {
    void invalidateCafeReportsCache(`__cust_pd__:${key}`);
    return;
  }
  void invalidatePlatformCache('personal_discounts:*');
}

function invalidateCafesDirectoryCache() {
  void invalidateCafeReportsCache('__public_cafe_directory__');
  void invalidatePlatformCache('marketing:cafe_coords:v1');
  invalidateCustomerLoyaltyCache();
}

function invalidatePublicOffersCache() {
  void invalidateCafeReportsCache('__public_offers_catalog__');
  void invalidateCafeReportsCache('__preferred_area_offers__');
  void invalidatePlatformCache('studio:active_offers:v1');
}

function publicCafe(cafe, includeMenu = false) {
  return {
    id: cafe.id,
    name: cafe.name,
    nameEn: cafe.nameEn,
    category: cafe.category,
    categoryEn: cafe.categoryEn,
    mostOrderedProductId: cafe.mostOrderedProductId || mostOrderedProductIdFromRuntime(cafe),
    location: cafe.location,
    rating: cafe.rating,
    reviewsCount: cafe.reviewsCount,
    isOpen: cafe.status?.isOpen ?? true,
    statusNote: cafe.status?.note ?? '',
    status: cafe.status || {},
    distance: cafe.distance,
    requiredOrdersForReward: cafe.requiredOrdersForReward,
    primaryLoyalty: cafe.primaryLoyalty || null,
    activePublicOffer: cafe.activePublicOffer || null,
    activeOffer: cafe.activeOffer,
    activeOfferDetails: cafe.activeOfferDetails,
    image: cafe.branding?.coverImage || cafe.image,
    logo: cafe.branding?.logoImage || cafe.logo,
    branding: cafe.branding || {},
    gallery: cafe.branding?.gallery || cafe.gallery || [],
    menuCount: cafe.menuCount ?? cafe.menu?.length ?? 0,
    menuCategories: Array.isArray(cafe.menuCategories) ? cafe.menuCategories : [],
    ...(cafe.orderSettings ? { orderSettings: cafe.orderSettings } : {}),
    ...(includeMenu ? { menu: (cafe.menu || []).map(publicProduct) } : {}),
  };
}

function mostOrderedProductIdFromRuntime(cafe) {
  const totals = new Map();
  const completedStates = new Set(['done', 'completed', 'fulfilled', 'مكتمل', 'تم الاستلام']);
  for (const order of cafe.orders || []) {
    const states = [order.state, order.status]
      .map((value) => String(value || '').trim().toLowerCase());
    if (!states.some((state) => completedStates.has(state))) continue;
    for (const item of order.itemsDetails || []) {
      const productId = String(item.productId || '');
      if (!productId) continue;
      totals.set(productId, (totals.get(productId) || 0) + Math.max(1, Number(item.quantity) || 1));
    }
  }
  return [...totals.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0]?.[0] || null;
}

async function getMostOrderedProductsFromPostgres(cafeIds) {
  if (!Array.isArray(cafeIds) || cafeIds.length === 0) return new Map();
  const normalizedIds = [...new Set(cafeIds.map((id) => String(id)))].sort();
  const cacheScope = normalizedIds.length === 1 ? normalizedIds[0] : '__public_cafe_directory__';
  const cacheKeySuffix = normalizedIds.length === 1
    ? 'single'
    : createHash('sha1').update(normalizedIds.join(',')).digest('hex').slice(0, 12);
  const cached = await getCachedCafeReport(
    cacheScope,
    'most_ordered_30d',
    { k: cacheKeySuffix },
    async () => {
      const rows = await prisma.$queryRawUnsafe(
        `WITH product_totals AS (
           SELECT o."cafeId" AS cafe_id, oi."productId" AS product_id, SUM(oi.quantity)::int AS quantity
           FROM orders o JOIN order_items oi ON oi."orderId" = o.id
           WHERE o."cafeId" = ANY($1::text[])
             AND o.status IN ('done','completed','fulfilled','مكتمل','تم الاستلام')
             AND o."createdAt" >= NOW() - INTERVAL '30 days'
             AND oi."productId" IS NOT NULL
           GROUP BY o."cafeId", oi."productId"
         ), ranked AS (
           SELECT cafe_id, product_id,
                  ROW_NUMBER() OVER (PARTITION BY cafe_id ORDER BY quantity DESC, product_id ASC) AS rank
           FROM product_totals
         )
         SELECT cafe_id, product_id FROM ranked WHERE rank = 1`,
        normalizedIds,
      );
      return rows.map((row) => [row.cafe_id, row.product_id]);
    },
    { ttlSeconds: 300 },
  );
  return new Map(Array.isArray(cached.data) ? cached.data : []);
}

async function getPublicCatalog(cafeId) {
  return getCachedCatalog(cafeId, async () => {
    const [catalog, appearance] = await Promise.all([
      readNormalizedCatalog(prisma, [cafeId]),
      readNormalizedAppearance(prisma, [cafeId]),
    ]);
    return { menu: (catalog.get(cafeId) || []).map(publicProduct), branding: appearance.get(cafeId) || {} };
  });
}

async function getPricingCatalog(cafeId) {
  return getCachedCatalog(`pricing:${cafeId}`, async () => {
    const catalog = await readNormalizedCatalog(prisma, [cafeId]);
    return catalog.get(cafeId) || [];
  });
}

const GENERIC_PROMO_ERROR = 'كود الخصم غير صالح أو غير قابل للتطبيق على هذا الطلب.';
const PROMO_CONSTANT_TIME_MS = Math.max(50, Math.min(1000, Number(process.env.PROMO_CONSTANT_TIME_MS || 120)));

async function waitMinimumElapsed(startedAtMs, minDurationMs = PROMO_CONSTANT_TIME_MS) {
  const remaining = minDurationMs - (Date.now() - startedAtMs);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

function toPublicOrderSettings(settings = {}) {
  return {
    minOrderValueEgp: Math.max(0, Number(settings?.minOrderValueEgp || 0)),
    serviceChargePercent: Math.max(0, Math.min(50, Number(settings?.serviceChargePercent || 0))),
    vatRatePercent: Math.max(0, Math.min(50, Number(settings?.vatRatePercent || 0))),
    vatIncludedInPrice: settings?.vatIncludedInPrice !== false,
    allowCashOnCounter: settings?.allowCashOnCounter !== false,
    allowDigitalPayments: settings?.allowDigitalPayments === true,
    onlinePaymentGatewayLive: process.env.ONLINE_PAYMENT_GATEWAY_ENABLED === 'true',
  };
}

async function getCafeBillingContractCached(cafeId) {
  if (STORAGE_DRIVER !== 'postgres') return { commissionBps: 0, fixedFeePiasters: '0' };
  const cached = await getCachedCafeReport(
    cafeId,
    'billing_contract',
    {},
    async () => {
      const rows = await prisma.$queryRawUnsafe(
        `SELECT commission_bps, fixed_fee_per_order_piasters
         FROM cafe_billing_contracts
         WHERE cafe_id = $1 AND (effective_to IS NULL OR effective_to >= CURRENT_DATE)
         ORDER BY updated_at DESC NULLS LAST, created_at DESC LIMIT 1`,
        cafeId,
      ).catch(() => []);
      const row = rows[0];
      return {
        commissionBps: row?.commission_bps !== undefined && row?.commission_bps !== null ? Number(row.commission_bps) : 0,
        fixedFeePiasters: String(row?.fixed_fee_per_order_piasters ?? 0),
      };
    },
    { ttlSeconds: 120 },
  );
  return cached.data || { commissionBps: 0, fixedFeePiasters: '0' };
}

async function getCafeOrderSettings(cafeId) {
  if (STORAGE_DRIVER !== 'postgres') return {};
  const cached = await getCachedCafeReport(
    cafeId,
    'owner_settings',
    {},
    async () => {
      try {
        const rows = await prisma.$queryRawUnsafe(
          `SELECT settings FROM cafe_owner_settings WHERE cafe_id = $1 LIMIT 1`,
          cafeId,
        );
        return rows[0]?.settings && typeof rows[0].settings === 'object' ? rows[0].settings : {};
      } catch {
        return {};
      }
    },
    { ttlSeconds: 300 },
  );
  return cached.data && typeof cached.data === 'object' ? cached.data : {};
}

function optionLabel(option) {
  return [option?.label, option?.name, option?.labelEn, option?.nameEn].filter(Boolean).map(String);
}

function priceValue(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

const productFields = new Set([
  'name', 'nameEn', 'category', 'categoryEn', 'costVal', 'stock', 'isAvailable', 'image',
  'productDiscountActive', 'productDiscountType', 'productDiscountValue', 'productDiscountStartsAt', 'productDiscountEndsAt',
  'isBestSeller', 'calories', 'prepTime', 'desc', 'descEn', 'hasSizes',
  'hasSugarOptions', 'hasMilkOptions', 'hasExtras', 'sizes', 'sugarOptions', 'milkOptions', 'extras',
]);

function pickProductFields(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Object.assign(new Error('Product payload must be an object.'), { statusCode: 400 });
  const fields = Object.fromEntries(Object.entries(body).filter(([key]) => productFields.has(key)));
  for (const key of ['stock', 'isAvailable', 'isBestSeller', 'hasSizes', 'hasSugarOptions', 'hasMilkOptions', 'hasExtras']) {
    if (fields[key] !== undefined && typeof fields[key] !== 'boolean') throw Object.assign(new Error(`Invalid product flag: ${key}`), { statusCode: 400 });
  }
  for (const key of ['name', 'nameEn', 'category', 'categoryEn', 'desc', 'descEn', 'prepTime']) {
    if (fields[key] !== undefined && (typeof fields[key] !== 'string' || fields[key].length > 1000)) throw Object.assign(new Error(`Invalid product field: ${key}`), { statusCode: 400 });
  }
  // S1 Security: reject base64 data URIs and enforce URL length limit on product images
  if (fields.image !== undefined) {
    if (fields.image === null || fields.image === '') {
      fields.image = '';
    } else if (typeof fields.image !== 'string') {
      throw Object.assign(new Error('Invalid product image URL.'), { statusCode: 400 });
    } else if (/^data:/i.test(fields.image.trimStart())) {
      throw Object.assign(new Error('Base64 data URIs are not allowed for product images. Upload via the media endpoint instead.'), { statusCode: 400 });
    } else if (fields.image.length > 2048) {
      throw Object.assign(new Error('Product image URL exceeds maximum allowed length.'), { statusCode: 400 });
    } else if (!/^https?:\/\//i.test(fields.image) && !fields.image.startsWith('/uploads/')) {
      throw Object.assign(new Error('Product image must be an https URL or uploaded media path.'), { statusCode: 400 });
    }
  }
  if (fields.calories !== undefined) {
    if (fields.calories === null || fields.calories === '') {
      fields.calories = '';
    } else if (typeof fields.calories === 'number') {
      if (!Number.isFinite(fields.calories) || fields.calories < 0 || fields.calories > 100000) {
        throw Object.assign(new Error('Invalid product field: calories'), { statusCode: 400 });
      }
      fields.calories = String(Math.round(fields.calories));
    } else if (typeof fields.calories === 'string') {
      const trimmedCalories = fields.calories.trim();
      if (trimmedCalories.length > 100) {
        throw Object.assign(new Error('Invalid product field: calories'), { statusCode: 400 });
      }
      fields.calories = trimmedCalories;
    } else {
      throw Object.assign(new Error('Invalid product field: calories'), { statusCode: 400 });
    }
  }
  if (fields.costVal !== undefined) {
    const cost = priceValue(fields.costVal);
    if (cost === null || cost > 100000) throw Object.assign(new Error('Invalid product cost.'), { statusCode: 400 });
    fields.costVal = cost;
  }
  if (fields.productDiscountActive !== undefined && typeof fields.productDiscountActive !== 'boolean') throw Object.assign(new Error('Invalid product discount status.'), { statusCode: 400 });
  if (fields.productDiscountType !== undefined && !['percentage', 'fixed'].includes(fields.productDiscountType)) throw Object.assign(new Error('Invalid product discount type.'), { statusCode: 400 });
  if (fields.productDiscountValue !== undefined) {
    const discountValue = priceValue(fields.productDiscountValue);
    if (discountValue === null || discountValue <= 0 || discountValue > 100000 || (fields.productDiscountType === 'percentage' && discountValue > 100)) throw Object.assign(new Error('Invalid product discount value.'), { statusCode: 400 });
    fields.productDiscountValue = discountValue;
  }
  for (const key of ['productDiscountStartsAt', 'productDiscountEndsAt']) {
    if (fields[key] !== undefined && fields[key] !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(fields[key]))) throw Object.assign(new Error('Invalid product discount date.'), { statusCode: 400 });
  }
  const startsAt = fields.productDiscountStartsAt;
  const endsAt = fields.productDiscountEndsAt;
  if (startsAt && endsAt && startsAt > endsAt) throw Object.assign(new Error('Discount start date must be before its end date.'), { statusCode: 400 });
  for (const key of ['sizes', 'sugarOptions', 'milkOptions', 'extras']) {
    if (fields[key] === undefined) continue;
    if (!Array.isArray(fields[key]) || fields[key].length > 30) throw Object.assign(new Error(`Invalid product option list: ${key}`), { statusCode: 400 });
    fields[key] = fields[key].map((option) => {
      if (!option || typeof option !== 'object' || Array.isArray(option)) throw Object.assign(new Error(`Invalid option in ${key}`), { statusCode: 400 });
      const copy = {};
      for (const labelKey of ['name', 'nameEn', 'label', 'labelEn']) {
        if (option[labelKey] !== undefined) {
          if (typeof option[labelKey] !== 'string' || option[labelKey].length > 100) throw Object.assign(new Error(`Invalid option label in ${key}`), { statusCode: 400 });
          copy[labelKey] = option[labelKey];
        }
      }
      if (option.id !== undefined) {
        if (typeof option.id !== 'string' || option.id.length > 100) throw Object.assign(new Error(`Invalid option id in ${key}`), { statusCode: 400 });
        copy.id = option.id;
      }
      if (option.isDefault !== undefined) {
        if (typeof option.isDefault !== 'boolean') throw Object.assign(new Error(`Invalid option default in ${key}`), { statusCode: 400 });
        copy.isDefault = option.isDefault;
      }
      for (const amountKey of ['price', 'extraPrice']) {
        if (option[amountKey] !== undefined) {
          const amount = priceValue(option[amountKey]);
          if (amount === null || amount > 100000) throw Object.assign(new Error(`Invalid option price in ${key}`), { statusCode: 400 });
          copy[amountKey] = amount;
        }
      }
      if (!copy.name && !copy.label && !copy.nameEn && !copy.labelEn) throw Object.assign(new Error(`Option label required in ${key}`), { statusCode: 400 });
      return copy;
    });
    if (key === 'sizes' && fields[key].length) {
      const defaultCount = fields[key].filter((option) => option.isDefault === true).length;
      if (defaultCount > 1) throw Object.assign(new Error('Only one size can be the default.'), { statusCode: 400 });
      if (defaultCount === 0) fields[key][0].isDefault = true;
    }
  }
  return fields;
}

function priceCustomerOrder(cafe, body, { customerStats = null } = {}) {
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 30) throw Object.assign(new Error('الطلب يجب أن يحتوي من صنف إلى 30 صنفاً.'), { statusCode: 400 });
  let subtotalMinor = 0;
  const items = body.items.map((requested) => {
    const quantity = Number(requested.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw Object.assign(new Error('كمية الصنف غير صالحة.'), { statusCode: 400 });
    const product = (cafe.menu || []).find((entry) => entry.id === String(requested.productId || ''));
    if (!product || product.isAvailable === false || product.stock === false) throw Object.assign(new Error('أحد الأصناف غير متاح حالياً.'), { statusCode: 409 });
    let unit = priceValue(product.priceVal);
    if (unit === null) throw Object.assign(new Error('سعر الصنف غير صالح في قائمة الكافيه.'), { statusCode: 409 });

    const sizes = Array.isArray(product.sizes) ? product.sizes : [];
    const selectedSize = requested.selectedSize == null ? '' : String(requested.selectedSize);
    if (sizes.length && !selectedSize) throw Object.assign(new Error('يجب اختيار حجم متاح لهذا الصنف.'), { statusCode: 400 });
    if (selectedSize) {
      const option = sizes.find((entry) => optionLabel(entry).includes(selectedSize));
      if (!option) throw Object.assign(new Error('الحجم المختار غير متاح.'), { statusCode: 400 });
      const absolute = priceValue(option.price);
      const extra = priceValue(option.extraPrice);
      unit = absolute !== null && absolute >= unit ? absolute : unit + (extra ?? 0);
    }

    const listedBase = unit;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const discountActive = product.productDiscountActive === true
      && (!product.productDiscountStartsAt || product.productDiscountStartsAt <= today)
      && (!product.productDiscountEndsAt || product.productDiscountEndsAt >= today);
    const configuredDiscount = discountActive ? Number(product.productDiscountValue) || 0 : 0;
    const baseDiscount = discountActive
      ? Math.min(listedBase, product.productDiscountType === 'percentage' ? listedBase * Math.min(100, configuredDiscount) / 100 : configuredDiscount)
      : 0;
    unit = Math.max(0, listedBase - baseDiscount);

    const addOns = Array.isArray(requested.selectedAddOns) ? requested.selectedAddOns : [];
    if (addOns.length > 10 || addOns.some((entry) => typeof entry !== 'string' || entry.length > 100) || new Set(addOns).size !== addOns.length) throw Object.assign(new Error('الإضافات المختارة غير صالحة.'), { statusCode: 400 });
    const milkOptions = Array.isArray(product.milkOptions) ? product.milkOptions : [];
    if (milkOptions.length && !addOns.some((selected) => milkOptions.some((option) => optionLabel(option).includes(selected)))) throw Object.assign(new Error('يجب اختيار نوع الحليب المتاح.'), { statusCode: 400 });
    let selectedMilkCount = 0;
    for (const selected of addOns) {
      const milkOption = milkOptions.find((entry) => optionLabel(entry).includes(selected));
      const option = milkOption || (Array.isArray(product.extras) ? product.extras : []).find((entry) => optionLabel(entry).includes(selected));
      if (!option) throw Object.assign(new Error('إحدى الإضافات المختارة غير متاحة.'), { statusCode: 400 });
      if (milkOption && ++selectedMilkCount > 1) throw Object.assign(new Error('يمكن اختيار نوع حليب واحد فقط.'), { statusCode: 400 });
      unit += priceValue(option.price) ?? priceValue(option.extraPrice) ?? 0;
    }

    const sweetness = requested.selectedSweetness == null ? '' : String(requested.selectedSweetness);
    let sugarExtra = 0;
    if (sweetness) {
      const option = (Array.isArray(product.sugarOptions) ? product.sugarOptions : []).find((entry) => optionLabel(entry).includes(sweetness));
      if (!option) throw Object.assign(new Error('اختيار السكر غير متاح.'), { statusCode: 400 });
      sugarExtra = priceValue(option.extraPrice) ?? priceValue(option.price) ?? 0;
    }
    unit += sugarExtra;
    if (typeof requested.notes === 'string' && requested.notes.length > 300) throw Object.assign(new Error('ملاحظات الصنف أطول من الحد المسموح.'), { statusCode: 400 });
    const itemNotes = typeof requested.notes === 'string' && requested.notes.trim() ? requested.notes.trim() : null;
    const unitMinor = Math.round(unit * 100);
    const listUnitMinor = Math.round((unit + baseDiscount) * 100);
    const productDiscountMinor = Math.max(0, listUnitMinor - unitMinor);
    subtotalMinor += listUnitMinor * quantity;
    return { ...publicProduct(product), productId: product.id, quantity, unitPrice: unitMinor / 100, listUnitPrice: listUnitMinor / 100, productDiscount: productDiscountMinor / 100, productDiscountTotal: (productDiscountMinor * quantity) / 100, costUnitPrice: Number(product.costVal || 0), selectedSize: selectedSize || null, selectedAddOns: addOns, selectedSweetness: sweetness || null, notes: itemNotes };
  });

  const subtotal = subtotalMinor / 100;

  // Server-side offer & discount calculation (NEVER trust client-supplied discount amounts)
  let discount = 0;
  const productDiscountTotal = items.reduce((sum, item) => sum + item.productDiscountTotal, 0);
  const afterProductDiscount = Math.max(0, subtotal - productDiscountTotal);
  const nonDiscountedItems = items.filter((item) => Number(item.productDiscountTotal || 0) === 0);
  let discountReason = null;
  let appliedOfferId = null;
  let appliedOfferCode = null;
  let appliedOffer = null;

  const offerQuery = (body.discountSource === 'personal' || body.discountSource === 'loyalty')
    ? ''
    : String(body.offerCode || body.code || body.offerId || '').trim();
  if (offerQuery) {
    try {
      const cafeOffers = Array.isArray(cafe.offers) ? cafe.offers : [];
      const matched = cafeOffers.find((o) =>
        o.isActive !== false && (
          (o.code && o.code.toUpperCase() === offerQuery.toUpperCase()) ||
          (o.title && o.title.trim().toLowerCase() === offerQuery.toLowerCase()) ||
          o.id === offerQuery
        )
      );
      if (!matched) {
        throw Object.assign(new Error(GENERIC_PROMO_ERROR), { statusCode: 400, isOfferValidationError: true });
      }
      discount = validateAndPriceCafeOffer(matched, { nonDiscountedItems, afterProductDiscount, customerStats });
      appliedOffer = matched;
      appliedOfferId = matched.id;
      appliedOfferCode = matched.code || null;
      discountReason = matched.title || matched.code || 'عرض الكافيه';
    } catch (err) {
      err.isOfferValidationError = true;
      throw err;
    }
  }

  discount = Math.min(afterProductDiscount, Math.max(0, discount));
  const total = Math.max(0, Math.round((afterProductDiscount - discount) * 100) / 100);

  return {
    items,
    subtotal,
    discount: productDiscountTotal + discount,
    productDiscountTotal,
    orderDiscount: discount,
    discountReason,
    appliedOfferId,
    appliedOfferCode,
    appliedOffer,
    total,
  };
}

// ============================================================================
// INITIAL SEED DATA (MULTI-TENANT CAFE STRUCTURE)
// ============================================================================
const DEFAULT_PRODUCTS_CAFE_1 = [
  {
    id: 'prod-1',
    cafeId: 'cafe_1',
    name: 'فلات وايت أرتيزان',
    nameEn: 'Artisan Flat White',
    category: 'قهوة ساخنة',
    categoryEn: 'Hot Coffee',
    price: '78 ج.م',
    priceVal: 78.0,
    costVal: 24.0,
    stock: true,
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1577968897966-3d4325b36b61?w=400&h=400&fit=crop',
    isBestSeller: true,
    calories: '140 kcal',
    prepTime: '4-6 دقائق',
    desc: 'دبل ريستريتو إثيوبي فاخر مع حليب مبخر كريمي وميكروفوم ناعم ورسمة لاتيه آرت.',
    descEn: 'Rich double ristretto with silky velvety microfoam milk.',
    customColor: '#b96d3c',
    customFont: 'Cairo',
  },
  {
    id: 'prod-2',
    cafeId: 'cafe_1',
    name: 'سبانش لاتيه مثلج',
    nameEn: 'Iced Spanish Latte',
    category: 'مشروبات باردة',
    categoryEn: 'Cold Drinks',
    price: '75 ج.م',
    priceVal: 75.0,
    costVal: 22.0,
    stock: true,
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?w=400&h=400&fit=crop',
    isBestSeller: true,
    calories: '180 kcal',
    prepTime: '3-5 دقائق',
    desc: 'إسبريسو غني مع حليب مكثف محلى وحليب بارد ومكعبات ثلج منعشة.',
    descEn: 'Rich espresso with sweetened condensed milk, cold milk and ice.',
    customColor: '#b96d3c',
    customFont: 'Cairo',
  },
  {
    id: 'prod-3',
    cafeId: 'cafe_1',
    name: 'في 60 مقطر سبيشالتي (إثيوبي)',
    nameEn: 'Ethiopian V60 Single Origin',
    category: 'قهوة مختصة',
    categoryEn: 'Specialty Coffee',
    price: '88 ج.م',
    priceVal: 88.0,
    costVal: 32.0,
    stock: true,
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?w=400&h=400&fit=crop',
    isBestSeller: true,
    calories: '5 kcal',
    prepTime: '6-8 دقائق',
    desc: 'تقطير يدوي فريش بحبوب يرقاتشيف بنوتات ياسمين وخوخ مع حمضية منعشة متوازنة.',
    descEn: 'Single origin Yirgacheffe pour-over with floral and peach tasting notes.',
    customColor: '#b96d3c',
    customFont: 'Cairo',
  },
  {
    id: 'prod-4',
    cafeId: 'cafe_1',
    name: 'كورتادو مزدوج كولومبي',
    nameEn: 'Double Colombian Cortado',
    category: 'قهوة ساخنة',
    categoryEn: 'Hot Coffee',
    price: '72 ج.م',
    priceVal: 72.0,
    costVal: 22.0,
    stock: true,
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1534778101976-62847782c213?w=400&h=400&fit=crop',
    isBestSeller: false,
    calories: '95 kcal',
    prepTime: '4-5 دقائق',
    desc: 'توازن دقيق 1:1 بين الإسبريسو المركز والحليب المبخر بدرجة حرارة معتدلة.',
    descEn: 'Equal 1:1 balance of espresso and warm steamed milk.',
    customColor: '#b96d3c',
    customFont: 'Cairo',
  },
  {
    id: 'prod-5',
    cafeId: 'cafe_1',
    name: 'كوكيز شوكولاتة بلجيكية',
    nameEn: 'Belgian Chocolate Cookies',
    category: 'مخبوزات وحلويات',
    categoryEn: 'Bakery & Sweets',
    price: '35 ج.م',
    priceVal: 35.0,
    costVal: 12.0,
    stock: true,
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1499636136210-6f4ee915583e?w=400&h=400&fit=crop',
    isBestSeller: false,
    calories: '280 kcal',
    prepTime: '2-3 دقائق',
    desc: 'كوكيز طازجة دافئة محشوة بقطع شوكولاتة بلجيكية داكنة.',
    descEn: 'Warm freshly baked cookie loaded with rich Belgian dark chocolate chunks.',
    customColor: '#b96d3c',
    customFont: 'Cairo',
  },
  {
    id: 'prod-6',
    cafeId: 'cafe_1',
    name: 'كرواسون زبدة فرنسي',
    nameEn: 'French Butter Croissant',
    category: 'مخبوزات وحلويات',
    categoryEn: 'Bakery & Sweets',
    price: '40 ج.م',
    priceVal: 40.0,
    costVal: 14.0,
    stock: true,
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=400&h=400&fit=crop',
    isBestSeller: false,
    calories: '260 kcal',
    prepTime: '2-3 دقائق',
    desc: 'كرواسون مقرمش وهش ومخبوز يومياً بأجود أنواع الزبدة الفرنسية.',
    descEn: 'Flaky crisp artisanal croissant baked fresh with pure French butter.',
    customColor: '#b96d3c',
    customFont: 'Cairo',
  },
  {
    id: 'prod-7',
    cafeId: 'cafe_1',
    name: 'كولد برو منقوع 18 ساعة',
    nameEn: '18-Hour Slow Cold Brew',
    category: 'مشروبات باردة',
    categoryEn: 'Cold Drinks',
    price: '88 ج.م',
    priceVal: 88.0,
    costVal: 28.0,
    stock: true,
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1517256064527-09c73fc73e38?w=400&h=400&fit=crop',
    isBestSeller: false,
    calories: '5 kcal',
    prepTime: '2-3 دقائق',
    desc: 'قهوة منقوعة على البارد ببطء لمدة 18 ساعة لنكهة شوكولاتية ناعمة مع صفر مرارة.',
    descEn: 'Slow-steeped cold brew for 18 hours with rich chocolate undertones.',
    customColor: '#b96d3c',
    customFont: 'Cairo',
  },
  {
    id: 'prod-8',
    cafeId: 'cafe_1',
    name: 'ماتشا لاتيه سيريمونيال',
    nameEn: 'Ceremonial Matcha Latte',
    category: 'مشروبات باردة',
    categoryEn: 'Cold Drinks',
    price: '85 ج.م',
    priceVal: 85.0,
    costVal: 30.0,
    stock: true,
    isAvailable: true,
    image: 'https://images.unsplash.com/photo-1536256263959-770b48d82b0a?w=400&h=400&fit=crop',
    isBestSeller: false,
    calories: '150 kcal',
    prepTime: '4-5 دقائق',
    desc: 'بودرة ماتشا يابانية فاخرة مخفوقة يدوياً مع حليب الشوفان أو الحليب الطازج.',
    descEn: 'Pure Japanese ceremonial grade matcha whisked with fresh or oat milk.',
    customColor: '#b96d3c',
    customFont: 'Cairo',
  },
];

const DEFAULT_DB = {
  cafes: {
    cafe_1: {
      id: 'cafe_1',
      name: 'مقهى الزيتون',
      nameEn: 'Zeitoun Specialty Coffee',
      category: 'قهوة مختصة ومخبوزات',
      categoryEn: 'Specialty Coffee & Bakery',
      location: 'شارع الاستاد، كفر الشيخ',
      phone: '01012345671',
      ownerName: 'طارق عبد الله (كابتن طارق)',
      branchName: 'فرع كفر الشيخ (شارع الجيش)',
      rating: 4.9,
      reviewsCount: 142,
      distance: '800 متر',
      requiredOrdersForReward: 6,
      activeOffer: 'خصم 20% على المشروبات الباردة',
      activeOfferDetails: 'سارٍ على جميع أصناف السبانش لاتيه والكولد برو عند الدفع كاش أو الاستلام من الفرع.',
      image: 'https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=700&auto=format&fit=crop&q=80',
      logo: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=200&auto=format&fit=crop&q=80',
      gallery: [
        'https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=800&auto=format&fit=crop&q=80',
        'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?w=800&auto=format&fit=crop&q=80',
        'https://images.unsplash.com/photo-1442512595331-e89e73853f31?w=800&auto=format&fit=crop&q=80',
        'https://images.unsplash.com/photo-1517256064527-09c73fc73e38?w=800&auto=format&fit=crop&q=80',
      ],
      status: {
        isOpen: true,
        stateKey: 'open',
        label: 'مفتوح لاستقبال الطلبات',
        note: 'الشيفت يسير بانتظام واستقبال الطلبات متاح لجميع العملاء.',
        badgeColor: '#4b9a73',
      },
      branding: {
        primaryColor: '#b96d3c',
        fontFamily: 'Cairo',
        fontFamilyEn: 'Plus Jakarta Sans',
        coverImage: 'https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=700&auto=format&fit=crop&q=80',
        logoImage: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=200&auto=format&fit=crop&q=80',
        headlineAr: 'مقهى الزيتون · تجربة القهوة الحرفية',
        headlineEn: 'Zeitoun Specialty Coffee · Artisanal Craft',
        taglineAr: 'قهوة مختصة، أجواء دافئة، وحبوب طازجة محمصة بعناية فائقة.',
        taglineEn: 'Specialty coffee, warm atmosphere & finely roasted beans.',
      },
      menu: DEFAULT_PRODUCTS_CAFE_1,
      orders: [],
      offers: [
        {
          id: 'offer-1',
          cafeId: 'cafe_1',
          code: 'COLD20',
          title: 'خصم 20% على المشروبات الباردة',
          titleEn: '20% Off Cold Beverages',
          desc: 'سارٍ على السبانش لاتيه والكولد برو والماتشا المثلجة.',
          descEn: 'Valid on Spanish latte, cold brew and iced matcha.',
          requiredCups: 0,
          discountType: 'percentage',
          discountValue: 20.0,
          isActive: true,
          createdAt: new Date().toISOString(),
        },
        {
          id: 'offer-2',
          cafeId: 'cafe_1',
          code: 'FREE6TH',
          title: 'الكوب السادس هدية مجانية',
          titleEn: '6th Cup On The House',
          desc: 'اجمع 5 أختام واستمتع بمشروبك المفضل مجاناً.',
          descEn: 'Collect 5 stamps and enjoy your favorite coffee free.',
          requiredCups: 6,
          discountType: 'freeItem',
          discountValue: 100.0,
          isActive: true,
          createdAt: new Date().toISOString(),
        },
      ],
      customers: [
        {
          id: 'cust-1',
          name: 'أحمد محمود',
          nameEn: 'Ahmed Mahmoud',
          phone: '01012345678',
          segmentKey: 'vip',
          segment: '👑 عميل دائم (VIP)',
          orders: 14,
          stampsCount: 4,
          totalSpent: 1240.0,
          spent: '1,240 ج.م',
          fav: 'سبانش لاتيه مثلج',
          lastVisit: 'اليوم',
          discount: 'خصم 15٪',
        },
        {
          id: 'cust-2',
          name: 'مريم حسن',
          nameEn: 'Mariam Hassan',
          phone: '01011223344',
          segmentKey: 'returning',
          segment: '🔄 عميل متكرر',
          orders: 8,
          stampsCount: 2,
          totalSpent: 790.0,
          spent: '790 ج.م',
          fav: 'فلات وايت أرتيزان',
          lastVisit: 'اليوم',
          discount: 'لا يوجد',
        },
      ],
    },
    cafe_2: {
      id: 'cafe_2',
      name: 'كافيه أروما (Aroma)',
      nameEn: 'Aroma Coffee Lab',
      category: 'إسبريسو بار ومثلجات',
      categoryEn: 'Espresso Bar & Gelato',
      location: 'حي الجامعة، كفر الشيخ',
      phone: '01011112222',
      ownerName: 'م. محمد',
      branchName: 'فرع الجامعة',
      rating: 4.7,
      reviewsCount: 98,
      distance: '1.4 كم',
      requiredOrdersForReward: 5,
      activeOffer: 'كوبون مجاني بعد 5 أكواب',
      activeOfferDetails: 'اطلب 5 مرات واستلم مشروبك السادس مجاناً تماماً من اختيارك.',
      image: 'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?w=700&auto=format&fit=crop&q=80',
      logo: 'https://images.unsplash.com/photo-1534778101976-62847782c213?w=200&auto=format&fit=crop&q=80',
      gallery: [
        'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?w=800&auto=format&fit=crop&q=80',
      ],
      status: {
        isOpen: true,
        stateKey: 'open',
        label: 'مفتوح لاستقبال الطلبات',
        note: 'أهلاً بكم في كافيه أروما',
        badgeColor: '#4b9a73',
      },
      branding: {
        primaryColor: '#2e6b52',
        fontFamily: 'Tajawal',
        coverImage: 'https://images.unsplash.com/photo-1501339847302-ac426a4a7cbb?w=700&auto=format&fit=crop&q=80',
        logoImage: 'https://images.unsplash.com/photo-1534778101976-62847782c213?w=200&auto=format&fit=crop&q=80',
      },
      menu: [
        {
          id: 'p2_1',
          cafeId: 'cafe_2',
          name: 'كورتادو سنجل أوريجن',
          nameEn: 'Single Origin Cortado',
          category: 'إسبريسو وحليب',
          price: '60 ج.م',
          priceVal: 60.0,
          stock: true,
          isAvailable: true,
          image: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=500&auto=format&fit=crop&q=80',
          desc: 'نسبة متوازنة 1:1 من الإسبريسو القوي والحليب الدافئ المبخر.',
        },
      ],
      orders: [],
      offers: [],
      customers: [],
    },
    cafe_3: {
      id: 'cafe_3',
      name: 'مقهى البلدة',
      nameEn: 'Balad Café & Lounge',
      category: 'قهوة عربية وشاي تركي',
      categoryEn: 'Arabic Coffee & Turkish Tea',
      location: 'شارع الجيش، كفر الشيخ',
      phone: '01022223333',
      ownerName: 'أ. محمود',
      branchName: 'الفرع الرئيسي',
      rating: 4.8,
      reviewsCount: 110,
      distance: '650 متر',
      requiredOrdersForReward: 6,
      activeOffer: 'خصم 15% على إجمالي الفاتورة',
      activeOfferDetails: 'خصم فوري عند تسجيل الرميات واستلام الطلب من الكافيه.',
      image: 'https://images.unsplash.com/photo-1442512595331-e89e73853f31?w=700&auto=format&fit=crop&q=80',
      logo: 'https://images.unsplash.com/photo-1511920170033-f8396924c348?w=200&auto=format&fit=crop&q=80',
      gallery: [],
      status: {
        isOpen: true,
        stateKey: 'open',
        label: 'مفتوح لاستقبال الطلبات',
        note: 'مقهى البلدة يرحب بكم دائماً',
        badgeColor: '#4b9a73',
      },
      branding: {
        primaryColor: '#8a4b27',
        fontFamily: 'Cairo',
      },
      menu: [],
      orders: [],
      offers: [],
      customers: [],
    },
    cafe_4: {
      id: 'cafe_4',
      name: 'روسترز هب (Roasters)',
      nameEn: 'Roasters Coffee Hub',
      category: 'محمصة قهوة مختصة وبارستا هب',
      categoryEn: 'Specialty Roastery & Barista Hub',
      location: 'شارع النبوي المهندس، كفر الشيخ',
      phone: '01033334444',
      ownerName: 'شريف كمال',
      branchName: 'الفرع التجاري',
      rating: 4.9,
      reviewsCount: 165,
      distance: '1.9 كم',
      requiredOrdersForReward: 6,
      activeOffer: 'عرض تحميص الأسبوع - عبوة بن مجانية',
      activeOfferDetails: 'اشترِ مشروبين مختصين واحصل على عينة بن 50 جرام مجاناً.',
      image: 'https://images.unsplash.com/photo-1511920170033-f8396924c348?w=700&auto=format&fit=crop&q=80',
      logo: 'https://images.unsplash.com/photo-1554118811-1e0d58224f24?w=200&auto=format&fit=crop&q=80',
      gallery: [],
      status: {
        isOpen: true,
        stateKey: 'open',
        label: 'مفتوح لاستقبال الطلبات',
        note: 'حبوب محمصة طازجة كل يوم',
        badgeColor: '#4b9a73',
      },
      branding: {
        primaryColor: '#c47d3d',
        fontFamily: 'Cairo',
      },
      menu: [],
      orders: [],
      offers: [],
      customers: [],
    },
  },
  meta: {
    lastUpdated: new Date().toISOString(),
    version: 1,
  },
};

// ============================================================================
// DATABASE MANAGER
// ============================================================================
let db = null;
let runtimeSnapshot = new Map();
let persistenceQueue = Promise.resolve();

async function getCustomerFromRequest(req, authService) {
  return authenticateCustomerRequest(req, authService, (customer) => recordCustomerPulse(customer.id));
}

function parseRequestCookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || '')
      .split(';')
      .map((part) => part.trim().split(/=(.*)/s).slice(0, 2))
      .filter(([key, value]) => key && value),
  );
}

async function getVerifiedPlatformAdmin(session) {
  if (!session || session.role !== 'platform_admin' || !session.sub) return null;
  const admin = await getCachedPlatformData(`admin_auth:${session.sub}`, 15, async () => {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT email, display_name AS "displayName", is_active AS "isActive", session_revoked_before AS "sessionRevokedBefore"
      FROM platform_admin_accounts WHERE id = $1 LIMIT 1
    `, session.sub);
    return rows[0] || null;
  });
  if (!admin?.isActive) return null;
  if (admin.sessionRevokedBefore && session.iat < Math.ceil(new Date(admin.sessionRevokedBefore).getTime() / 1000)) {
    return null;
  }
  return admin;
}

async function loadDb() {
  if (STORAGE_DRIVER === 'postgres') {
    const loaded = await readRuntimeState();
    if (Object.keys(loaded?.state?.cafes || {}).length === 0) {
      throw new Error('PostgreSQL application state is empty; import the documented initial data before startup.');
    }
    db = loaded.state;
    runtimeSnapshot = loaded.snapshot;
    return db;
  }
  try {
    if (fs.existsSync(DB_FILE)) {
      const content = fs.readFileSync(DB_FILE, 'utf-8');
      db = JSON.parse(content);
      return db;
    }
  } catch (err) {
    console.error('Error reading db.json, using seed:', err);
  }
  db = JSON.parse(JSON.stringify(DEFAULT_DB));
  return db;
}

async function saveSingleOrderRecord(cafeId, order, { expectedState } = {}) {
  if (STORAGE_DRIVER !== 'postgres') {
    await saveDb();
    return null;
  }
  const recordId = `${cafeId}:${String(order.id)}`;
  const stablePosition = Number.isFinite(Date.parse(order?.createdAt)) ? -Date.parse(order.createdAt) : 0;
  const payload = { position: stablePosition, value: JSON.parse(JSON.stringify(order)) };
  const outboxPayload = createOrderOutboxPayload({
    cafeId,
    action: 'order_status_updated',
    order: JSON.parse(JSON.stringify(order)),
    statusChanged: expectedState !== undefined ? expectedState !== order.state : true,
    origin: API_INSTANCE_ID,
  });
  outboxPayload.orderId = order.id;
  outboxPayload.previousState = expectedState || null;
  outboxPayload.state = order.state;
  outboxPayload.status = order.status;

  const outboxSeq = await prisma.$transaction(async (tx) => {
    const currentRows = await tx.$queryRawUnsafe(
      'SELECT status FROM orders WHERE id = $1 AND "cafeId" = $2 FOR UPDATE', String(order.id), String(cafeId),
    );
    if (!currentRows.length) throw Object.assign(new Error(`Relational order ${order.id} is missing for cafe ${cafeId}.`), { statusCode: 404 });
    if (expectedState !== undefined && currentRows[0].status !== expectedState) {
      throw Object.assign(new Error('تم تحديث حالة الطلب من جهاز آخر. حدّث قائمة الطلبات وحاول مرة أخرى.'), { statusCode: 409 });
    }
    await tx.runtimeRecord.upsert({
      where: { collection_recordId: { collection: 'orders', recordId } },
      create: { collection: 'orders', recordId, payload, updatedAt: new Date() },
      update: { payload, updatedAt: new Date() },
    });
    const orderRowsUpdated = await tx.$executeRawUnsafe(
      'UPDATE orders SET status = $1, "updatedAt" = NOW() WHERE id = $2 AND "cafeId" = $3',
      order.state || order.status,
      String(order.id),
      String(cafeId),
    );
    if (orderRowsUpdated !== 1) throw new Error(`Relational order ${order.id} is missing for cafe ${cafeId}.`);
    return insertOutboxEvent(tx, {
      eventType: 'order.updated',
      aggregateId: String(order.id),
      priority: JOB_PRIORITY.cafe_owner,
      payload: outboxPayload,
    });
  });
  await publishCommittedEvent({ ...(outboxSeq ? { sseId: outboxSeq } : {}), eventType: 'order.updated', ...outboxPayload })
    .catch((err) => console.warn('Order status committed; event will retry through the outbox:', err.message));
  if (runtimeSnapshot && typeof runtimeSnapshot.set === 'function') {
    runtimeSnapshot.set(`orders\u0000${recordId}`, payload);
  }
  return outboxSeq;
}

async function findExistingOrderByIdempotencyKey(queryable, cafeId, idempotencyKey, {
  expectedCustomerId = null,
  expectedCustomerPhone = null,
  isPosOrder = false,
} = {}) {
  if (!idempotencyKey) return null;
  const existingRows = await queryable.$queryRawUnsafe(
    `SELECT o.id, o."cafeId", o."customerName", o."customerPhone", o."customerNotes", o.total,
            o.subtotal, o.discount, o."offerId", o."offerCode", o."orderType", o."paymentMethod",
            o.status, o."createdAt", r.payload
     FROM orders o LEFT JOIN runtime_records r
       ON r.collection = 'orders' AND r.record_id = (o."cafeId" || ':' || o.id)
     WHERE o."cafeId" = $1 AND o."idempotencyKey" = $2 LIMIT 1`,
    cafeId, idempotencyKey,
  );
  if (!existingRows.length) return null;
  const row = existingRows[0];
  const existingOrder = row.payload?.value || {
    id: row.id, cafeId: row.cafeId, customerName: row.customerName, customer: row.customerName,
    customerPhone: row.customerPhone || '', customerNotes: row.customerNotes || '',
    amount: Number(row.total || 0), subtotal: Number(row.subtotal || 0), discount: Number(row.discount || 0),
    offerId: row.offerId, offerCode: row.offerCode, orderType: row.orderType,
    paymentMethod: row.paymentMethod, state: row.status, createdAt: row.createdAt,
  };
  if (!isPosOrder && expectedCustomerId) {
    const owned = isCustomerOrderOwnedBy(existingOrder, {
      id: expectedCustomerId,
      phoneNumber: expectedCustomerPhone || '',
    });
    if (!owned) {
      throw Object.assign(new Error('معرّف الطلب مستخدم بالفعل. يرجى إعادة المحاولة.'), { statusCode: 409 });
    }
  }
  return {
    duplicate: true,
    order: existingOrder,
  };
}

async function persistNewOrderAtomically(cafeId, order, {
  personalDiscountId = null,
  stampRedemption = null,
  loyaltyRedemption = null,
  offerMaxUses = 0,
  offerMaxPerUser = 0,
  enforceSingleActiveOrder = true,
  billingContract: prefetchedBillingContract = null,
  expectedCustomerId = null,
  expectedCustomerPhone = null,
  isPosOrder = false,
} = {}) {
  await ensureCafeCustomersSchema(prisma);
  const recordId = `${cafeId}:${String(order.id)}`;
  const stablePosition = Number.isFinite(Date.parse(order?.createdAt)) ? -Date.parse(order.createdAt) : 0;
  const payload = { position: stablePosition, value: JSON.parse(JSON.stringify(order)) };
  let outboxSeq = null;
  let persistenceResult;
  try {
    persistenceResult = await prisma.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))::text AS acquired', String(cafeId), String(order.idempotencyKey || order.id),
      );
      const existingMatch = await findExistingOrderByIdempotencyKey(tx, cafeId, order.idempotencyKey, {
        expectedCustomerId,
        expectedCustomerPhone,
        isPosOrder,
      });
      if (existingMatch) return existingMatch;
      await assertSingleActiveOrderAtomically(tx, {
        customerPhone: order.customerPhone,
        enforceSingleActiveOrder,
      });
    await assertOfferUsageLimitsAtomically(tx, {
      cafeId,
      offerId: order.offerId,
      customerPhone: order.customerPhone,
      offerMaxUses,
      offerMaxPerUser,
    });
    if (personalDiscountId) {
      const consumed = await consumeCustomerPersonalDiscount(tx, cafeId, personalDiscountId);
      if (!consumed) throw Object.assign(new Error('تم استهلاك الحد الأقصى لاستخدام هذا الخصم الخاص.'), { statusCode: 409 });
    }
    let redeemedLoyaltyInfo = null;
    if (loyaltyRedemption) {
      redeemedLoyaltyInfo = await redeemLoyaltyRewardAtomically(tx, {
        cafeId,
        phoneVariants: loyaltyRedemption.phoneVariants,
        program: loyaltyRedemption.program,
        orderId: order.id,
      });
    } else if (stampRedemption) {
      const redeemedRows = await tx.$queryRawUnsafe(
        `UPDATE customers
         SET "stampsCount" = "stampsCount" - $3, "updatedAt" = NOW()
         WHERE "cafeId" = $1 AND phone = ANY($2::text[]) AND "stampsCount" >= $3
         RETURNING id`,
        cafeId, stampRedemption.phoneVariants, stampRedemption.requiredCups,
      );
      if (!redeemedRows.length) {
        throw Object.assign(new Error(`يتطلب هذا العرض ${stampRedemption.requiredCups} أختام ولاء للاستفادة منه.`), { statusCode: 400 });
      }
    }
    const earnStampsForThisOrder = (loyaltyRedemption || stampRedemption) ? 0 : 1;
    await tx.$executeRawUnsafe(
      `INSERT INTO orders (
        id, "cafeId", "customerName", "customerPhone", "customerNotes", total, subtotal,
        discount, "offerId", "offerCode", "idempotencyKey", "orderType", "paymentMethod",
        status, loyalty_program_id, loyalty_stamps_redeemed, "createdAt", "updatedAt"
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::timestamp,$17::timestamp)`,
      order.id, cafeId, order.customerName, order.customerPhone || null, order.customerNotes || null,
      Number(order.amount || 0), Number(order.subtotal || 0), Number(order.discount || 0),
      order.offerId || '', order.offerCode || '', order.idempotencyKey || null,
      order.orderType || 'pickup', order.paymentMethod || 'cash', order.state || 'new',
      loyaltyRedemption?.program?.id || null,
      redeemedLoyaltyInfo ? Number(redeemedLoyaltyInfo.redeemedStamps || 0) : 0,
      order.createdAt,
    );
    const orderItemRows = (order.itemsDetails || []).map((item, index) => {
      const quantity = Math.max(1, Number(item.quantity) || 1);
      const unitPrice = Math.max(0, Number(item.unitPrice) || 0);
      const listUnitPrice = Math.max(0, Number(item.listUnitPrice ?? item.unitPrice) || 0);
      const productDiscount = Math.max(0, Number(item.productDiscount) || 0);
      const costUnitPrice = item.costUnitPrice !== undefined && item.costUnitPrice !== null && Number.isFinite(Number(item.costUnitPrice))
        ? Number(item.costUnitPrice)
        : null;
      return {
        id: `${order.id}_${index}_${randomUUID().slice(0, 8)}`,
        orderId: order.id,
        productId: item.productId || null,
        name: item.name || item.nameAr || 'منتج',
        quantity,
        unitPrice,
        selectedSize: item.selectedSize || null,
        listUnitPrice,
        productDiscount,
        costUnitPrice,
        lineTotal: Math.round(unitPrice * quantity * 100) / 100,
        metadata: {
          name: item.name || item.nameAr || '',
          nameEn: item.nameEn || '',
          category: item.category || '',
          emoji: item.emoji || '☕',
          selectedSize: item.selectedSize || '',
          selectedAddOns: Array.isArray(item.selectedAddOns) ? item.selectedAddOns : [],
          selectedSweetness: item.selectedSweetness || '',
          notes: typeof item.notes === 'string' ? item.notes : '',
        },
      };
    });
    if (orderItemRows.length) {
      await tx.$executeRawUnsafe(
        `INSERT INTO order_items (
          id, "orderId", "productId", name, quantity, "unitPrice", "selectedSize",
          "listUnitPrice", "productDiscount", "costUnitPrice", "lineTotal", metadata
        )
        SELECT x.id, x."orderId", x."productId", x.name, x.quantity, x."unitPrice", x."selectedSize",
               x."listUnitPrice", x."productDiscount", x."costUnitPrice", x."lineTotal", COALESCE(x.metadata, '{}'::jsonb)
        FROM jsonb_to_recordset($1::jsonb) AS x(
          id text,
          "orderId" text,
          "productId" text,
          name text,
          quantity integer,
          "unitPrice" double precision,
          "selectedSize" text,
          "listUnitPrice" double precision,
          "productDiscount" double precision,
          "costUnitPrice" double precision,
          "lineTotal" double precision,
          metadata jsonb
        )`,
        JSON.stringify(orderItemRows),
      );
    }
    await upsertProductDailyStats(tx, cafeId, new Date(order.createdAt).toISOString().slice(0, 10), order.itemsDetails || []);
    const customerUpdated = await upsertCafeCustomerFromOrder(tx, {
      cafeId,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      totalAmount: Number(order.amount || 0),
      favoriteItem: order.itemsDetails?.[0]?.name || '',
      earnStamps: earnStampsForThisOrder,
    });
    if (earnStampsForThisOrder > 0 && customerUpdated?.id) {
      await recordLoyaltyLedgerEntry(tx, {
        cafeId,
        customerId: customerUpdated.id,
        orderId: order.id,
        eventType: 'earn_order',
        deltaStamps: earnStampsForThisOrder,
        note: 'Order stamp recorded',
      });
    }
    const orderStatDate = order.date || new Date(order.createdAt).toISOString().split('T')[0];
    let billingContract = prefetchedBillingContract;
    if (!billingContract) {
      const billingContracts = await tx.$queryRawUnsafe(
        `SELECT commission_bps, fixed_fee_per_order_piasters
         FROM cafe_billing_contracts
         WHERE cafe_id = $1 AND (effective_to IS NULL OR effective_to >= CURRENT_DATE)
         ORDER BY updated_at DESC NULLS LAST, created_at DESC LIMIT 1`,
        cafeId,
      );
      const row = billingContracts[0];
      billingContract = {
        commissionBps: row?.commission_bps !== undefined && row?.commission_bps !== null ? Number(row.commission_bps) : 0,
        fixedFeePiasters: String(row?.fixed_fee_per_order_piasters ?? 0),
      };
    }
    const fixedPiasters = BigInt(billingContract.fixedFeePiasters ?? 0);
    const effectiveBps = Number(billingContract.commissionBps ?? 0);
    const totalOrderAmt = Number(order.amount || 0);
    const commPiasters = BigInt(Math.round((totalOrderAmt * (effectiveBps / 10000)) * 100));
    const grossPiasters = BigInt(Math.round(totalOrderAmt * 100));
    await tx.$executeRawUnsafe(
      `INSERT INTO cafe_daily_stats (id, cafe_id, stat_date, orders_count, gross_sales_piasters, commission_piasters, fixed_fees_piasters)
       VALUES ($1, $2, $3::date, 1, $4, $5, $6)
       ON CONFLICT (cafe_id, stat_date) DO UPDATE SET
         orders_count = cafe_daily_stats.orders_count + 1,
         gross_sales_piasters = cafe_daily_stats.gross_sales_piasters + $4,
         commission_piasters = cafe_daily_stats.commission_piasters + $5,
         fixed_fees_piasters = cafe_daily_stats.fixed_fees_piasters + $6`,
      `stat_${cafeId}_${orderStatDate}`,
      cafeId,
      orderStatDate,
      grossPiasters,
      commPiasters,
      fixedPiasters,
    );
    await tx.runtimeRecord.upsert({
      where: { collection_recordId: { collection: 'orders', recordId } },
      create: { collection: 'orders', recordId, payload, updatedAt: new Date() },
      update: { payload, updatedAt: new Date() },
    });
    outboxSeq = await insertOutboxEvent(tx, {
      eventType: 'order.created',
      aggregateId: String(order.id),
      priority: JOB_PRIORITY.cafe_owner,
      payload: createOrderOutboxPayload({ cafeId, action: 'new_order', order, origin: API_INSTANCE_ID }),
    });
    return { duplicate: false, order, customerUpdated, redeemedLoyaltyInfo };
  }, { maxWait: 10000, timeout: 15000 });
  } catch (err) {
    const isUniqueViolation = err?.meta?.code === '23505' || err?.code === 'P2002' || err?.code === '23505';
    if (isUniqueViolation && order.idempotencyKey) {
      const existingMatch = await findExistingOrderByIdempotencyKey(prisma, cafeId, order.idempotencyKey, {
        expectedCustomerId,
        expectedCustomerPhone,
        isPosOrder,
      });
      if (existingMatch) return existingMatch;
    }
    throw err;
  }
  if (persistenceResult.duplicate) return persistenceResult;
  runtimeSnapshot.set(`orders\u0000${recordId}`, payload);
  await publishCommittedEvent({
    ...(outboxSeq ? { sseId: outboxSeq } : {}),
    eventType: 'order.created',
    ...createOrderOutboxPayload({ cafeId, action: 'new_order', order, origin: API_INSTANCE_ID }),
  })
    .catch((err) => console.warn('Order committed; event will retry through the outbox:', err.message));
  return { ...persistenceResult, outboxSeq };
}

function saveDb(jobPriority = JOB_PRIORITY.cafe_owner) {
  const write = persistenceQueue.then(async () => {
    try {
      db.meta = {
        lastUpdated: new Date().toISOString(),
        version: (db.meta?.version || 1) + 1,
      };
      if (STORAGE_DRIVER === 'postgres') {
        runtimeSnapshot = await writeRuntimeState(db, runtimeSnapshot, jobPriority);
      } else {
        fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
        fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
      }
    } catch (err) {
      console.error(`Error saving ${STORAGE_DRIVER} state:`, err);
      throw err;
    }
  });
  persistenceQueue = write.catch(() => {});
  return write;
}

// ============================================================================
// REALTIME SERVER-SENT EVENTS (SSE) BROADCASTER
// ============================================================================
const sseClients = new Map();

function markSseSeqSent(clientContext, seq) {
  if (!seq || !clientContext?.sentEventSeqs) return;
  if (clientContext.sentEventSeqs.size >= 2000) {
    const oldest = clientContext.sentEventSeqs.values().next().value;
    if (oldest !== undefined) clientContext.sentEventSeqs.delete(oldest);
  }
  clientContext.sentEventSeqs.add(seq);
}

async function addSseClient(req, res, context) {
  if (sseClients.size >= MAX_SSE_CLIENTS) return sendJson(res, 503, { success: false, error: 'Live update capacity reached. Retry shortly.' });
  const requestUrl = new URL(req.url || '/api/events', 'http://localhost');
  const rawLastEventId = req.headers['last-event-id'] ?? requestUrl.searchParams.get('lastEventId');
  const rawLastEventTimestamp = req.headers['x-last-event-timestamp'] ?? requestUrl.searchParams.get('lastEventTs');
  const parsedLastEvent = parseLastEventId(rawLastEventId);
  const parsedLastEventTs = parseLastEventTimestamp(rawLastEventTimestamp);
  const hasReplayCursor = parsedLastEvent.present || parsedLastEventTs.present;

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });

  const clientContext = {
    ...context,
    replaying: hasReplayCursor,
    pendingLiveEvents: [],
    sentEventSeqs: new Set(),
  };
  sseClients.set(res, clientContext);

  res.on('close', () => {
    sseClients.delete(res);
  });

  res.write(formatSseMessage({
    data: { type: 'connected', cafeId: context.cafeId || null, time: new Date().toISOString() },
  }));

  // Fresh connection with no Last-Event-ID or timestamp: start live immediately without resync.
  if (!hasReplayCursor) {
    return;
  }

  const flushPendingLive = () => {
    clientContext.replaying = false;
    const queued = clientContext.pendingLiveEvents.splice(0);
    for (const item of queued) {
      if (!sseClients.has(res) || res.destroyed || res.writableEnded) break;
      if (item.sseId && clientContext.sentEventSeqs.has(item.sseId)) {
        continue;
      }
      res.write(formatSseMessage({ id: item.sseId, data: item.serialized }));
      markSseSeqSent(clientContext, item.sseId);
    }
  };

  try {
    if (parsedLastEvent.present && !parsedLastEvent.valid) {
      res.write(formatSseMessage({
        event: 'resync',
        data: {
          type: 'resync',
          action: 'resync',
          reason: 'invalid_last_event_id',
          lastEventId: String(Array.isArray(rawLastEventId) ? rawLastEventId[0] : rawLastEventId).trim(),
          time: new Date().toISOString(),
        },
      }));
      flushPendingLive();
      return;
    }

    if (parsedLastEventTs.present && !parsedLastEventTs.valid) {
      res.write(formatSseMessage({
        event: 'resync',
        data: {
          type: 'resync',
          action: 'resync',
          reason: 'invalid_last_event_timestamp',
          lastEventId: parsedLastEvent.seq || null,
          time: new Date().toISOString(),
        },
      }));
      flushPendingLive();
      return;
    }

    if (STORAGE_DRIVER !== 'postgres') {
      res.write(formatSseMessage({
        event: 'resync',
        data: {
          type: 'resync',
          action: 'resync',
          reason: 'outbox_unavailable',
          lastEventId: parsedLastEvent.seq || null,
          time: new Date().toISOString(),
        },
      }));
      flushPendingLive();
      return;
    }

    const replay = await queryOutboxReplay(prisma, {
      lastEventHeader: rawLastEventId,
      lastEventTimestampHeader: rawLastEventTimestamp,
      windowMs: SSE_REPLAY_WINDOW_MS,
      overlapMs: SSE_REPLAY_OVERLAP_MS,
      maxEvents: SSE_REPLAY_MAX_EVENTS,
    });

    if (!sseClients.has(res) || res.destroyed || res.writableEnded) return;

    if (replay.mode === 'resync') {
      res.write(formatSseMessage({
        event: 'resync',
        data: {
          type: 'resync',
          action: 'resync',
          reason: replay.reason,
          lastEventId: replay.lastEventSeq,
          time: new Date().toISOString(),
        },
      }));
      flushPendingLive();
      return;
    }

    const authorizedEvents = filterAuthorizedReplayEvents(replay.events, clientContext, {
      maxPerConnection: SSE_REPLAY_MAX_EVENTS,
    });
    for (const item of authorizedEvents) {
      if (!sseClients.has(res) || res.destroyed || res.writableEnded) return;
      if (item.id && clientContext.sentEventSeqs.has(item.id)) continue;
      const { sseId: _ignoredSseId, eventId: _ignoredEventId, ...cleanPayload } = item.payload;
      const eventTimestamp = cleanPayload.createdAt || db?.meta?.lastUpdated || new Date().toISOString();
      const serialized = JSON.stringify({
        type: cleanPayload.type || cleanPayload.action || 'sync',
        version: db?.meta?.version || Date.now(),
        lastUpdated: eventTimestamp,
        createdAt: eventTimestamp,
        ...cleanPayload,
      });
      res.write(formatSseMessage({ id: item.id, data: serialized }));
      markSseSeqSent(clientContext, item.id);
    }

    flushPendingLive();
  } catch (error) {
    console.warn('SSE replay failed; requesting client resync:', error.message);
    if (!sseClients.has(res) || res.destroyed || res.writableEnded) return;
    res.write(formatSseMessage({
      event: 'resync',
      data: {
        type: 'resync',
        action: 'resync',
        reason: 'replay_error',
        lastEventId: parsedLastEvent.seq || null,
        time: new Date().toISOString(),
      },
    }));
    flushPendingLive();
  }
}

function broadcastSyncEvent(payload = {}) {
  const sseId = parseOutboxSeq(payload.sseId ?? payload.seq);
  const { sseId: _ignoredSseId, seq: _ignoredSeq, ...cleanPayload } = payload;
  const eventTimestamp = cleanPayload.createdAt || db?.meta?.lastUpdated || new Date().toISOString();
  const serialized = JSON.stringify({
    type: cleanPayload.type || cleanPayload.action || 'sync',
    version: db?.meta?.version || Date.now(),
    lastUpdated: eventTimestamp,
    createdAt: eventTimestamp,
    ...cleanPayload,
  });

  for (const [client, context] of sseClients) {
    if (!isSyncEventAuthorizedForContext(context, payload)) continue;
    if (context.replaying) {
      if (Array.isArray(context.pendingLiveEvents) && context.pendingLiveEvents.length < SSE_REPLAY_MAX_EVENTS) {
        context.pendingLiveEvents.push({ sseId, payload, serialized });
      }
      continue;
    }
    if (sseId && context.sentEventSeqs?.has(sseId)) {
      continue;
    }
    try {
      client.write(formatSseMessage({ id: sseId, data: serialized }));
      markSseSeqSent(context, sseId);
    } catch {
      sseClients.delete(client);
    }
  }
}

async function emitRealtimeEvent(payload = {}, {
  eventType = null,
  aggregateId = null,
  priority = JOB_PRIORITY.cafe_owner,
  publish = false,
} = {}) {
  let sseId = parseOutboxSeq(payload.sseId ?? payload.seq);
  if (!sseId && STORAGE_DRIVER === 'postgres') {
    try {
      sseId = await insertOutboxEvent(prisma, {
        eventType: eventType || payload.type || payload.action || 'sync.event',
        aggregateId: aggregateId || payload.cafeId || payload.orderId || payload.customerId || 'global',
        priority,
        payload: { ...payload, origin: payload.origin || API_INSTANCE_ID },
        markPublished: true,
      });
    } catch (error) {
      console.warn('Could not persist outbox replay event:', error.message);
    }
  }
  const enrichedPayload = sseId ? { ...payload, sseId } : payload;
  broadcastSyncEvent(enrichedPayload);
  if (publish) {
    void publishCommittedEvent({ ...enrichedPayload, origin: API_INSTANCE_ID }).catch(() => {});
  }
  return sseId;
}

async function drainSseClients(signal = 'SIGTERM') {
  const retryMs = SSE_SHUTDOWN_RETRY_MS;
  const reconnectFrame = formatSseMessage({
    retry: retryMs,
    event: 'reconnect',
    data: {
      type: 'reconnect',
      action: 'reconnect',
      reason: 'server_shutdown',
      signal,
      retryMs,
      time: new Date().toISOString(),
    },
  });
  const clients = [...sseClients.keys()];
  console.log(JSON.stringify({
    event: 'api.sse.shutdown_drain',
    timestamp: new Date().toISOString(),
    signal,
    pid: process.pid,
    clientCount: clients.length,
    retryMs,
    shutdownTimeoutMs: SHUTDOWN_TIMEOUT_MS,
  }));

  await Promise.allSettled(clients.map((client, index) => new Promise((resolve) => {
    sseClients.delete(client);
    if (client.destroyed || client.writableEnded) {
      resolve();
      return;
    }
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(guardTimer);
      resolve();
    };
    const guardTimer = setTimeout(() => {
      try {
        client.destroy();
      } catch {}
      finish();
    }, 1_500);
    guardTimer.unref?.();

    const closeAfterFlush = () => {
      console.log(JSON.stringify({
        event: 'api.sse.reconnect_sent',
        timestamp: new Date().toISOString(),
        signal,
        clientIndex: index,
        retryMs,
      }));
      const socket = client.socket;
      const logClosed = () => {
        console.log(JSON.stringify({
          event: 'api.sse.socket_closed',
          timestamp: new Date().toISOString(),
          signal,
          clientIndex: index,
        }));
        finish();
      };
      if (socket) {
        socket.once('close', logClosed);
      } else {
        client.once('close', logClosed);
      }
      client.once('finish', () => {
        try {
          socket?.end();
        } catch {}
      });
      client.end();
    };

    try {
      client.write(reconnectFrame, closeAfterFlush);
    } catch {
      try {
        client.destroy();
      } catch {}
      finish();
    }
  })));
}

const realtimeRedisSubscriber = subscribeCommittedEvents(async (event) => {
  if (event.cafeId && event.origin !== API_INSTANCE_ID) {
    invalidateCafesDirectoryCache();
    void invalidateCatalogCache([event.cafeId]);
    const cachedCafe = db?.cafes?.[event.cafeId];
    if (cachedCafe && event.order?.id) {
      cachedCafe.orders = Array.isArray(cachedCafe.orders) ? cachedCafe.orders : [];
      const orderIndex = cachedCafe.orders.findIndex((order) => order.id === event.order.id);
      if (orderIndex >= 0) cachedCafe.orders[orderIndex] = event.order;
      else cachedCafe.orders.unshift(event.order);
    }
    if (STORAGE_DRIVER === 'postgres' && event.action !== 'new_order' && event.action !== 'order_status_updated') {
      try {
        const [coreRow, catalog, appearance] = await Promise.all([
          prisma.runtimeRecord.findUnique({ where: { collection_recordId: { collection: 'cafes', recordId: event.cafeId } } }),
          readNormalizedCatalog(prisma, [event.cafeId]),
          readNormalizedAppearance(prisma, [event.cafeId]),
        ]);
        if (coreRow?.payload) {
          const prior = db?.cafes?.[event.cafeId] || { orders: [], offers: [], customers: [] };
          db.cafes[event.cafeId] = {
            ...prior,
            ...coreRow.payload,
            menu: catalog.get(event.cafeId) || [],
            branding: appearance.get(event.cafeId) || coreRow.payload.branding || {},
          };
        }
      } catch (error) {
        console.warn('Could not refresh committed cafe state from PostgreSQL:', error.message);
      }
    }
  }
  if (event.cafeId && (event.state === 'done' || event.state === 'rejected' || event.action === 'order_status_updated' || event.action === 'new_order' || event.eventType === 'order.updated' || event.eventType === 'order.created')) {
    void invalidateCafeReportsCache(event.cafeId);
  }
  if (event.type === 'app_config_updated' && event.origin !== API_INSTANCE_ID) {
    void invalidateStudioCache();
    if (['cafe_suspended', 'cafe_reactivated', 'cafe_deleted'].includes(event.action)) {
      if (event.cafeId) {
        delete db.cafes[event.cafeId];
        void invalidateCafeReportsCache(event.cafeId);
      }
      invalidateCafesDirectoryCache();
      invalidatePublicOffersCache();
    }
  }
  if (['offer_added', 'offer_updated', 'offer_toggled', 'offer_deleted'].includes(event.action) && event.origin !== API_INSTANCE_ID) {
    invalidatePublicOffersCache();
  }
  if (event.origin !== API_INSTANCE_ID) broadcastSyncEvent(event);
});

setInterval(() => {
  const nowSeconds = Math.floor(Date.now() / 1000);
  for (const [client, context] of sseClients) {
    if (context.expiresAt && context.expiresAt <= nowSeconds) {
      sseClients.delete(client);
      client.end();
      continue;
    }
    if (!client.write(`: heartbeat ${Date.now()}\n\n`)) {
      sseClients.delete(client);
      client.end();
    }
  }
}, 25_000).unref();

function parseJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      body += chunk;
      if (Buffer.byteLength(body) > maxBytes) {
        rejected = true;
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.resume();
      }
    });
    req.on('end', () => {
      if (rejected) return;
      if (!body.trim()) return resolve({});
      try {
        const parsed = JSON.parse(body);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(Object.assign(new Error('JSON body must be an object.'), { statusCode: 400 }));
          return;
        }
        resolve(parsed);
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

// ============================================================================
// ROUTER & HANDLERS
// ============================================================================
const server = http.createServer(async (req, res) => {
  const reqStart = process.hrtime.bigint();
  const origin = req.headers.origin;
  setCorsHeaders(res, origin, allowedOrigins);

  const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = reqUrl.pathname;
  const method = req.method;

  // Instant preflight handling for modern browser CORS
  if (method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Intercept response for DevOps APM telemetry
  const originalEnd = res.end;
  res.end = function (...args) {
    if (pathname !== '/api/platform/devops/telemetry') {
      const durationMs = Number(process.hrtime.bigint() - reqStart) / 1_000_000;
      try {
        recordDevopsRequest({
          method,
          pathname,
          statusCode: res.statusCode,
          durationMs,
          ip: resolveClientIp(req),
        });
      } catch {}
    }
    return originalEnd.apply(this, args);
  };
  if (pathname.startsWith('/api/owner/')) res.setHeader('Cache-Control', 'no-store');

  try {
    // Static uploads serving (non-blocking stat + ETag/304 + immutable CDN-friendly caching)
    if ((pathname.startsWith('/uploads/') || pathname.startsWith('/api/uploads/')) && (method === 'GET' || method === 'HEAD')) {
      const rawFilename = pathname.replace(/^\/(?:api\/)?uploads\//, '');
      const cleanFilename = path.basename(rawFilename);
      const filePath = path.join(process.cwd(), 'storage', 'uploads', cleanFilename);
      let stat;
      try {
        stat = await fs.promises.stat(filePath);
        if (!stat.isFile()) return sendJson(res, 404, { success: false, error: 'File not found' });
      } catch {
        return sendJson(res, 404, { success: false, error: 'File not found' });
      }
      const etag = `"${stat.size}-${Math.trunc(stat.mtimeMs)}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, {
          'ETag': etag,
          'Cache-Control': 'public, max-age=31536000, immutable',
        });
        res.end();
        return;
      }
      const ext = path.extname(cleanFilename).toLowerCase();
      const mimeTypes = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
      };
      const contentType = mimeTypes[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stat.size,
        'ETag': etag,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      });
      if (method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!res.headersSent) sendJson(res, 404, { success: false, error: 'File not found' });
        else res.end();
      });
      stream.pipe(res);
      return;
    }

    if (origin && !allowedOrigins.has(origin) && method !== 'GET' && method !== 'HEAD') {
      return sendJson(res, 403, { success: false, error: 'Origin not allowed' });
    }
    if (pathname.startsWith('/api/customer/auth/')) res.setHeader('Cache-Control', 'no-store');
    if (pathname === '/api/customer/auth/otp/request' && method === 'POST') {
      const body = await parseJsonBody(req);
      try {
        const blockCheck = await isCustomerPhoneBlocked(body?.phone);
        if (blockCheck.blocked) {
          return sendJson(res, 202, {
            success: true,
            data: { expiresInSeconds: 300, resendAfterSeconds: 60 },
            message: 'If this number can receive a verification code, it has been sent.',
          });
        }
        const data = await customerAuthService.requestLoginOtp({
          phone: body.phone,
          name: body.name,
          ip: resolveClientIp(req),
        });
        return sendJson(res, 202, {
          success: true,
          data,
          message: 'If this number can receive a verification code, it has been sent.',
        });
      } catch (error) {
        return sendCustomerAuthError(res, error);
      }
    }
    if (pathname === '/api/customer/auth/otp/verify' && method === 'POST') {
      const body = await parseJsonBody(req);
      try {
        const result = await customerAuthService.verifyLoginOtp({
          challengeId: body.challengeId,
          code: body.code,
          name: body.name,
          ip: resolveClientIp(req),
        });
        const blockCheck = await isCustomerPhoneBlocked(result?.user?.phoneNumber);
        if (blockCheck.blocked) {
          if (result?.token) {
            await customerAuthService.logoutCustomer(result.token).catch(() => {});
          }
          if (STORAGE_DRIVER === 'postgres' && result?.user?.id) {
            await prisma.$executeRawUnsafe(
              `UPDATE customer_accounts SET status = 'blocked', updated_at = NOW() WHERE id = $1`,
              result.user.id,
            ).catch(() => {});
          }
          return sendJson(res, 403, {
            success: false,
            error: 'تم إيقاف هذا الحساب من استخدام المنصة.',
          });
        }
        return sendJson(res, 200, {
          success: true,
          data: { token: result.token, customer: publicCustomer(result.user) },
        });
      } catch (error) {
        return sendCustomerAuthError(res, error);
      }
    }
    if (pathname === '/api/customer/auth/phone-change/request' && method === 'POST') {
      const customer = await getCustomerFromRequest(req, customerAuthService);
      if (!customer) return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
      const body = await parseJsonBody(req);
      try {
        const blockCheck = await isCustomerPhoneBlocked(body?.phone);
        if (blockCheck.blocked) {
          return sendJson(res, 403, { success: false, error: 'لا يمكن استخدام رقم الموبايل هذا.' });
        }
        const data = await customerAuthService.requestPhoneChangeOtp({
          customerId: customer.id,
          phone: body.phone,
          ip: resolveClientIp(req),
        });
        return sendJson(res, 202, {
          success: true,
          data,
          message: 'If this number can be verified, a code has been sent.',
        });
      } catch (error) {
        return sendCustomerAuthError(res, error);
      }
    }
    if (pathname === '/api/customer/auth/phone-change/verify' && method === 'POST') {
      const customer = await getCustomerFromRequest(req, customerAuthService);
      if (!customer) return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
      const body = await parseJsonBody(req);
      try {
        const result = await customerAuthService.verifyPhoneChangeOtp({
          customerId: customer.id,
          challengeId: body.challengeId,
          code: body.code,
          ip: resolveClientIp(req),
        });
        const postVerifyBlock = await isCustomerPhoneBlocked(result?.user?.phoneNumber);
        if (postVerifyBlock.blocked) {
          if (result?.token) {
            await customerAuthService.logoutCustomer(result.token).catch(() => {});
          }
          return sendJson(res, 403, {
            success: false,
            error: 'لا يمكن استخدام رقم الموبايل هذا.',
          });
        }
        return sendJson(res, 200, {
          success: true,
          data: { token: result.token, customer: publicCustomer(result.user) },
        });
      } catch (error) {
        return sendCustomerAuthError(res, error);
      }
    }
    if (pathname === '/api/customer/auth/session' && method === 'GET') {
      const customer = await getCustomerFromRequest(req, customerAuthService);
      if (!customer) return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
      return sendJson(res, 200, { success: true, data: { customer: publicCustomer(customer) } });
    }
    if (pathname === '/api/customer/auth/profile' && method === 'PUT') {
      const customer = await getCustomerFromRequest(req, customerAuthService);
      if (!customer) return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
      if (!await allowRate(req, `customer-profile-name:${customer.id}`, 5, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many profile updates. Try again shortly.' });
      }
      try {
        const body = await parseJsonBody(req, 2048);
        const updated = await customerAuthService.updateCustomerName(customer.id, body?.name);
        return sendJson(res, 200, { success: true, data: { customer: publicCustomer(updated), propagation: 'queued' } });
      } catch (error) {
        return sendCustomerAuthError(res, error);
      }
    }
    if (pathname === '/api/customer/auth/logout' && method === 'POST') {
      const token = getCustomerBearerToken(req);
      const body = await parseJsonBody(req);
      const deviceId = typeof body?.deviceId === 'string'
        ? body.deviceId.trim()
        : '';
      if (token) {
        await customerAuthService.logoutCustomer(
          token,
          CUSTOMER_PUSH_DEVICE_ID_PATTERN.test(deviceId) ? deviceId : null,
        );
      }
      return sendJson(res, 200, { success: true });
    }
    if (pathname === '/api/customer/auth/account' && method === 'DELETE') {
      if (!await allowRate(req, `customer-delete:${resolveClientIp(req)}`, 5, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many account deletion requests.' });
      }
      const customer = await getCustomerFromRequest(req, customerAuthService);
      if (!customer) return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
      await customerAuthService.deleteCustomerAccount(customer.id);
      return sendJson(res, 200, { success: true, message: 'Account deleted.' });
    }
    if (pathname.startsWith('/api/customer/marketing-preferences')
        || pathname.startsWith('/api/customer/favorite-cafes')
        || pathname.startsWith('/api/customer/marketing/')
        || pathname === '/api/customer/preferred-areas'
        || pathname === '/api/customer/preferred-area-offers'
        || pathname.startsWith('/api/customer/offers/nearby')
        || pathname === '/api/offers/nearby') {
      const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await parseJsonBody(req) : null;
      const handled = await handleCustomerMarketingRoute({
        req, res, pathname, method, body, customerAuthService,
        allowRate,
        marketingService: {
          ...customerMarketingService,
          listCafeCoordinates: () => platformMarketingService.listCafeCoordinates({ configuredOnly: true }),
          serveNearbyOffer: (customerId, cafeId) => platformMarketingService.serveNearbyOffer(customerId, cafeId),
        },
        sendJson,
      });
      if (handled !== null) return;
    }
    const sendJsonWithEtag = (payload, cacheControl) => {
      const etag = `"${createHash('sha1').update(JSON.stringify(payload.data ?? payload)).digest('hex').slice(0, 16)}"`;
      if (cacheControl) res.setHeader('Cache-Control', cacheControl);
      res.setHeader('ETag', etag);
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304);
        return res.end();
      }
      return sendJson(res, 200, payload);
    };
    if (method === 'GET') {
      const legalHtml = getPublicLegalPage(pathname);
      if (legalHtml) {
        if (!await allowRate(req, `public-legal:${resolveClientIp(req)}`, 120, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'Too many requests.' });
        }
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'SAMEORIGIN',
        });
        return res.end(legalHtml);
      }
    }
    if ((pathname === '/api/app-config' || pathname === '/api/customer/app-config') && method === 'GET') {
      if (!await allowRate(req, `app-config:${resolveClientIp(req)}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many app config requests.' });
      }
      try {
        const config = await getActiveAppConfig({ includeAllThemes: false });
        return sendJsonWithEtag({ success: true, data: config }, 'public, max-age=60, must-revalidate');
      } catch (err) {
        return sendJson(res, 500, { success: false, error: err.message || 'Failed to load app config' });
      }
    }
    if (pathname === '/api/public/nearby-cafes' && method === 'GET') {
      if (!await allowRate(req, `public-nearby-cafes:${resolveClientIp(req)}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many nearby cafe coordinate requests.' });
      }
      const coords = await getCachedPlatformData('marketing:cafe_coords:v1', 60, () =>
        platformMarketingService.listCafeCoordinates({ configuredOnly: true }),
      );
      return sendJsonWithEtag(
        { success: true, data: Array.isArray(coords) ? coords : [] },
        'public, max-age=60, stale-while-revalidate=300',
      );
    }
    if (pathname === '/api/customer/loyalty' && method === 'GET') {
      const customer = await authenticateCustomerRequest(req, customerAuthService);
      if (!customer) {
        return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
      }
      if (!await allowRate(req, `customer-loyalty:${customer.id}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many loyalty status requests.' });
      }
      const phone = normalizeOwnerPhone(customer.phoneNumber || '');
      const phoneVariants = phone ? customerPhoneLookupVariants(phone) : [];
      const last9 = phone.replace(/[^0-9]/g, '').slice(-9);
      const reqUrl = new URL(req.url, 'http://localhost');
      const includeAllPartners = reqUrl.searchParams.get('includeAll') === 'true';
      if (STORAGE_DRIVER === 'postgres') {
        const customerScopeKey = last9 || customer.id;
        const loyaltyEpoch = await getPlatformCacheVersion('loyalty_programs');
        const cached = await getCachedCafeReport(
          `__cust_loyalty__:${customerScopeKey}`,
          'customer_loyalty',
          { epoch: loyaltyEpoch, mode: includeAllPartners ? 'all' : 'active' },
          () => listCustomerLoyaltyCards(prisma, {
            phoneVariants: phoneVariants.length ? phoneVariants : [phone],
            includeAllPartners,
          }),
          { ttlSeconds: 30 },
        );
        res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
        return sendJsonWithEtag({ success: true, data: cached.data }, 'private, max-age=15');
      }
      const cards = Object.entries(db.cafes || {})
        .filter(([, cafe]) => {
          if (includeAllPartners) return true;
          const custMatch = (cafe.customers || []).find((c) => String(c.phone || '').replace(/[^0-9]/g, '').slice(-9) === last9);
          return Number(custMatch?.stampsCount || 0) > 0 || Number(custMatch?.ordersCount || 0) > 0;
        })
        .map(([id, cafe]) => {
        const reqOrders = Math.max(2, Math.min(30, Number(cafe.requiredOrdersForReward || 6)));
        const custMatch = (cafe.customers || []).find((c) => String(c.phone || '').replace(/[^0-9]/g, '').slice(-9) === last9);
        const stamps = Number(custMatch?.stampsCount || 0);
        const ordersCount = Number(custMatch?.ordersCount || 0);
        const unlocked = stamps >= reqOrders;
        return {
          cafeId: id,
          cafeName: cafe.name || '',
          cafeNameEn: cafe.nameEn || cafe.name || '',
          location: cafe.location || '',
          programId: `loy_default_${id}`,
          title: 'مشروبك القادم مجاناً',
          titleEn: 'Next Drink Free',
          rewardType: 'free_item',
          rewardValue: 0,
          requiredOrders: reqOrders,
          currentStamps: stamps,
          ordersCount,
          progressCups: unlocked ? reqOrders : stamps,
          remainingCups: unlocked ? 0 : (reqOrders - stamps),
          isRewardUnlocked: unlocked,
        };
      });
      return sendJson(res, 200, {
        success: true,
        data: {
          cards,
          summary: {
            totalStamps: cards.reduce((s, c) => s + c.currentStamps, 0),
            unlockedCount: cards.filter((c) => c.isRewardUnlocked).length,
            activeCardsCount: cards.filter((c) => c.currentStamps > 0).length,
          },
        },
      });
    }
    if (pathname === '/api/offers' && method === 'GET') {
      if (!await allowRate(req, `public-offers:${resolveClientIp(req)}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many offer catalog requests.' });
      }
      const reqUrl = new URL(req.url, 'http://localhost');
      const rawLimit = Number.parseInt(reqUrl.searchParams.get('limit') || '60', 10);
      const rawOffset = Number.parseInt(reqUrl.searchParams.get('offset') || '0', 10);
      const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 60;
      const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;

      const appConfig = await getActiveAppConfig({ includeAllThemes: false }).catch(() => null);
      const offersScreenCfg = appConfig?.offersScreen || null;
      const pinnedFeaturedId = offersScreenCfg?.featuredOfferId || null;
      const activePinnedOfferIds = (offersScreenCfg?.orderMode === 'pinned_then_random' && Array.isArray(offersScreenCfg?.pinnedOfferIds))
        ? offersScreenCfg.pinnedOfferIds.slice(0, Math.max(0, Number(offersScreenCfg.pinnedCount ?? 0)))
        : [];
      const pinnedPriorityIds = [];
      const seenPinIds = new Set();
      for (const candidatePin of [pinnedFeaturedId, ...activePinnedOfferIds]) {
        const cleanPin = typeof candidatePin === 'string' ? candidatePin.trim() : '';
        if (!cleanPin || seenPinIds.has(cleanPin)) continue;
        seenPinIds.add(cleanPin);
        pinnedPriorityIds.push(cleanPin);
      }
      const pinsHash = pinnedPriorityIds.length
        ? crypto.createHash('sha1').update(pinnedPriorityIds.join(',')).digest('hex').slice(0, 12)
        : '';

      const todayCairo = getTodayCairoDate();
      const cacheControl = 'public, max-age=30, stale-while-revalidate=60';
      const cached = await getCachedCafeReport(
        '__public_offers_catalog__',
        'public_offers',
        { day: todayCairo, limit, offset, featured: pinnedFeaturedId || '', pinsHash },
        async () => {
          if (STORAGE_DRIVER === 'postgres') {
            const rows = await prisma.$queryRawUnsafe(`
              SELECT
                o.id,
                o."cafeId",
                o.code,
                o.title,
                o."titleEn",
                o.description,
                o."descriptionEn",
                o."discountType",
                o."discountValue",
                o."requiredCups",
                o."minOrder",
                o."maxCap",
                COALESCE(o."maxPerUser", 1) AS "maxPerUser",
                o.scope,
                o."targetCategory",
                o."targetProductId",
                o."targetProductName",
                o."targetAudience",
                o."validFrom",
                o."validUntil",
                o."isActive",
                o."createdAt",
                c.name AS "cafeName",
                c."nameEn" AS "cafeNameEn"
              FROM cafe_offers o
              JOIN cafes c ON c.id = o."cafeId"
              LEFT JOIN unnest($2::text[]) WITH ORDINALITY AS pin(id, pos) ON pin.id = o.id
              WHERE o."isActive" = TRUE
                AND COALESCE(o.status, 'active') = 'active'
                AND COALESCE(o."targetAudience", 'allCustomers') IN ('all', 'allCustomers', 'all_customers', 'unspecified', '')
                AND (o."validFrom" IS NULL OR o."validFrom" = '' OR o."validFrom" <= $1)
                AND (o."validUntil" IS NULL OR o."validUntil" = '' OR o."validUntil" >= $1)
                AND COALESCE(c.is_listed, TRUE) = TRUE
                AND COALESCE(c.is_test, FALSE) = FALSE
                AND NOT EXISTS (
                  SELECT 1 FROM cafe_suspensions cs
                  WHERE cs.cafe_id = c.id AND cs.lifted_at IS NULL
                )
              ORDER BY COALESCE(pin.pos, 2147483647) ASC, o."createdAt" DESC, o.id
              LIMIT $3 OFFSET $4
            `, todayCairo, pinnedPriorityIds, limit + 1, offset);
            const hasMore = rows.length > limit;
            return {
              items: hasMore ? rows.slice(0, limit) : rows,
              pagination: { limit, offset, hasMore },
            };
          }

          const publicAudiences = new Set(['all', 'allCustomers', 'all_customers', 'unspecified', '']);
          const offers = [];
          for (const [cafeId, cafe] of Object.entries(db.cafes || {})) {
            for (const offer of cafe.offers || []) {
              const isActive = offer.isActive === undefined ||
                offer.isActive === true ||
                offer.isActive === 1 ||
                offer.isActive === 'true';
              if (!isActive) continue;
              if (offer.status && offer.status !== 'active') continue;
              if (offer.targetAudience && !publicAudiences.has(offer.targetAudience)) continue;
              if (offer.validFrom && offer.validFrom > todayCairo) continue;
              if (offer.validUntil && offer.validUntil < todayCairo) continue;
              offers.push({
                ...offer,
                cafeId,
                cafeName: cafe.name,
                cafeNameEn: cafe.nameEn,
              });
            }
          }
          const pinRankById = new Map(pinnedPriorityIds.map((id, idx) => [id, idx]));
          offers.sort((left, right) => {
            if (pinRankById.size > 0) {
              const lp = pinRankById.has(left.id) ? pinRankById.get(left.id) : 2147483647;
              const rp = pinRankById.has(right.id) ? pinRankById.get(right.id) : 2147483647;
              if (lp !== rp) return lp - rp;
            }
            return String(right.createdAt || '').localeCompare(String(left.createdAt || ''));
          });
          const sliced = offers.slice(offset, offset + limit + 1);
          const hasMore = sliced.length > limit;
          return {
            items: hasMore ? sliced.slice(0, limit) : sliced,
            pagination: { limit, offset, hasMore },
          };
        },
        { ttlSeconds: 60 },
      );
      res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
      const items = Array.isArray(cached.data?.items)
        ? cached.data.items
        : (Array.isArray(cached.data) ? cached.data : []);
      const pagination = cached.data?.pagination || { limit, offset, hasMore: false };
      return sendJsonWithEtag({ success: true, data: items, pagination }, cacheControl);
    }
    if (pathname === '/api/owner/login' && method === 'POST') {
      if (!await allowRate(req, 'owner-login', 8, 15 * 60 * 1000)) return sendJson(res, 429, { success: false, error: 'محاولات كثيرة. حاول بعد قليل.' });
      const body = await parseJsonBody(req);
      const phone = normalizeOwnerPhone(body.phone);
      if (phone && !await allowRate(req, `owner-login-account:${phone}`, 5, 15 * 60 * 1000)) return sendJson(res, 429, { success: false, error: 'محاولات كثيرة لهذا الحساب. حاول بعد قليل.' });

      let account = null;
      let accountRole = 'cafe_owner';
      try {
        const rows = phone
          ? await prisma.$queryRawUnsafe('SELECT id, phone, display_name AS "displayName", cafe_id AS "cafeId", password_hash AS "passwordHash", is_active AS "isActive" FROM cafe_owner_accounts WHERE phone = $1 LIMIT 1', phone)
          : [];
        account = rows[0] || null;
        if (account && account.isActive && !isKnownInsecurePassword(body.password)) {
          const valid = await verifyPassword(body.password, account.passwordHash);
          if (!valid) account = null;
        } else {
          account = null;
        }
        if (!account && phone) {
          const staffRows = await prisma.$queryRawUnsafe(
            `SELECT u.id, u.full_name AS "displayName", u.password_hash AS "passwordHash",
                    u.status, s.cafe_id AS "cafeId", s.role_title AS "roleTitle", s.is_active AS "isActive"
             FROM users u
             JOIN cafe_staff s ON s.user_id = u.id
             WHERE u.phone_number = $1
             LIMIT 1`,
            phone,
          );
          const staff = staffRows[0] || null;
          if (staff && staff.isActive && staff.status === 'active' && !isKnownInsecurePassword(body.password)) {
            const valid = await verifyPassword(body.password, staff.passwordHash);
            if (valid) {
              const authCtx = await getStaffAuthContext(prisma, staff.id, staff.cafeId);
              if (authCtx) {
                account = {
                  id: staff.id,
                  cafeId: staff.cafeId,
                  displayName: staff.displayName,
                  roleKey: authCtx.roleKey,
                  roleLabel: authCtx.roleTitle,
                  permissions: authCtx.permissions,
                };
                accountRole = 'cafe_staff';
              }
            }
          }
        }
      } catch {
        account = null;
      }

      if (!account) return sendJson(res, 401, { success: false, error: 'رقم الهاتف أو كلمة المرور غير صحيحة.' });

      if (STORAGE_DRIVER === 'postgres' && account.cafeId) {
        try {
          const suspended = await prisma.$queryRawUnsafe(
            `SELECT 1 FROM cafe_suspensions WHERE cafe_id = $1 AND lifted_at IS NULL LIMIT 1`,
            account.cafeId,
          );
          if (suspended.length > 0) {
            return sendJson(res, 403, { success: false, error: 'تم إيقاف هذا الكافيه مؤقتاً من إدارة المنصة.' });
          }
        } catch {
          // ignore if suspension table unavailable
        }
      }

      const permissions = accountRole === 'cafe_owner' ? ALL_OWNER_PERMISSIONS : (account.permissions || []);
      const roleKey = accountRole === 'cafe_owner' ? 'owner' : (account.roleKey || 'barista');
      const token = createOwnerSession({ id: account.id, cafeId: account.cafeId, role: accountRole, displayName: account.displayName });
      res.setHeader('Set-Cookie', `${OWNER_COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${OWNER_SESSION_MAX_AGE}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
      return sendJson(res, 200, {
        success: true,
        data: {
          cafeId: account.cafeId,
          role: accountRole,
          roleKey,
          roleLabel: account.roleLabel || (accountRole === 'cafe_owner' ? 'مالك الكافيه' : 'موظف'),
          permissions,
          name: account.displayName,
        },
      });
    }
    if (pathname === '/api/platform/login' && method === 'POST') {
      if (!await allowRate(req, 'platform-login', 8, 15 * 60 * 1000)) return sendJson(res, 429, { success: false, error: 'محاولات كثيرة. حاول بعد قليل.' });
      const body = await parseJsonBody(req);
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
      if (email && !await allowRate(req, `platform-login-account:${email}`, 5, 15 * 60 * 1000)) return sendJson(res, 429, { success: false, error: 'محاولات كثيرة لهذا الحساب. حاول بعد قليل.' });

      let account = null;
      try {
        const rows = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
          ? await prisma.$queryRawUnsafe('SELECT id, email, display_name AS "displayName", password_hash AS "passwordHash", is_active AS "isActive" FROM platform_admin_accounts WHERE email=$1 LIMIT 1', email)
          : [];
        account = rows[0] || null;
        if (account && account.isActive && !isKnownInsecurePassword(body.password)) {
          const valid = await verifyPassword(body.password, account.passwordHash);
          if (!valid) account = null;
        } else {
          account = null;
        }
      } catch {
        account = null;
      }

      if (!account) return sendJson(res, 401, { success: false, error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });

      const token = createOwnerSession({ id: account.id, cafeId: null, role: 'platform_admin', displayName: account.displayName });
      const csrfToken = randomUUID();
      const secureFlag = (process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket?.encrypted)) ? '; Secure' : '';
      res.setHeader('Set-Cookie', [
        `${OWNER_COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${OWNER_SESSION_MAX_AGE}${secureFlag}`,
        `cupback_csrf=${csrfToken}; SameSite=Lax; Path=/; Max-Age=${OWNER_SESSION_MAX_AGE}${secureFlag}`,
      ]);
      return sendJson(res, 200, { success: true, data: { role: 'platform_admin', name: account.displayName, email: account.email, csrfToken } });
    }
    if (pathname === '/api/platform/session' && method === 'GET') {
      res.setHeader('Cache-Control', 'no-store');
      const session = getOwnerSession(req);
      if (!session || session.role !== 'platform_admin') return sendJson(res, 401, { success: false, error: 'تسجيل دخول مالك المنصة مطلوب.' });
      if (!await allowRate(req, `platform-session:${session.sub}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'طلبات كثيرة على جلسة المنصة. حاول بعد قليل.' });
      }
      const admin = await getVerifiedPlatformAdmin(session);
      if (!admin) {
        return sendJson(res, 401, { success: false, error: 'جلسة المنصة غير صالحة. سجل الدخول مرة أخرى.' });
      }
      const cookies = parseRequestCookies(req);
      const csrfToken = cookies.cupback_csrf || randomUUID();
      if (!cookies.cupback_csrf) {
        const secureFlag = (process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket?.encrypted)) ? '; Secure' : '';
        res.setHeader('Set-Cookie', `cupback_csrf=${csrfToken}; SameSite=Lax; Path=/; Max-Age=${OWNER_SESSION_MAX_AGE}${secureFlag}`);
      }
      return sendJson(res, 200, { success: true, data: { role: session.role, name: admin.displayName, email: admin.email, csrfToken } });
    }
    if (pathname === '/api/public/areas' && method === 'GET') {
      if (!await allowRate(req, `public-areas:${resolveClientIp(req)}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many area requests.' });
      }
      const data = await listAreas({ includeInactive: false });
      return sendJsonWithEtag({ success: true, data }, 'public, max-age=180, stale-while-revalidate=600');
    }
    if (pathname === '/api/public/cafe-applications' && method === 'POST') {
      if (!(await checkRateLimit('public_cafe_apply', req, 5, 15 * 60 * 1000))) {
        return sendJson(res, 429, { success: false, error: 'تم إرسال عدد كبير من الطلبات. يرجى المحاولة لاحقاً.' });
      }
      try {
        const body = await parseJsonBody(req, 256 * 1024);
        const data = await submitCafeApplication(body || {});
        await emitRealtimeEvent({ type: 'platform_alert_updated', action: 'cafe_application_submitted', application: data }, {
          eventType: 'platform.alert_updated',
          aggregateId: data?.id || 'platform',
        });
        return sendJson(res, 201, { success: true, data });
      } catch (err) {
        return sendJson(res, 400, { success: false, error: err.message || 'تعذر تسجيل طلب الانضمام.' });
      }
    }
    if (pathname.startsWith('/api/platform/')) {
      res.setHeader('Cache-Control', 'no-store');
      const session = getOwnerSession(req);
      if (!session || session.role !== 'platform_admin') return sendJson(res, 401, { success: false, error: 'تسجيل دخول مالك المنصة مطلوب.' });
      const admin = await getVerifiedPlatformAdmin(session);
      if (!admin) {
        return sendJson(res, 401, { success: false, error: 'جلسة المنصة غير صالحة. سجل الدخول مرة أخرى.' });
      }
      const isUnsafe = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
      if (isUnsafe) {
        const cookies = parseRequestCookies(req);
        if (!cookies.cupback_csrf || req.headers['x-csrf-token'] !== cookies.cupback_csrf) {
          return sendJson(res, 403, { success: false, error: 'تعذر التحقق من أمان الطلب. حدّث الصفحة ثم حاول مرة أخرى.' });
        }
      }
      const rateKey = isUnsafe ? 'platform-write' : 'platform-read';
      if (!await allowRate(req, `${rateKey}:${session.sub}`, isUnsafe ? 30 : 120, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'طلبات كثيرة على لوحة المنصة. حاول بعد قليل.' });
      }
      const bodyLimit = pathname === '/api/platform/marketing/upload-image' ? 2.8 * 1024 * 1024 : 256 * 1024;
      const body = isUnsafe ? await parseJsonBody(req, bodyLimit) : null;
      const marketingHandled = await handlePlatformMarketingRoute({
        req, res, pathname, method, body, session,
        marketingService: platformMarketingService,
        campaignService: marketingCampaignService,
        sendJson,
      });
      if (marketingHandled !== null) return;
      const broadcastPlatformEvent = (payload = {}) => {
        void emitRealtimeEvent(payload, {
          eventType: payload?.type || payload?.action || 'platform.event',
          aggregateId: payload?.cafeId || payload?.reviewId || 'platform',
          publish: payload?.type === 'app_config_updated',
        });
      };
      const handled = await handlePlatformRoute(req, res, pathname, method, body, session, sendJson, broadcastPlatformEvent);
      if (handled !== null) return;
    }
    if (pathname === '/api/owner/session' && method === 'GET') {
      const session = getOwnerSession(req);
      if (!session || !['cafe_owner', 'cafe_staff'].includes(session.role)) {
        return sendJson(res, 401, { success: false, error: 'غير مسجل الدخول.' });
      }
      if (session.role === 'cafe_staff') {
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 401, { success: false, error: 'غير مسجل الدخول.' });
        }
        const authCtx = await getStaffAuthContext(prisma, session.sub, session.cafeId);
        if (!authCtx) {
          return sendJson(res, 401, { success: false, error: 'تم إيقاف الحساب أو انتهت صلاحيته.' });
        }
        return sendJson(res, 200, {
          success: true,
          data: {
            cafeId: authCtx.cafeId,
            name: authCtx.displayName || session.name,
            role: 'cafe_staff',
            roleKey: authCtx.roleKey,
            roleLabel: authCtx.roleTitle,
            permissions: authCtx.permissions,
          },
        });
      }
      return sendJson(res, 200, {
        success: true,
        data: {
          cafeId: session.cafeId,
          name: session.name,
          role: 'cafe_owner',
          roleKey: 'owner',
          roleLabel: 'مالك الكافيه',
          permissions: ALL_OWNER_PERMISSIONS,
        },
      });
    }
    if (pathname === '/api/staff/accept-invite' && method === 'POST') {
      if (!await allowRate(req, 'staff-accept-invite', 10, 15 * 60 * 1000)) {
        return sendJson(res, 429, { success: false, error: 'محاولات كثيرة. حاول بعد قليل.' });
      }
      if (STORAGE_DRIVER !== 'postgres') {
        return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
      }
      const body = await parseJsonBody(req);
      const result = await acceptStaffInvitation(prisma, { token: body?.token, password: body?.password });
      if (result.error) return sendJson(res, result.statusCode || 400, { success: false, error: result.error });
      return sendJson(res, 200, { success: true, data: result });
    }
    if (pathname === '/api/owner/logout' && method === 'POST') {
      const session = getOwnerSession(req);
      if (session?.role === 'platform_admin') {
        const cookies = parseRequestCookies(req);
        if (!cookies.cupback_csrf || req.headers['x-csrf-token'] !== cookies.cupback_csrf) {
          return sendJson(res, 403, { success: false, error: 'تعذر التحقق من أمان الطلب. حدّث الصفحة ثم حاول مرة أخرى.' });
        }
        if (!await allowRate(req, `platform-logout:${session.sub}`, 10, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'طلبات كثيرة. حاول بعد قليل.' });
        }
        await prisma.$executeRawUnsafe(`UPDATE platform_admin_accounts SET session_revoked_before = NOW(), updated_at = NOW() WHERE id = $1`, session.sub);
        await invalidatePlatformCache(`admin_auth:${session.sub}`);
      }
      const secureFlag = (process.env.NODE_ENV === 'production' || req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket?.encrypted)) ? '; Secure' : '';
      res.setHeader('Set-Cookie', [
        `${OWNER_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`,
        `cupback_csrf=; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`,
      ]);
      return sendJson(res, 200, { success: true });
    }
    // -------------------------------------------------------------------------
    // 0. Root Landing Page & Friendly Dashboard
    // -------------------------------------------------------------------------
    if (pathname === '/' || pathname === '/api') {
      const acceptsHtml = (req.headers.accept || '').includes('text/html');
      if (acceptsHtml) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>خادم CupBack للربط اللحظي متصل بنجاح</title>
  <style>
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 20px; display: flex; align-items: center; justify-content: center; min-height: 90vh; }
    .card { max-width: 680px; width: 100%; background: #1e293b; padding: 36px; border-radius: 20px; box-shadow: 0 20px 40px rgba(0,0,0,0.5); border: 1px solid #334155; text-align: center; }
    h1 { color: #f59e0b; margin: 10px 0 6px 0; font-size: 26px; }
    .pill { display: inline-block; background: #10b981; color: #fff; padding: 6px 18px; border-radius: 20px; font-weight: bold; font-size: 14px; margin-bottom: 16px; }
    p { font-size: 15px; line-height: 1.6; color: #cbd5e1; margin-bottom: 20px; }
    .btn-group { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; margin: 24px 0; }
    .btn { display: inline-flex; align-items: center; justify-content: center; background: #c2410c; color: white; padding: 12px 24px; border-radius: 12px; text-decoration: none; font-weight: bold; font-size: 15px; transition: 0.2s; box-shadow: 0 4px 12px rgba(194, 65, 12, 0.4); }
    .btn:hover { background: #ea580c; transform: translateY(-2px); }
    .btn-secondary { background: #0284c7; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.4); }
    .btn-secondary:hover { background: #0369a1; }
    .box { background: #0f172a; border-radius: 14px; padding: 20px; margin-top: 24px; text-align: right; border-right: 4px solid #3b82f6; }
    .box h3 { margin-top: 0; color: #38bdf8; font-size: 16px; display: flex; align-items: center; gap: 6px; }
    .box ul { margin: 8px 0 0 0; padding-right: 20px; color: #cbd5e1; font-size: 14px; line-height: 1.8; }
    .tag { background: #334155; color: #38bdf8; padding: 2px 8px; border-radius: 6px; font-family: Consolas, monospace; font-size: 13px; font-weight: bold; }
  </style>
</head>
<body>
  <div class="card">
    <div class="pill">🟢 السيرفر شغال ومتصل على بورت 3000</div>
    <h1>☕ خادم CupBack للربط اللحظي والـ API</h1>
    <p>أنت الآن متصل بخادم الباك إند بنجاح! السيرفر يعمل وجاهز لاستقبال الاتصالات من الويب وتطبيق الموبايل.</p>
    
    <div class="btn-group">
      <a href="http://localhost:5173" class="btn" target="_blank">🚀 فتح بوابة أصحاب الكافيهات (Web Portal)</a>
      <a href="/api/cafes" class="btn btn-secondary" target="_blank">📋 استعراض بيانات الكافيهات (API)</a>
      <a href="/api/health" class="btn btn-secondary" target="_blank">🩺 فحص الصحة (Health Check)</a>
    </div>

    <div class="box">
      <h3>💡 دليل الروابط لتفادي الالتباس:</h3>
      <ul>
        <li><span class="tag">http://localhost:5173</span>: ده رابط <strong>لوحة تحكم صاحب الكافيه</strong> على المتصفح.</li>
        <li><span class="tag">http://localhost:3000</span>: ده رابط <strong>سيرفر الباك إند والـ API</strong>.</li>
        <li><span class="tag">10.0.2.2:3000</span>: ده آي بي خاص بـ <strong>إيمولاتور الأندرويد فقط</strong> (لأنه بيشوف لابتوبك كأنه 10.0.2.2)، ولا يفتح عند كتابته في متصفح الويندوز.</li>
      </ul>
    </div>
  </div>
</body>
</html>`);
        return;
      }

      return sendJson(res, 200, {
        status: 'online',
        appName: 'CupBack Real-Time Sync Engine',
        port: PORT,
        webPortalUrl: 'http://localhost:5173',
        uptimeSeconds: Math.floor(process.uptime()),
        endpoints: {
          health: '/api/health',
          cafes: '/api/cafes',
          events: '/api/events',
          syncState: '/api/sync-state',
        },
      });
    }

    // -------------------------------------------------------------------------
    // 1. Health check & Sync State
    // -------------------------------------------------------------------------
    if (pathname === '/api/health/live' ||
        pathname === '/api/health/ready' ||
        pathname === '/api/health') {
      const healthResponse = await healthService.forPath(pathname);
      return sendJson(res, healthResponse.statusCode, healthResponse.body);
    }

    if (pathname === '/api/events') {
      if (!await allowRate(req, 'sse-connect-ip', 200, 60_000)) return sendJson(res, 429, { success: false, error: 'Too many event stream connections.' });
      if (sseClients.size >= MAX_SSE_CLIENTS) return sendJson(res, 503, { success: false, error: 'Live update capacity reached. Retry shortly.' });
      let eventStreamAccess = authorizeOwnerEventStream(getOwnerSession(req));
      if (eventStreamAccess.status !== 200) {
        const customer = await getCustomerFromRequest(req, customerAuthService);
        eventStreamAccess = authorizeCustomerEventStream(customer);
      }
      if (eventStreamAccess.status !== 200) {
        return sendJson(res, eventStreamAccess.status, { success: false, error: 'Owner authentication is required for live event streams.' });
      }
      const sseSubject = eventStreamAccess.context?.customerId || eventStreamAccess.context?.cafeId || 'auth';
      if (!await allowRate(req, `sse-connect:${sseSubject}`, 20, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many event stream connections.' });
      }
      return addSseClient(req, res, eventStreamAccess.context);
    }

    if (pathname === '/api/sync-state') {
      const rows = await prisma.$queryRawUnsafe(
        `SELECT payload FROM runtime_records WHERE collection = 'meta' AND record_id = 'root' LIMIT 1`,
      );
      const meta = rows?.[0]?.payload || {};
      return sendJson(res, 200, {
        version: meta.version ?? 1,
        lastUpdated: meta.lastUpdated ?? null,
      });
    }

    if (pathname === '/api/push/devices' && method === 'POST') {
      const result = await registerCustomerPushDeviceFromRequest({
        req,
        customerAuthService,
        readBody: () => parseJsonBody(req),
        queryRaw: (...args) => prisma.$queryRawUnsafe(...args),
        allowRate,
      });
      return sendJson(res, result.status, result.body);
    }

    const pushDeviceDeleteMatch = pathname.match(/^\/api\/push\/devices\/([a-zA-Z0-9_-]{8,128})$/);
    if (pushDeviceDeleteMatch && method === 'DELETE') {
      const result = await deleteCustomerPushDeviceFromRequest({
        req,
        customerAuthService,
        deviceId: pushDeviceDeleteMatch[1],
        queryRaw: (...args) => prisma.$queryRawUnsafe(...args),
        allowRate,
      });
      return sendJson(res, result.status, result.body);
    }

    function isPublicDirectoryCafe(cafe) {
      return Boolean(
        cafe &&
        cafe.isListed !== false &&
        cafe.isTest !== true &&
        cafe.isSuspended !== true &&
        cafe.suspended !== true
      );
    }

    // -------------------------------------------------------------------------
    // 2. All Cafes List (for mobile discovery)
    // -------------------------------------------------------------------------
    if (pathname === '/api/cafes' && method === 'GET') {
      if (!await allowRate(req, `public-cafes:${resolveClientIp(req)}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many cafe directory requests.' });
      }
      const includeMenu = reqUrl.searchParams.get('compact') !== 'true';
      let allCafes = [];
      let cacheControlHeader = 'public, max-age=60, stale-while-revalidate=300';
      try {
        const cached = await getCachedCafeReport('__public_cafe_directory__', 'cafes_directory_v2', { v: 2, includeMenu, driver: STORAGE_DRIVER }, async () => {
          if (STORAGE_DRIVER === 'postgres') {
          try {
            const pgCafes = await prisma.$queryRawUnsafe(`
              SELECT
                c.id,
                c.name,
                c."nameEn",
                c.category,
                c.location,
                c.phone,
                c.rating::float AS rating,
                COALESCE(c."isOpen", TRUE) AS "isOpen",
                COALESCE(c."statusNote", '') AS "statusNote",
                c."brandColorHex",
                c."brandFont",
                COALESCE(c."requiredOrdersForReward", 6)::int AS "requiredOrdersForReward",
                c.area_id AS "areaId"
              FROM cafes c
              WHERE COALESCE(c.is_listed, TRUE) = TRUE
                AND COALESCE(c.is_test, FALSE) = FALSE
                AND NOT EXISTS (
                  SELECT 1 FROM cafe_suspensions cs
                  WHERE cs.cafe_id = c.id AND cs.lifted_at IS NULL
                )
              ORDER BY c.rating DESC NULLS LAST, c.name ASC, c.id ASC
            `);
            if (!pgCafes.length) return [];
            const cafeIds = pgCafes.map((r) => r.id);
            const todayCairo = getTodayCairoDate();
            const [mostOrderedProducts, appearances, primaryProgramsRows, activeOfferRows, reviewCountRows] = await Promise.all([
              getMostOrderedProductsFromPostgres(cafeIds),
              readNormalizedAppearance(prisma, cafeIds),
              prisma.$queryRawUnsafe(`
                SELECT DISTINCT ON ("cafeId")
                  id, "cafeId", title, "titleEn", description, "descriptionEn",
                  "requiredOrders", "rewardType", "rewardValue", "maxRewardCap",
                  scope, "targetCategory", "targetProduct", "minSpend"
                FROM cafe_loyalty_programs
                WHERE "cafeId" = ANY($1::text[]) AND status = 'active'
                ORDER BY "cafeId", "isPrimary" DESC, "createdAt" DESC, id DESC
              `, cafeIds).catch(() => []),
              prisma.$queryRawUnsafe(`
                SELECT DISTINCT ON ("cafeId")
                  id, "cafeId", code, title, "titleEn", "discountType", "discountValue",
                  scope, "targetCategory", "targetProductName"
                FROM cafe_offers
                WHERE "cafeId" = ANY($1::text[])
                  AND "isActive" = TRUE
                  AND COALESCE(status, 'active') = 'active'
                  AND COALESCE("requiredCups", 0) = 0
                  AND COALESCE("discountType", '') <> 'free_item'
                  AND COALESCE(scope, '') <> 'unspecified'
                  AND COALESCE("targetAudience", 'allCustomers') IN ('all', 'allCustomers', 'all_customers', 'unspecified', '')
                  AND ("validFrom" IS NULL OR "validFrom" = '' OR "validFrom" <= $2)
                  AND ("validUntil" IS NULL OR "validUntil" = '' OR "validUntil" >= $2)
                ORDER BY "cafeId", "discountValue" DESC, "createdAt" DESC, id DESC
              `, cafeIds, todayCairo).catch(() => []),
              prisma.$queryRawUnsafe(`
                SELECT cafe_id AS "cafeId", COUNT(*)::int AS cnt
                FROM cafe_customer_reviews
                WHERE cafe_id = ANY($1::text[]) AND COALESCE(is_hidden, FALSE) = FALSE
                GROUP BY cafe_id
              `, cafeIds).catch(() => []),
            ]);
            const fullCatalogs = includeMenu
              ? await readNormalizedCatalog(prisma, cafeIds)
              : null;
            const compactCatalogs = !includeMenu
              ? await readCompactDirectoryCatalog(prisma, cafeIds, mostOrderedProducts)
              : null;
            const primaryLoyaltyByCafe = new Map(primaryProgramsRows.map((p) => [p.cafeId, p]));
            const activeOfferByCafe = new Map(activeOfferRows.map((o) => [o.cafeId, o]));
            const reviewCountByCafe = new Map(reviewCountRows.map((r) => [r.cafeId, Number(r.cnt || 0)]));
            return pgCafes.map((row) => {
              const featuredId = mostOrderedProducts.get(row.id) || null;
              const fullMenu = includeMenu ? (fullCatalogs?.get(row.id) || []) : null;
              const compactEntry = !includeMenu ? (compactCatalogs?.get(row.id) || { menuCount: 0, menuCategories: [], compactMenu: [] }) : null;
              const primaryLoy = primaryLoyaltyByCafe.get(row.id) || null;
              const topPublicOffer = activeOfferByCafe.get(row.id) || null;
              const reviewsCount = reviewCountByCafe.get(row.id) ?? 0;
              const resolvedCategories = includeMenu
                ? [...new Set((fullMenu || []).flatMap((p) => [p.category, p.categoryEn]).filter(Boolean))]
                : compactEntry.menuCategories;
              return publicCafe({
                id: row.id,
                name: row.name || '',
                nameEn: row.nameEn || row.name || '',
                category: row.category || 'مقهى مختص',
                location: row.location || '',
                phone: row.phone || '',
                rating: reviewsCount > 0 ? Number(row.rating ?? 0) : 0,
                reviewsCount,
                brandColorHex: row.brandColorHex || '#b96d3c',
                brandFont: row.brandFont || 'Cairo',
                requiredOrdersForReward: Number(primaryLoy?.requiredOrders || row.requiredOrdersForReward || 6),
                primaryLoyalty: primaryLoy,
                activePublicOffer: topPublicOffer,
                areaId: row.areaId || null,
                status: {
                  isOpen: row.isOpen !== false,
                  stateKey: row.isOpen !== false ? 'open' : 'closed',
                  note: row.statusNote || '',
                },
                menuCount: includeMenu ? (fullMenu?.length || 0) : compactEntry.menuCount,
                menuCategories: resolvedCategories,
                menu: includeMenu ? fullMenu : compactEntry.compactMenu,
                branding: appearances.get(row.id) || {},
                mostOrderedProductId: featuredId,
              }, true);
            });
          } catch (error) {
            console.warn('Failed to load bulk cafe directory catalog:', error.message);
            // Throw out of getCachedCafeReport so transient DB errors never poison the 300s Redis cache.
            throw error;
          }
        }
        const cafeEntries = Object.entries(db.cafes || {}).filter(([, cafe]) => isPublicDirectoryCafe(cafe));
        return cafeEntries.map(([, cafe]) => {
          const fullMenu = cafe.menu || [];
          const featuredId = mostOrderedProductIdFromRuntime(cafe);
          const compactMenu = featuredId
            ? fullMenu.filter((p) => p.id === featuredId).slice(0, 1)
            : fullMenu.slice(0, 1);
          return publicCafe({
            ...cafe,
            menuCount: fullMenu.length,
            menu: includeMenu ? fullMenu : compactMenu,
            mostOrderedProductId: featuredId,
          }, true);
        });
      }, { ttlSeconds: 300 });
        allCafes = Array.isArray(cached.data) ? cached.data : [];
      } catch (err) {
        if (STORAGE_DRIVER === 'postgres') {
          res.setHeader('Cache-Control', 'no-store');
          return sendJson(res, 503, {
            success: false,
            error: 'تعذر تحميل دليل الكافيهات حالياً، يرجى المحاولة بعد لحظات.',
          });
        }
        allCafes = Object.values(db.cafes || {})
          .filter(isPublicDirectoryCafe)
          .map((cafe) => publicCafe(cafe, false));
        cacheControlHeader = 'no-store';
      }
      const rawLimit = Number.parseInt(reqUrl.searchParams.get('limit') || '', 10);
      const rawOffset = Number.parseInt(reqUrl.searchParams.get('offset') || '', 10);
      const pagedCafes = Number.isFinite(rawLimit) && rawLimit > 0
        ? allCafes.slice(Math.max(0, Number.isFinite(rawOffset) ? rawOffset : 0), Math.max(0, Number.isFinite(rawOffset) ? rawOffset : 0) + Math.min(100, rawLimit))
        : allCafes;
      return sendJsonWithEtag({ success: true, data: pagedCafes }, cacheControlHeader);
    }

    async function resolveCafeForRequest(cafeId) {
      if (Object.hasOwn(db.cafes, cafeId)) return db.cafes[cafeId];
      if (STORAGE_DRIVER !== 'postgres') return null;
      try {
        const rows = await prisma.$queryRawUnsafe(
          `SELECT id, name, "nameEn", category, location, phone, rating::float AS rating,
                  COALESCE("isOpen", TRUE) AS "isOpen", COALESCE("statusNote", '') AS "statusNote",
                  "brandColorHex", "brandFont", COALESCE("requiredOrdersForReward", 6)::int AS "requiredOrdersForReward",
                  COALESCE(is_listed, TRUE) AS "isListed", COALESCE(is_test, FALSE) AS "isTest",
                  area_id AS "areaId"
           FROM cafes WHERE id = $1 LIMIT 1`,
          cafeId,
        );
        const row = rows[0];
        if (!row) return null;
        const [catalogs, appearances] = await Promise.all([
          readNormalizedCatalog(prisma, [cafeId]),
          readNormalizedAppearance(prisma, [cafeId]),
        ]);
        const hydrated = {
          id: row.id,
          name: row.name || '',
          nameEn: row.nameEn || row.name || '',
          category: row.category || 'مقهى مختص',
          location: row.location || '',
          phone: row.phone || '',
          rating: Number(row.rating ?? 0),
          reviewsCount: 0,
          requiredOrdersForReward: Number(row.requiredOrdersForReward || 6),
          isListed: row.isListed !== false,
          isTest: row.isTest === true,
          areaId: row.areaId || null,
          brandColorHex: row.brandColorHex || '#b96d3c',
          brandFont: row.brandFont || 'Cairo',
          menu: catalogs.get(cafeId) || [],
          branding: appearances.get(cafeId) || {},
          orders: [],
          offers: [],
          customers: [],
          status: {
            isOpen: row.isOpen !== false,
            stateKey: row.isOpen !== false ? 'open' : 'closed',
            note: row.statusNote || '',
          },
        };
        const memKeys = Object.keys(db.cafes);
        if (memKeys.length >= 300) {
          delete db.cafes[memKeys[0]];
        }
        db.cafes[cafeId] = hydrated;
        return hydrated;
      } catch {
        return null;
      }
    }

    async function isCafePubliclyVisible(cafeId, cafe) {
      if (!cafe) return false;
      if (cafe.isListed === false || cafe.isTest === true) return false;
      if (STORAGE_DRIVER !== 'postgres') return true;
      try {
        const susp = await prisma.$queryRawUnsafe(
          `SELECT 1 FROM cafe_suspensions WHERE cafe_id = $1 AND lifted_at IS NULL LIMIT 1`,
          cafeId,
        );
        return susp.length === 0;
      } catch {
        return false;
      }
    }

    const ownerCafeMatch = pathname.match(/^\/api\/owner\/cafes\/([a-zA-Z0-9_-]+)$/);
    if (ownerCafeMatch && method === 'GET') {
      const cafeId = ownerCafeMatch[1];
      const permCtx = await requireCafePermission(req, res, cafeId);
      if (!permCtx) return;
      const cafe = await loadCafeDirectFromPostgres(cafeId, { includeCatalog: true, includeAppearance: true });
      if (!cafe) return sendJson(res, 404, { success: false, error: 'Cafe not found' });
      if (permCtx.role === 'cafe_staff') {
        const data = await loadStaffScopedDashboardData({
          prisma,
          cafe,
          cafeId,
          permissions: permCtx.permissions || [],
          storageDriver: STORAGE_DRIVER,
          readNormalizedCatalog,
          listCafeOffersWithStats,
          listCafeLoyaltyProgramsWithStats,
          getCafeCustomersPage,
        });
        res.setHeader('Cache-Control', 'private, no-store');
        return sendJson(res, 200, { success: true, data });
      }
      const dashboard = await getCachedCafeReport(cafeId, 'owner_dashboard_v2', { v: 2 }, () => Promise.all([
        getCafeCustomersPage(prisma, cafeId, {
          page: 1, pageSize: 25, offset: 0, segment: 'all', sortBy: 'spent', search: '',
        }),
        listCafeOffersWithStats(prisma, cafeId, { includeInactive: true }),
        listCafeLoyaltyProgramsWithStats(prisma, cafeId),
        loadCafeOrdersFromPostgres(prisma, cafeId, { limit: 200, offset: 0 }),
      ]), { ttlSeconds: 30 });
      const [custPage, offersWithStats, loyaltyPrograms, ordersPage] = dashboard.data;
      res.setHeader('Cache-Control', 'private, max-age=10');
      res.setHeader('X-Cache', dashboard.cacheHit ? `HIT-${dashboard.source}` : 'MISS');
      return sendJson(res, 200, {
        success: true,
        data: {
          ...cafe,
          offers: offersWithStats,
          loyaltyPrograms,
          orders: ordersPage.orders,
          ordersTotalCount: ordersPage.totalCount,
          newOrdersCount: Number(ordersPage.newOrdersCount || 0),
          customers: custPage.items,
          customersTotalCount: custPage.summary.totalCount,
          customersSummary: custPage.summary,
          customersPagination: custPage.pagination,
        },
      });
    }

    // -------------------------------------------------------------------------
    // 3. Cafe Scoped Endpoints: /api/cafes/:cafeId/*
    // -------------------------------------------------------------------------
    const cafeMatch = pathname.match(/^\/api\/cafes\/([a-zA-Z0-9_-]+)(?:\/(.*))?$/);
    if (cafeMatch) {
      const cafeId = cafeMatch[1];
      const subPath = cafeMatch[2] || '';

      const cafe = (!subPath && method === 'GET')
        ? await loadCafeDirectFromPostgres(cafeId, { includeCatalog: true, includeAppearance: true })
        : await resolveCafeForRequest(cafeId);
      if (!cafe) {
        return sendJson(res, 404, { success: false, error: `Cafe with id ${cafeId} not found` });
      }

      const cafePermission = resolveCafeRoutePermission(subPath, method, requiresCafeOwnerAuthentication);
      if (cafePermission) {
        if (!await requireCafePermission(req, res, cafeId, cafePermission.key || null, { ownerOnly: Boolean(cafePermission.ownerOnly) })) return;
      } else if (requiresCafeOwnerAuthentication(subPath, method) && !await requireCafeOwner(req, res, cafeId)) return;
      if (STORAGE_DRIVER === 'postgres' && subPath.startsWith('menu') && method !== 'GET') {
        const latestMenu = await readNormalizedCatalog(prisma, [cafeId]);
        cafe.menu = latestMenu.get(cafeId) || [];
      }
      if (method === 'GET' && ['orders', 'offers', 'customers', 'reviews', 'discount-analytics', 'staff'].includes(subPath)) {
        res.setHeader('Cache-Control', 'private, no-store');
      }

      if (subPath === 'settings' && (method === 'GET' || method === 'PUT')) {
        res.setHeader('Cache-Control', 'private, no-store');
        if (STORAGE_DRIVER !== 'postgres') {
          if (method === 'GET') return sendJson(res, 200, { success: true, data: {} });
          return sendJson(res, 503, { success: false, error: 'حفظ الإعدادات يتطلب PostgreSQL.' });
        }
        if (method === 'GET') {
          const rows = await prisma.$queryRawUnsafe(
            'SELECT settings FROM cafe_owner_settings WHERE cafe_id = $1 LIMIT 1', cafeId,
          );
          return sendJson(res, 200, { success: true, data: rows[0]?.settings || {} });
        }
        const body = await parseJsonBody(req, 64 * 1024);
        if (!body?.settings || typeof body.settings !== 'object' || Array.isArray(body.settings)) {
          return sendJson(res, 400, { success: false, error: 'إعدادات الكافيه غير صالحة.' });
        }
        const allowedKeys = new Set([
          'cafeNameAr','cafeNameEn','branchNameAr','branchNameEn','phone','whatsapp','email','regionAr','regionEn',
          'addressAr','addressEn','googleMapsUrl','wifiSsid','wifiPassword','schedule','workingHoursSummaryAr',
          'workingHoursSummaryEn','avgPrepTimeMinutes','minOrderValueEgp','allowCashOnCounter','allowDigitalPayments',
          'autoAcceptOrders','soundAlertsEnabled','maxQueueBeforeWarning','vatRatePercent','vatIncludedInPrice',
          'serviceChargePercent','taxIdNumber','commercialRegNumber','cashDrawerLimitEgp','currencyAr','currencyEn',
          'defaultRadiusMeters','maxDailyNotifsPerUser','quietHoursStart','quietHoursEnd',
        ]);
        const settings = Object.fromEntries(Object.entries(body.settings).filter(([key]) => allowedKeys.has(key)));
        if (Buffer.byteLength(JSON.stringify(settings), 'utf8') > 48 * 1024) {
          return sendJson(res, 413, { success: false, error: 'حجم الإعدادات أكبر من الحد المسموح.' });
        }
        await prisma.$executeRawUnsafe(
          `INSERT INTO cafe_owner_settings (cafe_id, settings, updated_by, updated_at)
           VALUES ($1, $2::jsonb, $3, NOW())
           ON CONFLICT (cafe_id) DO UPDATE
           SET settings = EXCLUDED.settings, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
          cafeId,
          JSON.stringify(settings),
          permCtx.sub,
        );
        await invalidateCafeReportsCache(cafeId);
        return sendJson(res, 200, { success: true, data: settings });
      }

      // GET /api/cafes/:cafeId
      if (!subPath && method === 'GET') {
        if (!await allowRate(req, `public-cafe-detail:${resolveClientIp(req)}`, 180, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'Too many requests.' });
        }
        if (!await isCafePubliclyVisible(cafeId, cafe)) {
          return sendJson(res, 404, { success: false, error: `Cafe with id ${cafeId} not found` });
        }
        const buildCafeDetail = async () => {
          const todayCairo = getTodayCairoDate();
          const [catalog, primaryLoyalty, mostOrderedProductId, activeOfferRows, reviewAggRows, rawSettings] = await Promise.all([
            getPublicCatalog(cafeId),
            STORAGE_DRIVER === 'postgres' ? getPrimaryLoyaltyProgramForCafe(prisma, cafeId).catch(() => null) : Promise.resolve(null),
            STORAGE_DRIVER === 'postgres'
              ? getMostOrderedProductsFromPostgres([cafeId]).then((m) => m.get(cafeId) || null)
              : Promise.resolve(mostOrderedProductIdFromRuntime(cafe)),
            STORAGE_DRIVER === 'postgres'
              ? prisma.$queryRawUnsafe(`
                  SELECT id, "cafeId", code, title, "titleEn", "discountType", "discountValue",
                         scope, "targetCategory", "targetProductName"
                  FROM cafe_offers
                  WHERE "cafeId" = $1
                    AND "isActive" = TRUE
                    AND COALESCE(status, 'active') = 'active'
                    AND COALESCE("requiredCups", 0) = 0
                    AND COALESCE("discountType", '') <> 'free_item'
                    AND COALESCE(scope, '') <> 'unspecified'
                    AND COALESCE("targetAudience", 'allCustomers') IN ('all', 'allCustomers', 'all_customers', 'unspecified', '')
                    AND ("validFrom" IS NULL OR "validFrom" = '' OR "validFrom" <= $2)
                    AND ("validUntil" IS NULL OR "validUntil" = '' OR "validUntil" >= $2)
                  ORDER BY "discountValue" DESC, "createdAt" DESC, id DESC
                  LIMIT 1
                `, cafeId, todayCairo).catch(() => [])
              : Promise.resolve([]),
            STORAGE_DRIVER === 'postgres'
              ? prisma.$queryRawUnsafe(
                  `SELECT COUNT(*)::int AS cnt, COALESCE(ROUND(AVG(rating)::numeric, 1), 0) AS avg_rating
                   FROM cafe_customer_reviews
                   WHERE cafe_id = $1 AND COALESCE(is_hidden, FALSE) = FALSE`,
                  cafeId,
                ).catch(() => [])
              : Promise.resolve([]),
            STORAGE_DRIVER === 'postgres' ? getCafeOrderSettings(cafeId) : Promise.resolve({}),
          ]);
          const revHead = reviewAggRows[0];
          const computedReviewCount = revHead ? Number(revHead.cnt || 0) : (cafe.reviewsCount || 0);
          const computedRating = revHead && computedReviewCount > 0 ? Number(revHead.avg_rating || cafe.rating || 4.8) : Number(cafe.rating || 4.8);
          const menuCategories = [...new Set((catalog.menu || []).flatMap((p) => [p.category, p.categoryEn]).filter(Boolean))];
          return publicCafe({
            ...cafe,
            menu: catalog.menu,
            menuCategories,
            branding: catalog.branding,
            mostOrderedProductId,
            primaryLoyalty,
            activePublicOffer: activeOfferRows[0] || cafe.activePublicOffer || null,
            rating: computedRating,
            reviewsCount: computedReviewCount,
            requiredOrdersForReward: Number(primaryLoyalty?.requiredOrders || cafe.requiredOrdersForReward || 6),
            orderSettings: toPublicOrderSettings(rawSettings),
          }, true);
        };
        if (STORAGE_DRIVER === 'postgres') {
          const cached = await getCachedCafeReport(
            cafeId,
            'public_cafe_details_v2',
            { v: 2 },
            buildCafeDetail,
            { ttlSeconds: 30 },
          );
          res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
          return sendJsonWithEtag({ success: true, data: cached.data }, 'public, max-age=30, stale-while-revalidate=120');
        }
        const payload = await buildCafeDetail();
        return sendJsonWithEtag({ success: true, data: payload }, 'public, max-age=30, stale-while-revalidate=120');
      }

      // PUT /api/cafes/:cafeId/status
      if (subPath === 'status' && (method === 'PUT' || method === 'PATCH')) {
        const body = await parseJsonBody(req);
        if (body.isOpen !== undefined && typeof body.isOpen !== 'boolean') return sendJson(res, 400, { success: false, error: 'isOpen must be a boolean.' });
        if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 300)) return sendJson(res, 400, { success: false, error: 'Status note is invalid.' });
        cafe.status = {
          isOpen: body.isOpen !== undefined ? Boolean(body.isOpen) : cafe.status.isOpen,
          stateKey: body.stateKey || cafe.status.stateKey,
          label: body.label || (body.isOpen ? 'مفتوح لاستقبال الطلبات' : 'مغلق حالياً'),
          note: body.note !== undefined ? body.note : cafe.status.note,
          badgeColor: body.badgeColor || (body.isOpen ? '#4b9a73' : '#c94332'),
        };
        let statusOutboxSeq = null;
        if (STORAGE_DRIVER === 'postgres') {
          const persisted = await persistCafeStatusPostgres({
            prisma,
            cafeId,
            cafe,
            runtimeSnapshot,
            apiInstanceId: API_INSTANCE_ID,
            jobPriority: JOB_PRIORITY.cafe_owner,
          });
          statusOutboxSeq = persisted?.outboxSeq || null;
        } else {
          await saveDb();
        }
        invalidateCafesDirectoryCache();
        void invalidateCafeReportsCache(cafeId);
        broadcastSyncEvent({ cafeId, action: 'status_updated', status: cafe.status, ...(statusOutboxSeq ? { sseId: statusOutboxSeq } : {}) });
        return sendJson(res, 200, { success: true, data: cafe.status });
      }

      // POST /api/cafes/:cafeId/branding/upload-image (Authenticated compressed image upload -> S3/CDN or local disk)
      if (subPath === 'branding/upload-image' && method === 'POST') {
        if (!await allowRate(req, `branding-upload:${cafeId}`, 30, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'Too many image uploads. Please wait a minute.' });
        }
        const body = await parseJsonBody(req, 2.2 * 1024 * 1024);
        try {
          const uploaded = await uploadCompressedImage({
            dataUrl: body?.dataUrl || body?.image,
            prefix: `brand_${cafeId}`,
            s3Folder: `cafes/${cafeId}/branding`,
            req,
            maxBytes: 1.5 * 1024 * 1024,
          });
          return sendJson(res, 201, { success: true, data: uploaded });
        } catch (err) {
          return sendJson(res, err.statusCode || 400, { success: false, error: err.message });
        }
      }

      // PUT /api/cafes/:cafeId/branding (Cafe business profile & media only; global theme is Platform Admin controlled)
      if (subPath === 'branding' && (method === 'PUT' || method === 'PATCH')) {
        if (!await allowRate(req, `branding-save:${cafeId}`, 30, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'Too many branding updates. Please wait a minute.' });
        }
        const body = await parseJsonBody(req);
        const { data: allowedBranding, error: validationError } = sanitizeBrandingPayload(body);
        if (validationError) {
          return sendJson(res, 400, { success: false, error: validationError });
        }
        const previousMediaUrls = [
          cafe.image,
          cafe.logo,
          ...(Array.isArray(cafe.gallery) ? cafe.gallery : []),
          cafe.branding?.coverImage,
          cafe.branding?.logoImage,
          ...(Array.isArray(cafe.branding?.gallery) ? cafe.branding.gallery : []),
        ].filter(Boolean);

        cafe.branding = {
          ...cafe.branding,
          ...allowedBranding,
        };
        if (allowedBranding.name) cafe.name = allowedBranding.name;
        if (allowedBranding.nameEn) cafe.nameEn = allowedBranding.nameEn;
        if (allowedBranding.coverImage !== undefined) cafe.image = allowedBranding.coverImage;
        if (allowedBranding.logoImage !== undefined) cafe.logo = allowedBranding.logoImage;
        if (allowedBranding.gallery !== undefined) cafe.gallery = allowedBranding.gallery;

        let brandingOutboxSeq = null;
        if (STORAGE_DRIVER === 'postgres') {
          const persisted = await persistCafeBrandingPostgres({ prisma, cafeId, cafe, runtimeSnapshot, apiInstanceId: API_INSTANCE_ID });
          brandingOutboxSeq = persisted?.outboxSeq || null;
        } else {
          await saveDb();
        }
        const nextMediaUrls = [
          cafe.image,
          cafe.logo,
          ...(Array.isArray(cafe.gallery) ? cafe.gallery : []),
          cafe.branding?.coverImage,
          cafe.branding?.logoImage,
          ...(Array.isArray(cafe.branding?.gallery) ? cafe.branding.gallery : []),
        ].filter(Boolean);
        void enqueueMediaCleanupJob(
          { type: 'branding', cafeId, previousUrls: previousMediaUrls, nextUrls: nextMediaUrls },
          { fallbackRunner: (jobPayload) => deleteUnusedBrandingMedia(jobPayload) },
        );
        invalidateCafesDirectoryCache();
        void invalidateCafeReportsCache(cafeId);
        broadcastSyncEvent({
          type: 'cafe_branding_updated',
          cafeId,
          action: 'branding_updated',
          name: cafe.name,
          nameEn: cafe.nameEn,
          image: cafe.image,
          logo: cafe.logo,
          gallery: cafe.gallery || [],
          branding: cafe.branding,
          statusNote: cafe.status?.note || '',
          ...(brandingOutboxSeq ? { sseId: brandingOutboxSeq } : {}),
        });
        return sendJson(res, 200, { success: true, data: cafe.branding });
      }

      // GET /api/cafes/:cafeId/menu
      if (subPath === 'menu' && method === 'GET') {
        if (!await isCafePubliclyVisible(cafeId, cafe)) {
          return sendJson(res, 404, { success: false, error: `Cafe with id ${cafeId} not found` });
        }
        const catalog = await getPublicCatalog(cafeId);
        return sendJsonWithEtag({ success: true, data: catalog.menu }, 'public, max-age=30, stale-while-revalidate=120');
      }

      // POST /api/cafes/:cafeId/menu (Add Product)
      if (subPath === 'menu' && method === 'POST') {
        const body = await parseJsonBody(req);
        if (!body || typeof body !== 'object') return sendJson(res, 400, { success: false, error: 'Product payload must be an object.' });
        const rawPrice = body.priceVal !== undefined ? priceValue(body.priceVal) : priceValue(parseFloat(String(body.price || '').replace(/[^0-9.]/g, '')));
        if (!body || typeof body.name !== 'string' || !body.name.trim() || body.name.length > 150 || rawPrice === null || rawPrice > 100000) return sendJson(res, 400, { success: false, error: 'اسم الصنف أو سعره غير صالح.' });
        const fields = pickProductFields(body);
        const newProduct = {
          ...fields,
          id: randomUUID(),
          cafeId: cafeId,
          name: body.name.trim(),
          nameEn: body.nameEn || body.name || 'New Beverage',
          category: body.category || 'قهوة ساخنة',
          categoryEn: body.categoryEn || 'Hot Coffee',
          price: `${rawPrice} ج.م`,
          priceVal: rawPrice,
          costVal: priceValue(body.costVal) ?? Math.round(rawPrice * 0.35),
          stock: body.stock !== undefined ? Boolean(body.stock) : true,
          isAvailable: body.stock !== undefined ? Boolean(body.stock) : true,
          image: body.image || 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=400&h=400&fit=crop',
          isBestSeller: Boolean(body.isBestSeller),
          calories: fields.calories ?? '',
          prepTime: body.prepTime || '4-6 دقائق',
          desc: body.desc || body.description || '',
          descEn: body.descEn || '',
        };
        cafe.menu = cafe.menu || [];
        cafe.menu.unshift(newProduct);
        let productAddSeq = null;
        if (STORAGE_DRIVER === 'postgres') {
          const persisted = await persistCafeMenuChangesPostgres({
            prisma,
            cafeId,
            cafe,
            changedProducts: [newProduct],
            action: 'product_added',
            runtimeSnapshot,
            apiInstanceId: API_INSTANCE_ID,
            jobPriority: JOB_PRIORITY.cafe_owner,
          });
          productAddSeq = persisted?.outboxSeq || null;
        } else {
          await saveDb();
        }
        invalidateCafesDirectoryCache();
        void invalidateCafeReportsCache(cafeId);
        broadcastSyncEvent({
          type: 'product_created',
          cafeId,
          action: 'product_added',
          product: newProduct,
          ...(productAddSeq ? { sseId: productAddSeq } : {}),
        });
        return sendJson(res, 201, { success: true, data: newProduct });
      }

      // POST /api/cafes/:cafeId/menu/restock-all (Batch Restock All Out-of-Stock Products in 1 write)
      if (subPath === 'menu/restock-all' && method === 'POST') {
        cafe.menu = cafe.menu || [];
        const restockedProducts = [];
        for (const item of cafe.menu) {
          if (!item.stock || !item.isAvailable) {
            item.stock = true;
            item.isAvailable = true;
            restockedProducts.push(item);
          }
        }
        const updatedCount = restockedProducts.length;
        if (updatedCount > 0) {
          let restockSeq = null;
          if (STORAGE_DRIVER === 'postgres') {
            const persisted = await persistCafeMenuChangesPostgres({
              prisma,
              cafeId,
              cafe,
              changedProducts: restockedProducts,
              action: 'restock_all',
              runtimeSnapshot,
              apiInstanceId: API_INSTANCE_ID,
              jobPriority: JOB_PRIORITY.cafe_owner,
            });
            restockSeq = persisted?.outboxSeq || null;
          } else {
            await saveDb();
          }
          invalidateCafesDirectoryCache();
          void invalidateCafeReportsCache(cafeId);
          broadcastSyncEvent({
            type: 'product_stock_updated',
            cafeId,
            action: 'restock_all',
            updatedCount,
            ...(restockSeq ? { sseId: restockSeq } : {}),
          });
        }
        return sendJson(res, 200, { success: true, data: { updatedCount } });
      }

      // PUT /api/cafes/:cafeId/menu/:productId (Update Product)
      const menuProdMatch = subPath.match(/^menu\/([^/]+)$/);
      if (menuProdMatch && (method === 'PUT' || method === 'PATCH')) {
        let prodId = menuProdMatch[1];
        try { prodId = decodeURIComponent(prodId); } catch (_) {}
        const body = await parseJsonBody(req);
        cafe.menu = cafe.menu || [];
        const pIndex = cafe.menu.findIndex((p) =>
          p.id === prodId ||
          p.name === prodId ||
          (body.id && p.id === body.id) ||
          (body.originalName && (p.name === body.originalName || p.id === body.originalName))
        );
        if (pIndex < 0) {
          return sendJson(res, 404, { success: false, error: 'Product not found' });
        }
        const existing = cafe.menu[pIndex];
        const fields = pickProductFields(body);
        const rawPrice = body.priceVal !== undefined
          ? priceValue(body.priceVal)
          : body.price !== undefined
          ? priceValue(parseFloat(String(body.price).replace(/[^0-9.]/g, '')))
          : existing.priceVal;
        if (rawPrice === null || rawPrice > 100000 || (fields.name !== undefined && !fields.name.trim())) return sendJson(res, 400, { success: false, error: 'اسم الصنف أو سعره غير صالح.' });

        const updated = {
          ...existing,
          ...fields,
          id: existing.id,
          cafeId,
          name: fields.name || existing.name,
          nameEn: fields.nameEn || existing.nameEn || fields.name,
          category: fields.category || existing.category,
          priceVal: rawPrice,
          price: `${rawPrice} ج.م`,
          stock: body.stock !== undefined ? Boolean(body.stock) : (body.isAvailable !== undefined ? Boolean(body.isAvailable) : existing.stock),
          isAvailable: body.isAvailable !== undefined ? Boolean(body.isAvailable) : (body.stock !== undefined ? Boolean(body.stock) : existing.isAvailable),
        };
        cafe.menu[pIndex] = updated;
        let productUpdateSeq = null;
        if (STORAGE_DRIVER === 'postgres') {
          const persisted = await persistCafeMenuChangesPostgres({
            prisma,
            cafeId,
            cafe,
            changedProducts: [updated],
            action: 'product_updated',
            runtimeSnapshot,
            apiInstanceId: API_INSTANCE_ID,
            jobPriority: JOB_PRIORITY.cafe_owner,
          });
          productUpdateSeq = persisted?.outboxSeq || null;
        } else {
          await saveDb();
        }
        if (existing.image && updated.image && existing.image !== updated.image) {
          void deleteUnusedBrandingMedia({ cafeId, previousUrls: [existing.image], nextUrls: [updated.image] });
        }
        invalidateCafesDirectoryCache();
        void invalidateCafeReportsCache(cafeId);
        broadcastSyncEvent({
          type: 'product_updated',
          cafeId,
          action: 'product_updated',
          productId: updated.id,
          product: updated,
          ...(productUpdateSeq ? { sseId: productUpdateSeq } : {}),
        });
        return sendJson(res, 200, { success: true, data: updated });
      }

      // PATCH /api/cafes/:cafeId/menu/:productId/stock (Quick 86 Stock Toggle)
      const stockMatch = subPath.match(/^menu\/([^/]+)\/stock$/);
      if (stockMatch && (method === 'PATCH' || method === 'POST')) {
        let prodId = stockMatch[1];
        try { prodId = decodeURIComponent(prodId); } catch (_) {}
        const body = await parseJsonBody(req);
        if (body.stock !== undefined && typeof body.stock !== 'boolean') return sendJson(res, 400, { success: false, error: 'stock must be a boolean.' });
        cafe.menu = cafe.menu || [];
        const pIndex = cafe.menu.findIndex((p) =>
          p.id === prodId ||
          p.name === prodId ||
          (body.id && p.id === body.id)
        );
        if (pIndex < 0) {
          return sendJson(res, 404, { success: false, error: 'Product not found' });
        }
        const current = cafe.menu[pIndex];
        const newStock = body.stock !== undefined ? Boolean(body.stock) : !current.stock;
        current.stock = newStock;
        current.isAvailable = newStock;
        let stockSeq = null;
        if (STORAGE_DRIVER === 'postgres') {
          const persisted = await persistCafeMenuChangesPostgres({
            prisma,
            cafeId,
            cafe,
            changedProducts: [current],
            action: 'stock_toggled',
            runtimeSnapshot,
            apiInstanceId: API_INSTANCE_ID,
            jobPriority: JOB_PRIORITY.cafe_owner,
          });
          stockSeq = persisted?.outboxSeq || null;
        } else {
          await saveDb();
        }
        invalidateCafesDirectoryCache();
        void invalidateCafeReportsCache(cafeId);
        broadcastSyncEvent({
          type: 'product_stock_updated',
          cafeId,
          action: 'stock_toggled',
          productId: current.id,
          stock: newStock,
          ...(stockSeq ? { sseId: stockSeq } : {}),
        });
        return sendJson(res, 200, { success: true, data: current });
      }

      // DELETE /api/cafes/:cafeId/menu/:productId
      if (menuProdMatch && method === 'DELETE') {
        let prodId = menuProdMatch[1];
        try { prodId = decodeURIComponent(prodId); } catch (_) {}
        cafe.menu = cafe.menu || [];
        const removedItems = cafe.menu.filter((p) => p.id === prodId || p.name === prodId);
        if (removedItems.length === 0) {
          return sendJson(res, 404, { success: false, error: 'Product not found' });
        }
        cafe.menu = cafe.menu.filter((p) => p.id !== prodId && p.name !== prodId);
        let productDeleteSeq = null;
        if (STORAGE_DRIVER === 'postgres') {
          const persisted = await persistCafeMenuChangesPostgres({
            prisma,
            cafeId,
            cafe,
            removedProductIds: removedItems.map((p) => p.id),
            action: 'product_deleted',
            runtimeSnapshot,
            apiInstanceId: API_INSTANCE_ID,
            jobPriority: JOB_PRIORITY.cafe_owner,
          });
          productDeleteSeq = persisted?.outboxSeq || null;
        } else {
          await saveDb();
        }
        const removedUrls = removedItems.map((p) => p.image).filter(Boolean);
        if (removedUrls.length) {
          void deleteUnusedBrandingMedia({ cafeId, previousUrls: removedUrls, nextUrls: [] });
        }
        invalidateCafesDirectoryCache();
        void invalidateCafeReportsCache(cafeId);
        broadcastSyncEvent({
          type: 'product_deleted',
          cafeId,
          action: 'product_deleted',
          productId: prodId,
          ...(productDeleteSeq ? { sseId: productDeleteSeq } : {}),
        });
        return sendJson(res, 200, { success: true, message: 'Product deleted' });
      }

      // GET /api/cafes/:cafeId/discount-analytics (Canonical Postgres + Date-range filtered)
      if (subPath === 'discount-analytics' && method === 'GET') {
        const url = new URL(req.url, 'http://localhost');
        const discountReportOpts = {
          range: url.searchParams.get('range') || undefined,
          from: url.searchParams.get('from') || undefined,
          to: url.searchParams.get('to') || undefined,
        };
        if (STORAGE_DRIVER === 'postgres') {
          const cached = await getCachedCafeReport(
            cafeId,
            'discount_analytics',
            { driver: STORAGE_DRIVER, ...discountReportOpts },
            () => getCafeDiscountAnalyticsPostgres(prisma, cafeId, discountReportOpts),
            { ttlSeconds: 30 },
          );
          res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
          return sendJson(res, 200, { success: true, data: cached.data });
        }
        const rangeParam = discountReportOpts.range;
        const fromParam = discountReportOpts.from;
        const toParam = discountReportOpts.to;
        const hasDateFilter = Boolean(rangeParam || fromParam || toParam);
        const resolvedRange = hasDateFilter
          ? resolveReportDateRange({ range: rangeParam || 'custom', from: fromParam, to: toParam })
          : null;

        const lines = (cafe.orders || [])
          .filter((order) => {
            if (!isCompletedOrder(order)) return false;
            if (!resolvedRange) return true;
            const d = extractOrderCairoDate(order);
            return d >= resolvedRange.from && d <= resolvedRange.to;
          })
          .flatMap((order) => (order.itemsDetails || []).map((item) => ({
            ...item,
            orderId: order.id,
            orderDate: extractOrderCairoDate(order),
          })));
        return sendJson(res, 200, { success: true, data: summarizeProductDiscountLines(lines) });
      }

      // GET /api/cafes/:cafeId/reports/sales (Redis + single-flight cached, canonical Postgres + paginated transactions)
      if (subPath === 'reports/sales' && method === 'GET') {
        if (!await allowRate(req, `reports-sales:${cafeId}`, 60, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'Too many report requests.' });
        }
        res.setHeader('Cache-Control', 'private, max-age=15');
        const url = new URL(req.url, 'http://localhost');
        const reportOpts = {
          range: url.searchParams.get('range') || 'month',
          from: url.searchParams.get('from') || undefined,
          to: url.searchParams.get('to') || undefined,
          paymentMethod: url.searchParams.get('paymentMethod') || 'all',
          search: url.searchParams.get('search') || '',
          limit: url.searchParams.get('limit') || '25',
          offset: url.searchParams.get('offset') || '0',
          includeTransactions: url.searchParams.get('includeTransactions') !== '0',
        };
        const cached = await getCachedCafeReport(
          cafeId,
          'reports_sales',
          { driver: STORAGE_DRIVER, ...reportOpts },
          () => (STORAGE_DRIVER === 'postgres'
            ? getCafeSalesReportPostgres(prisma, cafeId, reportOpts)
            : buildCafeSalesReport(cafe.orders || [], reportOpts)),
          { ttlSeconds: 30 },
        );
        res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
        return sendJson(res, 200, { success: true, data: cached.data });
      }

      // GET /api/cafes/:cafeId/orders (paginated & filtered server-side)
      if (subPath === 'orders' && method === 'GET') {
        const url = new URL(req.url, 'http://localhost');
        const rawLimit = url.searchParams.get('limit');
        const rawOffset = url.searchParams.get('offset');
        const limit = rawLimit ? Math.min(200, Math.max(1, Number.parseInt(rawLimit, 10) || 50)) : 50;
        const offset = rawOffset ? Math.max(0, Number.parseInt(rawOffset, 10) || 0) : 0;
        const status = url.searchParams.get('status') || url.searchParams.get('filter') || '';
        const period = url.searchParams.get('period') || '';
        const search = url.searchParams.get('search') || '';
        if (STORAGE_DRIVER === 'postgres') {
          const { orders: data, totalCount, newOrdersCount } = await loadCafeOrdersFromPostgres(prisma, cafeId, {
            limit, offset, status, period, search,
          });
          res.setHeader('Cache-Control', 'private, no-store');
          return sendJson(res, 200, { success: true, data, totalCount, newOrdersCount });
        }
        let allOrders = cafe.orders || [];
        const newOrdersCount = allOrders.filter((o) => (o?.state || 'new') === 'new').length;
        if (status && status !== 'all') {
          allOrders = allOrders.filter((o) => o.state === status);
        }
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          allOrders = allOrders.filter((o) =>
            String(o.id || '').toLowerCase().includes(q) ||
            String(o.customerName || o.customer || '').toLowerCase().includes(q) ||
            String(o.customerPhone || '').toLowerCase().includes(q),
          );
        }
        const paged = allOrders.slice(offset, offset + limit);
        return sendJson(res, 200, { success: true, data: paged, totalCount: allOrders.length, newOrdersCount });
      }

      // GET /api/cafes/:cafeId/offers (PostgreSQL + Redis TTL + Real Order Stats)
      if (subPath === 'offers' && method === 'GET') {
        if (STORAGE_DRIVER === 'postgres') {
          const cached = await getCachedCafeReport(
            cafeId,
            'cafe_offers',
            {},
            () => listCafeOffersWithStats(prisma, cafeId, { includeInactive: true }),
            { ttlSeconds: 45 },
          );
          res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
          return sendJson(res, 200, { success: true, data: cached.data });
        }
        return sendJson(res, 200, { success: true, data: cafe.offers || [] });
      }

      // POST /api/cafes/:cafeId/offers (Create Offer directly in PostgreSQL, zero saveDb)
      if (subPath === 'offers' && method === 'POST') {
        const body = await parseJsonBody(req);
        if (STORAGE_DRIVER === 'postgres') {
          const newOffer = await upsertCafeOffer(prisma, cafeId, body);
          await invalidateCafeReportsCache(cafeId);
          invalidateCafesDirectoryCache();
          invalidatePublicOffersCache();
          await emitRealtimeEvent(
            { cafeId, action: 'offer_added', offer: newOffer },
            { eventType: 'offer.added', aggregateId: newOffer?.id || cafeId, publish: true },
          );
          return sendJson(res, 201, { success: true, data: newOffer });
        }
        const newOffer = {
          id: body.id || `offer_${Date.now()}`,
          cafeId,
          code: body.code || `CUP${Math.floor(100 + Math.random() * 900)}`,
          title: body.title || 'عرض خاص',
          isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
          status: body.status || 'active',
          createdAt: new Date().toISOString(),
        };
        cafe.offers = cafe.offers || [];
        cafe.offers.unshift(newOffer);
        await saveDb();
        broadcastSyncEvent({ cafeId, action: 'offer_added', offer: newOffer });
        return sendJson(res, 201, { success: true, data: newOffer });
      }

      // PUT /api/cafes/:cafeId/offers/:offerId (Update Offer directly in PostgreSQL)
      const offerPutMatch = subPath.match(/^offers\/([a-zA-Z0-9_-]+)$/);
      if (offerPutMatch && (method === 'PUT' || method === 'PATCH')) {
        const offerId = offerPutMatch[1];
        const body = await parseJsonBody(req);
        if (STORAGE_DRIVER === 'postgres') {
          const updated = await upsertCafeOffer(prisma, cafeId, body, offerId);
          await invalidateCafeReportsCache(cafeId);
          invalidateCafesDirectoryCache();
          invalidatePublicOffersCache();
          await emitRealtimeEvent(
            { cafeId, action: 'offer_updated', offer: updated },
            { eventType: 'offer.updated', aggregateId: offerId, publish: true },
          );
          return sendJson(res, 200, { success: true, data: updated });
        }
        return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
      }

      // PATCH /api/cafes/:cafeId/offers/:offerId/toggle
      const offerToggleMatch = subPath.match(/^offers\/([a-zA-Z0-9_-]+)\/toggle$/);
      if (offerToggleMatch && (method === 'PATCH' || method === 'POST')) {
        const offerId = offerToggleMatch[1];
        if (STORAGE_DRIVER === 'postgres') {
          const offer = await toggleCafeOffer(prisma, cafeId, offerId);
          await invalidateCafeReportsCache(cafeId);
          invalidateCafesDirectoryCache();
          invalidatePublicOffersCache();
          await emitRealtimeEvent(
            { cafeId, action: 'offer_toggled', offer },
            { eventType: 'offer.toggled', aggregateId: offerId, publish: true },
          );
          return sendJson(res, 200, { success: true, data: offer });
        }
        cafe.offers = cafe.offers || [];
        const offer = cafe.offers.find((o) => o.id === offerId);
        if (!offer) return sendJson(res, 404, { success: false, error: 'Offer not found' });
        offer.isActive = !offer.isActive;
        await saveDb();
        broadcastSyncEvent({ cafeId, action: 'offer_toggled', offer });
        return sendJson(res, 200, { success: true, data: offer });
      }

      // DELETE /api/cafes/:cafeId/offers/:offerId
      const offerDelMatch = subPath.match(/^offers\/([a-zA-Z0-9_-]+)$/);
      if (offerDelMatch && method === 'DELETE') {
        const offerId = offerDelMatch[1];
        if (STORAGE_DRIVER === 'postgres') {
          await deleteCafeOffer(prisma, cafeId, offerId);
          await invalidateCafeReportsCache(cafeId);
          invalidateCafesDirectoryCache();
          invalidatePublicOffersCache();
          await emitRealtimeEvent(
            { cafeId, action: 'offer_deleted', offerId },
            { eventType: 'offer.deleted', aggregateId: offerId, publish: true },
          );
          return sendJson(res, 200, { success: true, message: 'Offer deleted' });
        }
        cafe.offers = (cafe.offers || []).filter((o) => o.id !== offerId);
        await saveDb();
        broadcastSyncEvent({ cafeId, action: 'offer_deleted', offerId });
        return sendJson(res, 200, { success: true, message: 'Offer deleted' });
      }

      // GET /api/cafes/:cafeId/loyalty-programs (Redis TTL cached)
      if (subPath === 'loyalty-programs' && method === 'GET') {
        if (STORAGE_DRIVER === 'postgres') {
          const cached = await getCachedCafeReport(
            cafeId,
            'cafe_loyalty',
            {},
            () => listCafeLoyaltyProgramsWithStats(prisma, cafeId),
            { ttlSeconds: 45 },
          );
          res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
          return sendJson(res, 200, { success: true, data: cached.data });
        }
        return sendJson(res, 200, { success: true, data: cafe.loyaltyPrograms || [] });
      }

      // POST /api/cafes/:cafeId/loyalty-programs
      if (subPath === 'loyalty-programs' && method === 'POST') {
        const body = await parseJsonBody(req);
        if (STORAGE_DRIVER === 'postgres') {
          const created = await upsertCafeLoyaltyProgram(prisma, cafeId, body);
          if (created.isPrimary) {
            cafe.requiredOrdersForReward = created.requiredOrders;
            await invalidateCatalogCache([cafeId]);
          }
          await invalidateCafeReportsCache(cafeId);
          invalidateCafesDirectoryCache();
          await emitRealtimeEvent(
            { cafeId, action: 'loyalty_updated', program: created },
            { eventType: 'loyalty.updated', aggregateId: created?.id || cafeId },
          );
          return sendJson(res, 201, { success: true, data: created });
        }
        return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
      }

      // PUT /api/cafes/:cafeId/loyalty-programs/:programId
      const loyPutMatch = subPath.match(/^loyalty-programs\/([a-zA-Z0-9_-]+)$/);
      if (loyPutMatch && (method === 'PUT' || method === 'PATCH')) {
        const body = await parseJsonBody(req);
        if (STORAGE_DRIVER === 'postgres') {
          const updated = await upsertCafeLoyaltyProgram(prisma, cafeId, body, loyPutMatch[1]);
          if (updated.isPrimary) {
            cafe.requiredOrdersForReward = updated.requiredOrders;
            await invalidateCatalogCache([cafeId]);
          }
          await invalidateCafeReportsCache(cafeId);
          invalidateCafesDirectoryCache();
          await emitRealtimeEvent(
            { cafeId, action: 'loyalty_updated', program: updated },
            { eventType: 'loyalty.updated', aggregateId: loyPutMatch[1] },
          );
          return sendJson(res, 200, { success: true, data: updated });
        }
        return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
      }

      // PATCH /api/cafes/:cafeId/loyalty-programs/:programId/toggle
      const loyToggleMatch = subPath.match(/^loyalty-programs\/([a-zA-Z0-9_-]+)\/toggle$/);
      if (loyToggleMatch && (method === 'PATCH' || method === 'POST')) {
        if (STORAGE_DRIVER === 'postgres') {
          const updated = await toggleCafeLoyaltyProgram(prisma, cafeId, loyToggleMatch[1]);
          await invalidateCafeReportsCache(cafeId);
          invalidateCafesDirectoryCache();
          await emitRealtimeEvent(
            { cafeId, action: 'loyalty_updated', program: updated },
            { eventType: 'loyalty.updated', aggregateId: loyToggleMatch[1] },
          );
          return sendJson(res, 200, { success: true, data: updated });
        }
        return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
      }

      // PATCH /api/cafes/:cafeId/loyalty-programs/:programId/primary
      const loyPrimaryMatch = subPath.match(/^loyalty-programs\/([a-zA-Z0-9_-]+)\/primary$/);
      if (loyPrimaryMatch && (method === 'PATCH' || method === 'POST')) {
        if (STORAGE_DRIVER === 'postgres') {
          const updated = await setPrimaryCafeLoyaltyProgram(prisma, cafeId, loyPrimaryMatch[1]);
          cafe.requiredOrdersForReward = updated.requiredOrders;
          await invalidateCatalogCache([cafeId]);
          await invalidateCafeReportsCache(cafeId);
          invalidateCafesDirectoryCache();
          await emitRealtimeEvent(
            { cafeId, action: 'loyalty_updated', program: updated },
            { eventType: 'loyalty.updated', aggregateId: loyPrimaryMatch[1] },
          );
          return sendJson(res, 200, { success: true, data: updated });
        }
        return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
      }

      // DELETE /api/cafes/:cafeId/loyalty-programs/:programId
      const loyDelMatch = subPath.match(/^loyalty-programs\/([a-zA-Z0-9_-]+)$/);
      if (loyDelMatch && method === 'DELETE') {
        if (STORAGE_DRIVER === 'postgres') {
          await deleteCafeLoyaltyProgram(prisma, cafeId, loyDelMatch[1]);
          await invalidateCafeReportsCache(cafeId);
          invalidateCafesDirectoryCache();
          await emitRealtimeEvent(
            { cafeId, action: 'loyalty_updated', programId: loyDelMatch[1] },
            { eventType: 'loyalty.updated', aggregateId: loyDelMatch[1] },
          );
          return sendJson(res, 200, { success: true, message: 'Loyalty program deleted' });
        }
        return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
      }

      // GET /api/cafes/:cafeId/customers (Paginated, Filtered, Real KPIs + short Redis cache)
      if (subPath === 'customers' && method === 'GET') {
        if (STORAGE_DRIVER === 'postgres') {
          const url = new URL(req.url, 'http://localhost');
          const params = parseCustomerQueryParams(url.searchParams);
          if (url.searchParams.get('export') === '1') {
            const items = await exportCafeCustomers(prisma, cafeId, params);
            return sendJson(res, 200, { success: true, data: items });
          }
          const includeSummary = params.page === 1 && params.search === '' && params.segment === 'all';
          const cached = await getCachedCafeReport(
            cafeId,
            'cafe_customers',
            params,
            () => getCafeCustomersPage(prisma, cafeId, { ...params, includeSummary }),
            { ttlSeconds: 15 },
          );
          const pageData = cached.data;
          const summary = includeSummary
            ? pageData.summary
            : (await getCachedCafeReport(cafeId, 'cafe_customers_summary', {}, async () => {
              const summaryPage = await getCafeCustomersPage(prisma, cafeId, {
                ...params, page: 1, pageSize: 1, offset: 0, segment: 'all', search: '', includeSummary: true,
              });
              return summaryPage.summary;
            }, { ttlSeconds: 60 })).data;
          res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
          return sendJson(res, 200, {
            success: true,
            data: pageData.items,
            summary,
            pagination: pageData.pagination,
          });
        }
        return sendJson(res, 200, { success: true, data: cafe.customers || [] });
      }

      // POST /api/cafes/:cafeId/customers (Create Customer in PostgreSQL)
      if (subPath === 'customers' && method === 'POST') {
        const body = await parseJsonBody(req);
        if (STORAGE_DRIVER === 'postgres') {
          const created = await createCafeCustomer(prisma, cafeId, body);
          await invalidateCafeReportsCache(cafeId);
          await emitRealtimeEvent(
            { cafeId, action: 'customer_created', customer: created },
            { eventType: 'customer.created', aggregateId: created?.id || cafeId },
          );
          return sendJson(res, 201, { success: true, data: created });
        }
        return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required for customer creation.' });
      }

      // POST /api/cafes/:cafeId/customers/discounts (Targeted Discount / Re-engagement)
      if (subPath === 'customers/discounts' && method === 'POST') {
        const permCtx = await requireCafePermission(req, res, cafeId, 'customers');
        if (!permCtx) return;
        const body = await parseJsonBody(req);
        if (STORAGE_DRIVER === 'postgres') {
          const result = await applyCafeCustomerDiscount(prisma, cafeId, body);
          await invalidateCafeReportsCache(cafeId);
          invalidateCustomerPersonalDiscountCache(result?.phone || body?.phone || null);
          await emitRealtimeEvent(
            { cafeId, action: 'customer_discounts_updated', ...result },
            { eventType: 'customer.discounts_updated', aggregateId: cafeId },
          );
          return sendJson(res, 200, { success: true, data: result });
        }
        return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required for customer discounts.' });
      }

      // GET /api/cafes/:cafeId/customers/:customerId/orders (Real Recent Orders for this Cafe Only)
      const custOrdersMatch = subPath.match(/^customers\/([^/]+)\/orders$/);
      if (custOrdersMatch && method === 'GET') {
        if (!await requireCafeOwner(req, res, cafeId)) return;
        res.setHeader('Cache-Control', 'private, no-store');
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 200, { success: true, data: [] });
        }
        let customerId = custOrdersMatch[1];
        try { customerId = decodeURIComponent(customerId); } catch (_) {}
        const url = new URL(req.url, 'http://localhost');
        const limit = Number(url.searchParams.get('limit')) || 5;
        const orders = await getCafeCustomerRecentOrders(prisma, cafeId, customerId, limit);
        return sendJson(res, 200, { success: true, data: orders });
      }

      // DELETE /api/cafes/:cafeId/customers/:customerId/discount (Remove Active Discount)
      const custDiscountDelMatch = subPath.match(/^customers\/([^/]+)\/discount$/);
      if (custDiscountDelMatch && method === 'DELETE') {
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
        }
        let customerId = custDiscountDelMatch[1];
        try { customerId = decodeURIComponent(customerId); } catch (_) {}
        const updated = await removeCafeCustomerDiscount(prisma, cafeId, customerId);
        await invalidateCafeReportsCache(cafeId);
        invalidateCustomerPersonalDiscountCache(updated?.phone || null);
        await emitRealtimeEvent(
          { cafeId, action: 'customer_discounts_updated', customer: updated },
          { eventType: 'customer.discounts_updated', aggregateId: customerId || cafeId },
        );
        return sendJson(res, 200, { success: true, data: updated });
      }

      // GET /api/cafes/:cafeId/public-offers (Mobile customer-safe active public offers, Redis cached, no order stats scan)
      if (subPath === 'public-offers' && method === 'GET') {
        if (!await allowRate(req, `public-cafe-offers:${resolveClientIp(req)}`, 180, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'Too many requests.' });
        }
        if (!await isCafePubliclyVisible(cafeId, cafe)) {
          return sendJson(res, 404, { success: false, error: `Cafe with id ${cafeId} not found` });
        }
        const todayCairo = getTodayCairoDate();
        if (STORAGE_DRIVER === 'postgres') {
          const cached = await getCachedCafeReport(
            cafeId,
            'public_cafe_offers',
            { day: todayCairo },
            async () => {
              const rows = await prisma.$queryRawUnsafe(`
                SELECT
                  o.id, o."cafeId", o.code, o.title, o."titleEn", o.description, o."descriptionEn",
                  o."discountType", o."discountValue", o."requiredCups", o."minOrder", o."maxCap",
                  COALESCE(o."maxPerUser", 1) AS "maxPerUser", o.scope, o."targetCategory",
                  o."targetProductId", o."targetProductName", o."targetAudience",
                  o."validFrom", o."validUntil", o."isActive", o."createdAt"
                FROM cafe_offers o
                WHERE o."cafeId" = $1
                  AND o."isActive" = TRUE
                  AND COALESCE(o.status, 'active') = 'active'
                  AND COALESCE(o."targetAudience", 'allCustomers') IN ('all', 'allCustomers', 'all_customers', 'unspecified', '')
                  AND (o."validFrom" IS NULL OR o."validFrom" = '' OR o."validFrom" <= $2)
                  AND (o."validUntil" IS NULL OR o."validUntil" = '' OR o."validUntil" >= $2)
                ORDER BY o."createdAt" DESC, o.id DESC
              `, cafeId, todayCairo);
              return rows;
            },
            { ttlSeconds: 45 },
          );
          res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
          return sendJsonWithEtag({ success: true, data: Array.isArray(cached.data) ? cached.data : [] }, 'public, max-age=30, stale-while-revalidate=60');
        }
        const publicAudiences = new Set(['all', 'allCustomers', 'all_customers', 'unspecified', '']);
        const list = (cafe.offers || []).filter((o) =>
          o.isActive !== false &&
          (!o.status || o.status === 'active') &&
          (!o.targetAudience || publicAudiences.has(o.targetAudience)) &&
          (!o.validFrom || o.validFrom <= todayCairo) &&
          (!o.validUntil || o.validUntil >= todayCairo),
        );
        return sendJson(res, 200, { success: true, data: list });
      }

      // POST /api/cafes/:cafeId/offers/validate (Constant-response & constant-time promo code validation to prevent code enumeration)
      if (subPath === 'offers/validate' && method === 'POST') {
        const startedAt = Date.now();
        const customer = await getCustomerFromRequest(req, customerAuthService);
        if (!customer) {
          return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
        }
        if (!await allowRate(req, `validate-offer:${customer.id}`, 20, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'محاولات كثيرة للتحقق من الكوبون. انتظر دقيقة.' });
        }
        if (!await isCafePubliclyVisible(cafeId, cafe)) {
          await waitMinimumElapsed(startedAt);
          return sendJson(res, 400, { success: false, error: GENERIC_PROMO_ERROR });
        }
        const body = await parseJsonBody(req);
        const code = typeof body.code === 'string' ? body.code.trim() : '';
        if (!code || code.length > 64) {
          await waitMinimumElapsed(startedAt);
          return sendJson(res, 400, { success: false, error: GENERIC_PROMO_ERROR });
        }
        try {
          let pricingMenu = cafe.menu || [];
          let pricingOffers = Array.isArray(cafe.offers) ? cafe.offers : [];
          if (STORAGE_DRIVER === 'postgres') {
            const [loadedMenu, cachedOffers] = await Promise.all([
              getPricingCatalog(cafeId),
              getCachedCafeReport(
                cafeId,
                'active_offers_pricing',
                {},
                () => listCafeOffersWithStats(prisma, cafeId, { includeInactive: false }),
                { ttlSeconds: 60 },
              ),
            ]);
            pricingMenu = loadedMenu;
            pricingOffers = Array.isArray(cachedOffers.data) ? cachedOffers.data : [];
          }
          const matched = pricingOffers.find((o) =>
            o.isActive !== false && (
              (o.code && o.code.toUpperCase() === code.toUpperCase()) ||
              (o.title && o.title.trim().toLowerCase() === code.toLowerCase()) ||
              o.id === code
            ),
          );
          if (!matched) {
            await waitMinimumElapsed(startedAt);
            return sendJson(res, 400, { success: false, error: GENERIC_PROMO_ERROR });
          }
          const phoneVariants = customerPhoneLookupVariants(customer.phoneNumber || '');
          const customerStats = STORAGE_DRIVER === 'postgres' && phoneVariants.length
            ? await getCustomerCafeOfferEligibilityStats(prisma, { cafeId, phoneVariants, offerId: matched.id })
            : null;
          const pricingCafe = { ...cafe, menu: pricingMenu, offers: pricingOffers };
          const calculated = priceCustomerOrder(pricingCafe, { items: body.items, offerCode: code }, { customerStats });
          await waitMinimumElapsed(startedAt);
          return sendJson(res, 200, {
            success: true,
            data: {
              discount: calculated.orderDiscount,
              offer: {
                id: matched.id,
                cafeId: matched.cafeId,
                code: matched.code,
                title: matched.title,
                titleEn: matched.titleEn || matched.title,
                description: matched.desc || matched.description || '',
                descriptionEn: matched.detailEn || matched.descriptionEn || '',
                discountType: matched.discountType,
                discountValue: matched.discountValue,
                requiredCups: matched.requiredCups || 0,
                scope: matched.scope || 'entireMenu',
                targetCategory: matched.targetCategory || null,
                targetProductId: matched.targetProductId || null,
                targetProductName: matched.targetProductName || null,
                targetAudience: matched.targetAudience || 'allCustomers',
                minOrder: Number(matched.minOrder || 0),
                maxCap: Number(matched.maxCap || 0),
                validFrom: matched.validFrom || '',
                validUntil: matched.validUntil || '',
                maxPerUser: Number(matched.maxPerUser || 1),
                isActive: true,
              },
            },
          });
        } catch {
          await waitMinimumElapsed(startedAt);
          return sendJson(res, 400, { success: false, error: GENERIC_PROMO_ERROR });
        }
      }

      // GET /api/cafes/:cafeId/public-reviews (Mobile: Latest 5 written comments + rating summary, Redis cached)
      if (subPath === 'public-reviews' && method === 'GET') {
        if (!await allowRate(req, `public-reviews:${resolveClientIp(req)}`, 180, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'Too many requests.' });
        }
        if (!await isCafePubliclyVisible(cafeId, cafe)) {
          return sendJson(res, 404, { success: false, error: `Cafe with id ${cafeId} not found` });
        }
        res.setHeader('Cache-Control', 'public, max-age=60');
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 200, { success: true, data: { reviewCount: cafe.reviewsCount || 0, averageRating: cafe.rating || 0, comments: [] } });
        }
        const cached = await getCachedCafeReport(
          cafeId,
          'public_reviews',
          {},
          () => getPublicCafeLatestComments(prisma, cafeId, 5),
          { ttlSeconds: 60 },
        );
        res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
        return sendJson(res, 200, { success: true, data: cached.data });
      }

      // POST /api/cafes/:cafeId/reviews/:reviewId/report (UGC moderation reporting)
      const reportReviewMatch = subPath.match(/^reviews\/([^/]+)\/report$/);
      if (reportReviewMatch && method === 'POST') {
        if (!await allowRate(req, `review-report:${resolveClientIp(req)}`, 20, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'محاولات إبلاغ كثيرة. حاول بعد دقيقة.' });
        }
        const customer = await getCustomerFromRequest(req, customerAuthService);
        if (!customer) {
          return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
        }
        if (!await isCafePubliclyVisible(cafeId, cafe)) {
          return sendJson(res, 404, { success: false, error: `Cafe with id ${cafeId} not found` });
        }
        const body = await parseJsonBody(req);
        const reviewId = decodeURIComponent(reportReviewMatch[1]);
        const result = await reportCafeReview(prisma, cafeId, reviewId, {
          reporterKey: customer.id || customer.phoneNumber,
          reason: body?.reason,
        });
        return sendJson(res, 200, { success: true, data: result });
      }

      // GET /api/cafes/:cafeId/reviews (Owner: Paginated + Filtered Reviews, short Redis cache)
      if (subPath === 'reviews' && method === 'GET') {
        const reviewPermCtx = await requireCafePermission(req, res, cafeId);
        if (!reviewPermCtx) return;
        if (!canAccessCafeReviews(reviewPermCtx)) {
          return sendJson(res, 403, { success: false, error: 'عرض التقييمات يتطلب صلاحية العملاء أو مدير الفرع.' });
        }
        await ensureCafeReviewsSchema(prisma);
        const url = new URL(req.url, 'http://localhost');
        const { page, pageSize } = parseReviewPagination(url.searchParams);
        const filters = parseReviewFilters(url.searchParams);
        const cached = await getCachedCafeReport(
          cafeId,
          'owner_reviews',
          { page, pageSize, ...filters },
          () => getCafeReviewPage(
            (...args) => prisma.$queryRawUnsafe(...args),
            cafeId,
            page,
            pageSize,
            filters,
          ),
          { ttlSeconds: 20 },
        );
        res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
        return sendJson(res, 200, { success: true, data: cached.data });
      }

      // POST /api/cafes/:cafeId/reviews/:reviewId/reply (Owner Reply)
      const reviewReplyMatch = subPath.match(/^reviews\/([^/]+)\/reply$/);
      if (reviewReplyMatch && method === 'POST') {
        const body = await parseJsonBody(req);
        let reviewId = reviewReplyMatch[1];
        try { reviewId = decodeURIComponent(reviewId); } catch (_) {}
        const updated = await replyToCafeReview(prisma, cafeId, reviewId, body?.reply);
        await invalidateCafeReportsCache(cafeId);
        await emitRealtimeEvent(
          { cafeId, action: 'review_updated', review: updated },
          { eventType: 'review.updated', aggregateId: reviewId },
        );
        return sendJson(res, 200, { success: true, data: updated });
      }

      // =========================================================================
      // STAFF & GRANULAR RBAC ENDPOINTS (/api/cafes/:cafeId/staff*)
      // =========================================================================
      if (subPath === 'staff' && method === 'GET') {
        const permCtx = await requireCafePermission(req, res, cafeId, null);
        if (!permCtx) return;
        if (permCtx.role === 'cafe_staff' && permCtx.roleKey !== 'cafe_manager' && !permCtx.permissions.includes('payroll')) {
          return sendJson(res, 403, { success: false, error: 'عرض فريق العمل متاح للمالك أو مدير الفرع فقط.' });
        }
        res.setHeader('Cache-Control', 'private, no-store');
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 200, { success: true, data: { items: [], summary: { totalCount: 0, activeCount: 0, invitedCount: 0, suspendedCount: 0 }, pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } } });
        }
        const url = new URL(req.url, 'http://localhost');
        const data = await listCafeStaff(prisma, cafeId, {
          status: url.searchParams.get('status') || 'all',
          roleKey: url.searchParams.get('roleKey') || 'all',
          search: url.searchParams.get('search') || '',
          page: url.searchParams.get('page') || 1,
          pageSize: url.searchParams.get('pageSize') || 25,
        });
        return sendJson(res, 200, { success: true, data });
      }

      if (subPath === 'staff' && method === 'POST') {
        const permCtx = await requireCafePermission(req, res, cafeId, null, { ownerOnly: true });
        if (!permCtx) return;
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
        }
        const body = await parseJsonBody(req);
        const result = await createOrInviteCafeStaff(prisma, cafeId, body, {
          userId: permCtx.sub,
          ipAddress: req.socket?.remoteAddress || null,
          userAgent: req.headers['user-agent'] || null,
        });
        if (result.error) return sendJson(res, result.statusCode || 400, { success: false, error: result.error });
        await emitRealtimeEvent(
          { cafeId, action: 'staff_updated', staff: result.staff },
          { eventType: 'staff.updated', aggregateId: result?.staff?.id || cafeId },
        );
        return sendJson(res, result.statusCode || 201, { success: true, data: result });
      }

      const staffItemMatch = subPath.match(/^staff\/([^/]+)$/);
      if (staffItemMatch && (method === 'PATCH' || method === 'PUT')) {
        const permCtx = await requireCafePermission(req, res, cafeId, null, { ownerOnly: true });
        if (!permCtx) return;
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
        }
        let staffId = staffItemMatch[1];
        try { staffId = decodeURIComponent(staffId); } catch (_) {}
        const body = await parseJsonBody(req);
        const result = await updateCafeStaff(prisma, cafeId, staffId, body, {
          userId: permCtx.sub,
          ipAddress: req.socket?.remoteAddress || null,
          userAgent: req.headers['user-agent'] || null,
        });
        if (result.error) return sendJson(res, result.statusCode || 400, { success: false, error: result.error });
        await emitRealtimeEvent(
          { cafeId, action: 'staff_updated', staff: result.staff },
          { eventType: 'staff.updated', aggregateId: staffId },
        );
        return sendJson(res, 200, { success: true, data: result.staff });
      }

      if (staffItemMatch && method === 'DELETE') {
        const permCtx = await requireCafePermission(req, res, cafeId, null, { ownerOnly: true });
        if (!permCtx) return;
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 400, { success: false, error: 'PostgreSQL storage is required.' });
        }
        let staffId = staffItemMatch[1];
        try { staffId = decodeURIComponent(staffId); } catch (_) {}
        const result = await removeCafeStaff(prisma, cafeId, staffId, {
          userId: permCtx.sub,
          ipAddress: req.socket?.remoteAddress || null,
          userAgent: req.headers['user-agent'] || null,
        });
        if (result.error) return sendJson(res, result.statusCode || 400, { success: false, error: result.error });
        await emitRealtimeEvent(
          { cafeId, action: 'staff_updated', staffId },
          { eventType: 'staff.updated', aggregateId: staffId },
        );
        return sendJson(res, 200, { success: true, data: result });
      }

      const staffActivityMatch = subPath.match(/^staff\/([^/]+)\/activity$/);
      if (staffActivityMatch && method === 'GET') {
        const permCtx = await requireCafePermission(req, res, cafeId, null);
        if (!permCtx) return;
        if (permCtx.role === 'cafe_staff' && permCtx.roleKey !== 'cafe_manager') {
          return sendJson(res, 403, { success: false, error: 'سجل نشاط الفريق متاح للمالك أو مدير الفرع فقط.' });
        }
        res.setHeader('Cache-Control', 'private, no-store');
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 200, { success: true, data: { items: [] } });
        }
        let staffId = staffActivityMatch[1];
        try { staffId = decodeURIComponent(staffId); } catch (_) {}
        const url = new URL(req.url, 'http://localhost');
        const result = await getStaffActivityLog(prisma, cafeId, staffId, {
          pageSize: url.searchParams.get('pageSize') || 30,
        });
        if (result.error) return sendJson(res, result.statusCode || 400, { success: false, error: result.error });
        return sendJson(res, 200, { success: true, data: result });
      }

      // =========================================================================
      // PLATFORM-SCOPED CAFE FINANCE ENDPOINTS (/api/cafes/:cafeId/finance*)
      // =========================================================================
      if (subPath === 'finance/summary' && method === 'GET') {
        const permCtx = await requireCafePermission(req, res, cafeId, 'payroll');
        if (!permCtx) return;
        res.setHeader('Cache-Control', 'private, no-store');
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 200, { success: true, data: { month: '', ordersCount: 0, netSales: 0, cashSales: 0, onlineSales: 0, totalDiscounts: 0, commissionRate: 0, fixedFeePerOrder: 0, monthlySubscriptionFee: 0, platformCommission: 0, cafeNetEarnings: 0, outstandingPlatformDue: 0 } });
        }
        const url = new URL(req.url, 'http://localhost');
        const monthParam = url.searchParams.get('month') || '';
        const cached = await getCachedCafeReport(
          cafeId,
          'finance_summary',
          { month: monthParam },
          () => getCafeFinanceSummary(prisma, cafeId, { month: monthParam }),
          { ttlSeconds: 30 },
        );
        res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
        return sendJson(res, 200, { success: true, data: cached.data });
      }

      if (subPath === 'finance/orders' && method === 'GET') {
        const permCtx = await requireCafePermission(req, res, cafeId, 'payroll');
        if (!permCtx) return;
        res.setHeader('Cache-Control', 'private, max-age=15');
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 200, { success: true, data: { month: '', items: [], pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 } } });
        }
        const url = new URL(req.url, 'http://localhost');
        const opts = {
          month: url.searchParams.get('month') || '',
          page: url.searchParams.get('page') || 1,
          pageSize: url.searchParams.get('pageSize') || 25,
        };
        const cached = await getCachedCafeReport(
          cafeId,
          'finance_orders',
          opts,
          () => listCafeFinanceOrders(prisma, cafeId, opts),
          { ttlSeconds: 30 },
        );
        res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
        return sendJson(res, 200, { success: true, data: cached.data });
      }

      if (subPath === 'finance/invoices' && method === 'GET') {
        const permCtx = await requireCafePermission(req, res, cafeId, 'payroll');
        if (!permCtx) return;
        res.setHeader('Cache-Control', 'private, max-age=20');
        if (STORAGE_DRIVER !== 'postgres') {
          return sendJson(res, 200, { success: true, data: { items: [] } });
        }
        const url = new URL(req.url, 'http://localhost');
        const opts = {
          page: url.searchParams.get('page') || 1,
          pageSize: url.searchParams.get('pageSize') || 20,
        };
        const cached = await getCachedCafeReport(
          cafeId,
          'finance_invoices',
          opts,
          () => listCafePlatformInvoices(prisma, cafeId, opts),
          { ttlSeconds: 45 },
        );
        res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
        return sendJson(res, 200, { success: true, data: cached.data });
      }

      if (subPath === 'reviews' && method === 'POST') {
        if (!await allowRate(req, 'customer-review', 10, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'محاولات تقييم كثيرة. حاول بعد دقيقة.' });
        }
        const customer = await getCustomerFromRequest(req, customerAuthService);
        if (!customer) {
          return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
        }
        if (!await isCafePubliclyVisible(cafeId, cafe)) {
          return sendJson(res, 404, { success: false, error: `Cafe with id ${cafeId} not found` });
        }
        const body = await parseJsonBody(req);
        const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
        const customerPhone = customer.phoneNumber;
        const customerName = typeof body.customerName === 'string' && body.customerName.trim()
          ? body.customerName.trim().slice(0, 120)
          : (customer.fullName || 'عميل CupBack');
        const rating = Number(body.rating);
        const comment = typeof body.comment === 'string' ? body.comment : '';
        const tags = Array.isArray(body.tags)
          ? body.tags.filter((tag) => typeof tag === 'string').slice(0, 10).map((tag) => tag.slice(0, 80))
          : [];
        let order = null;
        if (STORAGE_DRIVER === 'postgres') {
          order = await findOrderForCustomerReview(prisma, cafeId, { orderId, customer });
          if (!order && (!orderId || orderId.startsWith('direct_'))) {
            return sendJson(res, 409, { success: false, error: 'يمكنك تقييم الكافيه بعد استلام طلب مكتمل واحد على الأقل منه.' });
          }
        } else {
          for (const candidate of cafe.orders || []) {
            if (candidate.id === orderId || candidate.id === `#${orderId}` || `#${candidate.id}` === orderId) {
              order = candidate;
              break;
            }
          }
        }
        if (!order) return sendJson(res, 404, { success: false, error: 'الطلب غير موجود.' });
        if (!isCustomerOrderOwnedBy(order, customer)) {
          return sendJson(res, 403, { success: false, error: 'Not authorized to review this order.' });
        }
        const validation = validateCafeReview({
          order,
          rating,
          comment,
          customerPhone,
          orderPhone: order.customerPhone || order.phone || '',
        });
        if (!validation.valid) return sendJson(res, 409, { success: false, error: validation.error });
        const inserted = await prisma.$queryRawUnsafe(`
          INSERT INTO cafe_customer_reviews(id,cafe_id,order_id,customer_phone,customer_name,rating,comment,tags,created_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,NOW())
          ON CONFLICT (cafe_id, order_id) WHERE order_id IS NOT NULL DO NOTHING
          RETURNING id
        `, randomUUID(), cafeId, order.id, normalizeOwnerPhone(customerPhone), customerName.slice(0, 120), rating, validation.comment, JSON.stringify(tags));
        if (!inserted.length) return sendJson(res, 409, { success: false, error: 'تم تقييم هذا الطلب مسبقًا.' });
        try {
          const agg = await prisma.$queryRawUnsafe(
            `SELECT COUNT(*)::int AS cnt, COALESCE(ROUND(AVG(rating)::numeric, 1), 0) AS avg_rating FROM cafe_customer_reviews WHERE cafe_id = $1 AND COALESCE(is_hidden, FALSE) = FALSE`,
            cafeId,
          );
          if (agg[0]) {
            const nextRating = Number(agg[0].avg_rating || 0);
            const nextCount = Number(agg[0].cnt || 0);
            cafe.rating = nextRating;
            cafe.reviewsCount = nextCount;
            await prisma.$executeRawUnsafe(
              `UPDATE cafes SET rating = $1, "updatedAt" = NOW() WHERE id = $2`,
              nextRating,
              cafeId,
            );
          }
        } catch {
          // Non-blocking rating sync
        }
        await invalidateCafeReportsCache(cafeId);
        await invalidateCatalogCache([cafeId]);
        invalidateCafesDirectoryCache();
        await emitRealtimeEvent(
          { cafeId, action: 'review_created', orderId: order.id, rating },
          { eventType: 'review.created', aggregateId: String(order.id) },
        );
        return sendJson(res, 201, { success: true, data: { cafeId, orderId: order.id, rating, comment: validation.comment } });
      }

      // POST /api/cafes/:cafeId/stamps (Counter Stamp — RBAC + Rate limit + Direct DB, no saveDb in Postgres)
      if (subPath === 'stamps' && method === 'POST') {
        const permCtx = await requireCafePermission(req, res, cafeId, 'customers');
        if (!permCtx) return;
        if (!await allowRate(req, `cafe-stamp:${cafeId}`, 60, 60_000)) {
          return sendJson(res, 429, { success: false, error: 'Too many stamp requests. Please wait a minute.' });
        }
        const body = await parseJsonBody(req);
        if (STORAGE_DRIVER === 'postgres') {
          const addedCups = Math.max(1, Math.min(50, parseInt(body?.cups, 10) || 1));
          const cust = await recordCafeStampInDb(prisma, cafeId, {
            phone: body?.phone || '',
            cups: addedCups,
            customerName: body?.customerName || '',
          });
          if (cust?.id) {
            await recordLoyaltyLedgerEntry(prisma, {
              cafeId,
              customerId: cust.id,
              eventType: 'earn_counter',
              deltaStamps: addedCups,
              note: 'Counter QR stamp recorded',
            }).catch(() => {});
            const primaryProg = await getPrimaryLoyaltyProgramForCafe(prisma, cafeId).catch(() => null);
            const reqOrders = Number(primaryProg?.requiredOrders || cafe.requiredOrdersForReward || 6);
            if (Number(cust.stampsCount || 0) >= reqOrders) {
              const accRows = await prisma.$queryRawUnsafe(
                `SELECT id FROM customer_accounts WHERE right(regexp_replace(COALESCE(phone_number, ''), '[^0-9]', '', 'g'), 9) = $1 LIMIT 1`,
                String(cust.phone || '').replace(/[^0-9]/g, '').slice(-9),
              ).catch(() => []);
              if (accRows[0]?.id) {
                void enqueueLoyaltyNotificationJob({
                  customerId: accRows[0].id,
                  cafeId,
                  cafeName: cafe.name,
                  cafeNameEn: cafe.nameEn,
                  rewardTitle: primaryProg?.title || '',
                  rewardTitleEn: primaryProg?.titleEn || '',
                  stampsCount: Number(cust.stampsCount || 0),
                  requiredOrders: reqOrders,
                  eventType: 'unlocked',
                });
              }
            }
          }
          await invalidateCafeReportsCache(cafeId);
          invalidateCustomerLoyaltyCache(cust?.phone || body.phone || null);
          await emitRealtimeEvent(
            { cafeId, action: 'stamp_recorded', customer: cust },
            { eventType: 'stamp.recorded', aggregateId: cust?.id || cafeId },
          );
          return sendJson(res, 200, { success: true, data: cust });
        }
        const phone = (body.phone || '').trim();
        const cups = Math.max(1, Math.min(50, parseInt(body.cups, 10) || 1));
        cafe.customers = cafe.customers || [];
        let cust = cafe.customers.find((c) => c.phone.replace(/[^0-9]/g, '').slice(-9) === phone.replace(/[^0-9]/g, '').slice(-9));
        if (cust) {
          cust.stampsCount = (cust.stampsCount || 0) + cups;
          cust.orders = (cust.orders || 0) + 1;
          cust.lastVisit = 'اليوم';
        } else {
          cust = {
            id: `cust_${Date.now()}`,
            name: body.customerName || `عميل (${phone})`,
            nameEn: body.customerName || `Customer (${phone})`,
            phone,
            segmentKey: 'new',
            segment: '🌱 عميل جديد',
            orders: 1,
            stampsCount: cups,
            totalSpent: 0,
            spent: '0 ج.م',
            fav: '',
            lastVisit: 'اليوم',
            discount: 'لا يوجد',
          };
          cafe.customers.unshift(cust);
        }
        await saveDb();
        broadcastSyncEvent({ cafeId, action: 'stamp_recorded', customer: cust });
        return sendJson(res, 200, { success: true, data: cust });
      }
    }

    // -------------------------------------------------------------------------
    // 4. Global Orders Endpoints (Placed from mobile or web)
    // -------------------------------------------------------------------------
    async function loadCafeDirectFromPostgres(cafeId, { includeCatalog = true, includeAppearance = false } = {}) {
      const rows = await prisma.$queryRawUnsafe(
        `SELECT id, name, "nameEn", category, location, phone, rating::float AS rating,
                COALESCE("isOpen", TRUE) AS "isOpen", COALESCE("statusNote", '') AS "statusNote",
                "brandColorHex", "brandFont", COALESCE("requiredOrdersForReward", 6)::int AS "requiredOrdersForReward",
                COALESCE(is_listed, TRUE) AS "isListed", COALESCE(is_test, FALSE) AS "isTest",
                area_id AS "areaId"
         FROM cafes WHERE id = $1 LIMIT 1`,
        cafeId,
      );
      const row = rows[0];
      if (!row) return null;
      const [catalogs, appearances] = await Promise.all([
        includeCatalog ? readNormalizedCatalog(prisma, [cafeId]) : Promise.resolve(null),
        includeAppearance ? readNormalizedAppearance(prisma, [cafeId]) : Promise.resolve(null),
      ]);
      return {
        id: row.id,
        name: row.name || '',
        nameEn: row.nameEn || row.name || '',
        category: row.category || 'مقهى مختص',
        location: row.location || '',
        phone: row.phone || '',
        rating: Number(row.rating ?? 0),
        requiredOrdersForReward: Number(row.requiredOrdersForReward || 6),
        isListed: row.isListed !== false,
        isTest: row.isTest === true,
        areaId: row.areaId || null,
        brandColorHex: row.brandColorHex || '#b96d3c',
        brandFont: row.brandFont || 'Cairo',
        menu: catalogs ? (catalogs.get(cafeId) || []) : [],
        branding: appearances ? (appearances.get(cafeId) || {}) : {},
        status: {
          isOpen: row.isOpen !== false,
          stateKey: row.isOpen !== false ? 'open' : 'closed',
          note: row.statusNote || '',
        },
      };
    }

    const checkoutContextMatch = pathname.match(/^\/api\/customer\/cafes\/([a-zA-Z0-9_-]+)\/checkout-context$/);
    if (checkoutContextMatch && method === 'GET') {
      const cafeId = checkoutContextMatch[1];
      const customer = await getCustomerFromRequest(req, customerAuthService).catch(() => null);
      const rateKey = customer?.id
        ? `checkout-ctx:${customer.id}`
        : `checkout-ctx-ip:${resolveClientIp(req)}`;
      if (!await allowRate(req, rateKey, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many requests.' });
      }
      const cafe = await loadCafeDirectFromPostgres(cafeId, { includeCatalog: true });
      if (!cafe || !await isCafePubliclyVisible(cafeId, cafe)) {
        return sendJson(res, 404, { success: false, error: `Cafe with id ${cafeId} not found` });
      }
      res.setHeader('Cache-Control', 'private, max-age=15');
      const todayCairo = getTodayCairoDate();
      if (STORAGE_DRIVER !== 'postgres') {
        const publicAudiences = new Set(['all', 'allCustomers', 'all_customers', 'unspecified', '']);
        const publicOffers = (cafe.offers || []).filter((o) =>
          o.isActive !== false &&
          (!o.status || o.status === 'active') &&
          (!o.targetAudience || publicAudiences.has(o.targetAudience)) &&
          (!o.validFrom || o.validFrom <= todayCairo) &&
          (!o.validUntil || o.validUntil >= todayCairo),
        );
        return sendJson(res, 200, {
          success: true,
          data: {
            isOpen: cafe.status?.isOpen !== false,
            orderSettings: toPublicOrderSettings(cafe.orderSettings || {}),
            publicOffers,
            loyaltyCard: null,
            personalDiscount: null,
          },
        });
      }
      const phone = customer ? normalizeOwnerPhone(customer.phoneNumber || '') : '';
      const phoneVariants = phone ? customerPhoneLookupVariants(phone) : [];
      const customerScope = customer ? (customerCacheKeyFromPhone(phone) || customer.id) : null;
      const [loyaltyEpoch, pdEpoch] = customer
        ? await Promise.all([
            getPlatformCacheVersion('loyalty_programs'),
            getPlatformCacheVersion('personal_discounts'),
          ])
        : ['0', '0'];
      const [offersCached, settingsRaw, gateCheck, loyaltyCached, personalDiscountCached] = await Promise.all([
        getCachedCafeReport(
          cafeId,
          'public_cafe_offers',
          { day: todayCairo },
          async () => prisma.$queryRawUnsafe(`
            SELECT
              o.id, o."cafeId", o.code, o.title, o."titleEn", o.description, o."descriptionEn",
              o."discountType", o."discountValue", o."requiredCups", o."minOrder", o."maxCap",
              COALESCE(o."maxPerUser", 1) AS "maxPerUser", o.scope, o."targetCategory",
              o."targetProductId", o."targetProductName", o."targetAudience",
              o."validFrom", o."validUntil", o."isActive", o."createdAt"
            FROM cafe_offers o
            WHERE o."cafeId" = $1
              AND o."isActive" = TRUE
              AND COALESCE(o.status, 'active') = 'active'
              AND COALESCE(o."targetAudience", 'allCustomers') IN ('all', 'allCustomers', 'all_customers', 'unspecified', '')
              AND (o."validFrom" IS NULL OR o."validFrom" = '' OR o."validFrom" <= $2)
              AND (o."validUntil" IS NULL OR o."validUntil" = '' OR o."validUntil" >= $2)
            ORDER BY o."createdAt" DESC, o.id DESC
          `, cafeId, todayCairo),
          { ttlSeconds: 45 },
        ),
        getCafeOrderSettings(cafeId),
        getCachedCafeReport(
          cafeId,
          'checkout_cafe_gate',
          {},
          async () => {
            const rows = await prisma.$queryRawUnsafe(
              `SELECT COALESCE("isOpen", TRUE) AS "isOpen" FROM cafes WHERE id = $1 LIMIT 1`,
              cafeId,
            ).catch(() => []);
            return { isOpen: rows[0] ? rows[0].isOpen !== false : true };
          },
          { ttlSeconds: 15 },
        ),
        customer
          ? getCachedCafeReport(
              `__cust_loyalty__:${customerScope}`,
              'customer_loyalty',
              { epoch: loyaltyEpoch, mode: 'active' },
              () => listCustomerLoyaltyCards(prisma, {
                phoneVariants: phoneVariants.length ? phoneVariants : [phone],
                includeAllPartners: false,
              }),
              { ttlSeconds: 30 },
            )
          : Promise.resolve(null),
        customer
          ? getCachedCafeReport(
              `__cust_pd__:${customerScope}`,
              'personal_discount',
              { cafeId, epoch: pdEpoch },
              () => getCustomerPersonalDiscountForCafe(prisma, cafeId, customer.phoneNumber),
              { ttlSeconds: 30 },
            )
          : Promise.resolve(null),
      ]);
      const loyaltyCard = Array.isArray(loyaltyCached?.data?.cards)
        ? (loyaltyCached.data.cards.find((c) => c.cafeId === cafeId) || null)
        : null;
      return sendJson(res, 200, {
        success: true,
        data: {
          isOpen: gateCheck?.data?.isOpen !== false,
          orderSettings: toPublicOrderSettings(settingsRaw),
          publicOffers: Array.isArray(offersCached?.data) ? offersCached.data : [],
          loyaltyCard,
          personalDiscount: personalDiscountCached?.data ?? null,
        },
      });
    }

    const personalDiscountMatch = pathname.match(/^\/api\/customer\/cafes\/([a-zA-Z0-9_-]+)\/personal-discount$/);
    if (personalDiscountMatch && method === 'GET') {
      const customer = await getCustomerFromRequest(req, customerAuthService);
      if (!customer) {
        return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
      }
      if (!await allowRate(req, `personal-discount:${customer.id}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many requests.' });
      }
      res.setHeader('Cache-Control', 'private, max-age=15');
      if (STORAGE_DRIVER !== 'postgres') {
        return sendJson(res, 200, { success: true, data: null });
      }
      const customerScope = customerCacheKeyFromPhone(customer.phoneNumber) || customer.id;
      const pdEpoch = await getPlatformCacheVersion('personal_discounts');
      const cached = await getCachedCafeReport(
        `__cust_pd__:${customerScope}`,
        'personal_discount',
        { cafeId: personalDiscountMatch[1], epoch: pdEpoch },
        () => getCustomerPersonalDiscountForCafe(prisma, personalDiscountMatch[1], customer.phoneNumber),
        { ttlSeconds: 30 },
      );
      res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
      return sendJson(res, 200, { success: true, data: cached.data ?? null });
    }

    if (pathname === '/api/orders' && method === 'POST') {
      if (!await allowRate(req, 'create-order-ip', 200, 60_000)) return sendJson(res, 429, { success: false, error: 'طلبات كثيرة من هذا الاتصال. حاول بعد دقيقة.' });
      const body = await parseJsonBody(req);
      const targetCafeId = typeof body.cafeId === 'string' && body.cafeId.trim() ? body.cafeId.trim() : 'cafe_1';
      let customer = null;
      let orderPermCtx = null;
      const isPosOrder = body.orderType === 'pos';
      if (isPosOrder) {
        orderPermCtx = await requireCafePermission(req, res, targetCafeId, 'orders');
        if (!orderPermCtx) return;
      } else {
        customer = await getCustomerFromRequest(req, customerAuthService);
        if (!customer) {
          return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
        }
      }
      const orderRateKey = customer?.id
        ? `create-order:customer:${customer.id}`
        : `create-order:pos:${targetCafeId}:${orderPermCtx?.sub || 'staff'}`;
      if (!await allowRate(req, orderRateKey, 20, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'طلبات كثيرة في وقت قصير. حاول بعد دقيقة.' });
      }

      const rawIdempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey : '';
      if (!/^[a-zA-Z0-9_-]{12,100}$/.test(rawIdempotencyKey)) return sendJson(res, 400, { success: false, error: 'معرّف الطلب غير صالح.' });
      const idempotencyKey = isPosOrder
        ? `pos_${createHash('sha256').update(`${targetCafeId}:${rawIdempotencyKey}`).digest('hex').slice(0, 48)}`
        : `c_${createHash('sha256').update(`${customer.id}:${rawIdempotencyKey}`).digest('hex').slice(0, 48)}`;

      const idempotencyScope = customer?.id ? `cust:${customer.id}:${targetCafeId}` : `pos:${targetCafeId}`;
      const cachedIdemOrder = await getCachedOrderIdempotencyResult(idempotencyScope, idempotencyKey);
      if (cachedIdemOrder) {
        return sendJson(res, 200, { success: true, data: cachedIdemOrder, duplicate: true });
      }

      // Distributed lock prevents 3-4 rapid taps from piling up concurrent DB queries/transactions
      const orderLockKey = customer?.id
        ? `customer:${customer.id}`
        : `pos:${targetCafeId}:${idempotencyKey}`;
      const orderLock = await acquireDistributedOrderLock(orderLockKey, 15_000);
      if (!orderLock.acquired) {
        const retryCached = await getCachedOrderIdempotencyResult(idempotencyScope, idempotencyKey);
        if (retryCached) {
          return sendJson(res, 200, { success: true, data: retryCached, duplicate: true });
        }
        return sendJson(res, 409, {
          success: false,
          error: 'جاري معالجة طلبك بالفعل، يرجى الانتظار لحظة وعدم تكرار الضغط.',
        });
      }

      try {
        // Re-check idempotency cache after lock acquisition in case the previous request just finished
        const postLockCached = await getCachedOrderIdempotencyResult(idempotencyScope, idempotencyKey);
        if (postLockCached) {
          return sendJson(res, 200, { success: true, data: postLockCached, duplicate: true });
        }

        if (!isPosOrder) {
          if (body.orderType !== undefined && body.orderType !== null && typeof body.orderType !== 'string') {
            return sendJson(res, 400, { success: false, error: 'طريقة الاستلام غير صالحة.' });
          }
          const rawOrderType = String(body.orderType || '').trim().toLowerCase();
          if (rawOrderType.includes('dine') || rawOrderType.includes('تناول')) {
            return sendJson(res, 400, { success: false, error: 'خدمة تناول الطلب داخل الكافيه غير متاحة حالياً. الطلبات متاحة للاستلام فقط.' });
          }
          const allowedPickupTypes = new Set([
            '',
            'pickup',
            'استلام من الكافيه (pickup)',
            'استلام من الفرع (pickup)',
            'استلام من الكافيه',
            'استلام من الفرع',
          ]);
          if (!allowedPickupTypes.has(rawOrderType)) {
            return sendJson(res, 400, { success: false, error: 'طريقة الاستلام غير صالحة.' });
          }
        }
        const normalizedOrderType = isPosOrder ? 'pos' : 'استلام من الكافيه (Pickup)';

        const cafe = await loadCafeDirectFromPostgres(targetCafeId, { includeCatalog: false });
        if (!cafe) {
          return sendJson(res, 404, { success: false, error: `Target cafe ${targetCafeId} not found` });
        }
        if (!isPosOrder) {
          if (cafe.isListed === false || cafe.isTest === true) {
            return sendJson(res, 404, { success: false, error: `Target cafe ${targetCafeId} not found` });
          }
          if (cafe.status?.isOpen === false) {
            return sendJson(res, 409, { success: false, error: 'هذا الكافيه مغلق حالياً ولا يستقبل طلبات جديدة.' });
          }
        }
        if (STORAGE_DRIVER === 'postgres') {
          const gateCheck = await getCachedCafeReport(
            targetCafeId,
            'checkout_cafe_gate',
            {},
            async () => {
              const [suspRows, cafeRows] = await Promise.all([
                prisma.$queryRawUnsafe(
                  `SELECT 1 FROM cafe_suspensions WHERE cafe_id = $1 AND lifted_at IS NULL LIMIT 1`,
                  targetCafeId,
                ).catch(() => []),
                prisma.$queryRawUnsafe(
                  `SELECT COALESCE("isOpen", TRUE) AS "isOpen",
                          COALESCE(is_listed, TRUE) AS "isListed",
                          COALESCE(is_test, FALSE) AS "isTest"
                   FROM cafes WHERE id = $1 LIMIT 1`,
                  targetCafeId,
                ).catch(() => []),
              ]);
              const row = cafeRows[0];
              return {
                suspended: suspRows.length > 0,
                isOpen: row ? row.isOpen !== false : true,
                isListed: row ? row.isListed !== false : true,
                isTest: row ? row.isTest === true : false,
              };
            },
            { ttlSeconds: 15 },
          );
          if (gateCheck.data?.suspended) {
            return sendJson(res, 403, { success: false, error: 'هذا الكافيه متوقف مؤقتاً عن استقبال الطلبات.' });
          }
          if (!isPosOrder) {
            if (gateCheck.data?.isListed === false || gateCheck.data?.isTest === true) {
              return sendJson(res, 404, { success: false, error: `Target cafe ${targetCafeId} not found` });
            }
            if (gateCheck.data?.isOpen === false) {
              return sendJson(res, 409, { success: false, error: 'هذا الكافيه مغلق حالياً ولا يستقبل طلبات جديدة.' });
            }
          }
        }

        const idempotencyKeys = [...new Set([idempotencyKey, rawIdempotencyKey].filter(Boolean))];
        const idempotencyRows = idempotencyKeys.length
          ? await prisma.$queryRawUnsafe(
              `SELECT r.payload->'value' AS order_json
               FROM orders o
               LEFT JOIN runtime_records r
                 ON r.collection = 'orders' AND r.record_id = ($1 || ':' || o.id)
               WHERE o."cafeId" = $1 AND o."idempotencyKey" = ANY($2::text[])
               LIMIT 1`,
              targetCafeId,
              idempotencyKeys,
            )
          : [];
        const previousOrder = idempotencyRows[0]?.order_json || null;
        if (previousOrder) {
          const sameOwner = isPosOrder
            ? previousOrder.orderType === 'pos'
            : isCustomerOrderOwnedBy(previousOrder, customer);
          if (!sameOwner) {
            return sendJson(res, 409, {
              success: false,
              error: 'معرّف الطلب مستخدم بالفعل. يرجى إعادة المحاولة.',
            });
          }
          await setCachedOrderIdempotencyResult(idempotencyScope, idempotencyKey, previousOrder);
          return sendJson(res, 200, { success: true, data: previousOrder, duplicate: true });
        }

        const requestedDiscountSource = typeof body.discountSource === 'string' ? body.discountSource.trim() : '';
        const requestedOfferCode = String(body.offerCode || body.code || body.offerId || '').trim();
        if ((requestedDiscountSource === 'personal' || requestedDiscountSource === 'loyalty') && requestedOfferCode) {
          return sendJson(res, 400, {
            success: false,
            error: 'لا يمكن الجمع بين مكافأة الولاء أو الخصم الخاص وكود خصم آخر في نفس الطلب. اختر خصماً واحداً فقط.',
          });
        }

        // Load pricing catalog via Redis cache; load active offers ONLY when an offer/promo code is requested.
        const shouldLoadOffers = Boolean(
          requestedOfferCode && requestedDiscountSource !== 'personal' && requestedDiscountSource !== 'loyalty',
        );
        const [pricingMenu, cachedOffers] = await Promise.all([
          getPricingCatalog(targetCafeId),
          shouldLoadOffers
            ? getCachedCafeReport(
                targetCafeId,
                'active_offers_pricing',
                {},
                () => listCafeOffersWithStats(prisma, targetCafeId, { includeInactive: false }),
                { ttlSeconds: 60 },
              ).catch((e) => {
                console.warn('Failed to load cafe_offers for pricing from PostgreSQL:', e.message);
                return { data: [] };
              })
            : Promise.resolve({ data: [] }),
        ]);
        const pricingOffers = shouldLoadOffers && Array.isArray(cachedOffers?.data)
          ? cachedOffers.data
          : [];
        const pricingCafe = {
          ...cafe,
          menu: pricingMenu,
          offers: pricingOffers,
        };

        let customerStatsForOffer = null;
        if (shouldLoadOffers) {
          const matchedCandidate = pricingOffers.find((o) =>
            o.isActive !== false && (
              (o.code && o.code.toUpperCase() === requestedOfferCode.toUpperCase()) ||
              (o.title && o.title.trim().toLowerCase() === requestedOfferCode.toLowerCase()) ||
              o.id === requestedOfferCode
            ),
          );
          const needsEligibilityLookup = matchedCandidate && (
            !isPublicOfferAudience(matchedCandidate.targetAudience) ||
            Number(matchedCandidate.maxPerUser || 0) > 0
          );
          if (needsEligibilityLookup) {
            const eligibilityPhone = isPosOrder
              ? String(body.customerPhone || '').trim()
              : String(customer?.phoneNumber || '').trim();
            const phoneVariants = eligibilityPhone
              ? (customerPhoneLookupVariants(eligibilityPhone).length ? customerPhoneLookupVariants(eligibilityPhone) : [eligibilityPhone])
              : [];
            if (phoneVariants.length) {
              if (STORAGE_DRIVER === 'postgres') {
                customerStatsForOffer = await getCustomerCafeOfferEligibilityStats(prisma, {
                  cafeId: targetCafeId,
                  phoneVariants,
                  offerId: matchedCandidate.id,
                });
              } else {
                const matchingOrders = (cafe.orders || []).filter((ord) => {
                  if (['cancelled', 'canceled', 'rejected'].includes(String(ord.state || '').toLowerCase())) return false;
                  const ordPhone = String(ord.customerPhone || ord.phone || '').trim();
                  return ordPhone && phoneVariants.includes(ordPhone);
                });
                const lastMs = matchingOrders.reduce((maxMs, ord) => {
                  const ms = new Date(ord.createdAt || 0).getTime();
                  return Number.isFinite(ms) && ms > maxMs ? ms : maxMs;
                }, 0);
                customerStatsForOffer = {
                  ordersCount: matchingOrders.length,
                  totalSpent: matchingOrders.reduce((s, ord) => s + Number(ord.total || 0), 0),
                  lastOrderAt: lastMs > 0 ? new Date(lastMs).toISOString() : null,
                  offerUsageCount: matchingOrders.filter((ord) => ord.offerId === matchedCandidate.id).length,
                };
              }
            }
          }
        }

        const orderStartedAt = Date.now();
        let calculated;
        try {
          calculated = priceCustomerOrder(pricingCafe, body, { customerStats: customerStatsForOffer });
        } catch (err) {
          if (err?.isOfferValidationError) {
            await waitMinimumElapsed(orderStartedAt);
            return sendJson(res, 400, { success: false, error: GENERIC_PROMO_ERROR });
          }
          throw err;
        }
        let personalDiscountToConsumeId = null;
        let stampRedemption = null;
        let loyaltyRedemption = null;
        const rawCustomerName = isPosOrder
          ? (body.customerName ?? body.customer)
          : customer.fullName;
        const rawCustomerPhone = isPosOrder
          ? (body.customerPhone ?? '')
          : customer.phoneNumber;
        const rawCustomerNotes = body.customerNotes ?? body.notes ?? '';
        if (typeof rawCustomerName !== 'string' || typeof rawCustomerPhone !== 'string' || typeof rawCustomerNotes !== 'string') return sendJson(res, 400, { success: false, error: 'بيانات العميل أو ملاحظات الطلب غير صالحة.' });
        const customerName = rawCustomerName.trim();
        const customerPhone = rawCustomerPhone.trim();
        const customerNotes = rawCustomerNotes.trim();
        const phoneIsValid = isPosOrder ? (customerPhone.length === 0 || (customerPhone.length >= 7 && customerPhone.length <= 20)) : (customerPhone.length >= 7 && customerPhone.length <= 20);
        if (!customerName || customerName.length > 120 || !phoneIsValid || customerNotes.length > 1000) {
          return sendJson(res, 400, { success: false, error: 'بيانات العميل أو ملاحظات الطلب غير صالحة.' });
        }
        if (!isPosOrder) {
          const blockCheck = await isCustomerPhoneBlocked(customerPhone);
          if (blockCheck.blocked) {
            return sendJson(res, 403, {
              success: false,
              error: 'تم إيقاف هذا الحساب من الطلب عبر المنصة لمخالفة سياسة الاستلام أو الدفع. تواصل مع الدعم الفني.',
            });
          }
        }

        if (requestedDiscountSource === 'loyalty') {
          if (STORAGE_DRIVER !== 'postgres' || !customerPhone) {
            return sendJson(res, 400, { success: false, error: 'مكافآت الولاء غير متاحة لهذا الطلب.' });
          }
          const program = await getPrimaryLoyaltyProgramForCafe(prisma, targetCafeId, {
            programId: typeof body.loyaltyProgramId === 'string' ? body.loyaltyProgramId : null,
          });
          if (!program) {
            return sendJson(res, 400, { success: false, error: 'برنامج الولاء غير متاح حالياً لهذا الكافيه.' });
          }
          const phoneVariants = customerPhoneLookupVariants(customerPhone);
          const lookupPhones = phoneVariants.length ? phoneVariants : [customerPhone];
          const custBalanceRows = await prisma.$queryRawUnsafe(
            `SELECT MAX(COALESCE("stampsCount", 0))::int AS "stampsCount"
             FROM customers
             WHERE "cafeId" = $1 AND phone = ANY($2::text[])`,
            targetCafeId,
            lookupPhones,
          );
          const currentStampsCount = Number(custBalanceRows[0]?.stampsCount || 0);
          const nonDiscountedItems = calculated.items.filter((it) => Number(it.productDiscountTotal || 0) === 0);
          const afterProd = Math.max(0, calculated.subtotal - (calculated.productDiscountTotal || 0));
          const loyaltyAmt = validateAndPriceLoyaltyReward(program, {
            nonDiscountedItems,
            afterProductDiscount: afterProd,
            customerStampsCount: currentStampsCount,
          });
          loyaltyRedemption = { phoneVariants: lookupPhones, program };
          calculated.discount = (calculated.productDiscountTotal || 0) + loyaltyAmt;
          calculated.orderDiscount = loyaltyAmt;
          calculated.total = Math.max(0, Math.round((afterProd - loyaltyAmt) * 100) / 100);
          calculated.discountReason = program.title || 'مكافأة الولاء';
          calculated.appliedOfferCode = null;
          calculated.appliedOfferId = program.id;
        } else if (requestedDiscountSource === 'personal') {
          if (STORAGE_DRIVER !== 'postgres' || !customerPhone) {
            return sendJson(res, 400, { success: false, error: 'الخصم الخاص غير متاح حالياً.' });
          }
          const personalDiscount = await getCustomerPersonalDiscountForCafe(prisma, targetCafeId, customerPhone);
          if (!personalDiscount) {
            return sendJson(res, 400, { success: false, error: 'الخصم الخاص غير متاح أو منتهي الصلاحية.' });
          }
          const nonDiscountedItems = calculated.items.filter((it) => Number(it.productDiscountTotal || 0) === 0);
          if (!nonDiscountedItems.length) {
            return sendJson(res, 400, { success: false, error: 'الأصناف في السلة عليها خصم بالفعل ولا يمكن جمع خصمين على نفس الصنف.' });
          }
          const eligibleSubtotal = nonDiscountedItems.reduce((sum, it) => sum + (it.unitPrice * it.quantity), 0);
          const afterProd = Math.max(0, calculated.subtotal - (calculated.productDiscountTotal || 0));
          if (personalDiscount.minOrder > 0 && afterProd < personalDiscount.minOrder) {
            return sendJson(res, 400, { success: false, error: `الحد الأدنى للاستفادة من هذا الخصم هو ${personalDiscount.minOrder} ج.م.` });
          }
          let personalAmt = 0;
          if (personalDiscount.discountType === 'percentage') {
            personalAmt = eligibleSubtotal * (Math.min(100, personalDiscount.discountValue) / 100);
          } else if (personalDiscount.discountType === 'fixed') {
            personalAmt = personalDiscount.discountValue;
          } else if (personalDiscount.discountType === 'free' && nonDiscountedItems.length > 0) {
            personalAmt = Math.min(...nonDiscountedItems.map((it) => Number(it.unitPrice || 0)));
          }
          if (personalDiscount.maxCap > 0) {
            personalAmt = Math.min(personalAmt, personalDiscount.maxCap);
          }
          personalAmt = Math.round(Math.min(eligibleSubtotal, Math.max(0, personalAmt)) * 100) / 100;
          personalDiscountToConsumeId = personalDiscount.id;
          calculated.discount = (calculated.productDiscountTotal || 0) + personalAmt;
          calculated.orderDiscount = personalAmt;
          calculated.total = Math.max(0, Math.round((afterProd - personalAmt) * 100) / 100);
          calculated.discountReason = personalDiscount.discountTitle || personalDiscount.discount;
          calculated.appliedOfferCode = null;
          calculated.appliedOfferId = null;
        } else if (calculated.appliedOffer && STORAGE_DRIVER === 'postgres') {
          if (Number(calculated.appliedOffer.requiredCups || 0) > 0) {
            const reqCups = Number(calculated.appliedOffer.requiredCups);
            const phoneVariants = customerPhoneLookupVariants(customerPhone);
            const lookupPhones = phoneVariants.length ? phoneVariants : [customerPhone];
            stampRedemption = { phoneVariants: lookupPhones, requiredCups: reqCups };
          }
        }

        // L4 Logic Fix: enforce cafe_owner_settings via Redis cache
        const [cafeSettings, cachedBillingContract] = STORAGE_DRIVER === 'postgres'
          ? await Promise.all([
              getCafeOrderSettings(targetCafeId),
              getCafeBillingContractCached(targetCafeId),
            ])
          : [{}, { commissionBps: 0, fixedFeePiasters: '0' }];

        // Validate paymentMethod strictly (never trust client claiming online Visa payment without gateway verification)
        const rawPaymentMethod = typeof body.paymentMethod === 'string' ? body.paymentMethod.trim().toLowerCase() : '';
        const wantsOnlineVisa = rawPaymentMethod.includes('visa') ||
          rawPaymentMethod.includes('card') ||
          rawPaymentMethod.includes('online') ||
          rawPaymentMethod.includes('فيزا') ||
          rawPaymentMethod.includes('أونلاين') ||
          rawPaymentMethod.includes('ماستركارد');
        if (wantsOnlineVisa) {
          return sendJson(res, 400, {
            success: false,
            error: 'الدفع الإلكتروني بالفيزا قيد التفعيل حالياً مع بوابة الدفع. يرجى اختيار الدفع كاش عند الاستلام.',
          });
        }
        if (!isPosOrder && cafeSettings.allowCashOnCounter === false) {
          return sendJson(res, 400, {
            success: false,
            error: 'الدفع كاش غير متاح حالياً في هذا الكافيه.',
          });
        }

        if (!isPosOrder) {
          const minOrderValue = Number(cafeSettings.minOrderValueEgp || 0);
          if (minOrderValue > 0 && calculated.total < minOrderValue) {
            return sendJson(res, 400, {
              success: false,
              error: `الحد الأدنى للطلب في هذا الكافيه هو ${minOrderValue} ج.م.`,
            });
          }
        }
        const serviceChargePct = Math.max(0, Math.min(50, Number(cafeSettings.serviceChargePercent || 0)));
        const vatPct = Math.max(0, Math.min(50, Number(cafeSettings.vatRatePercent || 0)));
        const vatIncluded = cafeSettings.vatIncludedInPrice !== false;
        const serviceChargeAmount = serviceChargePct > 0 ? Math.round(calculated.total * (serviceChargePct / 100) * 100) / 100 : 0;
        const vatAmount = (!vatIncluded && vatPct > 0) ? Math.round((calculated.total + serviceChargeAmount) * (vatPct / 100) * 100) / 100 : 0;
        const orderId = randomUUID();
        const totalAmount = Math.round((calculated.total + serviceChargeAmount + vatAmount) * 100) / 100;
        const autoAccept = Boolean(cafeSettings.autoAcceptOrders) && !isPosOrder;
        const initialState = autoAccept ? 'preparing' : 'new';
        const initialStatus = autoAccept ? 'قيد التحضير' : 'طلب جديد';

        // Create uniform order model accepted by both Web and Mobile
        const newOrder = {
          id: orderId,
          cafeId: targetCafeId,
          cafeName: cafe.name,
          customer: customerName,
          customerName,
          ...(customer ? { customerId: customer.id } : {}),
          customerEn: String(body.customerNameEn || '').slice(0, 120),
          customerPhone,
          customerNotes,
          items: calculated.items.map((item) => `${item.name} × ${item.quantity}${item.selectedSize ? ` (${item.selectedSize})` : ''}`).join('، '),
          itemsEn: typeof body.itemsEn === 'string' && body.itemsEn.trim() ? body.itemsEn.trim().slice(0, 300) : 'Custom Order',
          itemsDetails: calculated.items,
          time: 'الآن',
          timeEn: 'Just now',
          total: `${totalAmount.toFixed(0)} ج.م`,
          totalEn: `${totalAmount.toFixed(0)} EGP`,
          amount: totalAmount,
          subtotal: calculated.subtotal,
          serviceCharge: serviceChargeAmount,
          vatAmount,
          discount: calculated.discount || 0,
          productDiscount: calculated.productDiscountTotal || 0,
          orderDiscount: calculated.orderDiscount || 0,
          discountReason: calculated.discountReason || null,
          offerId: calculated.appliedOfferId || null,
          offerCode: calculated.appliedOfferCode || null,
          date: new Date().toISOString().split('T')[0],
          period: 'today',
          status: initialStatus,
          state: initialState, // 'new' | 'preparing' | 'ready' | 'done' | 'rejected'
          orderType: normalizedOrderType,
          paymentMethod: 'كاش عند الاستلام',
          createdAt: new Date().toISOString(),
          idempotencyKey,
        };

        let newOrderOutboxSeq = null;
        if (STORAGE_DRIVER === 'postgres') {
          let persistenceResult;
          try {
            persistenceResult = await persistNewOrderAtomically(targetCafeId, newOrder, {
              personalDiscountId: personalDiscountToConsumeId,
              stampRedemption,
              loyaltyRedemption,
              offerMaxUses: calculated.appliedOffer?.maxUses || 0,
              offerMaxPerUser: calculated.appliedOffer?.maxPerUser || 0,
              enforceSingleActiveOrder: body.orderType !== 'pos',
              billingContract: cachedBillingContract,
              expectedCustomerId: customer?.id || null,
              expectedCustomerPhone: customerPhone || null,
              isPosOrder,
            });
          } catch (err) {
            if (err?.isOfferValidationError) {
              await waitMinimumElapsed(orderStartedAt);
              return sendJson(res, 400, { success: false, error: GENERIC_PROMO_ERROR });
            }
            throw err;
          }
          if (persistenceResult.duplicate) {
            await setCachedOrderIdempotencyResult(idempotencyScope, idempotencyKey, persistenceResult.order);
            return sendJson(res, 200, { success: true, data: persistenceResult.order, duplicate: true });
          }
          newOrderOutboxSeq = persistenceResult.outboxSeq || null;
          await setCachedOrderIdempotencyResult(idempotencyScope, idempotencyKey, newOrder);
          await invalidateCafeReportsCache(targetCafeId)
            .catch((err) => console.warn('Order committed; report cache invalidation will expire by TTL:', err.message));
          await invalidateCustomerLoyaltyCache(customerPhone);
          if (personalDiscountToConsumeId) {
            invalidateCustomerPersonalDiscountCache(customerPhone);
          }

          if (customer?.id) {
            if (loyaltyRedemption) {
              void enqueueLoyaltyNotificationJob({
                customerId: customer.id,
                cafeId: targetCafeId,
                cafeName: cafe.name,
                cafeNameEn: cafe.nameEn,
                rewardTitle: loyaltyRedemption.program?.title || '',
                rewardTitleEn: loyaltyRedemption.program?.titleEn || '',
                stampsCount: 0,
                requiredOrders: Number(loyaltyRedemption.program?.requiredOrders || cafe.requiredOrdersForReward || 6),
                eventType: 'redeemed',
              });
            } else {
              const newStamps = Number(persistenceResult.customerUpdated?.stampsCount || 0);
              const reqOrders = Number(cafe.requiredOrdersForReward || 6);
              if (newStamps === reqOrders) {
                void enqueueLoyaltyNotificationJob({
                  customerId: customer.id,
                  cafeId: targetCafeId,
                  cafeName: cafe.name,
                  cafeNameEn: cafe.nameEn,
                  stampsCount: newStamps,
                  requiredOrders: reqOrders,
                  eventType: 'unlocked',
                });
              }
            }
          }
        } else {
          await setCachedOrderIdempotencyResult(idempotencyScope, idempotencyKey, newOrder);
          cafe.orders.unshift(newOrder);
          if (cafe.orders.length > 500) cafe.orders.length = 500;
          await saveSingleOrderRecord(targetCafeId, newOrder);
        }

        // Broadcast order event to Web Portal and Mobile
        broadcastSyncEvent({
          ...createOrderOutboxPayload({
            cafeId: targetCafeId,
            action: 'new_order',
            order: newOrder,
            origin: API_INSTANCE_ID,
          }),
          ...(newOrderOutboxSeq ? { sseId: newOrderOutboxSeq } : {}),
        });

        return sendJson(res, 201, { success: true, data: newOrder });
      } finally {
        await releaseDistributedOrderLock(orderLock);
      }
    }

    // PATCH /api/orders/:orderId/status
    const orderStatusMatch = pathname.match(/^\/api\/orders\/([#a-zA-Z0-9_-]+)\/status$/);
    if (orderStatusMatch && (method === 'PATCH' || method === 'PUT')) {
      const orderId = decodeURIComponent(orderStatusMatch[1]);
      const ownerSession = getOwnerSession(req);
      if (!ownerSession || !['cafe_owner', 'cafe_staff'].includes(ownerSession.role) || !ownerSession.cafeId) {
        return sendJson(res, ownerSession ? 403 : 401, { success: false, error: 'Cafe authentication is required.' });
      }
      const foundCafeId = ownerSession.cafeId;
      if (!await requireCafePermission(req, res, foundCafeId, 'orders')) return;
      const orderIds = [...new Set([orderId, orderId.startsWith('#') ? orderId.slice(1) : `#${orderId}`])];
      const persisted = await prisma.runtimeRecord.findMany({
        where: { collection: 'orders', recordId: { in: orderIds.map((id) => `${foundCafeId}:${id}`) } },
        take: 1,
      });
      let foundOrder = persisted[0]?.payload?.value ? { ...persisted[0].payload.value } : null;
      if (!foundOrder) {
        const recordRows = await prisma.$queryRawUnsafe(`
          SELECT id, cafe_id AS "cafeId", customer_name AS "customerName", customer_phone AS "customerPhone",
                 customer_notes AS "customerNotes", state, status, order_type AS "orderType",
                 payment_method AS "paymentMethod", (subtotal_piasters / 100.0)::float AS subtotal,
                 (total_piasters / 100.0)::float AS amount, created_at AS "createdAt", metadata
          FROM cafe_order_records
          WHERE cafe_id = $1 AND id = ANY($2::text[])
          LIMIT 1
        `, foundCafeId, orderIds);
        const rec = recordRows[0];
        if (rec) {
          foundOrder = {
            ...(rec.metadata && typeof rec.metadata === 'object' ? rec.metadata : {}),
            id: rec.id,
            cafeId: rec.cafeId,
            customerName: rec.customerName,
            customerPhone: rec.customerPhone,
            customerNotes: rec.customerNotes,
            state: rec.state,
            status: rec.status,
            orderType: rec.orderType,
            paymentMethod: rec.paymentMethod,
            subtotal: Number(rec.subtotal || 0),
            amount: Number(rec.amount || 0),
            total: `${Number(rec.amount || 0).toFixed(0)} ج.م`,
            createdAt: rec.createdAt instanceof Date ? rec.createdAt.toISOString() : rec.createdAt,
          };
        }
      }
      if (!foundOrder) return sendJson(res, 404, { success: false, error: `Order ${orderId} not found` });
      const body = await parseJsonBody(req);
      const nextState = body.state; // 'new' | 'preparing' | 'ready' | 'done' | 'rejected'
      const rejectionReason = body.rejectionReason;
      if (rejectionReason !== undefined && (typeof rejectionReason !== 'string' || rejectionReason.length > 300)) return sendJson(res, 400, { success: false, error: 'Rejection reason is invalid.' });
      if (!['new', 'preparing', 'ready', 'done', 'rejected'].includes(nextState)) return sendJson(res, 400, { success: false, error: 'Invalid order state.' });
      const transition = validateOrderStatusTransition(foundOrder.state, nextState);
      if (!transition.valid) {
        return sendJson(res, 409, {
          success: false,
          code: transition.code,
          error: transition.code === 'terminal_state'
            ? 'This order is already terminal and cannot change state.'
            : 'This order status transition is not allowed.',
        });
      }
      const previousState = foundOrder.state;

      const stateLabelsAr = {
        new: 'طلب جديد',
        preparing: 'قيد التحضير',
        ready: 'جاهز للاستلام',
        done: 'مكتمل',
        rejected: 'مرفوض',
      };

      foundOrder.state = nextState || foundOrder.state;
      foundOrder.status = stateLabelsAr[nextState] || foundOrder.status;
      if (rejectionReason) foundOrder.rejectionReason = rejectionReason;

      const statusOutboxSeq = await saveSingleOrderRecord(foundCafeId, foundOrder, { expectedState: previousState });

      if (STORAGE_DRIVER === 'postgres') {
        try {
          if (nextState === 'rejected') {
            const orderDate = foundOrder.date || String(foundOrder.createdAt || '').slice(0, 10) || new Date().toISOString().split('T')[0];
            const orderTotal = Number(foundOrder.amount ?? foundOrder.total ?? 0);
            const contracts = await prisma.$queryRawUnsafe(`
              SELECT commission_bps, fixed_fee_per_order_piasters
              FROM cafe_billing_contracts
              WHERE cafe_id = $1 AND (effective_to IS NULL OR effective_to >= CURRENT_DATE)
              ORDER BY updated_at DESC NULLS LAST, created_at DESC LIMIT 1
            `, foundCafeId);
            const contract = contracts[0] || { commission_bps: 0, fixed_fee_per_order_piasters: 0n };
            const fixedPiasters = BigInt(contract.fixed_fee_per_order_piasters ?? 0);
            const effectiveBps = Number(contract.commission_bps ?? 0);
            const commPiasters = BigInt(Math.round((orderTotal * (effectiveBps / 10000)) * 100));
            const grossPiasters = BigInt(Math.round(orderTotal * 100));
            await prisma.$executeRawUnsafe(`
              UPDATE cafe_daily_stats
              SET
                orders_count = GREATEST(0, orders_count - 1),
                gross_sales_piasters = GREATEST(0, gross_sales_piasters - $3),
                commission_piasters = GREATEST(0, commission_piasters - $4),
                fixed_fees_piasters = GREATEST(0, fixed_fees_piasters - $5)
              WHERE cafe_id = $1 AND stat_date = $2::date
            `, foundCafeId, orderDate, grossPiasters, commPiasters, fixedPiasters);
            const rejectedItems = Array.isArray(foundOrder.itemsDetails) && foundOrder.itemsDetails.length > 0
              ? foundOrder.itemsDetails
              : await prisma.$queryRawUnsafe(
                  `SELECT "productId", quantity, "unitPrice" FROM order_items WHERE "orderId" = $1 AND "productId" IS NOT NULL`,
                  String(foundOrder.id),
                ).catch(() => []);
            await decrementProductDailyStats(prisma, foundCafeId, orderDate, rejectedItems);
            // L3 Logic Fix: safely revert either earned stamp or redeemed loyalty stamps idempotently via ledger
            const phoneVariants = foundOrder.customerPhone
              ? customerPhoneLookupVariants(foundOrder.customerPhone)
              : [];
            const lookupPhones = phoneVariants.length
              ? phoneVariants
              : (foundOrder.customerPhone ? [String(foundOrder.customerPhone)] : []);
            await prisma.$transaction(async (tx) => {
              if (foundOrder.customerId) {
                await tx.$executeRawUnsafe(`
                  UPDATE customers
                  SET
                    "ordersCount" = GREATEST(0, COALESCE("ordersCount", 0) - 1),
                    "totalSpent" = GREATEST(0, COALESCE("totalSpent", 0) - $3),
                    "updatedAt" = NOW()
                  WHERE "cafeId" = $1 AND id = $2
                `, foundCafeId, String(foundOrder.customerId), orderTotal);
              } else if (lookupPhones.length) {
                await tx.$executeRawUnsafe(`
                  UPDATE customers
                  SET
                    "ordersCount" = GREATEST(0, COALESCE("ordersCount", 0) - 1),
                    "totalSpent" = GREATEST(0, COALESCE("totalSpent", 0) - $3),
                    "updatedAt" = NOW()
                  WHERE "cafeId" = $1 AND phone = ANY($2::text[])
                `, foundCafeId, lookupPhones, orderTotal);
              }
              await revertLoyaltyOrderEffects(tx, {
                cafeId: foundCafeId,
                orderId: String(foundOrder.id),
                customerId: foundOrder.customerId,
                phoneVariants: lookupPhones,
              });
            });
          }
        } catch (err) { console.error('Failed to update rejected order daily totals:', err.message); }
      }

      if (previousState === 'new' || nextState === 'new' || nextState === 'done' || nextState === 'rejected') {
        await invalidateCafeReportsCache(foundCafeId);
      }
      if (nextState === 'done' || nextState === 'rejected') {
        await invalidateCustomerLoyaltyCache(foundOrder.customerPhone || null);
      }
      if (nextState === 'rejected') {
        await invalidateHighRiskModerationCache();
      }

      broadcastSyncEvent({
        action: 'order_status_updated',
        cafeId: foundCafeId,
        orderId: foundOrder.id,
        customerId: foundOrder.customerId,
        previousState,
        state: foundOrder.state,
        status: foundOrder.status,
        ...(statusOutboxSeq ? { sseId: statusOutboxSeq } : {}),
      });

      return sendJson(res, 200, { success: true, data: foundOrder });
    }

    // POST /api/orders/:orderId/confirm - Customer or cafe confirms handoff.
    const orderConfirmMatch = pathname.match(/^\/api\/orders\/([#a-zA-Z0-9_-]+)\/confirm$/);
    if (orderConfirmMatch && method === 'POST') {
      const orderId = decodeURIComponent(orderConfirmMatch[1]);
      await parseJsonBody(req);
      let foundOrder = null;
      let foundCafeId = null;
      const rows = await prisma.$queryRawUnsafe(
        `SELECT o."cafeId", o.id, o."customerName", o."customerPhone", o."customerNotes", o.total,
                o.subtotal, o.discount, o."orderType", o."paymentMethod", o.status, o."createdAt", r.payload
         FROM orders o LEFT JOIN runtime_records r
           ON r.collection = 'orders' AND r.record_id = (o."cafeId" || ':' || o.id)
         WHERE o.id = $1 OR ('#' || o.id) = $1 LIMIT 1`, orderId,
      );
      const row = rows[0];
      if (row) {
        foundCafeId = row.cafeId;
        foundOrder = row.payload?.value || {
          id: row.id, cafeId: row.cafeId, customerName: row.customerName, customer: row.customerName,
          customerPhone: row.customerPhone, customerNotes: row.customerNotes, amount: Number(row.total || 0),
          total: `${Number(row.total || 0).toFixed(0)} ج.م`, subtotal: Number(row.subtotal || 0),
          discount: Number(row.discount || 0), orderType: row.orderType, paymentMethod: row.paymentMethod,
          state: row.status, createdAt: row.createdAt,
        };
      }
      if (!foundOrder) return sendJson(res, 404, { success: false, error: 'Order not found' });

      const ownerSession = getOwnerSession(req);
      let ownerAllowed = false;
      if (ownerSession?.cafeId === foundCafeId && ['cafe_owner', 'cafe_staff'].includes(ownerSession.role)) {
        if (!await requireCafePermission(req, res, foundCafeId, 'cash_confirm')) return;
        ownerAllowed = true;
      }
      const customer = ownerAllowed ? null : await getCustomerFromRequest(req, customerAuthService);
      const customerAllowed = Boolean(customer && isCustomerOrderOwnedBy(foundOrder, customer));
      if (!ownerAllowed && !customerAllowed) return sendJson(res, 403, { success: false, error: 'Not authorized to confirm this order.' });
      if (!['ready', 'done'].includes(foundOrder.state) && foundOrder.state !== 'completed') {
        return sendJson(res, 409, { success: false, error: 'The order is not ready for pickup.' });
      }
      if (foundOrder.state === 'done') return sendJson(res, 200, { success: true, data: foundOrder, duplicate: true });

      const previousState = foundOrder.state;
      foundOrder.state = 'done';
      foundOrder.status = 'مكتمل';
      foundOrder.completedAt = new Date().toISOString();
      foundOrder.completedBy = ownerAllowed ? 'cafe' : 'customer';
      const confirmOutboxSeq = await saveSingleOrderRecord(foundCafeId, foundOrder, { expectedState: previousState });
      await invalidateCafeReportsCache(foundCafeId);
      broadcastSyncEvent({
        action: 'order_status_updated',
        cafeId: foundCafeId,
        orderId: foundOrder.id,
        customerId: foundOrder.customerId,
        state: 'done',
        status: 'مكتمل',
        ...(confirmOutboxSeq ? { sseId: confirmOutboxSeq } : {}),
      });
      return sendJson(res, 200, { success: true, data: foundOrder });
    }

    // GET /api/orders/history - customer order history, limited to 50 records.
    if (pathname === '/api/orders/history' && method === 'GET') {
      const customer = await getCustomerFromRequest(req, customerAuthService);
      if (!customer) return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
      if (!await allowRate(req, `order-history:${customer.id}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many history requests.' });
      }
      const phone = normalizeOwnerPhone(customer.phoneNumber);
      const snapshot = await getCustomerOrderSnapshot(
        (...args) => prisma.$queryRawUnsafe(...args),
        phone,
        customer.id,
      );
      return sendJson(res, 200, {
        success: true,
        data: snapshot.history,
        loyaltySummary: snapshot.loyaltySummary,
      });
    }

    // GET /api/orders/active
    if (pathname === '/api/orders/active' && method === 'GET') {
      const customer = await getCustomerFromRequest(req, customerAuthService);
      if (!customer) {
        return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
      }
      const phone = normalizeOwnerPhone(customer.phoneNumber);
      const activeOrder = await getCustomerActiveOrder(
        (...args) => prisma.$queryRawUnsafe(...args),
        phone,
        customer.id,
      );

      return sendJson(res, 200, {
        success: true,
        data: {
          has_active_order: Boolean(activeOrder),
          order: activeOrder,
        },
      });
    }

    // GET /api/orders/:orderId
    const orderGetMatch = pathname.match(/^\/api\/orders\/([#a-zA-Z0-9_-]+)$/);
    if (orderGetMatch && method === 'GET') {
      const orderId = decodeURIComponent(orderGetMatch[1]);
      const result = await authorizeCustomerOrderRead(
        req,
        customerAuthService,
        (requestedOrderId, customerId) => STORAGE_DRIVER === 'postgres'
          ? getCustomerOrderById(
              (...args) => prisma.$queryRawUnsafe(...args),
              requestedOrderId,
              customerId,
            )
          : Promise.resolve(getCustomerOrderFromMemory(db.cafes, requestedOrderId, customerId)),
        orderId,
      );
      if (result.status === 401) {
        return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
      }
      if (!result.order) return sendJson(res, 404, { success: false, error: 'Order not found.' });
      return sendJson(res, 200, { success: true, data: result.order });
    }

    // Fallback 404
    sendJson(res, 404, { success: false, error: 'Endpoint not found' });
  } catch (err) {
    console.error('Server error handling request:', err);
    sendJson(res, err.statusCode || 500, { success: false, error: err.statusCode ? err.message : 'Internal server error.' });
  }
});

// Keep HTTP keep-alive and header timeouts above standard 60s load balancer idle timeouts.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

const shutdownServer = createShutdownCoordinator({
  steps: [
    {
      name: 'HTTP server',
      run: async (signal) => {
        await drainSseClients(signal || 'SIGTERM');
        server.closeIdleConnections?.();
        if (!server.listening) return;
        await new Promise((resolve, reject) => {
          server.close((error) => error ? reject(error) : resolve());
        });
      },
    },
    {
      name: 'Realtime Redis subscriber',
      run: () => realtimeRedisSubscriber.status === 'end'
        ? Promise.resolve()
        : realtimeRedisSubscriber.quit(),
    },
    { name: 'Reports cache Redis', run: closeReportsCache },
    { name: 'Platform cache Redis', run: closePlatformCache },
    { name: 'Runtime store', run: closeRuntimeStore },
  ],
  timeoutMs: SHUTDOWN_TIMEOUT_MS,
  onError: (name, error) => console.error(`Shutdown step failed (${name}):`, error.message),
  onTimeout: (error) => {
    console.error('API shutdown exceeded its deadline:', error.message);
    server.closeAllConnections?.();
    process.exit(1);
  },
});

function handleShutdownSignal(signal) {
  const resolvedSignal = signal || 'SIGTERM';
  console.log(JSON.stringify({
    event: 'api.shutdown.signal',
    timestamp: new Date().toISOString(),
    signal: resolvedSignal,
    pid: process.pid,
    sseClients: sseClients.size,
    shutdownTimeoutMs: SHUTDOWN_TIMEOUT_MS,
  }));
  shutdownServer(resolvedSignal)
    .then(({ ok }) => {
      if (!ok) process.exitCode = 1;
    })
    .catch((error) => {
      console.error('API shutdown failed:', error.message);
      process.exitCode = 1;
    });
}

process.on('SIGINT', handleShutdownSignal);
process.on('SIGTERM', handleShutdownSignal);

function listenServer() {
  return new Promise((resolve, reject) => {
    const handleListenError = (error) => reject(error);
    server.once('error', handleListenError);
    server.listen(PORT, '0.0.0.0', () => {
      server.removeListener('error', handleListenError);
      console.log('======================================================');
      console.log(`CupBack API running on port ${PORT} (storage: ${STORAGE_DRIVER})`);
      console.log(`http://localhost:${PORT}`);
      console.log('======================================================');
      resolve();
    });
  });
}

try {
  await withTimeout(() => prisma.$connect(), STARTUP_TIMEOUT_MS, 'PostgreSQL connection');
  const { ensurePlatformScaleSchema } = await import('./modules/platform/platform-schema.js');
  await ensurePlatformScaleSchema().catch((err) => console.warn('Platform schema startup check:', err.message));
  await ensureOrdersReportIndexes(prisma).catch((err) => console.warn('Orders report indexes startup check:', err.message));
  await ensureCafeFinanceIndexes(prisma).catch((err) => console.warn('Cafe finance indexes startup check:', err.message));
  await ensureCafeCatalogIndexes(prisma).catch((err) => console.warn('Cafe catalog indexes startup check:', err.message));
  await withTimeout(
    () => prisma.$queryRawUnsafe('SELECT 1'),
    STARTUP_TIMEOUT_MS,
    'PostgreSQL startup check',
  );
  await withTimeout(loadDb, STARTUP_TIMEOUT_MS, 'PostgreSQL application-state load');
  await withTimeout(listenServer, STARTUP_TIMEOUT_MS, 'HTTP listener startup');
} catch (error) {
  console.error('Unable to initialize CupBack API:', error.message);
  await shutdownServer('startup-failure');
  throw error;
}
