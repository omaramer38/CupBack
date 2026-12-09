export function getCustomerBearerToken(req) {
  const authorization = req.headers?.authorization;
  const match = typeof authorization === 'string'
    ? /^Bearer\s+([A-Za-z0-9_-]{32,256})$/i.exec(authorization)
    : null;
  return match?.[1] || null;
}

export async function getCustomerFromRequest(req, customerAuthService, onAuthenticated = null) {
  const token = getCustomerBearerToken(req);
  if (!token) return null;
  const customer = await customerAuthService.authenticateCustomer(token);
  if (customer && typeof onAuthenticated === 'function') {
    try { void Promise.resolve(onAuthenticated(customer)).catch(() => {}); } catch {}
  }
  return customer;
}
