const SENSITIVE_ENV_KEYS = [
  'AUTH_TOKEN_SECRET',
  'OTP_HASH_SECRET',
  'DATABASE_URL',
  'REDIS_URL',
  'PAYMENT_GATEWAY_API_KEY',
  'PAYMENT_GATEWAY_WEBHOOK_SECRET',
  'PAYMENT_GATEWAY_SECRET_KEY',
  'FIREBASE_PRIVATE_KEY',
  'FCM_SERVER_KEY',
  'AWS_SECRET_ACCESS_KEY',
  'SMS_API_KEY',
  'SMS_API_SECRET',
];

const SENSITIVE_FIELD_PATTERN = /^(?:card[_-]?number|pan|cvv|cvc|card[_-]?cvv|expiry|expiry[_-]?(?:month|year)|card[_-]?token|token|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|secret|password|passwd|api[_-]?key|webhook[_-]?secret|authorization|connection[_-]?string|database[_-]?url|redis[_-]?url)$/i;

const INLINE_KV_SENSITIVE_PATTERN = /(["']?(?:cardNumber|card_number|pan|cvv|cvc|cardCvv|card_cvv|expiry|expiryMonth|expiryYear|cardToken|card_token|token|accessToken|access_token|refreshToken|refresh_token|idToken|id_token|authToken|auth_token|secret|password|passwd|apiKey|api_key|webhookSecret|webhook_secret|authorization|connectionString|connection_string|databaseUrl|database_url|redisUrl|redis_url)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,}\]]+)/gi;

const DSN_PATTERN = /\b(?:postgres(?:ql)?|rediss?):\/\/[^\s'"`\]\)]+/gi;
const BEARER_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\b/g;
const CARD_PAN_PATTERN = /\b\d{4}(?:[ -]?\d{4}){2,3}\d{1,4}\b/g;

const REDACTED_MARKER = '[REDACTED]';
const WRAPPED_SYMBOL = Symbol.for('cupback.console.redacted');

function collectConfiguredSecrets(env = process.env) {
  const secrets = new Set();
  if (!env || typeof env !== 'object') return [];
  for (const key of SENSITIVE_ENV_KEYS) {
    const val = env[key];
    if (typeof val === 'string' && val.length >= 6) {
      secrets.add(val);
      if (/^(?:postgres|redis)/i.test(val)) {
        try {
          const parsed = new URL(val);
          if (parsed.password && parsed.password.length >= 4) {
            secrets.add(parsed.password);
            try {
              secrets.add(decodeURIComponent(parsed.password));
            } catch {
              // ignore malformed URI sequence
            }
          }
        } catch {
          // ignore unparseable URL
        }
      }
    }
  }
  return [...secrets].sort((a, b) => b.length - a.length);
}

export function sanitizeLogMessage(input, env = process.env) {
  if (typeof input !== 'string') return input;
  let output = input;

  for (const secret of collectConfiguredSecrets(env)) {
    if (output.includes(secret)) {
      output = output.split(secret).join(REDACTED_MARKER);
    }
  }

  output = output
    .replace(DSN_PATTERN, '[REDACTED_DSN]')
    .replace(BEARER_PATTERN, `$1 ${REDACTED_MARKER}`)
    .replace(JWT_PATTERN, '[REDACTED_JWT]')
    .replace(INLINE_KV_SENSITIVE_PATTERN, `$1${REDACTED_MARKER}`)
    .replace(CARD_PAN_PATTERN, '[REDACTED_CARD]');

  return output;
}

export function sanitizeLogValue(value, env = process.env, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeLogMessage(value, env);
  if (typeof value !== 'object') return value;

  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (value instanceof Error) {
    const sanitized = {
      name: value.name,
      message: sanitizeLogMessage(value.message || '', env),
    };
    if (value.code !== undefined) sanitized.code = value.code;
    if (value.statusCode !== undefined) sanitized.statusCode = value.statusCode;
    if (value.stack) sanitized.stack = sanitizeLogMessage(value.stack, env);
    return sanitized;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeLogValue(item, env, seen));
  }

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_FIELD_PATTERN.test(key)) {
      out[key] = REDACTED_MARKER;
    } else {
      out[key] = sanitizeLogValue(val, env, seen);
    }
  }
  return out;
}

export function createSafeLogger(baseLogger = console, env = process.env) {
  const wrap = (method) => (...args) => {
    const fn = baseLogger?.[method];
    if (typeof fn !== 'function') return undefined;
    return fn.apply(baseLogger, args.map((arg) => sanitizeLogValue(arg, env)));
  };
  return {
    log: wrap('log'),
    info: wrap('info'),
    warn: wrap('warn'),
    error: wrap('error'),
    debug: wrap('debug'),
  };
}

export function installConsoleLogRedaction(targetConsole = console, envProvider = () => process.env) {
  if (!targetConsole || targetConsole[WRAPPED_SYMBOL]) return targetConsole;
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    const original = targetConsole[method];
    if (typeof original !== 'function') continue;
    targetConsole[method] = (...args) => {
      const env = typeof envProvider === 'function' ? envProvider() : envProvider;
      return original.apply(targetConsole, args.map((arg) => sanitizeLogValue(arg, env)));
    };
  }
  targetConsole[WRAPPED_SYMBOL] = true;
  return targetConsole;
}
