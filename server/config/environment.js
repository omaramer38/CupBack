const SUPPORTED_ENVIRONMENTS = new Set(['development', 'test', 'production']);
const LOCAL_REDIS_URL = 'redis://:cupback-local-redis@127.0.0.1:6379';
const LOCAL_DATABASE_URL =
  'postgresql://postgres:postgrespassword@localhost:5432/cupback_db?schema=public';
const SMS_PROVIDER_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;
const DEFAULT_DATABASE_PASSWORDS = new Set(['postgrespassword']);
const DEFAULT_REDIS_PASSWORDS = new Set(['cupback-local-redis']);
const DEFAULT_PRISMA_CONNECTION_LIMIT = 10;

function requireSecret(env, name) {
  const secret = env[name];
  if (typeof secret !== 'string' || secret.trim() !== secret ||
      Buffer.byteLength(secret) < 32) {
    throw new Error(`${name} must contain at least 32 bytes.`);
  }
  return secret;
}

function validateUrl(value, name, protocols) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid URL.`);
  }
  if (!protocols.includes(url.protocol) || !url.hostname) {
    const expected = protocols.map((protocol) => protocol.replace(':', '')).join(' or ');
    const requirement = name === 'DATABASE_URL'
      ? 'be a PostgreSQL URL'
      : `use ${expected}`;
    throw new Error(`${name} must ${requirement} and include a host.`);
  }
  return url;
}

function usesDefaultPassword(url, defaults) {
  let password = url.password;
  try {
    password = decodeURIComponent(password);
  } catch {
    return false;
  }
  return defaults.has(password.toLowerCase());
}

export function getRedisUrl(env = process.env) {
  if (!SUPPORTED_ENVIRONMENTS.has(env.NODE_ENV)) {
    throw new Error('NODE_ENV must be explicitly set to development, test, or production.');
  }
  const configured = typeof env.REDIS_URL === 'string' ? env.REDIS_URL.trim() : '';
  if (!configured) {
    if (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') {
      return LOCAL_REDIS_URL;
    }
    throw new Error('REDIS_URL must be configured outside development/test.');
  }
  const url = validateUrl(configured, 'REDIS_URL', ['redis:', 'rediss:']);
  if (env.NODE_ENV === 'production') {
    if (configured === LOCAL_REDIS_URL) {
      throw new Error('REDIS_URL must not use the development Redis default in production.');
    }
    if (usesDefaultPassword(url, DEFAULT_REDIS_PASSWORDS)) {
      throw new Error('REDIS_URL must not use a development Redis credential in production.');
    }
  }
  return configured;
}

export function getPrismaConnectionLimit(env = process.env) {
  const raw = env?.PRISMA_CONNECTION_LIMIT;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return null;
  }
  const parsed = Number(String(raw).trim());
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new Error('PRISMA_CONNECTION_LIMIT must be an integer between 1 and 100.');
  }
  return parsed;
}

export function getDatabaseUrl(env = process.env) {
  const configured = typeof env?.DATABASE_URL === 'string' ? env.DATABASE_URL.trim() : '';
  if (!configured) {
    throw new Error(env?.NODE_ENV === 'production'
      ? 'DATABASE_URL must be configured in production.'
      : 'DATABASE_URL must be configured for OTP persistence.');
  }
  const url = validateUrl(configured, 'DATABASE_URL', ['postgres:', 'postgresql:']);
  if (url.pathname.length < 2) {
    throw new Error('DATABASE_URL must include a database name.');
  }
  const envLimit = getPrismaConnectionLimit(env);
  if (url.searchParams.has('connection_limit')) {
    const rawLimit = url.searchParams.get('connection_limit');
    const urlLimit = Number(String(rawLimit ?? '').trim());
    if (!Number.isInteger(urlLimit) || urlLimit < 1 || urlLimit > 100) {
      throw new Error('DATABASE_URL connection_limit must be an integer between 1 and 100.');
    }
    if (envLimit !== null) {
      url.searchParams.set('connection_limit', String(envLimit));
    }
  } else {
    url.searchParams.set('connection_limit', String(envLimit ?? DEFAULT_PRISMA_CONNECTION_LIMIT));
  }
  if (url.searchParams.has('pgbouncer')) {
    const pgbouncerValue = url.searchParams.get('pgbouncer');
    if (pgbouncerValue !== 'true' && pgbouncerValue !== 'false') {
      throw new Error('DATABASE_URL pgbouncer parameter must be true or false.');
    }
  }
  return url.toString();
}

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 30_000;

export function getShutdownTimeoutMs(env = process.env) {
  const raw = env?.SHUTDOWN_TIMEOUT_MS;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return DEFAULT_SHUTDOWN_TIMEOUT_MS;
  }
  const parsed = Number(String(raw).trim());
  if (!Number.isInteger(parsed) || parsed < 1_000 || parsed > 120_000) {
    throw new Error('SHUTDOWN_TIMEOUT_MS must be an integer between 1000 and 120000.');
  }
  return parsed;
}

export function getTrustedProxyHops(env = process.env) {
  const raw = env?.TRUSTED_PROXY_HOPS;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return 1;
  }
  const parsed = Number(String(raw).trim());
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 5) {
    throw new Error('TRUSTED_PROXY_HOPS must be an integer between 0 and 5.');
  }
  return parsed;
}

export function validateEnvironment(env = process.env, {
  requireSmsProvider = true,
  requireAuthSecrets = true,
  requireAllowedOrigins = true,
} = {}) {
  if (!env || !SUPPORTED_ENVIRONMENTS.has(env.NODE_ENV)) {
    throw new Error('NODE_ENV must be explicitly set to development, test, or production.');
  }

  if (requireAuthSecrets) {
    const authTokenSecret = requireSecret(env, 'AUTH_TOKEN_SECRET');
    const otpHashSecret = requireSecret(env, 'OTP_HASH_SECRET');
    if (authTokenSecret === otpHashSecret) {
      throw new Error('AUTH_TOKEN_SECRET and OTP_HASH_SECRET must be different values.');
    }
  }

  const nodeEnv = env.NODE_ENV;
  const configuredStorageDriver = typeof env.STORAGE_DRIVER === 'string'
    ? env.STORAGE_DRIVER.trim()
    : '';
  const storageDriver = configuredStorageDriver || 'postgres';
  if (nodeEnv === 'production' && configuredStorageDriver !== 'postgres') {
    throw new Error('STORAGE_DRIVER must be postgres in production.');
  }
  if (storageDriver !== 'postgres') {
    throw new Error('STORAGE_DRIVER must be postgres; JSON/in-memory storage has been removed.');
  }

  const databaseUrl = typeof env.DATABASE_URL === 'string' ? env.DATABASE_URL.trim() : '';
  if (!databaseUrl) {
    throw new Error(nodeEnv === 'production'
      ? 'DATABASE_URL must be configured in production.'
      : 'DATABASE_URL must be configured for OTP persistence.');
  }
  const url = validateUrl(databaseUrl, 'DATABASE_URL', ['postgres:', 'postgresql:']);
  if (nodeEnv === 'production') {
    if (databaseUrl === LOCAL_DATABASE_URL) {
      throw new Error('DATABASE_URL must not use the development database default in production.');
    }
    if (usesDefaultPassword(url, DEFAULT_DATABASE_PASSWORDS)) {
      throw new Error('DATABASE_URL must not use a development database credential in production.');
    }
    const envLimit = getPrismaConnectionLimit(env);
    if (!url.searchParams.has('connection_limit') && envLimit === null) {
      throw new Error('DATABASE_URL must specify connection_limit (or set PRISMA_CONNECTION_LIMIT) in production.');
    }
  }
  const resolvedDatabaseUrl = getDatabaseUrl(env);
  const parsedDbUrl = new URL(resolvedDatabaseUrl);
  const connectionLimit = Number(parsedDbUrl.searchParams.get('connection_limit'));
  const pgbouncer = parsedDbUrl.searchParams.get('pgbouncer') === 'true';

  getRedisUrl(env);
  const allowedOrigins = typeof env.ALLOWED_ORIGINS === 'string'
    ? env.ALLOWED_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)
    : [];
  if (nodeEnv === 'production' && requireAllowedOrigins && allowedOrigins.length === 0) {
    throw new Error('ALLOWED_ORIGINS must be configured in production.');
  }

  const configuredSmsProvider = typeof env.SMS_PROVIDER === 'string'
    ? env.SMS_PROVIDER.trim().toLowerCase()
    : '';
  if (configuredSmsProvider && !SMS_PROVIDER_PATTERN.test(configuredSmsProvider)) {
    throw new Error('SMS_PROVIDER must be a valid registered provider name.');
  }
  if (nodeEnv === 'production' && configuredSmsProvider === 'mock') {
    throw new Error('Mock SMS provider is not allowed in production.');
  }
  if (nodeEnv === 'production' && requireSmsProvider && !configuredSmsProvider) {
    throw new Error('SMS_PROVIDER must be configured in production.');
  }
  const smsProvider = configuredSmsProvider ||
    (nodeEnv === 'development' || nodeEnv === 'test' ? 'mock' : null);

  const port = env.PORT === undefined || env.PORT === ''
    ? 3000
    : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const trustedProxyHops = getTrustedProxyHops(env);
  const shutdownTimeoutMs = getShutdownTimeoutMs(env);

  return Object.freeze({
    nodeEnv,
    port,
    storageDriver,
    smsProvider,
    trustedProxyHops,
    shutdownTimeoutMs,
    connectionLimit,
    pgbouncer,
    allowedOrigins: Object.freeze(allowedOrigins),
  });
}
