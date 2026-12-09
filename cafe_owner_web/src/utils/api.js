// ============================================================================
// CUPBACK UNIFIED REALTIME API CLIENT
// Connects Web Portal with Backend Server & Mobile Application
// ============================================================================

const API_BASE = (typeof window !== 'undefined' && window.location.hostname === 'localhost')
  ? 'http://localhost:3000/api'
  : '/api';

export function resolveMediaUrl(rawUrl) {
  const value = String(rawUrl || '').trim();
  if (!value) return '';
  if (typeof window !== 'undefined' && window.location.hostname === 'localhost') {
    if (value.startsWith('/uploads/') || value.startsWith('/marketing/')) {
      return `http://localhost:3000${value}`;
    }
    if (value.startsWith('http://127.0.0.1:3000/')) {
      return value.replace('http://127.0.0.1:3000/', 'http://localhost:3000/');
    }
  }
  return value;
}

if (typeof window !== 'undefined') {
  try { localStorage.removeItem('cupback_auth_token'); } catch {}
}

export function getAuthToken() {
  return null; // Owner authentication uses the HttpOnly session cookie.
}

export function setAuthToken() {
  if (typeof window !== 'undefined') {
    try { localStorage.removeItem('cupback_auth_token'); } catch {}
  }
}

let inMemoryCsrfToken = null;

function readCsrfToken() {
  if (typeof document !== 'undefined') {
    const match = document.cookie.match(/(?:^|;\s*)cupback_csrf=([^;]+)/);
    if (match?.[1]) return decodeURIComponent(match[1]);
  }
  return inMemoryCsrfToken;
}

export async function request(endpoint, options = {}) {
  const url = `${API_BASE}${endpoint}`;
  const token = getAuthToken();
  const csrfToken = readCsrfToken();
  const config = {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  };

  try {
    const res = await fetch(url, config);
    if (!res.ok) {
      if (res.status === 401 && typeof window !== 'undefined' && !endpoint.includes('/owner/login') && !endpoint.includes('/platform/login')) {
        window.dispatchEvent(new Event('cupback:auth-expired'));
      }
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || `HTTP ${res.status}: ${res.statusText}`);
    }
    return await res.json();
  } catch (err) {
    // If direct fetch to localhost:3000 failed, attempt via Vite proxy /api
    if (API_BASE.startsWith('http://localhost:3000') && err.name === 'TypeError' && err.message.includes('fetch')) {
      try {
        const proxyRes = await fetch(`/api${endpoint}`, config);
        if (proxyRes.ok) {
          return await proxyRes.json();
        }
      } catch {}
    }
    console.warn(`[CupBack API] Request to ${endpoint} failed:`, err.message);
    throw err;
  }
}

// ----------------------------------------------------------------------------
// CAFES & MULTI-TENANT ACCESS
// ----------------------------------------------------------------------------
export async function getCafeDetails(cafeId = '') {
  return request(`/owner/cafes/${cafeId}`);
}
export async function getCafeOwnerSettings(cafeId) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/settings`);
}
export async function updateCafeOwnerSettings(cafeId, settings) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/settings`, {
    method: 'PUT',
    body: JSON.stringify({ settings }),
  });
}

export async function getCafeReviews(cafeId, { page = 1, pageSize = 20, rating = 'all', withComment = false, unreplied = false, search = '' } = {}) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (rating && rating !== 'all') params.set('rating', String(rating));
  if (withComment) params.set('withComment', '1');
  if (unreplied) params.set('unreplied', '1');
  if (search && search.trim()) params.set('search', search.trim());
  return request(`/cafes/${encodeURIComponent(cafeId)}/reviews?${params}`);
}

export async function getPlatformCafeReviews(cafeId, { page = 1, pageSize = 20, rating = 'all', withComment = false, unreplied = false, visibility = 'all', search = '' } = {}) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (rating && rating !== 'all') params.set('rating', String(rating));
  if (withComment) params.set('withComment', '1');
  if (unreplied) params.set('unreplied', '1');
  if (visibility && visibility !== 'all') params.set('visibility', String(visibility));
  if (search && search.trim()) params.set('search', search.trim());
  return request(`/platform/cafes/${encodeURIComponent(cafeId)}/reviews?${params}`);
}

export async function replyToCafeReview(cafeId, reviewId, reply) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/reviews/${encodeURIComponent(reviewId)}/reply`, {
    method: 'POST',
    body: JSON.stringify({ reply }),
  });
}

export async function setPlatformReviewVisibility(cafeId, reviewId, isHidden) {
  return request(`/platform/cafes/${encodeURIComponent(cafeId)}/reviews/${encodeURIComponent(reviewId)}/visibility`, {
    method: 'PATCH',
    body: JSON.stringify({ isHidden: Boolean(isHidden) }),
  });
}

export async function getOwnerSession() { return request('/owner/session'); }
export async function ownerLogin(phone, password) {
  const res = await request('/owner/login', { method: 'POST', body: JSON.stringify({ phone, password }) });
  if (res?.data?.token) setAuthToken(res.data.token);
  return res;
}
export async function ownerLogout() {
  try {
    await request('/owner/logout', { method: 'POST', body: '{}' });
  } finally {
    inMemoryCsrfToken = null;
    setAuthToken(null);
  }
}

// ----------------------------------------------------------------------------
// PLATFORM SUPER ADMIN APIS
// ----------------------------------------------------------------------------
export async function platformLogin(email, password) {
  const res = await request('/platform/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  if (res?.data?.csrfToken) inMemoryCsrfToken = res.data.csrfToken;
  if (res?.data?.token) setAuthToken(res.data.token);
  return res;
}
export async function getPlatformSession() {
  const res = await request('/platform/session');
  if (res?.data?.csrfToken) inMemoryCsrfToken = res.data.csrfToken;
  return res;
}
export async function getPlatformOverview(options = {}) { return request('/platform/overview', options); }
export async function getMarketingPolicy() { return request('/platform/marketing/policy'); }
export async function updateMarketingPolicy(data) { return request('/platform/marketing/policy', { method: 'PUT', body: JSON.stringify(data) }); }
export async function getMarketingCafes() { return request('/platform/marketing/cafes'); }
export async function updateMarketingCafeLocation(cafeId, data) { return request(`/platform/marketing/cafes/${encodeURIComponent(cafeId)}/location`, { method: 'PUT', body: JSON.stringify(data) }); }
export async function getMarketingCampaigns({ limit, offset } = {}) {
  const qs = new URLSearchParams();
  if (limit !== undefined) qs.set('limit', String(limit));
  if (offset !== undefined) qs.set('offset', String(offset));
  const q = qs.toString() ? `?${qs.toString()}` : '';
  return request(`/platform/marketing/campaigns${q}`);
}
export async function createMarketingCampaign(data) { return request('/platform/marketing/campaigns', { method: 'POST', body: JSON.stringify(data) }); }
export async function updateMarketingCampaign(campaignId, data) { return request(`/platform/marketing/campaigns/${encodeURIComponent(campaignId)}`, { method: 'PATCH', body: JSON.stringify(data) }); }
export async function deleteMarketingCampaign(campaignId) { return request(`/platform/marketing/campaigns/${encodeURIComponent(campaignId)}`, { method: 'DELETE' }); }
export async function previewMarketingAudience(campaignId) { return request(`/platform/marketing/campaigns/${encodeURIComponent(campaignId)}/audience-preview`, { method: 'POST', body: '{}' }); }
export async function estimateMarketingAudience(data) { return request('/platform/marketing/audience-estimate', { method: 'POST', body: JSON.stringify(data) }); }
export async function sendMarketingTestPush(data) { return request('/platform/marketing/test-push', { method: 'POST', body: JSON.stringify(data) }); }
export async function getMarketingCampaignRecipients(campaignId, { page = 1, pageSize = 50, status = 'ALL' } = {}) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (status && status !== 'ALL') params.set('status', status);
  return request(`/platform/marketing/campaigns/${encodeURIComponent(campaignId)}/recipients?${params}`);
}
export async function previewMarketingCohortPlan(data) { return request('/platform/marketing/cohort-preview', { method: 'POST', body: JSON.stringify(data) }); }
export async function saveMarketingCohortPlan(data) { return request('/platform/marketing/cohort-plan', { method: 'POST', body: JSON.stringify(data) }); }
export async function approveMarketingCampaign(campaignId) { return request(`/platform/marketing/campaigns/${encodeURIComponent(campaignId)}/approve`, { method: 'POST', body: '{}' }); }
export async function previewAutoAreaCampaign(data = {}) { return request('/platform/marketing/auto-area/preview', { method: 'POST', body: JSON.stringify(data) }); }
export async function createAutoAreaCampaign(data) { return request('/platform/marketing/auto-area/campaigns', { method: 'POST', body: JSON.stringify(data) }); }
export async function approveAutoAreaCampaign(campaignId) { return request(`/platform/marketing/auto-area/campaigns/${encodeURIComponent(campaignId)}/approve`, { method: 'POST', body: '{}' }); }
export async function getAutoAreaRecurringSchedule() { return request('/platform/marketing/auto-area/schedule'); }
export async function updateAutoAreaRecurringSchedule(data) { return request('/platform/marketing/auto-area/schedule', { method: 'PUT', body: JSON.stringify(data) }); }
export async function getMarketingCampaignAnalytics(campaignId, params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '' && v !== 'ALL') qs.set(k, String(v));
  }
  const q = qs.toString();
  return request(`/platform/marketing/campaigns/${encodeURIComponent(campaignId)}/analytics${q ? `?${q}` : ''}`);
}
export async function setMarketingCampaignAction(campaignId, action, reason = '') { return request(`/platform/marketing/campaigns/${encodeURIComponent(campaignId)}/${action}`, { method: 'POST', body: JSON.stringify({ reason }) }); }
export async function getMarketingCafeOffers(cafeId) { return request(`/platform/marketing/cafes/${encodeURIComponent(cafeId)}/offers`); }
export async function getMarketingCafeMedia(cafeId) { return request(`/platform/marketing/cafes/${encodeURIComponent(cafeId)}/media`); }
export async function uploadMarketingImage({ dataUrl, filename }) {
  return request('/platform/marketing/upload-image', {
    method: 'POST',
    body: JSON.stringify({ dataUrl, filename }),
  });
}
export async function getMarketingTelemetry() { return request('/platform/marketing/telemetry'); }
export async function getPlatformCafes(paramsOrAreaId, options = {}) {
  const qs = new URLSearchParams();
  if (typeof paramsOrAreaId === 'string') {
    if (paramsOrAreaId && paramsOrAreaId !== 'ALL') qs.set('areaId', paramsOrAreaId);
  } else if (paramsOrAreaId && typeof paramsOrAreaId === 'object') {
    const { areaId, search, status, limit, offset, compact } = paramsOrAreaId;
    if (areaId && areaId !== 'ALL') qs.set('areaId', areaId);
    if (search && String(search).trim()) qs.set('search', String(search).trim());
    if (status && status !== 'ALL') qs.set('status', status);
    if (limit !== undefined) qs.set('limit', String(limit));
    if (offset !== undefined) qs.set('offset', String(offset));
    if (compact) qs.set('compact', 'true');
  }
  const q = qs.toString() ? `?${qs.toString()}` : '';
  return request(`/platform/cafes${q}`, options);
}
export async function getPublicAreas() { return request('/public/areas'); }
export async function submitPublicCafeApplication(data) {
  return request('/public/cafe-applications', { method: 'POST', body: JSON.stringify(data) });
}
export async function getPlatformAreas(options = {}) { return request('/platform/areas', options); }
export async function createPlatformArea(data) {
  return request('/platform/areas', { method: 'POST', body: JSON.stringify(data) });
}
export async function togglePlatformArea(areaId, isActive) {
  return request(`/platform/areas/${encodeURIComponent(areaId)}/toggle`, { method: 'PATCH', body: JSON.stringify({ isActive }) });
}
export async function assignPlatformCafeArea(cafeId, areaId) {
  return request(`/platform/cafes/${encodeURIComponent(cafeId)}/area`, { method: 'PATCH', body: JSON.stringify({ areaId }) });
}
export async function getOnboardingApplications(status = 'ALL') {
  const q = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
  return request(`/platform/onboarding-applications${q}`);
}
export async function reviewOnboardingApplication(appId, data) {
  return request(`/platform/onboarding-applications/${encodeURIComponent(appId)}/review`, { method: 'POST', body: JSON.stringify(data) });
}
export async function getPlatformAlerts() { return request('/platform/alerts'); }
export async function acknowledgePlatformAlert(alertKey, alertType) {
  return request('/platform/alerts/ack', { method: 'POST', body: JSON.stringify({ alertKey, alertType }) });
}
export async function getPlatformCafeDeepDive(cafeId, params = {}, options = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/platform/cafes/${encodeURIComponent(cafeId)}/deep-dive${q ? `?${q}` : ''}`, options);
}
export async function getPlatformCafeCustomers(cafeId, { filter = 'top', search = '', limit = 10, offset = 0 } = {}, options = {}) {
  const qs = new URLSearchParams();
  if (filter) qs.set('filter', filter);
  if (search && String(search).trim()) qs.set('search', String(search).trim());
  qs.set('limit', String(limit));
  qs.set('offset', String(offset));
  return request(`/platform/cafes/${encodeURIComponent(cafeId)}/customers?${qs.toString()}`, options);
}
export async function updatePlatformCafeProfile(cafeId, data) {
  return request(`/platform/cafes/${encodeURIComponent(cafeId)}`, { method: 'PATCH', body: JSON.stringify(data) });
}
export async function updatePlatformCafeOwner(cafeId, data) {
  return request(`/platform/cafes/${encodeURIComponent(cafeId)}/owner`, { method: 'PATCH', body: JSON.stringify(data) });
}
export async function suspendPlatformCafe(cafeId, reason) {
  return request(`/platform/cafes/${cafeId}/suspend`, { method: 'POST', body: JSON.stringify({ reason }) });
}
export async function reactivatePlatformCafe(cafeId) {
  return request(`/platform/cafes/${cafeId}/reactivate`, { method: 'POST', body: '{}' });
}
export async function deletePlatformCafe(cafeId) {
  return request(`/platform/cafes/${cafeId}`, { method: 'DELETE' });
}
export async function onboardPlatformCafe(data) {
  return request('/platform/cafes/onboard', { method: 'POST', body: JSON.stringify(data) });
}
export async function getPlatformContracts(params = {}, options = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/platform/billing/contracts${q ? `?${q}` : ''}`, options);
}
export async function savePlatformContract(data) {
  return request('/platform/billing/contracts', { method: 'POST', body: JSON.stringify(data) });
}
export async function getPlatformInvoices(params = {}, options = {}) {
  // Filter out undefined/null/empty values so URLSearchParams doesn't send "undefined" as a string
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/platform/billing/invoices${q ? `?${q}` : ''}`, options);
}
export async function generatePlatformMonthlyInvoices(month) {
  return request('/platform/billing/invoices/generate', {
    method: 'POST',
    body: JSON.stringify({ month })
  });
}
export async function getPlatformPayments(params = {}, options = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/platform/billing/payments${q ? `?${q}` : ''}`, options);
}
export async function getTreasurySummary(options = {}) {
  return request('/platform/billing/treasury-summary', options);
}
export async function collectPlatformPayment(data) {
  return request('/platform/billing/collect', { method: 'POST', body: JSON.stringify(data) });
}
export async function reversePlatformPayment(paymentId, reason) {
  return request(`/platform/billing/payments/${encodeURIComponent(paymentId)}/reverse`, {
    method: 'POST',
    body: JSON.stringify({ reason })
  });
}
export async function getPlatformEarningsReport(params = {}, options = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/platform/reports/earnings${q ? `?${q}` : ''}`, options);
}
export async function getPlatformThemes(options = {}) { return request('/platform/studio/themes', options); }
export async function savePlatformTheme(data) {
  return request('/platform/studio/themes', { method: 'POST', body: JSON.stringify(data) });
}
export async function deletePlatformTheme(id) {
  return request(`/platform/studio/themes/${id}`, { method: 'DELETE' });
}
export async function setDefaultPlatformTheme(id) {
  return request(`/platform/studio/themes/${id}/set-default`, { method: 'POST' });
}
export async function getPlatformFonts(options = {}) { return request('/platform/studio/fonts', options); }
export async function addPlatformFont(data) {
  return request('/platform/studio/fonts', { method: 'POST', body: JSON.stringify(data) });
}
export async function deletePlatformFont(id) {
  return request(`/platform/studio/fonts/${id}`, { method: 'DELETE' });
}
export async function getPlatformCMS(options = {}) { return request('/platform/studio/cms', options); }
export async function getPlatformStudioOffers(options = {}) { return request('/platform/studio/offers', options); }
export async function updatePlatformCMSSection(section, data) {
  return request(`/platform/studio/cms/${section}`, { method: 'POST', body: JSON.stringify({ data }) });
}
export async function updatePlatformSetting(key, value) {
  return request('/platform/settings', { method: 'POST', body: JSON.stringify({ key, value }) });
}
export async function getPlatformDevopsTelemetry() {
  return request('/platform/devops/telemetry');
}
export async function runPlatformDevopsAction(action) {
  return request('/platform/devops/actions', { method: 'POST', body: JSON.stringify({ action }) });
}
export async function globalPlatformSearch(q, options = {}) {
  return request(`/platform/search?q=${encodeURIComponent(q || '')}`, options);
}
export async function getPlatformAuditLogs(params = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/platform/audit-logs${q ? `?${q}` : ''}`);
}

export async function getAllCafes() {
  return request('/cafes');
}

export async function updatePlatformCafeVisibility(cafeId, data) {
  return request(`/platform/cafes/${encodeURIComponent(cafeId)}/visibility`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function getPlatformCustomers(params = {}, options = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== ''));
  const q = new URLSearchParams(clean).toString();
  return request(`/platform/customers${q ? `?${q}` : ''}`, options);
}

export async function blockPlatformCustomer(data) {
  return request('/platform/customers/block', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function unblockPlatformCustomer(data) {
  return request('/platform/customers/unblock', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateCafeStatus(cafeId, statusData) {
  return request(`/cafes/${cafeId}/status`, {
    method: 'PUT',
    body: JSON.stringify(statusData),
  });
}

export async function updateCafeBranding(cafeId, brandingData) {
  return request(`/cafes/${cafeId}/branding`, {
    method: 'PUT',
    body: JSON.stringify(brandingData),
  });
}

export async function uploadCafeBrandingImage(cafeId, dataUrl) {
  return request(`/cafes/${cafeId}/branding/upload-image`, {
    method: 'POST',
    body: JSON.stringify({ dataUrl }),
  });
}

// ----------------------------------------------------------------------------
// MENU & STOCK (86 OUT OF STOCK)
// ----------------------------------------------------------------------------
export async function getCafeMenu(cafeId = '') {
  return request(`/cafes/${cafeId}/menu`);
}

export async function saveProduct(cafeId, productData) {
  if (productData.isEdit && (productData.id || productData.originalName)) {
    const prodId = productData.id || productData.originalName;
    return request(`/cafes/${cafeId}/menu/${encodeURIComponent(prodId)}`, {
      method: 'PUT',
      body: JSON.stringify(productData),
    });
  } else {
    return request(`/cafes/${cafeId}/menu`, {
      method: 'POST',
      body: JSON.stringify(productData),
    });
  }
}

export async function toggleProductStock(cafeId, productId, stock) {
  return request(`/cafes/${cafeId}/menu/${encodeURIComponent(productId)}/stock`, {
    method: 'PATCH',
    body: JSON.stringify({ stock }),
  });
}

export async function restockAllCafeProducts(cafeId) {
  return request(`/cafes/${cafeId}/menu/restock-all`, {
    method: 'POST',
  });
}

export async function deleteProduct(cafeId, productId) {
  return request(`/cafes/${cafeId}/menu/${encodeURIComponent(productId)}`, {
    method: 'DELETE',
  });
}

// ----------------------------------------------------------------------------
// ORDERS
// ----------------------------------------------------------------------------
export async function getCafeOrders(cafeId = '', params = {}) {
  const qs = new URLSearchParams();
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.offset) qs.set('offset', String(params.offset));
  if (params.status && params.status !== 'all') qs.set('status', String(params.status));
  if (params.period && params.period !== 'all') qs.set('period', String(params.period));
  if (params.search) qs.set('search', String(params.search));
  const query = qs.toString();
  return request(`/cafes/${encodeURIComponent(cafeId)}/orders${query ? `?${query}` : ''}`);
}

export async function updateOrderStatus(orderId, nextState, statusLabel, rejectionReason) {
  return request(`/orders/${encodeURIComponent(orderId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({
      state: nextState,
      status: statusLabel,
      rejectionReason,
    }),
  });
}

export async function createQuickOrder(orderData) {
  return request('/orders', {
    method: 'POST',
    body: JSON.stringify(orderData),
  });
}

// ----------------------------------------------------------------------------
// OFFERS & LOYALTY
// ----------------------------------------------------------------------------
export async function getCafeOffers(cafeId = '') {
  return request(`/cafes/${cafeId}/offers`);
}

export async function createOffer(cafeId, offerData) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/offers`, {
    method: 'POST',
    body: JSON.stringify(offerData),
  });
}

export async function updateOffer(cafeId, offerId, offerData) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/offers/${encodeURIComponent(offerId)}`, {
    method: 'PUT',
    body: JSON.stringify(offerData),
  });
}

export async function toggleOffer(cafeId, offerId) {
  return request(`/cafes/${cafeId}/offers/${encodeURIComponent(offerId)}/toggle`, {
    method: 'PATCH',
  });
}

export async function deleteOffer(cafeId, offerId) {
  return request(`/cafes/${cafeId}/offers/${encodeURIComponent(offerId)}`, {
    method: 'DELETE',
  });
}

// ----------------------------------------------------------------------------
// LOYALTY PROGRAMS
// ----------------------------------------------------------------------------
export async function getCafeLoyaltyPrograms(cafeId = '') {
  return request(`/cafes/${encodeURIComponent(cafeId)}/loyalty-programs`);
}

export async function createLoyaltyProgram(cafeId, data) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/loyalty-programs`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateLoyaltyProgram(cafeId, programId, data) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/loyalty-programs/${encodeURIComponent(programId)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function toggleLoyaltyProgramApi(cafeId, programId) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/loyalty-programs/${encodeURIComponent(programId)}/toggle`, {
    method: 'PATCH',
  });
}

export async function setPrimaryLoyaltyProgramApi(cafeId, programId) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/loyalty-programs/${encodeURIComponent(programId)}/primary`, {
    method: 'PATCH',
  });
}

export async function deleteLoyaltyProgramApi(cafeId, programId) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/loyalty-programs/${encodeURIComponent(programId)}`, {
    method: 'DELETE',
  });
}

// ----------------------------------------------------------------------------
// CUSTOMERS & STAMPS
// ----------------------------------------------------------------------------
export async function getCafeCustomers(cafeId = '', params = {}) {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params.segment && params.segment !== 'all') qs.set('segment', String(params.segment));
  if (params.sortBy) qs.set('sortBy', String(params.sortBy));
  if (params.search) qs.set('search', String(params.search));
  if (params.exportAll) qs.set('export', '1');
  const q = qs.toString();
  return request(`/cafes/${encodeURIComponent(cafeId)}/customers${q ? `?${q}` : ''}`);
}

export async function createCafeCustomer(cafeId, customerData) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/customers`, {
    method: 'POST',
    body: JSON.stringify(customerData),
  });
}

export async function applyCafeCustomerDiscounts(cafeId, discountData) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/customers/discounts`, {
    method: 'POST',
    body: JSON.stringify(discountData),
  });
}

export async function removeCafeCustomerDiscount(cafeId, customerId) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/customers/${encodeURIComponent(customerId)}/discount`, {
    method: 'DELETE',
  });
}

export async function getCafeCustomerOrders(cafeId, customerId, limit = 5) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/customers/${encodeURIComponent(customerId)}/orders?limit=${limit}`);
}

export async function stampLoyaltyCup(cafeId, phone, cups = 1, customerName) {
  return request(`/cafes/${cafeId}/stamps`, {
    method: 'POST',
    body: JSON.stringify({ phone, cups, customerName }),
  });
}

// ----------------------------------------------------------------------------
// REALTIME SSE SUBSCRIBER
// ----------------------------------------------------------------------------
export function computeSseReconnectDelayMs(attempt, random = Math.random) {
  const safeAttempt = Math.max(0, Math.min(5, Number(attempt) || 0));
  const baseMs = Math.min(30_000, 1000 * (2 ** safeAttempt));
  const rawRandom = Number(random());
  const clampedRandom = Number.isFinite(rawRandom)
    ? Math.max(0, Math.min(0.999999, rawRandom))
    : 0;
  return baseMs + Math.floor(clampedRandom * 1000);
}

export function subscribeToRealtimeEvents(onEvent, options = {}) {
  const EventSourceCtor = options.EventSource
    || (typeof window !== 'undefined' ? window.EventSource : null);
  if (!EventSourceCtor) return () => {};

  const sseUrl = options.url || (
    typeof window !== 'undefined' && window.location?.hostname === 'localhost'
      ? 'http://localhost:3000/api/events'
      : '/api/events'
  );
  const refreshSession = options.checkSession || (() => getOwnerSession().catch(() => {}));
  const random = options.random || Math.random;

  let eventSource = null;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let disposed = false;
  let lastEventId = null;
  let lastEventTimestamp = null;
  const seenSeqs = new Set();

  function trackSeenSeq(seq) {
    if (!seq) return;
    if (seenSeqs.size >= 2000) {
      const oldest = seenSeqs.values().next().value;
      if (oldest !== undefined) seenSeqs.delete(oldest);
    }
    seenSeqs.add(seq);
  }

  function buildConnectUrl() {
    if (!lastEventId && !lastEventTimestamp) return sseUrl;
    const sep = sseUrl.includes('?') ? '&' : '?';
    const params = new URLSearchParams();
    if (lastEventId) params.set('lastEventId', lastEventId);
    if (lastEventTimestamp) params.set('lastEventTs', lastEventTimestamp);
    return `${sseUrl}${sep}${params.toString()}`;
  }

  function scheduleReconnect() {
    if (disposed || reconnectTimer) return;
    const delayMs = computeSseReconnectDelayMs(reconnectAttempt, random);
    reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delayMs);
  }

  function dispatchEventData(rawData, forcedType = null, eventLastId = null) {
    try {
      const parsed = JSON.parse(rawData);
      const rawSeq = eventLastId || parsed?.sseId || null;
      const seq = rawSeq !== null && rawSeq !== undefined && String(rawSeq).trim() !== ''
        ? String(rawSeq).trim()
        : null;
      if (seq && !forcedType) {
        if (seenSeqs.has(seq)) return;
        trackSeenSeq(seq);
        lastEventId = seq;
      } else if (seq) {
        lastEventId = seq;
      }
      const ts = parsed?.createdAt || parsed?.lastUpdated;
      if (typeof ts === 'string' && ts.trim()) {
        lastEventTimestamp = ts.trim();
      }
      const data = forcedType && parsed && typeof parsed === 'object'
        ? { ...parsed, type: forcedType }
        : parsed;
      if (onEvent) onEvent(data);
    } catch (e) {
      console.warn('[SSE] Failed to parse message', e);
    }
  }

  function connect() {
    if (disposed) return;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    try {
      eventSource = new EventSourceCtor(buildConnectUrl(), { withCredentials: true });
      eventSource.onopen = () => {
        reconnectAttempt = 0;
      };
      eventSource.onmessage = (event) => {
        reconnectAttempt = 0;
        dispatchEventData(event.data, null, event?.lastEventId || null);
      };
      eventSource.addEventListener?.('resync', (event) => {
        reconnectAttempt = 0;
        dispatchEventData(event.data || '{}', 'resync', event?.lastEventId || null);
      });
      eventSource.addEventListener?.('reconnect', (event) => {
        dispatchEventData(event.data || '{}', 'reconnect', event?.lastEventId || null);
      });
      eventSource.onerror = () => {
        // Keep the EventSource open while readyState !== CLOSED so native Last-Event-ID survives reconnects.
        void refreshSession();
        const closedState = EventSourceCtor.CLOSED ?? 2;
        if (!disposed && eventSource && eventSource.readyState === closedState) {
          eventSource = null;
          scheduleReconnect();
        }
      };
    } catch (e) {
      console.warn('[SSE] Connection error', e);
      scheduleReconnect();
    }
  }

  connect();

  return () => {
    disposed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = null;
    if (eventSource) eventSource.close();
    eventSource = null;
  };
}

export async function getCafeDiscountAnalytics(cafeId, params = {}) {
  const qs = new URLSearchParams();
  if (params.range) qs.set('range', params.range);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  const q = qs.toString();
  return request(`/cafes/${encodeURIComponent(cafeId)}/discount-analytics${q ? `?${q}` : ''}`);
}

export async function getCafeSalesReport(cafeId, params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  });
  const q = qs.toString();
  return request(`/cafes/${encodeURIComponent(cafeId)}/reports/sales${q ? `?${q}` : ''}`);
}

export async function getPlatformProductDiscountAnalytics() {
  return request('/platform/reports/product-discounts');
}

export async function getCafeStaff(cafeId, params = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/cafes/${encodeURIComponent(cafeId)}/staff${q ? `?${q}` : ''}`);
}

export async function createCafeStaff(cafeId, payload) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/staff`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateCafeStaff(cafeId, staffId, payload) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/staff/${encodeURIComponent(staffId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteCafeStaff(cafeId, staffId) {
  return request(`/cafes/${encodeURIComponent(cafeId)}/staff/${encodeURIComponent(staffId)}`, {
    method: 'DELETE',
  });
}

export async function getCafeStaffActivity(cafeId, staffId, params = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/cafes/${encodeURIComponent(cafeId)}/staff/${encodeURIComponent(staffId)}/activity${q ? `?${q}` : ''}`);
}

export async function acceptStaffInvitation(token, password) {
  return request('/staff/accept-invite', {
    method: 'POST',
    body: JSON.stringify({ token, password }),
  });
}

export async function getCafeFinanceSummary(cafeId, params = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/cafes/${encodeURIComponent(cafeId)}/finance/summary${q ? `?${q}` : ''}`);
}

export async function getCafeFinanceOrders(cafeId, params = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/cafes/${encodeURIComponent(cafeId)}/finance/orders${q ? `?${q}` : ''}`);
}

export async function getCafePlatformInvoices(cafeId, params = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== '' && v !== 'undefined' && v !== 'null'));
  const q = new URLSearchParams(clean).toString();
  return request(`/cafes/${encodeURIComponent(cafeId)}/finance/invoices${q ? `?${q}` : ''}`);
}
