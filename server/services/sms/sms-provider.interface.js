export function assertSmsProvider(provider) {
  if (!provider || typeof provider.sendSms !== 'function') {
    throw new TypeError('An SMS provider must implement sendSms({ to, message, reference }).');
  }
  if (typeof provider.name !== 'string' || !provider.name.trim()) {
    throw new TypeError('An SMS provider must expose a non-empty name.');
  }
  return provider;
}
