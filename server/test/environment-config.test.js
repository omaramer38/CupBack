import test from 'node:test';
import assert from 'node:assert/strict';

const configModule = await import('../config/environment.js').catch(() => null);

function validEnvironment(nodeEnv) {
  const environment = {
    NODE_ENV: nodeEnv,
    AUTH_TOKEN_SECRET: 'a'.repeat(40),
    OTP_HASH_SECRET: 'b'.repeat(40),
    SMS_PROVIDER: nodeEnv === 'production' ? 'registered-provider' : 'mock',
    PAYMENT_GATEWAY: nodeEnv === 'production' ? 'paymob' : 'FakeGateway',
    ...(nodeEnv === 'production' ? {
      PAYMENT_GATEWAY_API_KEY: 'paymob_api_key_test_123456',
      PAYMENT_GATEWAY_WEBHOOK_SECRET: 'paymob_webhook_secret_test_123456',
    } : {}),
    STORAGE_DRIVER: 'postgres',
    DATABASE_URL: nodeEnv === 'production'
      ? 'postgresql://test:test@postgres.example.test:5432/cupback?connection_limit=10'
      : 'postgresql://test:test@postgres.example.test:5432/cupback',
    REDIS_URL: 'rediss://:test@redis.example.test:6379',
    ALLOWED_ORIGINS: 'https://app.example.test',
  };
  return environment;
}

function validate(env, options) {
  assert.equal(typeof configModule?.validateEnvironment, 'function');
  return configModule.validateEnvironment(env, options);
}

test('accepts explicit development, test, and production configurations', () => {
  for (const nodeEnv of ['development', 'test', 'production']) {
    const result = validate(validEnvironment(nodeEnv));
    assert.equal(result.nodeEnv, nodeEnv);
    assert.equal(result.storageDriver, 'postgres');
  }
});

test('requires a supported explicit NODE_ENV', () => {
  for (const nodeEnv of [undefined, '', 'staging', 'Production']) {
    const env = validEnvironment('development');
    if (nodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = nodeEnv;
    assert.throws(() => validate(env), /NODE_ENV must be explicitly set/i);
  }
});

test('requires PostgreSQL configuration for OTP persistence in every environment', () => {
  const env = validEnvironment('development');
  delete env.DATABASE_URL;
  assert.throws(() => validate(env), /DATABASE_URL must be configured/i);
});

test('requires distinct authentication and OTP secrets of at least 32 bytes', () => {
  for (const nodeEnv of ['development', 'production']) {
    for (const key of ['AUTH_TOKEN_SECRET', 'OTP_HASH_SECRET']) {
      const missing = validEnvironment(nodeEnv);
      delete missing[key];
      assert.throws(
        () => validate(missing),
        new RegExp(`${key} must contain at least 32 bytes`),
      );
    }
  }

  const weak = validEnvironment('development');
  weak.AUTH_TOKEN_SECRET = 'short';
  assert.throws(() => validate(weak), /AUTH_TOKEN_SECRET must contain at least 32 bytes/i);

  const weakOtp = validEnvironment('production');
  weakOtp.OTP_HASH_SECRET = 'short';
  assert.throws(() => validate(weakOtp), /OTP_HASH_SECRET must contain at least 32 bytes/i);

  const reused = validEnvironment('development');
  reused.OTP_HASH_SECRET = reused.AUTH_TOKEN_SECRET;
  assert.throws(() => validate(reused), /must be different/i);
});

test('production requires a non-mock SMS provider and production storage settings', () => {
  const missingProvider = validEnvironment('production');
  delete missingProvider.SMS_PROVIDER;
  assert.throws(() => validate(missingProvider), /SMS_PROVIDER must be configured/i);

  const mockProvider = validEnvironment('production');
  mockProvider.SMS_PROVIDER = 'mock';
  assert.throws(() => validate(mockProvider), /mock SMS provider is not allowed in production/i);

  const malformedProvider = validEnvironment('production');
  malformedProvider.SMS_PROVIDER = 'provider name with spaces';
  assert.throws(() => validate(malformedProvider), /valid registered provider name/i);

  const jsonStorage = validEnvironment('production');
  jsonStorage.STORAGE_DRIVER = 'json';
  assert.throws(() => validate(jsonStorage), /STORAGE_DRIVER must be postgres in production/i);
});

test('configuration error messages do not reveal secret values', () => {
  const env = validEnvironment('development');
  env.AUTH_TOKEN_SECRET = 'private-test-secret';
  assert.throws(
    () => validate(env),
    (error) => {
      assert.match(error.message, /AUTH_TOKEN_SECRET/);
      assert.equal(error.message.includes(env.AUTH_TOKEN_SECRET), false);
      return true;
    },
  );
});

test('production requires database, Redis, and browser-origin configuration', () => {
  for (const key of ['DATABASE_URL', 'REDIS_URL', 'ALLOWED_ORIGINS']) {
    const env = validEnvironment('production');
    delete env[key];
    assert.throws(() => validate(env), new RegExp(`${key} must be configured`));
  }

  const invalidDatabase = validEnvironment('production');
  invalidDatabase.DATABASE_URL = 'https://postgres.example.test';
  assert.throws(() => validate(invalidDatabase), /DATABASE_URL must be a PostgreSQL URL/i);

  const invalidRedis = validEnvironment('production');
  invalidRedis.REDIS_URL = 'http://redis.example.test';
  assert.throws(() => validate(invalidRedis), /REDIS_URL must use redis or rediss/i);
});

test('production rejects the documented local database and Redis defaults', () => {
  const localDatabase = validEnvironment('production');
  localDatabase.DATABASE_URL =
    'postgresql://postgres:postgrespassword@localhost:5432/cupback_db?schema=public';
  assert.throws(() => validate(localDatabase), /development database default/i);

  const localRedis = validEnvironment('production');
  localRedis.REDIS_URL = 'redis://:cupback-local-redis@127.0.0.1:6379';
  assert.throws(() => validate(localRedis), /development Redis default/i);
});

test('production rejects known Compose passwords even when hosts are remote', () => {
  const defaultDatabasePassword = validEnvironment('production');
  defaultDatabasePassword.DATABASE_URL =
    'postgresql://cupback:postgrespassword@db.production.example:5432/cupback';
  assert.throws(
    () => validate(defaultDatabasePassword),
    (error) => {
      assert.match(error.message, /development database credential/i);
      assert.equal(error.message.includes('postgrespassword'), false);
      return true;
    },
  );

  const defaultRedisPassword = validEnvironment('production');
  defaultRedisPassword.REDIS_URL =
    'rediss://:cupback-local-redis@redis.production.example:6379';
  assert.throws(
    () => validate(defaultRedisPassword),
    (error) => {
      assert.match(error.message, /development Redis credential/i);
      assert.equal(error.message.includes('cupback-local-redis'), false);
      return true;
    },
  );

  const uniqueRemoteCredentials = validEnvironment('production');
  uniqueRemoteCredentials.DATABASE_URL =
    'postgresql://cupback:unique-db-password@db.production.example:5432/cupback?connection_limit=10';
  uniqueRemoteCredentials.REDIS_URL =
    'rediss://:unique-redis-password@redis.production.example:6379';
  assert.equal(validate(uniqueRemoteCredentials).nodeEnv, 'production');
});

test('development-only Redis fallback is unavailable in production', () => {
  const localDefault = 'redis://:cupback-local-redis@127.0.0.1:6379';
  assert.equal(configModule?.getRedisUrl?.({ NODE_ENV: 'development' }), localDefault);
  assert.equal(configModule?.getRedisUrl?.({ NODE_ENV: 'test' }), localDefault);
  assert.throws(
    () => configModule?.getRedisUrl?.({ NODE_ENV: 'production' }),
    /REDIS_URL must be configured outside development\/test/i,
  );
});

test('worker validation does not require API-only secrets, origins, or SMS configuration', () => {
  const env = validEnvironment('production');
  delete env.AUTH_TOKEN_SECRET;
  delete env.OTP_HASH_SECRET;
  delete env.ALLOWED_ORIGINS;
  delete env.SMS_PROVIDER;
  const result = validate(env, {
    requireSmsProvider: false,
    requireAuthSecrets: false,
    requireAllowedOrigins: false,
  });

  assert.equal(result.nodeEnv, 'production');
});

test('DATABASE_URL connection_limit and pgbouncer validation enforces production limit and defaults to 10', () => {
  const missingLimit = validEnvironment('production');
  missingLimit.DATABASE_URL = 'postgresql://cupback:unique-db-password@db.production.example:5432/cupback';
  assert.throws(() => validate(missingLimit), /connection_limit.*PRISMA_CONNECTION_LIMIT/i);

  const envConfigured = validEnvironment('production');
  envConfigured.DATABASE_URL = 'postgresql://cupback:unique-db-password@db.production.example:6432/cupback?pgbouncer=true';
  envConfigured.PRISMA_CONNECTION_LIMIT = '15';
  const validated = validate(envConfigured);
  assert.equal(validated.connectionLimit, 15);
  assert.equal(validated.pgbouncer, true);
  const resolved = new URL(configModule.getDatabaseUrl(envConfigured));
  assert.equal(resolved.searchParams.get('connection_limit'), '15');
  assert.equal(resolved.searchParams.get('pgbouncer'), 'true');

  const devDefault = new URL(configModule.getDatabaseUrl(validEnvironment('development')));
  assert.equal(devDefault.searchParams.get('connection_limit'), '10');

  const badPgbouncer = validEnvironment('production');
  badPgbouncer.DATABASE_URL = 'postgresql://cupback:unique-db-password@db.production.example:6432/cupback?connection_limit=10&pgbouncer=maybe';
  assert.throws(() => validate(badPgbouncer), /pgbouncer parameter must be true or false/i);

  const overrideLimit = validEnvironment('production');
  overrideLimit.DATABASE_URL = 'postgresql://cupback:unique-db-password@db.production.example:6432/cupback?connection_limit=5&pgbouncer=true';
  overrideLimit.PRISMA_CONNECTION_LIMIT = '20';
  assert.equal(new URL(configModule.getDatabaseUrl(overrideLimit)).searchParams.get('connection_limit'), '20');
});
