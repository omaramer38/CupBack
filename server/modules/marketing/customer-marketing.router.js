import { getCustomerFromRequest } from '../../auth/customer-session.js';
import { prisma as defaultPrisma } from '../../storage/runtime-store.js';
import { getCachedPlatformData } from '../../storage/platform-cache.js';
import { getCachedCafeReport, invalidateCafeReportsCache } from '../../storage/reports-cache.js';

export async function handleCustomerMarketingRoute({
  req, res, pathname, method, body, customerAuthService, marketingService, sendJson,
  prisma = defaultPrisma,
  allowRate = null,
}) {
  const preferencePath = pathname === '/api/customer/marketing-preferences'
    || /^\/api\/customer\/marketing-preferences\/cafes\/[^/]+$/.test(pathname);
  const favoritePath = pathname === '/api/customer/favorite-cafes'
    || /^\/api\/customer\/favorite-cafes\/[^/]+$/.test(pathname);
  const preferredAreasPath = pathname === '/api/customer/preferred-areas';
  const preferredAreaOffersPath = pathname === '/api/customer/preferred-area-offers';
  const nearbyCoordinatesPath = pathname === '/api/customer/offers/nearby/coordinates';
  const nearbyOfferPath = pathname === '/api/offers/nearby';
  const openedPath = pathname === '/api/customer/marketing/opened';
  const deliveredPath = pathname === '/api/customer/marketing/delivered';
  const offerViewedPath = pathname === '/api/customer/marketing/offer-viewed';
  if (!preferencePath && !favoritePath && !preferredAreasPath && !preferredAreaOffersPath && !nearbyCoordinatesPath && !nearbyOfferPath && !openedPath && !deliveredPath && !offerViewedPath) return null;

  const customer = await getCustomerFromRequest(req, customerAuthService);
  if (!customer) {
    return sendJson(res, 401, { success: false, error: 'Customer authentication is required.' });
  }

  try {
    if (pathname === '/api/customer/favorite-cafes' && method === 'GET') {
      return sendJson(res, 200, { success: true, data: await marketingService.listFavoriteCafes(customer.id) });
    }
    const favoriteMatch = pathname.match(/^\/api\/customer\/favorite-cafes\/([^/]+)$/);
    if (favoriteMatch && method === 'PUT') {
      return sendJson(res, 200, { success: true, data: await marketingService.setFavoriteCafe(customer.id, decodeURIComponent(favoriteMatch[1]), body?.favorite) });
    }
    if (pathname === '/api/customer/marketing-preferences' && method === 'GET') {
      const data = await marketingService.getPreferences(customer.id);
      return sendJson(res, 200, { success: true, data });
    }
    if (pathname === '/api/customer/marketing-preferences' && method === 'PUT') {
      const data = await marketingService.updateConsent(customer.id, {
        enabled: body?.enabled,
        disclosureVersion: body?.disclosureVersion,
        source: 'in_app_settings',
      });
      return sendJson(res, 200, { success: true, data });
    }
    if (nearbyCoordinatesPath && method === 'GET') {
      if (typeof allowRate === 'function' && !await allowRate(req, `marketing-coords:${customer.id}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many nearby coordinate requests.' });
      }
      const coords = await getCachedPlatformData('marketing:cafe_coords:v1', 60, () =>
        marketingService.listCafeCoordinates({ configuredOnly: true }),
      );
      if (typeof res?.setHeader === 'function') {
        res.setHeader('Cache-Control', 'private, max-age=60');
      }
      return sendJson(res, 200, { success: true, data: Array.isArray(coords) ? coords : [] });
    }
    if (preferredAreasPath && method === 'GET') {
      const data = await marketingService.getPreferredAreas(customer.id);
      if (typeof res?.setHeader === 'function') {
        res.setHeader('Cache-Control', 'private, max-age=30');
      }
      return sendJson(res, 200, { success: true, data });
    }
    if (preferredAreasPath && method === 'PUT') {
      if (typeof allowRate === 'function' && !await allowRate(req, `marketing-pref-areas:${customer.id}`, 30, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many preferred area update requests.' });
      }
      const data = await marketingService.updatePreferredAreas(customer.id, body?.areaIds);
      await invalidateCafeReportsCache('__preferred_area_offers__');
      return sendJson(res, 200, { success: true, data });
    }
    if (preferredAreaOffersPath && method === 'GET') {
      if (typeof allowRate === 'function' && !await allowRate(req, `marketing-pref-offers:${customer.id}`, 60, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many preferred area offer requests.' });
      }
      const url = new URL(req.url, 'http://localhost');
      const campaignId = url.searchParams.get('campaignId') || '';
      const cached = await getCachedCafeReport(
        '__preferred_area_offers__',
        'preferred_area_offers',
        { customerId: customer.id, campaignId },
        () => marketingService.getPreferredAreaOffers(customer.id, { campaignId: campaignId || null }),
        { ttlSeconds: 45 },
      );
      if (typeof res?.setHeader === 'function') {
        res.setHeader('Cache-Control', 'private, max-age=30');
        res.setHeader('X-Cache', cached.cacheHit ? `HIT-${cached.source}` : 'MISS');
      }
      return sendJson(res, 200, { success: true, data: cached.data });
    }
    if (deliveredPath && method === 'POST') {
      const campaignId = typeof body?.campaignId === 'string' ? body.campaignId.trim() : '';
      if (!campaignId) return sendJson(res, 400, { success: false, error: 'campaignId is required.' });
      await prisma.$executeRawUnsafe(`
        UPDATE campaign_recipients
        SET delivered_at = COALESCE(delivered_at, NOW()),
            status = CASE WHEN status IN ('sending', 'accepted', 'unknown') THEN 'delivered' ELSE status END
        WHERE campaign_id = $1 AND customer_id = $2
      `, campaignId, customer.id);
      return sendJson(res, 200, { success: true });
    }
    if (openedPath && method === 'POST') {
      const campaignId = typeof body?.campaignId === 'string' ? body.campaignId.trim() : '';
      if (!campaignId) return sendJson(res, 400, { success: false, error: 'campaignId is required.' });
      await prisma.$executeRawUnsafe(`
        UPDATE campaign_recipients
        SET opened_at = COALESCE(opened_at, NOW()),
            delivered_at = COALESCE(delivered_at, NOW()),
            status = 'opened'
        WHERE campaign_id = $1 AND customer_id = $2
          AND status IN ('sending', 'accepted', 'delivered', 'unknown', 'opened')
      `, campaignId, customer.id);
      return sendJson(res, 200, { success: true });
    }
    if (offerViewedPath && method === 'POST') {
      const campaignId = typeof body?.campaignId === 'string' ? body.campaignId.trim() : '';
      const offerId = typeof body?.offerId === 'string' ? body.offerId.trim() : '';
      if (!campaignId || !offerId) return sendJson(res, 400, { success: false, error: 'campaignId and offerId are required.' });
      await prisma.$executeRawUnsafe(`
        UPDATE campaign_recipient_offers cro
        SET viewed_at = COALESCE(cro.viewed_at, NOW())
        FROM campaign_recipients r
        WHERE cro.recipient_id = r.id
          AND r.campaign_id = $1
          AND r.customer_id = $2
          AND cro.offer_id = $3
      `, campaignId, customer.id, offerId);
      return sendJson(res, 200, { success: true });
    }
    if (nearbyOfferPath && method === 'GET') {
      if (typeof allowRate === 'function' && !await allowRate(req, `marketing-nearby-offer:${customer.id}`, 30, 60_000)) {
        return sendJson(res, 429, { success: false, error: 'Too many nearby offer requests.' });
      }
      const url = new URL(req.url, 'http://localhost');
      const cafeId = url.searchParams.get('cafe_id');
      if (!cafeId) return sendJson(res, 400, { success: false, error: 'cafe_id is required.' });
      const data = await marketingService.serveNearbyOffer(customer.id, cafeId);
      return sendJson(res, 200, { success: true, data: data || null });
    }
    const cafeMatch = pathname.match(/^\/api\/customer\/marketing-preferences\/cafes\/([^/]+)$/);
    if (cafeMatch && method === 'PUT') {
      const data = await marketingService.setCafeMute(
        customer.id,
        decodeURIComponent(cafeMatch[1]),
        body?.muted,
      );
      return sendJson(res, 200, { success: true, data });
    }
    return sendJson(res, 405, { success: false, error: 'Method not allowed.' });
  } catch (error) {
    return sendJson(res, error.statusCode || 400, { success: false, error: error.message || 'Invalid marketing preference.' });
  }
}
