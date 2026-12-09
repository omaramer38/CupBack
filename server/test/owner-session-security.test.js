import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  createOwnerSession,
  getOwnerSessionFromRequest,
  hashPassword,
  isKnownInsecurePassword,
} from '../auth/security.js';

const originalSecret = process.env.AUTH_TOKEN_SECRET;
process.env.AUTH_TOKEN_SECRET = 'test-only-owner-session-secret-32-bytes-minimum';

after(() => {
  if (originalSecret === undefined) delete process.env.AUTH_TOKEN_SECRET;
  else process.env.AUTH_TOKEN_SECRET = originalSecret;
});

test('development role headers without a signed token do not authenticate a platform admin', () => {
  assert.equal(getOwnerSessionFromRequest({
    headers: {
      origin: 'http://localhost:5173',
      'x-platform-admin': 'true',
      'x-cupback-role': 'platform_admin',
    },
  }), null);
});

test('a missing Origin does not turn a client-supplied role header into a session', () => {
  assert.equal(getOwnerSessionFromRequest({
    headers: { 'x-platform-admin': 'true' },
  }), null);
});

test('a valid signed owner token still authenticates', () => {
  const token = createOwnerSession({
    id: 'owner-1',
    cafeId: 'cafe-1',
    role: 'cafe_owner',
    displayName: 'Owner',
  });
  assert.equal(getOwnerSessionFromRequest({
    headers: { authorization: `Bearer ${token}` },
  })?.cafeId, 'cafe-1');
});

test('an owner session cookie still authenticates', () => {
  const token = createOwnerSession({
    id: 'owner-1',
    cafeId: 'cafe-1',
    role: 'cafe_owner',
    displayName: 'Owner',
  });
  assert.equal(getOwnerSessionFromRequest({
    headers: { cookie: `cupback_owner=${token}` },
  })?.sub, 'owner-1');
});

test('known public bootstrap passwords are never accepted as login credentials', () => {
  assert.equal(isKnownInsecurePassword('123123'), true);
  assert.equal(isKnownInsecurePassword('admin123'), true);
  assert.equal(isKnownInsecurePassword('unique-password-from-the-owner'), false);
});

test('new owner and administrator passwords require at least twelve characters', async () => {
  await assert.rejects(hashPassword('shortpass'), /12 and 256 characters/);
});
