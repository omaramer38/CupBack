import { getDashboardOverview, invalidateOverviewCache } from './analytics.service.js';
import { getPlatformProductDiscountAnalytics } from './discount-analytics.service.js';
import { listAllCafes, getCafeDeepDive, listCafeCustomersPage, invalidateCafeDeepDiveCache, updateCafeProfile, updateCafeOwnerAccount, suspendCafe, reactivateCafe, createCafeOnboarding, deleteCafe, invalidateCafesListCache, setCafeDirectoryVisibility } from './cafes.service.js';
import { listContracts, createOrUpdateContract, dedupContracts, listInvoices, generateMonthlyInvoices, listPayments, getTreasurySummary, collectPayment, reversePayment, getEarningsReport } from './finance.service.js';
import { recordAdminAudit, listAdminAuditLogs, globalPlatformSearch } from './audit-log.service.js';
import { prisma } from '../../storage/runtime-store.js';
import { invalidatePlatformCache } from '../../storage/platform-cache.js';
import { invalidateCafeReportsCache } from '../../storage/reports-cache.js';
import { listThemes, saveTheme, deleteTheme, setDefaultTheme, listFonts, addFont, deleteFont, updateAppCMS, getActiveAppConfig, invalidateStudioCache, listActiveOffersForStudio } from './studio.service.js';
import { getDevopsTelemetry, runDevopsAction } from './devops.service.js';
import { listAreas, createArea, toggleAreaActive, assignCafeArea } from './areas.service.js';
import { listApplications, reviewApplication } from './onboarding.service.js';
import { getPlatformAlerts, acknowledgeAlert } from './alerts.service.js';
import {
  blockCustomer,
  listPlatformCustomersForModeration,
  unblockCustomer,
} from './customer-blocks.service.js';
import { getPlatformOrderAnalytics, getCashLedgerReconciliation } from '../../services/order-analytics.service.js';
import {
  ensureCafeReviewsSchema,
  getCafeReviewPage,
  parseReviewFilters,
  parseReviewPagination,
  setCafeReviewVisibility,
} from '../../services/cafe-reviews.service.js';

function pickAuditFields(source, allowedKeys) {
  if (!source || typeof source !== 'object') return null;
  const picked = {};
  for (const key of allowedKeys) {
    if (source[key] !== undefined) picked[key] = source[key];
  }
  return picked;
}

export async function handlePlatformRoute(req, res, pathname, method, body, session, sendJson, broadcastSyncEvent = () => {}) {
  // Enforce Super Admin role
  if (!session || session.role !== 'platform_admin') {
    return sendJson(res, 403, { success: false, error: 'غير مصرح: هذا الإجراء يتطلب صلاحية مالك المنصة (Super Admin).' });
  }

  try {
    // 1. Analytics & Dashboard Overview
    if (pathname === '/api/platform/overview' && method === 'GET') {
      const data = await getDashboardOverview();
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/reports/product-discounts' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const cafeId = url.searchParams.get('cafeId');
      const data = await getPlatformProductDiscountAnalytics(cafeId && cafeId !== 'ALL' ? cafeId : null);
      return sendJson(res, 200, { success: true, data });
    }

    // 2. Cafes Management
    if (pathname === '/api/platform/cafes' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await listAllCafes({
        areaId: url.searchParams.get('areaId'),
        search: url.searchParams.get('search'),
        status: url.searchParams.get('status'),
        limit: url.searchParams.get('limit') || 100,
        offset: url.searchParams.get('offset') || 0,
        compact: url.searchParams.get('compact') === 'true',
      });
      return sendJson(res, 200, { success: true, data });
    }

    // GET /api/platform/cafes/:cafeId/reviews (Super Admin Paginated Reviews + Hidden Filter)
    const platformReviewsMatch = pathname.match(/^\/api\/platform\/cafes\/([a-zA-Z0-9_-]+)\/reviews$/);
    if (platformReviewsMatch && method === 'GET') {
      const targetCafeId = platformReviewsMatch[1];
      await ensureCafeReviewsSchema(prisma);
      const url = new URL(req.url, 'http://localhost');
      const { page, pageSize } = parseReviewPagination(url.searchParams);
      const filters = parseReviewFilters(url.searchParams);
      const data = await getCafeReviewPage(
        (...args) => prisma.$queryRawUnsafe(...args),
        targetCafeId,
        page,
        pageSize,
        { ...filters, includeHidden: true },
      );
      return sendJson(res, 200, { success: true, data });
    }

    // PATCH /api/platform/cafes/:cafeId/reviews/:reviewId/visibility (Super Admin Only: Hide/Show Review)
    const reviewVisMatch = pathname.match(/^\/api\/platform\/cafes\/([a-zA-Z0-9_-]+)\/reviews\/([^/]+)\/visibility$/);
    if (reviewVisMatch && (method === 'PATCH' || method === 'POST')) {
      const targetCafeId = reviewVisMatch[1];
      let reviewId = reviewVisMatch[2];
      try { reviewId = decodeURIComponent(reviewId); } catch (_) {}
      const isHidden = Boolean(body?.isHidden);
      const data = await setCafeReviewVisibility(prisma, targetCafeId, reviewId, {
        isHidden,
        adminId: session.sub,
      });
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: targetCafeId,
        action: isHidden ? 'review_hidden' : 'review_unhidden',
        resourceType: 'cafe_review',
        resourceId: reviewId,
        newValues: { isHidden },
        req,
      });
      broadcastSyncEvent({ cafeId: targetCafeId, action: 'review_updated', reviewId, isHidden });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/cafes/onboard' && method === 'POST') {
      const data = await createCafeOnboarding(body);
      await Promise.all([
        invalidateCafesListCache(),
        invalidateOverviewCache(),
        invalidateCafeReportsCache('__public_cafe_directory__'),
        invalidatePlatformCache('marketing:cafe_coords:v1'),
      ]);
      await recordAdminAudit({ actorAdminId: session.sub, cafeId: data?.cafeId || null, action: 'cafe_onboarded', resourceType: 'cafe', resourceId: data?.cafeId || 'new', newValues: { nameAr: body?.nameAr, phone: body?.ownerPhone }, req });
      return sendJson(res, 201, { success: true, data });
    }

    const cafeCustomersMatch = pathname.match(/^\/api\/platform\/cafes\/([^/]+)\/customers$/);
    if (cafeCustomersMatch && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await listCafeCustomersPage(decodeURIComponent(cafeCustomersMatch[1]), {
        filter: url.searchParams.get('filter') || 'top',
        search: url.searchParams.get('search'),
        limit: url.searchParams.get('limit') || 10,
        offset: url.searchParams.get('offset') || 0,
      });
      return sendJson(res, 200, { success: true, data });
    }

    const cafeDeepDiveMatch = pathname.match(/^\/api\/platform\/cafes\/([^/]+)\/deep-dive$/);
    if (cafeDeepDiveMatch && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await getCafeDeepDive(decodeURIComponent(cafeDeepDiveMatch[1]), {
        from: url.searchParams.get('from'),
        to: url.searchParams.get('to')
      });
      return sendJson(res, 200, { success: true, data });
    }

    const updateCafeMatch = pathname.match(/^\/api\/platform\/cafes\/([^/]+)$/);
    if (updateCafeMatch && method === 'PATCH') {
      const cafeId = decodeURIComponent(updateCafeMatch[1]);
      const data = await updateCafeProfile(cafeId, body);
      await Promise.all([
        invalidateCafesListCache(),
        invalidateCafeDeepDiveCache(),
        invalidateCafeReportsCache('__public_cafe_directory__'),
        invalidateCafeReportsCache('__public_offers_catalog__'),
        invalidateCafeReportsCache('__preferred_area_offers__'),
        invalidatePlatformCache('marketing:cafe_coords:v1'),
      ]);
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId,
        action: 'cafe_updated',
        resourceType: 'cafe',
        resourceId: cafeId,
        newValues: pickAuditFields(body, ['nameAr', 'nameEn', 'category', 'location', 'phone', 'requiredOrdersForReward']),
        req,
      });
      return sendJson(res, 200, { success: true, data });
    }

    const updateOwnerMatch = pathname.match(/^\/api\/platform\/cafes\/([^/]+)\/owner$/);
    if (updateOwnerMatch && method === 'PATCH') {
      const cafeId = decodeURIComponent(updateOwnerMatch[1]);
      const data = await updateCafeOwnerAccount(cafeId, body);
      await recordAdminAudit({ actorAdminId: session.sub, cafeId, action: 'cafe_owner_updated', resourceType: 'cafe_owner', resourceId: cafeId, newValues: { phone: body?.phone, name: body?.name }, req });
      return sendJson(res, 200, { success: true, data });
    }

    const visibilityMatch = pathname.match(/^\/api\/platform\/cafes\/([^/]+)\/visibility$/);
    if (visibilityMatch && method === 'PATCH') {
      const cafeId = decodeURIComponent(visibilityMatch[1]);
      const data = await setCafeDirectoryVisibility(cafeId, body || {});
      await Promise.all([
        invalidateCafesListCache(),
        invalidateOverviewCache(),
        invalidateCafeDeepDiveCache(),
        invalidateStudioCache(),
        invalidatePlatformCache('marketing:cafe_coords:v1'),
        invalidateCafeReportsCache('__public_cafe_directory__'),
        invalidateCafeReportsCache('__public_offers_catalog__'),
        invalidateCafeReportsCache('__preferred_area_offers__'),
        invalidateCafeReportsCache('__cust_loyalty__'),
      ]);
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId,
        action: 'cafe_visibility_updated',
        resourceType: 'cafe',
        resourceId: cafeId,
        newValues: { isListed: data.isListed, isTest: data.isTest },
        req,
      });
      broadcastSyncEvent({ type: 'app_config_updated', action: 'cafe_visibility_updated', cafeId });
      return sendJson(res, 200, { success: true, data });
    }

    const suspendMatch = pathname.match(/^\/api\/platform\/cafes\/([^/]+)\/suspend$/);
    if (suspendMatch && method === 'POST') {
      const cafeId = decodeURIComponent(suspendMatch[1]);
      const data = await suspendCafe(cafeId, body?.reason, session.sub);
      await Promise.all([
        invalidateCafesListCache(),
        invalidateOverviewCache(),
        invalidateCafeDeepDiveCache(),
        invalidateStudioCache(),
        invalidatePlatformCache('marketing:cafe_coords:v1'),
        invalidateCafeReportsCache(cafeId),
        invalidateCafeReportsCache('__public_cafe_directory__'),
        invalidateCafeReportsCache('__public_offers_catalog__'),
        invalidateCafeReportsCache('__preferred_area_offers__'),
        invalidateCafeReportsCache('__cust_loyalty__'),
      ]);
      await recordAdminAudit({ actorAdminId: session.sub, cafeId, action: 'cafe_suspended', resourceType: 'cafe', resourceId: cafeId, newValues: { reason: body?.reason || null }, req });
      broadcastSyncEvent({ type: 'app_config_updated', action: 'cafe_suspended', cafeId });
      return sendJson(res, 200, { success: true, data });
    }

    const reactivateMatch = pathname.match(/^\/api\/platform\/cafes\/([^/]+)\/reactivate$/);
    if (reactivateMatch && method === 'POST') {
      const cafeId = decodeURIComponent(reactivateMatch[1]);
      const data = await reactivateCafe(cafeId, session.sub);
      await Promise.all([
        invalidateCafesListCache(),
        invalidateOverviewCache(),
        invalidateCafeDeepDiveCache(),
        invalidateStudioCache(),
        invalidatePlatformCache('marketing:cafe_coords:v1'),
        invalidateCafeReportsCache(cafeId),
        invalidateCafeReportsCache('__public_cafe_directory__'),
        invalidateCafeReportsCache('__public_offers_catalog__'),
        invalidateCafeReportsCache('__preferred_area_offers__'),
        invalidateCafeReportsCache('__cust_loyalty__'),
      ]);
      await recordAdminAudit({ actorAdminId: session.sub, cafeId, action: 'cafe_reactivated', resourceType: 'cafe', resourceId: cafeId, req });
      broadcastSyncEvent({ type: 'app_config_updated', action: 'cafe_reactivated', cafeId });
      return sendJson(res, 200, { success: true, data });
    }

    const deleteCafeMatch = pathname.match(/^\/api\/platform\/cafes\/([^/]+)$/);
    if (deleteCafeMatch && method === 'DELETE') {
      const cafeId = decodeURIComponent(deleteCafeMatch[1]);
      const data = await deleteCafe(cafeId, session.sub);
      await Promise.all([
        invalidateCafesListCache(),
        invalidateOverviewCache(),
        invalidateStudioCache(),
        invalidatePlatformCache('marketing:cafe_coords:v1'),
        invalidateCafeReportsCache(cafeId),
        invalidateCafeReportsCache('__public_cafe_directory__'),
        invalidateCafeReportsCache('__public_offers_catalog__'),
        invalidateCafeReportsCache('__preferred_area_offers__'),
        invalidateCafeReportsCache('__cust_loyalty__'),
      ]);
      await recordAdminAudit({ actorAdminId: session.sub, cafeId: null, action: 'cafe_deleted', resourceType: 'cafe', resourceId: cafeId, req });
      broadcastSyncEvent({ type: 'app_config_updated', action: 'cafe_deleted', cafeId });
      return sendJson(res, 200, { success: true, data });
    }

    // 3. Contracts, Billing, Invoices & Collections
    if (pathname === '/api/platform/billing/contracts' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await listContracts({
        search: url.searchParams.get('search'),
        cafeId: url.searchParams.get('cafeId'),
        limit: url.searchParams.get('limit') || 20,
        offset: url.searchParams.get('offset') || 0
      });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/billing/contracts' && method === 'POST') {
      const targetCafeId = body?.cafeId || body?.cafe_id || null;
      const beforeRows = targetCafeId
        ? await prisma.$queryRawUnsafe('SELECT monthly_fee_piasters, commission_bps, fixed_fee_per_order_piasters, billing_cycle_day FROM cafe_billing_contracts WHERE cafe_id=$1 ORDER BY updated_at DESC NULLS LAST, created_at DESC LIMIT 1', targetCafeId).catch(() => [])
        : [];
      const data = await createOrUpdateContract(body);
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: data.cafeId || targetCafeId,
        action: 'contract_upserted',
        resourceType: 'cafe_billing_contract',
        resourceId: data.contractId || targetCafeId || 'unknown',
        oldValues: beforeRows[0] || null,
        newValues: pickAuditFields(body, ['id', 'cafeId', 'monthlyFee', 'commissionBps', 'fixedFee', 'billingCycleDay', 'effectiveFrom', 'effectiveTo', 'notes']),
        req,
      });
      return sendJson(res, 200, { success: true, data });
    }

    // Cleanup duplicate contracts — keep only the latest per cafe, delete duplicates
    if (pathname === '/api/platform/billing/contracts/dedup' && method === 'POST') {
      const data = await dedupContracts();
      await invalidateCafesListCache();
      await recordAdminAudit({ actorAdminId: session.sub, cafeId: null, action: 'contracts_deduped', resourceType: 'cafe_billing_contract', resourceId: 'bulk', req });
      return sendJson(res, 200, data);
    }

    if (pathname === '/api/platform/billing/invoices/generate' && method === 'POST') {
      const data = await generateMonthlyInvoices({ month: body?.month });
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: null,
        action: 'monthly_invoices_generated',
        resourceType: 'platform_invoice',
        resourceId: data.month || 'current',
        newValues: data,
        req,
      });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/billing/invoices' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await listInvoices({
        cafeId: url.searchParams.get('cafeId'),
        status: url.searchParams.get('status'),
        month: url.searchParams.get('month'),
        search: url.searchParams.get('search'),
        includeLines: url.searchParams.get('includeLines') !== 'false',
        includeTotalCount: url.searchParams.get('includeTotalCount') !== 'false',
        limit: url.searchParams.get('limit') || 20,
        offset: url.searchParams.get('offset') || 0
      });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/billing/payments' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await listPayments({
        cafeId: url.searchParams.get('cafeId'),
        paymentMethod: url.searchParams.get('paymentMethod'),
        allocationType: url.searchParams.get('allocationType'),
        dateFrom: url.searchParams.get('dateFrom'),
        dateTo: url.searchParams.get('dateTo'),
        search: url.searchParams.get('search'),
        limit: url.searchParams.get('limit') || 20,
        offset: url.searchParams.get('offset') || 0
      });
      return sendJson(res, 200, { success: true, data });
    }

    const reversePaymentMatch = pathname.match(/^\/api\/platform\/billing\/payments\/([^/]+)\/reverse$/);
    if (reversePaymentMatch && method === 'POST') {
      const payId = decodeURIComponent(reversePaymentMatch[1]);
      const beforePay = await prisma.$queryRawUnsafe('SELECT cafe_id, receipt_number, amount_piasters, is_reversed FROM platform_payments WHERE id=$1 LIMIT 1', payId).catch(() => []);
      const data = await reversePayment(payId, body?.reason, session.sub);
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: beforePay[0]?.cafe_id || null,
        action: 'payment_reversed',
        resourceType: 'platform_payment',
        resourceId: payId,
        oldValues: beforePay[0] || null,
        newValues: { isReversed: true, reason: body?.reason || null },
        req,
      });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/billing/treasury-summary' && method === 'GET') {
      const data = await getTreasurySummary();
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/billing/collect' && method === 'POST') {
      const data = await collectPayment({ ...body, adminId: session.sub });
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: body?.cafeId || null,
        action: 'payment_collected',
        resourceType: 'platform_payment',
        resourceId: data.paymentId || data.receiptNumber || 'unknown',
        oldValues: null,
        newValues: { amount: data.amount, receiptNumber: data.receiptNumber, allocationType: data.allocationType, paymentMethod: body?.paymentMethod || 'CASH' },
        req,
      });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/audit-logs' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await listAdminAuditLogs({
        action: url.searchParams.get('action'),
        cafeId: url.searchParams.get('cafeId'),
        limit: url.searchParams.get('limit') || 20,
        offset: url.searchParams.get('offset') || 0,
      });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/search' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await globalPlatformSearch({ query: url.searchParams.get('q') || '' });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/reports/earnings' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const year = url.searchParams.get('year');
      const month = url.searchParams.get('month');
      const cafeId = url.searchParams.get('cafeId');
      const areaId = url.searchParams.get('areaId');
      const data = await getEarningsReport({
        year: (year && year !== 'undefined' && year !== 'null') ? year : '2026',
        month: (month && month !== 'undefined' && month !== 'null' && month !== '') ? month : null,
        cafeId: (cafeId && cafeId !== 'undefined' && cafeId !== 'null' && cafeId !== 'ALL') ? cafeId : null,
        areaId: (areaId && areaId !== 'undefined' && areaId !== 'null' && areaId !== 'ALL') ? areaId : null,
        limit: url.searchParams.get('limit') || 25,
        offset: url.searchParams.get('offset') || 0,
      });
      return sendJson(res, 200, { success: true, data });
    }

    // 4. Themes & Fonts Studio
    if (pathname === '/api/platform/studio/themes' && method === 'GET') {
      const data = await listThemes();
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/studio/themes' && method === 'POST') {
      const data = await saveTheme(body);
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: null,
        action: 'studio_theme_saved',
        resourceType: 'platform_theme',
        resourceId: data?.themeId || body?.id || 'new',
        newValues: pickAuditFields(body, ['id', 'nameAr', 'nameEn', 'fontId', 'isDefault']),
        req,
      });
      if (body?.isDefault) {
        broadcastSyncEvent({ type: 'app_config_updated', action: 'theme_updated', themeId: data?.themeId });
      }
      return sendJson(res, 200, { success: true, data });
    }

    const deleteThemeMatch = pathname.match(/^\/api\/platform\/studio\/themes\/([^/]+)$/);
    if (deleteThemeMatch && method === 'DELETE') {
      const themeId = decodeURIComponent(deleteThemeMatch[1]);
      const data = await deleteTheme(themeId);
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: null,
        action: 'studio_theme_deleted',
        resourceType: 'platform_theme',
        resourceId: themeId,
        req,
      });
      return sendJson(res, 200, { success: true, data });
    }

    const setDefaultThemeMatch = pathname.match(/^\/api\/platform\/studio\/themes\/([^/]+)\/set-default$/);
    if (setDefaultThemeMatch && method === 'POST') {
      const themeId = decodeURIComponent(setDefaultThemeMatch[1]);
      const data = await setDefaultTheme(themeId);
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: null,
        action: 'studio_theme_activated',
        resourceType: 'platform_theme',
        resourceId: themeId,
        req,
      });
      broadcastSyncEvent({ type: 'app_config_updated', action: 'theme_updated', themeId });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/studio/active-config' && method === 'GET') {
      const data = await getActiveAppConfig({ includeAllThemes: true });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/studio/fonts' && method === 'GET') {
      const data = await listFonts();
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/studio/fonts' && method === 'POST') {
      const data = await addFont(body);
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: null,
        action: 'studio_font_added',
        resourceType: 'platform_font',
        resourceId: data?.id || 'new',
        newValues: pickAuditFields(body, ['displayName', 'fontFamily', 'googleFontName']),
        req,
      });
      return sendJson(res, 201, { success: true, data });
    }

    const deleteFontMatch = pathname.match(/^\/api\/platform\/studio\/fonts\/([^/]+)$/);
    if (deleteFontMatch && method === 'DELETE') {
      const fontId = decodeURIComponent(deleteFontMatch[1]);
      const data = await deleteFont(fontId);
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: null,
        action: 'studio_font_deleted',
        resourceType: 'platform_font',
        resourceId: fontId,
        req,
      });
      return sendJson(res, 200, { success: true, data });
    }

    // 5. CMS & Layouts
    if (pathname === '/api/platform/studio/offers' && method === 'GET') {
      const data = await listActiveOffersForStudio();
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/studio/cms' && method === 'GET') {
      const data = await getActiveAppConfig({ includeAllThemes: true });
      return sendJson(res, 200, { success: true, data });
    }

    const updateCmsMatch = pathname.match(/^\/api\/platform\/studio\/cms\/([^/]+)$/);
    if (updateCmsMatch && method === 'POST') {
      const section = decodeURIComponent(updateCmsMatch[1]);
      const payload = body?.data ?? body;
      const data = await updateAppCMS(section, payload);
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: null,
        action: 'studio_cms_updated',
        resourceType: 'platform_cms',
        resourceId: section,
        newValues: section === 'bannerConfig' ? payload : { section, updated: true },
        req,
      });
      broadcastSyncEvent({ type: 'app_config_updated', action: 'cms_updated', section, data });
      return sendJson(res, 200, { success: true, data });
    }

    const ALLOWED_SETTINGS_TO_CMS_SECTION = {
      app_banner_config: 'bannerConfig',
      app_search_config: 'search',
      app_copy_config: 'copy',
      app_offers_screen_config: 'offersScreen',
      app_rewards_screen_config: 'rewardsScreen',
      app_cafes_screen_config: 'cafesScreen',
    };
    if (pathname === '/api/platform/settings' && method === 'POST') {
      const key = typeof body?.key === 'string' ? body.key.trim() : '';
      const mappedSection = ALLOWED_SETTINGS_TO_CMS_SECTION[key];
      if (!mappedSection) {
        return sendJson(res, 400, {
          success: false,
          error: 'مفتاح الإعداد غير مسموح بتعديله مباشرة. استخدم مسار /api/platform/studio/cms.',
        });
      }
      const data = await updateAppCMS(mappedSection, body?.value);
      await recordAdminAudit({ actorAdminId: session.sub, cafeId: null, action: 'platform_setting_updated', resourceType: 'platform_setting', resourceId: key, newValues: { section: mappedSection }, req });
      broadcastSyncEvent({ type: 'app_config_updated', action: 'settings_updated', key });
      return sendJson(res, 200, { success: true, data });
    }

    // 6. DevOps, APM & System Health Telemetry
    if (pathname === '/api/platform/devops/telemetry' && method === 'GET') {
      const data = await getDevopsTelemetry();
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/devops/actions' && method === 'POST') {
      const data = await runDevopsAction(body?.action);
      await recordAdminAudit({ actorAdminId: session.sub, cafeId: null, action: 'devops_action_executed', resourceType: 'devops', resourceId: String(body?.action || 'unknown'), req });
      return sendJson(res, 200, { success: true, data });
    }

    // 7. Areas & Cities Management
    if (pathname === '/api/platform/areas' && method === 'GET') {
      const data = await listAreas({ includeInactive: true });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/areas' && method === 'POST') {
      const data = await createArea(body || {});
      return sendJson(res, 201, { success: true, data });
    }

    const toggleAreaMatch = pathname.match(/^\/api\/platform\/areas\/([^/]+)\/toggle$/);
    if (toggleAreaMatch && method === 'PATCH') {
      const data = await toggleAreaActive(toggleAreaMatch[1], body?.isActive);
      return sendJson(res, 200, { success: true, data });
    }

    const assignCafeAreaMatch = pathname.match(/^\/api\/platform\/cafes\/([^/]+)\/area$/);
    if (assignCafeAreaMatch && method === 'PATCH') {
      const cafeId = decodeURIComponent(assignCafeAreaMatch[1]);
      const data = await assignCafeArea(cafeId, body?.areaId);
      await invalidateCafesListCache();
      await recordAdminAudit({ actorAdminId: session.sub, cafeId, action: 'cafe_area_assigned', resourceType: 'cafe', resourceId: cafeId, newValues: { areaId: body?.areaId }, req });
      return sendJson(res, 200, { success: true, data });
    }

    // 8. Cafe Onboarding Pipeline
    if (pathname === '/api/platform/onboarding-applications' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await listApplications({ status: url.searchParams.get('status') || 'ALL' });
      return sendJson(res, 200, { success: true, data });
    }

    const reviewAppMatch = pathname.match(/^\/api\/platform\/onboarding-applications\/([^/]+)\/review$/);
    if (reviewAppMatch && method === 'POST') {
      const appId = decodeURIComponent(reviewAppMatch[1]);
      const data = await reviewApplication(appId, body || {}, session.sub);
      await Promise.all([invalidateCafesListCache(), invalidateOverviewCache()]);
      await recordAdminAudit({ actorAdminId: session.sub, cafeId: data?.createdCafeId || null, action: 'onboarding_reviewed', resourceType: 'onboarding_application', resourceId: appId, newValues: { status: data?.status, notes: body?.notes || null }, req });
      broadcastSyncEvent({ type: 'platform_alert_updated', action: 'onboarding_reviewed', applicationId: appId, status: data.status });
      return sendJson(res, 200, { success: true, data });
    }

    // 9. Real-time Platform Alerts (Redis-cached)
    if (pathname === '/api/platform/alerts' && method === 'GET') {
      const data = await getPlatformAlerts();
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/alerts/ack' && method === 'POST') {
      const data = await acknowledgeAlert(body?.alertKey, body?.alertType, session.sub);
      broadcastSyncEvent({ type: 'platform_alert_updated', action: 'alert_acknowledged', alertKey: data.alertKey });
      return sendJson(res, 200, { success: true, data });
    }

    // 10. Platform Customer Moderation & Blocklist (Anti-abuse / No-show / Unpaid)
    if (pathname === '/api/platform/customers' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await listPlatformCustomersForModeration({
        search: url.searchParams.get('search') || '',
        filter: url.searchParams.get('filter') || 'all',
        limit: url.searchParams.get('limit') || 25,
        offset: url.searchParams.get('offset') || 0,
      });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/analytics/cash-reconciliation' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await getCashLedgerReconciliation(prisma, {
        cafeId: url.searchParams.get('cafeId') || undefined,
        limit: url.searchParams.get('limit') || 100,
      });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/analytics' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const data = await getPlatformOrderAnalytics(prisma, {
        from: url.searchParams.get('from') || undefined,
        to: url.searchParams.get('to') || undefined,
        paymentType: url.searchParams.get('paymentType') || 'all',
        fulfilmentType: url.searchParams.get('fulfilmentType') || 'all',
        cafeId: url.searchParams.get('cafeId') || undefined,
      });
      return sendJson(res, 200, { success: true, data });
    }

    const analyticsCafeMatch = pathname.match(/^\/api\/platform\/analytics\/cafes\/([^/]+)$/);
    if (analyticsCafeMatch && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const targetCafeId = decodeURIComponent(analyticsCafeMatch[1]);
      const data = await getPlatformOrderAnalytics(prisma, {
        from: url.searchParams.get('from') || undefined,
        to: url.searchParams.get('to') || undefined,
        paymentType: url.searchParams.get('paymentType') || 'all',
        fulfilmentType: url.searchParams.get('fulfilmentType') || 'all',
        cafeId: targetCafeId,
      });
      return sendJson(res, 200, { success: true, data: { cafeId: targetCafeId, ...data } });
    }

    if (pathname === '/api/platform/customers/block' && method === 'POST') {
      const data = await blockCustomer({
        phone: body?.phone,
        customerName: body?.customerName,
        reason: body?.reason,
        adminId: session.sub,
      });
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: null,
        action: 'customer_blocked',
        resourceType: 'customer_block',
        resourceId: data?.id || data?.phoneKey || 'unknown',
        newValues: { phoneNumber: data?.phoneNumber, reason: data?.reason },
        req,
      });
      broadcastSyncEvent({ type: 'customer_moderation_updated', action: 'customer_blocked', phoneKey: data?.phoneKey });
      return sendJson(res, 200, { success: true, data });
    }

    if (pathname === '/api/platform/customers/unblock' && method === 'POST') {
      const data = await unblockCustomer({
        blockId: body?.blockId,
        phone: body?.phone,
        adminId: session.sub,
      });
      await recordAdminAudit({
        actorAdminId: session.sub,
        cafeId: null,
        action: 'customer_unblocked',
        resourceType: 'customer_block',
        resourceId: String(body?.blockId || body?.phone || 'unknown'),
        newValues: { unblocked: data?.unblocked },
        req,
      });
      broadcastSyncEvent({ type: 'customer_moderation_updated', action: 'customer_unblocked' });
      return sendJson(res, 200, { success: true, data });
    }

    return null; // Not handled by platform router
  } catch (err) {
    console.error(`[Platform Router Error] ${method} ${pathname}:`, err);
    const statusCode = Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 500
      ? err.statusCode
      : 500;
    return sendJson(res, statusCode, {
      success: false,
      error: statusCode < 500 ? err.message : 'حدث خطأ داخلي أثناء تنفيذ الطلب.',
    });
  }
}
