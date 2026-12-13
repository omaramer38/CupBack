import {
  createHmac,
  randomBytes,
  scrypt as nodeScrypt,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(nodeScrypt);
const SESSION_LIFETIME_SECONDS = 4 * 60 * 60;
const HASH_BYTES = 64;
const HASH_COST = 16384;
const HASH_BLOCK_SIZE = 8;
const HASH_PARALLELIZATION = 1;

export const OWNER_COOKIE_NAME = 'cupback_owner';
export const OWNER_SESSION_MAX_AGE = SESSION_LIFETIME_SECONDS;

function getSessionSecret() {
  const secret = process.env.AUTH_TOKEN_SECRET || '';
  if (Buffer.byteLength(secret) < 32) {
    throw new Error('AUTH_TOKEN_SECRET must contain at least 32 bytes.');
  }
  return secret;
}

export function assertSessionSecretConfigured() {
  getSessionSecret();
}

export function isKnownInsecurePassword(password) {
  return password === '123123' || password === 'admin123';
}

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    throw new Error('Owner passwords must be between 12 and 256 characters.');
  }
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, HASH_BYTES, {
    N: HASH_COST,
    r: HASH_BLOCK_SIZE,
    p: HASH_PARALLELIZATION,
    maxmem: 64 * 1024 * 1024,
  });
  return [
    'scrypt',
    HASH_COST,
    HASH_BLOCK_SIZE,
    HASH_PARALLELIZATION,
    salt.toString('base64url'),
    Buffer.from(derived).toString('base64url'),
  ].join('$');
}

export async function verifyPassword(password, encodedHash) {
  if (typeof password !== 'string' || password.length < 1 || password.length > 256 || typeof encodedHash !== 'string') return false;
  const [scheme, nText, rText, pText, saltText, hashText] = encodedHash.split('$');
  if (scheme !== 'scrypt' || !saltText || !hashText) return false;
  const N = Number(nText);
  const r = Number(rText);
  const p = Number(pText);
  const salt = Buffer.from(saltText, 'base64url');
  const expected = Buffer.from(hashText, 'base64url');
  if (!Number.isInteger(N) || N < 2 || !Number.isInteger(r) || r < 1 ||
      !Number.isInteger(p) || p < 1 || salt.length < 16 || expected.length !== HASH_BYTES) {
    return false;
  }
  try {
    const actual = Buffer.from(await scrypt(password, salt, expected.length, {
      N,
      r,
      p,
      maxmem: 64 * 1024 * 1024,
    }));
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function signSessionPayload(encodedPayload) {
  return createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
}

export function createOwnerSession(account, nowSeconds = Math.floor(Date.now() / 1000)) {
  const payload = {
    sub: account.id,
    cafeId: account.cafeId,
    role: account.role,
    name: account.displayName,
    iat: nowSeconds,
    exp: nowSeconds + SESSION_LIFETIME_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encodedPayload}.${signSessionPayload(encodedPayload)}`;
}

export function verifyOwnerSession(token, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSignature] = parts;
  let expectedSignature;
  try {
    expectedSignature = Buffer.from(signSessionPayload(encodedPayload), 'base64url');
  } catch {
    return null;
  }
  const actualSignature = Buffer.from(encodedSignature, 'base64url');
  if (actualSignature.length !== expectedSignature.length ||
      !timingSafeEqual(actualSignature, expectedSignature)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (!payload.sub || !['cafe_owner', 'barista', 'cafe_staff', 'platform_admin'].includes(payload.role) ||
        (['cafe_owner', 'barista', 'cafe_staff'].includes(payload.role) && !payload.cafeId) ||
        !Number.isInteger(payload.exp) || payload.exp <= nowSeconds) return null;
    return payload;
  } catch {
    return null;
  }
}

export function getOwnerSessionFromRequest(req) {
  const bearer = /^Bearer\s+(.+)$/i.exec(req.headers?.authorization || '')?.[1];
  const cookie = (req.headers?.cookie || '')
    .split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${OWNER_COOKIE_NAME}=`))
    ?.slice(OWNER_COOKIE_NAME.length + 1);
  return verifyOwnerSession(bearer || cookie);
}

export function normalizeOwnerPhone(value) {
  const phone = String(value || '').replace(/\D/g, '');
  return phone.length >= 9 && phone.length <= 15 ? phone : null;
}
