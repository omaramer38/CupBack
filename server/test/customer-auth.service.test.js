import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const authModule = await import('../services/customer-auth.service.js').catch(() => null);

test('logout forwards the authenticated session hash and device ID for cleanup', async () => {
  let revokeArgs;
  const service = new authModule.CustomerAuthService({
    repository: {
      async revokeCustomerSession(...args) {
        revokeArgs = args;
      },
    },
    smsProvider: { async sendSms() { return { accepted: true }; } },
    otpHashSecret: 'test-secret-with-at-least-thirty-two-bytes',
    environment: 'test',
    now: () => new Date('2026-11-22T12:00:00.000Z'),
  });
  const token = 'A'.repeat(43);

  await service.logoutCustomer(token, 'device-customer-a');

  assert.deepEqual(revokeArgs, [
    createHash('sha256').update(token).digest('base64url'),
    new Date('2026-11-22T12:00:00.000Z'),
    'device-customer-a',
  ]);
});

function createHarness({
  accepted = true,
  sendError = false,
  environment = 'development',
  code = '123456',
  rateLimited = false,
  phoneUnavailable = false,
  token = 'opaque-session-token',
} = {}) {
  const state = {
    challenges: new Map(),
    sentMessages: [],
    users: new Map(),
    sessions: new Map(),
  };
  const repository = {
    async reserveOtpChallenge(challenge) {
      if (rateLimited) return { rateLimited: true };
      const recent = [...state.challenges.values()].find((item) =>
        item.phoneNumber === challenge.phoneNumber &&
        item.purpose === challenge.purpose &&
        item.customerId === challenge.customerId &&
        ['pending', 'sent'].includes(item.status) &&
        item.now.getTime() > challenge.now.getTime() - 60_000
      );
      if (recent) return { cooldownSeconds: 60 };
      state.challenges.set(challenge.id, { ...challenge, status: 'pending', attempts: 0 });
      return { challengeId: challenge.id };
    },
    async markOtpChallengeSent(id, delivery) {
      const challenge = state.challenges.get(id);
      if (challenge) Object.assign(challenge, { status: 'sent', delivery });
    },
    async markOtpChallengeFailed(id) {
      const challenge = state.challenges.get(id);
      if (challenge) challenge.status = 'failed';
    },
    async verifyLoginChallenge(input) {
      const challenge = state.challenges.get(input.challengeId);
      if (!challenge || challenge.status !== 'sent') return { status: 'invalid' };
      if (challenge.expiresAt <= input.now) return { status: 'expired' };
      if (challenge.codeHash !== input.codeHash) {
        challenge.attempts += 1;
        if (challenge.attempts >= 5) challenge.status = 'locked';
        return { status: 'invalid' };
      }
      challenge.status = 'consumed';
      const user = state.users.get(challenge.phoneNumber) || {
        id: 'stable-customer-id',
        fullName: input.fullName,
        phoneNumber: challenge.phoneNumber,
        phoneVerifiedAt: input.now,
        status: 'active',
      };
      state.users.set(challenge.phoneNumber, user);
      state.sessions.set(input.sessionTokenHash, {
        id: user.id,
        user,
        expiresAt: input.sessionExpiresAt,
      });
      return { status: 'verified', user };
    },
    async verifyPhoneChangeChallenge(input) {
      if (phoneUnavailable) return { status: 'phone_unavailable' };
      const challenge = state.challenges.get(input.challengeId);
      if (!challenge || challenge.customerId !== input.customerId) return { status: 'invalid' };
      if (challenge.status !== 'sent') return { status: 'invalid' };
      if (challenge.expiresAt <= input.now) return { status: 'expired' };
      if (challenge.codeHash !== input.codeHash) {
        challenge.attempts += 1;
        if (challenge.attempts >= 5) challenge.status = 'locked';
        return { status: 'invalid' };
      }
      challenge.status = 'consumed';
      return {
        status: 'verified',
        user: { id: input.customerId, fullName: 'Customer', phoneNumber: challenge.phoneNumber, phoneVerifiedAt: input.now },
      };
    },
    async findCustomerSession(tokenHash, now) {
      const session = state.sessions.get(tokenHash);
      return session && session.expiresAt > now ? session : null;
    },
    async revokeCustomerSession(tokenHash, now) {
      const session = state.sessions.get(tokenHash);
      if (session) session.revokedAt = now;
    },
  };
  const provider = {
    name: 'mock',
    async sendSms(request) {
      state.sentMessages.push(request);
      if (sendError) throw new Error('simulated provider transport failure');
      return accepted
        ? { accepted: true, messageId: `mock-${request.reference}` }
        : { accepted: false, errorCode: 'simulated_delivery_failure' };
    },
    getDevelopmentCode: () => code,
  };
  const service = new authModule.CustomerAuthService({
    repository,
    smsProvider: provider,
    otpHashSecret: 'test-secret-with-at-least-thirty-two-bytes',
    environment,
    now: () => new Date('2026-11-22T12:00:00.000Z'),
    generateCode: () => code,
    generateToken: () => token,
    generateId: () => 'challenge-id',
  });

  return { service, state, provider };
}

test('OTP requests normalize phones, store only a keyed hash, and expose a code only in development', async () => {
  assert.equal(typeof authModule?.CustomerAuthService, 'function');
  const { service, state } = createHarness();
  const result = await service.requestLoginOtp({
    phone: '+20 (10) 1234-5678',
    name: 'Customer',
    ip: '127.0.0.1',
  });
  const challenge = state.challenges.get(result.challengeId);

  assert.equal(challenge.phoneNumber, '201012345678');
  assert.notEqual(challenge.codeHash, '123456');
  assert.equal(result.developmentCode, '123456');
});

test('production responses never contain the mock OTP', async () => {
  assert.equal(typeof authModule?.CustomerAuthService, 'function');
  const { service } = createHarness({ environment: 'production' });
  const result = await service.requestLoginOtp({
    phone: '01012345678',
    name: 'Customer',
    ip: '127.0.0.1',
  });

  assert.equal('developmentCode' in result, false);
});

test('failed SMS delivery marks the challenge unusable and returns an explicit failure', async () => {
  assert.equal(typeof authModule?.CustomerAuthService, 'function');
  const { service, state } = createHarness({ accepted: false });

  await assert.rejects(
    service.requestLoginOtp({ phone: '01012345678', name: 'Customer', ip: '127.0.0.1' }),
    /verification message could not be sent/i,
  );
  assert.equal(state.challenges.get('challenge-id').status, 'failed');
});

test('a thrown SMS provider failure also marks the challenge unusable', async () => {
  const { service, state } = createHarness({ sendError: true });

  await assert.rejects(
    service.requestLoginOtp({ phone: '01012345678', name: 'Customer', ip: '127.0.0.1' }),
    /verification message could not be sent/i,
  );
  assert.equal(state.challenges.get('challenge-id').status, 'failed');
});

test('successful verification creates a stable customer session and consumes the code once', async () => {
  assert.equal(typeof authModule?.CustomerAuthService, 'function');
  const { service, state } = createHarness();
  const request = await service.requestLoginOtp({
    phone: '01012345678',
    name: 'Customer',
    ip: '127.0.0.1',
  });

  const verified = await service.verifyLoginOtp({
    challengeId: request.challengeId,
    code: '123456',
    name: 'Customer',
    ip: '127.0.0.1',
  });

  assert.equal(verified.user.id, 'stable-customer-id');
  assert.equal(verified.token, 'opaque-session-token');
  assert.equal(state.challenges.get(request.challengeId).status, 'consumed');
  await assert.rejects(
    service.verifyLoginOtp({
      challengeId: request.challengeId,
      code: '123456',
      name: 'Customer',
      ip: '127.0.0.1',
    }),
    /invalid or expired/i,
  );
});

test('authenticated customers expose their session expiry to the SSE lifetime guard', async () => {
  const { service, state } = createHarness({ token: 'A'.repeat(43) });
  const request = await service.requestLoginOtp({
    phone: '01012345678',
    name: 'Customer',
    ip: '127.0.0.1',
  });
  const verified = await service.verifyLoginOtp({
    challengeId: request.challengeId,
    code: '123456',
    name: 'Customer',
    ip: '127.0.0.1',
  });
  const storedSession = [...state.sessions.values()][0];

  const customer = await service.authenticateCustomer(verified.token);

  assert.equal(customer.id, verified.user.id);
  assert.equal(customer.sessionExpiresAt.getTime(), storedSession.expiresAt.getTime());
});

test('expired customer sessions cannot authenticate', async () => {
  const { service, state } = createHarness();
  const request = await service.requestLoginOtp({
    phone: '01012345678',
    name: 'Customer',
    ip: '127.0.0.1',
  });
  const verified = await service.verifyLoginOtp({
    challengeId: request.challengeId,
    code: '123456',
    name: 'Customer',
    ip: '127.0.0.1',
  });
  const session = [...state.sessions.values()][0];
  session.expiresAt = new Date('2026-11-22T11:59:59.000Z');

  assert.equal(await service.authenticateCustomer(verified.token), null);
});

test('revoked customer sessions cannot authenticate', async () => {
  const { service } = createHarness();
  const request = await service.requestLoginOtp({
    phone: '01012345678',
    name: 'Customer',
    ip: '127.0.0.1',
  });
  const verified = await service.verifyLoginOtp({
    challengeId: request.challengeId,
    code: '123456',
    name: 'Customer',
    ip: '127.0.0.1',
  });

  await service.logoutCustomer(verified.token);
  assert.equal(await service.authenticateCustomer(verified.token), null);
});

test('phone changes are bound to the authenticated customer account', async () => {
  assert.equal(typeof authModule?.CustomerAuthService, 'function');
  const { service, state } = createHarness();
  const request = await service.requestPhoneChangeOtp({
    customerId: 'customer-1',
    phone: '01099998888',
    ip: '127.0.0.1',
  });

  await assert.rejects(
    service.verifyPhoneChangeOtp({
      customerId: 'customer-2',
      challengeId: request.challengeId,
      code: '123456',
      ip: '127.0.0.1',
    }),
    /invalid or expired/i,
  );
  assert.equal(state.challenges.get(request.challengeId).status, 'sent');
});

test('a verification challenge expires after its expiry timestamp', async () => {
  assert.equal(typeof authModule?.CustomerAuthService, 'function');
  const { service, state } = createHarness();
  const request = await service.requestLoginOtp({
    phone: '01012345678',
    name: 'Customer',
    ip: '127.0.0.1',
  });
  state.challenges.get(request.challengeId).expiresAt = new Date('2026-11-22T11:59:59.000Z');

  await assert.rejects(
    service.verifyLoginOtp({
      challengeId: request.challengeId,
      code: '123456',
      name: 'Customer',
      ip: '127.0.0.1',
    }),
    /invalid or expired/i,
  );
});

test('five incorrect verification attempts lock the challenge', async () => {
  assert.equal(typeof authModule?.CustomerAuthService, 'function');
  const { service, state } = createHarness();
  const request = await service.requestLoginOtp({
    phone: '01012345678',
    name: 'Customer',
    ip: '127.0.0.1',
  });
  const input = {
    challengeId: request.challengeId,
    code: '000000',
    name: 'Customer',
    ip: '127.0.0.1',
  };

  for (let attempt = 0; attempt < 5; attempt += 1) {
    await assert.rejects(service.verifyLoginOtp(input), /invalid or expired/i);
  }
  assert.equal(state.challenges.get(request.challengeId).status, 'locked');
  await assert.rejects(
    service.verifyLoginOtp({ ...input, code: '123456' }),
    /invalid or expired/i,
  );
});

test('only one concurrent verification can consume a challenge', async () => {
  assert.equal(typeof authModule?.CustomerAuthService, 'function');
  const { service } = createHarness();
  const request = await service.requestLoginOtp({
    phone: '01012345678',
    name: 'Customer',
    ip: '127.0.0.1',
  });
  const input = {
    challengeId: request.challengeId,
    code: '123456',
    name: 'Customer',
    ip: '127.0.0.1',
  };

  const results = await Promise.allSettled([
    service.verifyLoginOtp(input),
    service.verifyLoginOtp(input),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
});

test('the repository enforces resend cooldown and account rate limits', async () => {
  assert.equal(typeof authModule?.CustomerAuthService, 'function');
  const { service } = createHarness();
  await service.requestLoginOtp({
    phone: '01012345678',
    name: 'Customer',
    ip: '127.0.0.1',
  });
  await assert.rejects(
    service.requestLoginOtp({
      phone: '01012345678',
      name: 'Customer',
      ip: '127.0.0.1',
    }),
    /wait 60 seconds/i,
  );

  const limited = createHarness({ rateLimited: true });
  await assert.rejects(
    limited.service.requestLoginOtp({
      phone: '01012345678',
      name: 'Customer',
      ip: '127.0.0.1',
    }),
    /too many verification requests/i,
  );
});

test('a verified phone change fails if the destination belongs to another account', async () => {
  assert.equal(typeof authModule?.CustomerAuthService, 'function');
  const { service } = createHarness({ phoneUnavailable: true });
  const request = await service.requestPhoneChangeOtp({
    customerId: 'customer-1',
    phone: '01099998888',
    ip: '127.0.0.1',
  });

  await assert.rejects(
    service.verifyPhoneChangeOtp({
      customerId: 'customer-1',
      challengeId: request.challengeId,
      code: '123456',
      ip: '127.0.0.1',
    }),
    /phone number cannot be used/i,
  );
});
