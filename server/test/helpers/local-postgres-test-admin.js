export function isSafeLocalAdminUrl(value) {
  if (!value) return false;
  try {
    const url = new URL(value);
    const localHost = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
    const safeDatabase = ['postgres', 'template1', 'cupback_test'].includes(
      url.pathname.replace(/^\//, ''),
    );
    return localHost && safeDatabase;
  } catch {
    return false;
  }
}

export function getLocalPostgresTestAdminUrl(value) {
  if (!isSafeLocalAdminUrl(value)) return value;
  const url = new URL(value);
  // Each integration test creates its own disposable database. Keep admin
  // sessions on postgres so they do not block concurrent clones of template1.
  url.pathname = '/postgres';
  return url.toString();
}
