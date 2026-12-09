import { randomUUID, timingSafeEqual } from 'node:crypto';
import { customerPhoneLookupVariants } from './phone-normalization.service.js';
import { JOB_PRIORITY } from '../jobs/priority.js';

const REQUEST_LIMITS = [
  { scope: 'otp-request-ip', max: 10, windowMs: 15 * 60_000, key: 'requestIpHash' },
  { scope: 'otp-request-phone', max: 3, windowMs: 15 * 60_000, key: 'phoneHash' },
  { scope: 'otp-request-account', max: 5, windowMs: 15 * 60_000, key: 'accountHash' },
];
const VERIFY_LIMITS = [
  { scope: 'otp-verify-ip', max: 60, windowMs: 15 * 60_000, key: 'requestIpHash' },
  { scope: 'otp-verify-phone', max: 10, windowMs: 15 * 60_000, key: 'phoneHash' },
  { scope: 'otp-verify-account', max: 10, windowMs: 15 * 60_000, key: 'accountHash' },
];

function safeHashEqual(expected, actual) {
  const expectedBuffer = Buffer.from(String(expected || ''), 'base64url');
  const actualBuffer = Buffer.from(String(actual || ''), 'base64url');
  return expectedBuffer.length === actualBuffer.length &&
    expectedBuffer.length > 0 &&
    timingSafeEqual(expectedBuffer, actualBuffer);
}

async function lockResources(tx, resources) {
  for (const resource of [...new Set(resources)].sort()) {
    await tx.$queryRawUnsafe(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))::text AS acquired',
      resource,
    );
  }
}

async function incrementRateLimit(tx, { scope, keyHash, max, windowMs, now }) {
  const rows = await tx.$queryRawUnsafe(`
    INSERT INTO customer_auth_rate_limits(scope, key_hash, request_count, window_started_at, updated_at)
    VALUES ($1, $2, 1, $3, $3)
    ON CONFLICT (scope, key_hash) DO UPDATE SET
      request_count = CASE
        WHEN customer_auth_rate_limits.window_started_at <=
          $3::timestamptz - ($4::double precision * INTERVAL '1 millisecond')
        THEN 1
        ELSE customer_auth_rate_limits.request_count + 1
      END,
      window_started_at = CASE
        WHEN customer_auth_rate_limits.window_started_at <=
          $3::timestamptz - ($4::double precision * INTERVAL '1 millisecond')
        THEN $3
        ELSE customer_auth_rate_limits.window_started_at
      END,
      updated_at = $3
    RETURNING request_count AS count
  `, scope, keyHash, now, windowMs);
  return Number(rows[0]?.count || 0) <= max;
}

async function consumeLimits(tx, limits, challenge, now) {
  let allowed = true;
  for (const limit of limits) {
    const keyHash = challenge[limit.key];
    if (!keyHash) continue;
    const bucketAllowed = await incrementRateLimit(tx, {
      ...limit,
      keyHash,
      now,
    });
    if (!bucketAllowed) allowed = false;
  }
  return allowed;
}

async function lockChallenge(tx, challengeId) {
  const rows = await tx.$queryRawUnsafe(
    `SELECT id, phone_number, purpose, customer_id, full_name, code_hash,
            request_ip_hash, phone_hash, account_hash, status, attempts,
            max_attempts, expires_at
       FROM customer_otp_challenges
      WHERE id = $1
      FOR UPDATE`,
    challengeId,
  );
  return rows[0] || null;
}

async function markConsumed(tx, id, now) {
  await tx.customerOtpChallenge.update({
    where: { id },
    data: { status: 'consumed', consumedAt: now, updatedAt: now },
  });
}

async function incrementFailedAttempt(tx, challenge, now) {
  const attempts = Number(challenge.attempts) + 1;
  await tx.customerOtpChallenge.update({
    where: { id: challenge.id },
    data: {
      attempts,
      status: attempts >= Number(challenge.max_attempts) ? 'locked' : 'sent',
      updatedAt: now,
    },
  });
}

async function createSession(tx, customerId, tokenHash, expiresAt, now) {
  await tx.customerSession.create({
    data: { customerId, tokenHash, expiresAt, createdAt: now },
  });
}

export class PrismaCustomerAuthRepository {
  constructor(prisma) {
    if (!prisma) throw new TypeError('Customer auth repository requires Prisma.');
    this.prisma = prisma;
  }

  async reserveOtpChallenge(challenge) {
    return this.prisma.$transaction(async (tx) => {
      await lockResources(tx, [
        `otp-request:${challenge.purpose}:${challenge.phoneHash}`,
      ]);
      const requestAllowed = await consumeLimits(tx, REQUEST_LIMITS, challenge, challenge.now);
      if (!requestAllowed) return { rateLimited: true };

      const cooldownCutoff = new Date(challenge.now.getTime() - 60_000);
      const recent = await tx.customerOtpChallenge.findFirst({
        where: {
          phoneNumber: challenge.phoneNumber,
          purpose: challenge.purpose,
          status: { in: ['pending', 'sent'] },
          createdAt: { gt: cooldownCutoff },
        },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      if (recent) {
        return {
          cooldownSeconds: Math.max(
            1,
            Math.ceil((60_000 - (challenge.now.getTime() - recent.createdAt.getTime())) / 1000),
          ),
        };
      }

      await tx.customerOtpChallenge.updateMany({
        where: {
          phoneNumber: challenge.phoneNumber,
          purpose: challenge.purpose,
          ...(challenge.customerId ? { customerId: challenge.customerId } : {}),
          status: { in: ['pending', 'sent'] },
        },
        data: { status: 'superseded', updatedAt: challenge.now },
      });
      await tx.customerOtpChallenge.create({
        data: {
          id: challenge.id,
          phoneNumber: challenge.phoneNumber,
          purpose: challenge.purpose,
          customerId: challenge.customerId,
          fullName: challenge.fullName,
          codeHash: challenge.codeHash,
          requestIpHash: challenge.requestIpHash,
          phoneHash: challenge.phoneHash,
          accountHash: challenge.accountHash,
          status: 'pending',
          attempts: 0,
          maxAttempts: challenge.maxAttempts,
          expiresAt: challenge.expiresAt,
          createdAt: challenge.now,
          updatedAt: challenge.now,
        },
      });

      await tx.customerOtpChallenge.deleteMany({
        where: { expiresAt: { lt: new Date(challenge.now.getTime() - 24 * 60 * 60_000) } },
      });
      await tx.customerAuthRateLimit.deleteMany({
        where: { updatedAt: { lt: new Date(challenge.now.getTime() - 24 * 60 * 60_000) } },
      });
      return { challengeId: challenge.id };
    });
  }

  async markOtpChallengeSent(id, { sentAt, providerMessageId }) {
    const result = await this.prisma.customerOtpChallenge.updateMany({
      where: { id, status: 'pending' },
      data: { status: 'sent', sentAt, providerMessageId },
    });
    if (result.count !== 1) throw new Error('OTP challenge could not be marked as delivered.');
  }

  async markOtpChallengeFailed(id, now) {
    await this.prisma.customerOtpChallenge.updateMany({
      where: { id, status: 'pending' },
      data: { status: 'failed', updatedAt: now },
    });
  }

  async verifyLoginChallenge(input) {
    return this.prisma.$transaction(async (tx) => {
      const challenge = await lockChallenge(tx, input.challengeId);
      if (!challenge) {
        const allowed = await incrementRateLimit(tx, {
          scope: 'otp-verify-ip',
          keyHash: input.requestIpHash,
          max: 60,
          windowMs: 15 * 60_000,
          now: input.now,
        });
        return allowed ? { status: 'invalid' } : { status: 'rate_limited' };
      }
      if (challenge.purpose !== 'login' || challenge.status !== 'sent') return { status: 'invalid' };
      if (new Date(challenge.expires_at) <= input.now) {
        await tx.customerOtpChallenge.update({
          where: { id: challenge.id },
          data: { status: 'expired', updatedAt: input.now },
        });
        return { status: 'expired' };
      }

      const allowed = await consumeLimits(tx, VERIFY_LIMITS, challenge, input.now);
      if (!allowed) return { status: 'rate_limited' };
      if (!safeHashEqual(challenge.code_hash, input.codeHash)) {
        await incrementFailedAttempt(tx, challenge, input.now);
        return { status: 'invalid' };
      }

      await lockResources(tx, [`phone:${challenge.phone_hash}`]);
      const phoneVariants = customerPhoneLookupVariants(challenge.phone_number);
      const matchingUsers = await tx.customerAccount.findMany({
        where: { phoneNumber: { in: phoneVariants.length ? phoneVariants : [challenge.phone_number] } },
        select: { id: true },
      });
      if (matchingUsers.length > 1) {
        await markConsumed(tx, challenge.id, input.now);
        return { status: 'phone_unavailable' };
      }
      let user = matchingUsers.length
        ? await tx.customerAccount.findUnique({ where: { id: matchingUsers[0].id } })
        : null;
      if (user && (user.status !== 'active' || user.deletedAt)) {
        await markConsumed(tx, challenge.id, input.now);
        return { status: 'invalid' };
      }
      if (!user) {
        user = await tx.customerAccount.create({
          data: {
            fullName: input.fullName || challenge.full_name || 'CupBack Customer',
            phoneNumber: challenge.phone_number,
            phoneVerifiedAt: input.now,
            status: 'active',
          },
        });
      } else {
        user = await tx.customerAccount.update({
          where: { id: user.id },
          data: {
            phoneNumber: challenge.phone_number,
            ...(user.phoneVerifiedAt ? {} : { phoneVerifiedAt: input.now }),
            ...(!user.fullName && (input.fullName || challenge.full_name)
              ? { fullName: input.fullName || challenge.full_name }
              : {}),
          },
        });
      }

      await markConsumed(tx, challenge.id, input.now);
      await createSession(tx, user.id, input.sessionTokenHash, input.sessionExpiresAt, input.now);
      return { status: 'verified', user };
    });
  }

  async verifyPhoneChangeChallenge(input) {
    return this.prisma.$transaction(async (tx) => {
      const challenge = await lockChallenge(tx, input.challengeId);
      if (!challenge || challenge.purpose !== 'phone_change' ||
          challenge.customer_id !== input.customerId) return { status: 'invalid' };
      if (challenge.status !== 'sent') return { status: 'invalid' };
      if (new Date(challenge.expires_at) <= input.now) {
        await tx.customerOtpChallenge.update({
          where: { id: challenge.id },
          data: { status: 'expired', updatedAt: input.now },
        });
        return { status: 'expired' };
      }

      const allowed = await consumeLimits(tx, VERIFY_LIMITS, challenge, input.now);
      if (!allowed) return { status: 'rate_limited' };
      if (!safeHashEqual(challenge.code_hash, input.codeHash)) {
        await incrementFailedAttempt(tx, challenge, input.now);
        return { status: 'invalid' };
      }

      await lockResources(tx, [
        `account:${input.customerId}`,
        `phone:${challenge.phone_hash}`,
      ]);
      const user = await tx.customerAccount.findUnique({ where: { id: input.customerId } });
      if (!user || user.status !== 'active' || user.deletedAt) {
        await markConsumed(tx, challenge.id, input.now);
        return { status: 'invalid' };
      }
      const phoneVariants = customerPhoneLookupVariants(challenge.phone_number);
      const phoneOwners = await tx.customerAccount.findMany({
        where: { phoneNumber: { in: phoneVariants.length ? phoneVariants : [challenge.phone_number] } },
        select: { id: true },
      });
      if (phoneOwners.some((owner) => owner.id !== user.id) || phoneOwners.length > 1) {
        await markConsumed(tx, challenge.id, input.now);
        return { status: 'phone_unavailable' };
      }

      const updatedUser = await tx.customerAccount.update({
        where: { id: user.id },
        data: { phoneNumber: challenge.phone_number, phoneVerifiedAt: input.now },
      });
      await tx.customerSession.updateMany({
        where: { customerId: user.id, revokedAt: null },
        data: { revokedAt: input.now },
      });
      await markConsumed(tx, challenge.id, input.now);
      await createSession(tx, user.id, input.sessionTokenHash, input.sessionExpiresAt, input.now);
      return { status: 'verified', user: updatedUser };
    });
  }

  async findCustomerSession(tokenHash, now) {
    const session = await this.prisma.customerSession.findUnique({
      where: { tokenHash },
      include: { customer: true },
    });
    if (!session || session.revokedAt || session.expiresAt <= now) return null;
    return {
      id: session.id,
      expiresAt: session.expiresAt,
      revokedAt: session.revokedAt,
      user: session.customer,
    };
  }

  async revokeCustomerSession(tokenHash, now, deviceId = null) {
    await this.prisma.$transaction(async (tx) => {
      if (deviceId) {
        const session = await tx.customerSession.findUnique({
          where: { tokenHash },
          select: { customerId: true },
        });
        if (session?.customerId) {
          await tx.customerPushDevice.deleteMany({
            where: { deviceId, customerId: session.customerId },
          });
        }
      }
      await tx.customerSession.updateMany({
        where: { tokenHash, revokedAt: null },
        data: { revokedAt: now },
      });
    });
  }

  async deleteCustomerAccount(customerId, now) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.customerAccount.findUnique({
        where: { id: customerId },
        select: { id: true, deletedAt: true },
      });
      if (!existing || existing.deletedAt) return false;

      const anonymizedPhone = `del_${String(customerId).replace(/[^a-zA-Z0-9]/g, '').slice(0, 15)}`;
      await tx.customerSession.updateMany({
        where: { customerId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.customerPushDevice.deleteMany({
        where: { customerId },
      });
      await tx.customerMarketingPreference.updateMany({
        where: { customerId },
        data: { marketingConsent: false, revokedAt: now, updatedAt: now },
      });
      await tx.customerOtpChallenge.updateMany({
        where: { customerId, status: { in: ['pending', 'sent'] } },
        data: { status: 'superseded', updatedAt: now },
      });
      await tx.customerAccount.update({
        where: { id: customerId },
        data: {
          status: 'deleted',
          deletedAt: now,
          fullName: 'Deleted User',
          phoneNumber: anonymizedPhone,
          phoneVerifiedAt: null,
          updatedAt: now,
        },
      });
      return true;
    });
  }

  async updateCustomerName({ customerId, fullName, now }) {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe(`
        UPDATE customer_accounts
        SET full_name = $1, updated_at = $2
        WHERE id = $3 AND status = 'active' AND deleted_at IS NULL
          AND full_name IS DISTINCT FROM $1
        RETURNING id, full_name AS "fullName", phone_number AS "phoneNumber",
                  phone_verified_at AS "phoneVerifiedAt", created_at AS "createdAt"
      `, fullName, now, customerId);
      if (!rows.length) {
        const unchanged = await tx.$queryRawUnsafe(`
          SELECT id, full_name AS "fullName", phone_number AS "phoneNumber",
                 phone_verified_at AS "phoneVerifiedAt", created_at AS "createdAt"
          FROM customer_accounts
          WHERE id = $1 AND status = 'active' AND deleted_at IS NULL
        `, customerId);
        return unchanged[0] || null;
      }
      const customer = rows[0];

      await tx.$executeRawUnsafe(`
        INSERT INTO outbox_events(id, event_type, aggregate_id, priority, payload)
        VALUES($1, $2, $3, $4, $5::jsonb)
      `,
      randomUUID(),
      'customer.profile.name.updated',
      customer.id,
      JOB_PRIORITY.customer,
      JSON.stringify({
        customerId: customer.id,
        phoneNumber: customer.phoneNumber,
        fullName: customer.fullName,
      }));
      return customer;
    }, { maxWait: 1500, timeout: 2500 });
  }
}
