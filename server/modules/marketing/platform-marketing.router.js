import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { prisma as defaultPrisma } from '../../storage/runtime-store.js';
import { getFirebaseAdmin } from '../../services/push-notification.service.js';
import { uploadCompressedImage } from '../../services/image-upload.service.js';
import { isValidMediaUrl } from '../../services/cafe-branding.service.js';
import { createAreaCampaignService } from './area-campaign.service.js';

export async function handlePlatformMarketingRoute({
  req, res, pathname, method, body, session, marketingService, campaignService, sendJson,
  prisma = defaultPrisma, firebaseAdmin = null, areaCampaignService = null,
}) {
  const recognized = pathname === '/api/platform/marketing/policy'
    || pathname === '/api/platform/marketing/telemetry'
    || pathname === '/api/platform/marketing/cafes'
    || pathname === '/api/platform/marketing/upload-image'
    || pathname === '/api/platform/marketing/audience-estimate'
    || pathname === '/api/platform/marketing/test-push'
    || pathname === '/api/platform/marketing/auto-area/preview'
    || pathname === '/api/platform/marketing/auto-area/campaigns'
    || pathname === '/api/platform/marketing/auto-area/schedule'
    || /^\/api\/platform\/marketing\/auto-area\/campaigns\/[^/]+\/approve$/.test(pathname)
    || /^\/api\/platform\/marketing\/cafes\/[^/]+\/location$/.test(pathname)
    || /^\/api\/platform\/marketing\/cafes\/[^/]+\/offers$/.test(pathname)
    || /^\/api\/platform\/marketing\/cafes\/[^/]+\/media$/.test(pathname)
    || pathname === '/api/platform/marketing/campaigns'
    || pathname === '/api/platform/marketing/cohort-preview'
    || pathname === '/api/platform/marketing/cohort-plan'
    || /^\/api\/platform\/marketing\/campaigns\/[^/]+(?:\/audience-preview|\/recipients|\/analytics|\/approve|\/pause|\/resume|\/cancel)?$/.test(pathname);
  if (!recognized) return null;
  if (!session || session.role !== 'platform_admin') {
    return sendJson(res, 403, { success: false, error: 'غير مصرح: يتطلب إدارة المنصة.' });
  }
  const areaSvc = areaCampaignService || createAreaCampaignService({ prisma });

  try {
    if (pathname === '/api/platform/marketing/policy' && method === 'GET') {
      return sendJson(res, 200, { success: true, data: await marketingService.getPolicy() });
    }
    if (pathname === '/api/platform/marketing/telemetry' && method === 'GET') {
      return sendJson(res, 200, { success: true, data: await marketingService.getMarketingTelemetry() });
    }
    if (pathname === '/api/platform/marketing/policy' && method === 'PUT') {
      return sendJson(res, 200, { success: true, data: await marketingService.updatePolicy(body || {}) });
    }
    if (pathname === '/api/platform/marketing/cafes' && method === 'GET') {
      return sendJson(res, 200, { success: true, data: await marketingService.listCafeCoordinates() });
    }
    if (pathname === '/api/platform/marketing/campaigns' && method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const limitParam = url.searchParams.get('limit');
      const offsetParam = url.searchParams.get('offset');
      const data = (limitParam || offsetParam)
        ? await campaignService.listCampaigns({ limit: limitParam || 20, offset: offsetParam || 0 })
        : await campaignService.listCampaigns();
      return sendJson(res, 200, { success: true, data });
    }
    if (pathname === '/api/platform/marketing/campaigns' && method === 'POST') {
      return sendJson(res, 201, { success: true, data: await campaignService.createDraft(body || {}, session.sub) });
    }
    if (pathname === '/api/platform/marketing/cohort-preview' && method === 'POST') {
      return sendJson(res, 200, { success: true, data: await campaignService.previewCohortPlan(body || {}) });
    }
    if (pathname === '/api/platform/marketing/cohort-plan' && method === 'POST') {
      return sendJson(res, 201, { success: true, data: await campaignService.saveCohortPlan(body || {}, session.sub) });
    }
    if (pathname === '/api/platform/marketing/audience-estimate' && method === 'POST') {
      return sendJson(res, 200, { success: true, data: await campaignService.estimateAudienceCount(body || {}) });
    }
    if (pathname === '/api/platform/marketing/auto-area/preview' && method === 'POST') {
      return sendJson(res, 200, { success: true, data: await areaSvc.previewAutoAreaCampaign(body || {}) });
    }
    if (pathname === '/api/platform/marketing/auto-area/campaigns' && method === 'POST') {
      return sendJson(res, 201, { success: true, data: await areaSvc.createAndLaunchAutoAreaCampaign(body || {}, session.sub) });
    }
    if (pathname === '/api/platform/marketing/auto-area/schedule' && method === 'GET') {
      return sendJson(res, 200, { success: true, data: await areaSvc.getRecurringSchedule() });
    }
    if (pathname === '/api/platform/marketing/auto-area/schedule' && method === 'PUT') {
      return sendJson(res, 200, { success: true, data: await areaSvc.updateRecurringSchedule(body || {}) });
    }
    const autoApproveMatch = pathname.match(/^\/api\/platform\/marketing\/auto-area\/campaigns\/([^/]+)\/approve$/);
    if (autoApproveMatch && method === 'POST') {
      return sendJson(res, 200, { success: true, data: await areaSvc.approveAutoAreaCampaign(decodeURIComponent(autoApproveMatch[1]), session.sub) });
    }
    if (pathname === '/api/platform/marketing/test-push' && method === 'POST') {
      const phone = typeof body?.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
      const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 160) : '';
      const msgBody = typeof body?.body === 'string' ? body.body.trim().slice(0, 1000) : '';
      if (!phone || phone.length < 8 || !title || !msgBody) {
        return sendJson(res, 400, { success: false, error: 'رقم الهاتف وعنوان ونص الإشعار مطلوبين للإرسال التجريبي.' });
      }
      const rawImageUrl = typeof body?.imageUrl === 'string' && body.imageUrl.trim() ? body.imageUrl.trim() : null;
      if (rawImageUrl && !isValidMediaUrl(rawImageUrl)) {
        return sendJson(res, 400, { success: false, error: 'رابط صورة الإشعار غير صالح.' });
      }
      const admin = firebaseAdmin || await getFirebaseAdmin();
      if (!admin) {
        return sendJson(res, 503, { success: false, error: 'Firebase Admin غير مهيأ على السيرفر.' });
      }
      const digits = phone.replace(/\D/g, '').slice(-10);
      const devices = await prisma.$queryRawUnsafe(`
        SELECT d.push_token AS "pushToken", d.platform
        FROM customer_push_devices d
        JOIN customer_accounts ca ON ca.id = d.customer_id
        WHERE d.enabled = TRUE AND ca.status = 'active' AND ca.deleted_at IS NULL
          AND (ca.phone_number = $1 OR RIGHT(ca.phone_number, 10) = $2)
        ORDER BY d.updated_at DESC LIMIT 5
      `, phone, digits);
      if (!devices.length) {
        return sendJson(res, 404, { success: false, error: 'لا توجد أجهزة مفعلة مسجلة لهذا الرقم.' });
      }
      let resolvedImageUrl = rawImageUrl;
      if (resolvedImageUrl && !isValidMediaUrl(resolvedImageUrl)) {
        return sendJson(res, 400, { success: false, error: 'رابط صورة الإشعار غير صالح.' });
      }
      if (resolvedImageUrl && resolvedImageUrl.startsWith('/')) {
        const publicBase = process.env.API_PUBLIC_URL || 'http://10.0.2.2:3000';
        resolvedImageUrl = `${publicBase.replace(/\/+$/, '')}${resolvedImageUrl}`;
      }
      const result = await admin.messaging().sendEachForMulticast({
        tokens: devices.map((d) => d.pushToken),
        notification: {
          title: `[تجريبي] ${title}`,
          body: msgBody,
          ...(resolvedImageUrl ? { imageUrl: resolvedImageUrl } : {}),
        },
        data: {
          isTest: 'true',
          cafeId: typeof body?.cafeId === 'string' ? body.cafeId : '',
          offerId: typeof body?.offerId === 'string' ? body.offerId : '',
          imageUrl: resolvedImageUrl || '',
          screen: body?.offerId ? 'cafe_offer' : 'cafe_details',
        },
      });
      return sendJson(res, 200, {
        success: true,
        data: { devicesTargeted: devices.length, successCount: result.successCount, failureCount: result.failureCount },
      });
    }
    const campaignMatch = pathname.match(/^\/api\/platform\/marketing\/campaigns\/([^/]+)(?:\/(audience-preview|recipients|analytics|approve|pause|resume|cancel))?$/);
    if (campaignMatch) {
      const campaignId = decodeURIComponent(campaignMatch[1]);
      const action = campaignMatch[2];
      if (!action && method === 'PATCH') {
        return sendJson(res, 200, { success: true, data: await campaignService.updateDraft(campaignId, body || {}, session.sub) });
      }
      if (!action && method === 'DELETE') {
        return sendJson(res, 200, { success: true, data: await campaignService.deleteCampaign(campaignId) });
      }
      if (action === 'audience-preview' && method === 'POST') {
        return sendJson(res, 200, { success: true, data: await campaignService.previewAudience(campaignId) });
      }
      if (action === 'analytics' && method === 'GET') {
        const url = new URL(req?.url || pathname, 'http://localhost');
        return sendJson(res, 200, {
          success: true,
          data: await areaSvc.getCampaignDetailedAnalytics(campaignId, {
            page: url.searchParams.get('page'),
            pageSize: url.searchParams.get('pageSize'),
            areaId: url.searchParams.get('areaId') || 'ALL',
            cafeId: url.searchParams.get('cafeId') || 'ALL',
            offerId: url.searchParams.get('offerId') || 'ALL',
            status: url.searchParams.get('status') || 'ALL',
            dateFrom: url.searchParams.get('dateFrom') || '',
            dateTo: url.searchParams.get('dateTo') || '',
          }),
        });
      }
      if (action === 'recipients' && method === 'GET') {
        const url = new URL(req?.url || pathname, 'http://localhost');
        const page = url.searchParams.get('page');
        const pageSize = url.searchParams.get('pageSize');
        const status = url.searchParams.get('status') || 'ALL';
        return sendJson(res, 200, {
          success: true,
          data: await campaignService.getCampaignRecipients(campaignId, { page, pageSize, status }),
        });
      }
      if (action === 'approve' && method === 'POST') {
        return sendJson(res, 200, { success: true, data: await campaignService.approveCampaign(campaignId, session.sub) });
      }
      if (['pause', 'resume', 'cancel'].includes(action) && method === 'POST') {
        return sendJson(res, 200, { success: true, data: await campaignService.setCampaignState(campaignId, action, session.sub, body?.reason) });
      }
    }
    const locationMatch = pathname.match(/^\/api\/platform\/marketing\/cafes\/([^/]+)\/location$/);
    if (locationMatch && method === 'PUT') {
      return sendJson(res, 200, {
        success: true,
        data: await marketingService.updateCafeLocation(decodeURIComponent(locationMatch[1]), body || {}),
      });
    }
    const cafeOffersMatch = pathname.match(/^\/api\/platform\/marketing\/cafes\/([^/]+)\/offers$/);
    if (cafeOffersMatch && method === 'GET') {
      return sendJson(res, 200, {
        success: true,
        data: await marketingService.listCafeOffers(decodeURIComponent(cafeOffersMatch[1])),
      });
    }
    const cafeMediaMatch = pathname.match(/^\/api\/platform\/marketing\/cafes\/([^/]+)\/media$/);
    if (cafeMediaMatch && method === 'GET') {
      return sendJson(res, 200, {
        success: true,
        data: await marketingService.listCafeMediaAssets(decodeURIComponent(cafeMediaMatch[1])),
      });
    }
    if (pathname === '/api/platform/marketing/upload-image' && method === 'POST') {
      try {
        const uploaded = await uploadCompressedImage({
          dataUrl: body?.dataUrl || body?.image,
          prefix: 'mkt',
          s3Folder: 'marketing',
          req,
          maxBytes: 2 * 1024 * 1024,
        });
        return sendJson(res, 201, {
          success: true,
          data: uploaded,
        });
      } catch (err) {
        const statusCode = Number.isInteger(err?.statusCode) && err.statusCode >= 400 && err.statusCode < 500
          ? err.statusCode
          : 500;
        return sendJson(res, statusCode, { success: false, error: statusCode < 500 ? err.message : 'تعذر رفع الصورة حاليًا.' });
      }
    }
    return sendJson(res, 405, { success: false, error: 'Method not allowed.' });
  } catch (error) {
    const statusCode = Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 500
      ? error.statusCode
      : 500;
    console.error(`[Platform Marketing Error] ${method} ${pathname}:`, error);
    return sendJson(res, statusCode, { success: false, error: statusCode < 500 ? error.message : 'حدث خطأ داخلي أثناء تنفيذ الطلب.' });
  }
}
