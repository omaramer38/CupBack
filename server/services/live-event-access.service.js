export function getOwnerEventStreamContext(ownerSession) {
  if (!ownerSession) return null;
  return {
    cafeId: ownerSession.cafeId || null,
    owner: true,
    expiresAt: ownerSession.exp || null,
  };
}

export function authorizeOwnerEventStream(ownerSession) {
  const context = getOwnerEventStreamContext(ownerSession);
  return context
    ? { status: 200, context }
    : { status: 403, context: null };
}

export function getCustomerEventStreamContext(customer) {
  if (!customer?.id) return null;
  return {
    customerId: customer.id,
    customer: true,
    expiresAt: customer.sessionExpiresAt
      ? Math.floor(new Date(customer.sessionExpiresAt).getTime() / 1000)
      : null,
  };
}

export function authorizeCustomerEventStream(customer) {
  const context = getCustomerEventStreamContext(customer);
  return context
    ? { status: 200, context }
    : { status: 403, context: null };
}

export function isSyncEventAuthorizedForContext(context, payload) {
  // Allow global app configuration, CMS, theme and catalog events to reach all connected clients
  if (payload?.type === 'app_config_updated' || payload?.action === 'cms_updated' || payload?.action === 'catalog_refresh') {
    return true;
  }
  if (context?.customer) {
    if (!payload?.customerId) return false;
    return payload.customerId === context.customerId;
  }
  if (!context?.owner) return false;
  if (payload.cafeId && context.cafeId && payload.cafeId !== context.cafeId) {
    return false;
  }
  if (payload.action === 'new_order' && !context.cafeId) return false;
  return true;
}
