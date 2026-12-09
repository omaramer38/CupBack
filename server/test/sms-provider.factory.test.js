import test from 'node:test';
import assert from 'node:assert/strict';

const factoryModule = await import('../services/sms/sms-provider.factory.js').catch(() => null);

test('local development selects the mock provider when no provider is configured', async () => {
  assert.equal(typeof factoryModule?.createSmsProvider, 'function');
  const provider = await factoryModule.createSmsProvider({
    env: { NODE_ENV: 'development' },
  });

  assert.equal(provider.name, 'mock');
  assert.equal(typeof provider.sendSms, 'function');
});

test('an unset environment cannot implicitly enable the mock provider', async () => {
  assert.equal(typeof factoryModule?.createSmsProvider, 'function');

  await assert.rejects(
    factoryModule.createSmsProvider({ env: {} }),
    /NODE_ENV must be development or test to use the mock SMS provider/i,
  );
});

test('production rejects the mock provider instead of silently enabling it', async () => {
  assert.equal(typeof factoryModule?.createSmsProvider, 'function');

  await assert.rejects(
    factoryModule.createSmsProvider({
      env: { NODE_ENV: 'production', SMS_PROVIDER: 'mock' },
    }),
    /cannot use the mock SMS provider in production/i,
  );
});

test('the mock provider requires an explicit development or test environment', async () => {
  for (const env of [
    { SMS_PROVIDER: 'mock' },
    { NODE_ENV: 'staging', SMS_PROVIDER: 'mock' },
  ]) {
    await assert.rejects(
      factoryModule.createSmsProvider({ env }),
      /mock SMS provider is only available in development or test/i,
    );
  }
});

test('production requires a configured real provider adapter and credentials', async () => {
  assert.equal(typeof factoryModule?.createSmsProvider, 'function');

  await assert.rejects(
    factoryModule.createSmsProvider({
      env: { NODE_ENV: 'production' },
    }),
    /SMS_PROVIDER must be configured/i,
  );
});

test('production rejects a provider name with no registered adapter', async () => {
  await assert.rejects(
    factoryModule.createSmsProvider({
      env: { NODE_ENV: 'production', SMS_PROVIDER: 'unregistered-provider' },
    }),
    /has no registered adapter/i,
  );
});

test('the mock accepts an SMS and exposes its test code only through the development hook', async () => {
  assert.equal(typeof factoryModule?.createSmsProvider, 'function');
  const provider = await factoryModule.createSmsProvider({
    env: { NODE_ENV: 'development', SMS_PROVIDER: 'mock' },
  });
  const result = await provider.sendSms({
    to: '01012345678',
    message: 'CupBack code: 123456',
    reference: 'challenge-1',
  });

  assert.equal(result.accepted, true);
  assert.equal(provider.getDevelopmentCode('challenge-1'), '123456');
});

test('a configured future adapter is selected without changing OTP business logic', async () => {
  const adapterFactory = async () => ({
    name: 'future-provider',
    async sendSms() {
      return { accepted: true, messageId: 'provider-message-1' };
    },
  });
  adapterFactory.requiredEnvironment = ['SMS_API_KEY', 'SMS_SENDER_ID'];
  const provider = await factoryModule.createSmsProvider({
    env: {
      NODE_ENV: 'production',
      SMS_PROVIDER: 'future-provider',
      SMS_API_KEY: 'configured-in-deployment',
      SMS_SENDER_ID: 'CupBack',
    },
    adapters: { 'future-provider': adapterFactory },
  });

  assert.equal(provider.name, 'future-provider');
  assert.deepEqual(
    await provider.sendSms({ to: '01012345678', message: 'text', reference: 'challenge-2' }),
    { accepted: true, messageId: 'provider-message-1' },
  );
});

test('a real provider adapter is not constructed when required credentials are missing', async () => {
  const adapterFactory = async () => ({
    name: 'future-provider',
    async sendSms() {
      return { accepted: true };
    },
  });
  adapterFactory.requiredEnvironment = ['SMS_API_KEY'];

  await assert.rejects(
    factoryModule.createSmsProvider({
      env: { NODE_ENV: 'production', SMS_PROVIDER: 'future-provider' },
      adapters: { 'future-provider': adapterFactory },
    }),
    /SMS_API_KEY/i,
  );
});
