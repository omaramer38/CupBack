import { assertSmsProvider } from './sms-provider.interface.js';

function getProviderName(env) {
  const configured = String(env.SMS_PROVIDER || '').trim().toLowerCase();
  if (configured) return configured;
  if (env.NODE_ENV === 'production') {
    throw new Error('SMS_PROVIDER must be configured in production.');
  }
  if (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') {
    return 'mock';
  }
  throw new Error(
    'NODE_ENV must be development or test to use the mock SMS provider, or configure SMS_PROVIDER.',
  );
}

export async function createSmsProvider({
  env = process.env,
  adapters = {},
  mockProviderOptions,
} = {}) {
  const providerName = getProviderName(env);

  if (providerName === 'mock') {
    if (env.NODE_ENV === 'production') {
      throw new Error('Cannot use the mock SMS provider in production.');
    }
    if (env.NODE_ENV !== 'development' && env.NODE_ENV !== 'test') {
      throw new Error(
        'Mock SMS provider is only available in development or test.',
      );
    }
    const { MockSmsProvider } = await import('./mock-sms.provider.js');
    return assertSmsProvider(new MockSmsProvider(mockProviderOptions));
  }

  const adapterFactory = adapters[providerName];
  if (typeof adapterFactory !== 'function') {
    throw new Error(`SMS_PROVIDER "${providerName}" has no registered adapter.`);
  }

  const requiredEnvironment = adapterFactory.requiredEnvironment || [];
  const missingEnvironment = requiredEnvironment.filter((key) => !env[key]?.trim());
  if (missingEnvironment.length) {
    throw new Error(`SMS provider configuration is missing: ${missingEnvironment.join(', ')}.`);
  }

  const provider = await adapterFactory({ env });
  if (provider.name === 'mock') {
    throw new Error('A production SMS adapter cannot identify itself as mock.');
  }
  return assertSmsProvider(provider);
}
