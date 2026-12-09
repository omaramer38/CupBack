import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import { canonicalizeEgyptianPhone } from './phone-normalization.service.js';

const OTP_LIFETIME_MS = 5 * 60_000;
const OTP_RESEND_COOLDOWN_SECONDS = 60;
const CUSTOMER_SESSION_LIFETIME_MS = 30 * 24 * 60 * 60_000;
const OTP_PATTERN = /^\d{6}$/;

export class CustomerAuthError extends Error {
  constructor(code, statusCode, message) {
    super(message);
    this.name = 'CustomerAuthError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function normalizeCustomerPhone(value) {
  return canonicalizeEgyptianPhone(value);
}

function hashOtp(secret, challengeId, code) {
  return createHmac('sha256', secret)
    .update(`${challengeId}:${code}`)
    .digest('base64url');
}

function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('base64url');
}

function hashRateLimitSubject(secret, scope, value) {
  return createHmac('sha256', secret)
    .update(`${scope}:${value}`)
    .digest('hex');
}

function normalizeFullName(value) {
  return typeof value === 'string' ? value.trim().slice(0, 150) : '';
}

export class CustomerAuthService {
  constructor({
    repository,
    smsProvider,
    otpHashSecret = process.env.OTP_HASH_SECRET,
    environment = process.env.NODE_ENV,
    now = () => new Date(),
    generateCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0'),
    generateToken = () => randomBytes(32).toString('base64url'),
    generateId = () => randomBytes(16).toString('hex'),
  }) {
    if (!repository) throw new TypeError('Customer auth requires a repository.');
    if (!smsProvider || typeof smsProvider.sendSms !== 'function') {
      throw new TypeError('Customer auth requires an SMS provider.');
    }
    if (typeof otpHashSecret !== 'string' || Buffer.byteLength(otpHashSecret) < 32) {
      throw new Error('OTP_HASH_SECRET must contain at least 32 bytes.');
    }
    this.repository = repository;
    this.smsProvider = smsProvider;
    this.otpHashSecret = otpHashSecret;
    this.environment = environment;
    this.now = now;
    this.generateCode = generateCode;
    this.generateToken = generateToken;
    this.generateId = generateId;
  }

  async requestLoginOtp({ phone, name, ip }) {
    const phoneNumber = normalizeCustomerPhone(phone);
    const fullName = normalizeFullName(name);
    if (!phoneNumber) throw new CustomerAuthError('invalid_phone', 400, 'Enter a valid phone number.');
    if (!fullName) throw new CustomerAuthError('invalid_name', 400, 'Enter your name.');

    return this.#requestOtp({
      phoneNumber,
      fullName,
      purpose: 'login',
      customerId: null,
      ip,
    });
  }

  async requestPhoneChangeOtp({ customerId, phone, ip }) {
    const phoneNumber = normalizeCustomerPhone(phone);
    if (!customerId) throw new CustomerAuthError('unauthorized', 401, 'Customer authentication is required.');
    if (!phoneNumber) throw new CustomerAuthError('invalid_phone', 400, 'Enter a valid phone number.');

    return this.#requestOtp({
      phoneNumber,
      fullName: '',
      purpose: 'phone_change',
      customerId,
      ip,
    });
  }

  async #requestOtp({ phoneNumber, fullName, purpose, customerId, ip }) {
    const code = this.generateCode();
    if (!OTP_PATTERN.test(code)) throw new Error('OTP generator returned an invalid code.');

    const id = this.generateId();
    const now = this.now();
    const expiresAt = new Date(now.getTime() + OTP_LIFETIME_MS);
    const challenge = {
      id,
      phoneNumber,
      purpose,
      customerId,
      fullName,
      codeHash: hashOtp(this.otpHashSecret, id, code),
      requestIpHash: hashRateLimitSubject(this.otpHashSecret, 'ip', ip || 'unknown'),
      phoneHash: hashRateLimitSubject(this.otpHashSecret, 'phone', phoneNumber),
      accountHash: hashRateLimitSubject(this.otpHashSecret, 'account', customerId || phoneNumber),
      expiresAt,
      maxAttempts: 5,
      now,
    };

    const reservation = await this.repository.reserveOtpChallenge(challenge);
    if (reservation?.cooldownSeconds > 0) {
      throw new CustomerAuthError(
        'resend_cooldown',
        429,
        `Wait ${reservation.cooldownSeconds} seconds before requesting another code.`,
      );
    }
    if (reservation?.rateLimited) {
      throw new CustomerAuthError('rate_limited', 429, 'Too many verification requests. Try again later.');
    }

    let delivery;
    try {
      delivery = await this.smsProvider.sendSms({
        to: phoneNumber,
        message: `CupBack verification code: ${code}. It expires in 5 minutes. Never share it.`,
        reference: id,
      });
    } catch {
      await this.repository.markOtpChallengeFailed(id, now);
      throw new CustomerAuthError('sms_delivery_failed', 503, 'The verification message could not be sent. Try again later.');
    }

    if (!delivery || delivery.accepted !== true) {
      await this.repository.markOtpChallengeFailed(id, now);
      throw new CustomerAuthError('sms_delivery_failed', 503, 'The verification message could not be sent. Try again later.');
    }

    await this.repository.markOtpChallengeSent(id, {
      sentAt: this.now(),
      providerMessageId: delivery.messageId || null,
    });

    const result = {
      challengeId: id,
      expiresInSeconds: OTP_LIFETIME_MS / 1000,
      resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    };
    if (this.environment !== 'production' &&
        (this.environment === 'development' || this.environment === 'test') &&
        this.smsProvider.name === 'mock' &&
        typeof this.smsProvider.getDevelopmentCode === 'function') {
      result.developmentCode = this.smsProvider.getDevelopmentCode(id);
    }
    return result;
  }

  async verifyLoginOtp({ challengeId, code, name, ip }) {
    const verification = this.#validateVerification(challengeId, code);
    const now = this.now();
    const token = this.generateToken();
    const result = await this.repository.verifyLoginChallenge({
      ...verification,
      codeHash: hashOtp(this.otpHashSecret, verification.challengeId, code),
      fullName: normalizeFullName(name),
      requestIpHash: hashRateLimitSubject(this.otpHashSecret, 'ip', ip || 'unknown'),
      sessionTokenHash: hashSessionToken(token),
      sessionExpiresAt: new Date(now.getTime() + CUSTOMER_SESSION_LIFETIME_MS),
      now,
    });
    this.#assertVerificationResult(result);
    return { token, user: result.user };
  }

  async verifyPhoneChangeOtp({ customerId, challengeId, code, ip }) {
    if (!customerId) throw new CustomerAuthError('unauthorized', 401, 'Customer authentication is required.');
    const verification = this.#validateVerification(challengeId, code);
    const now = this.now();
    const token = this.generateToken();
    const result = await this.repository.verifyPhoneChangeChallenge({
      ...verification,
      customerId,
      codeHash: hashOtp(this.otpHashSecret, verification.challengeId, code),
      requestIpHash: hashRateLimitSubject(this.otpHashSecret, 'ip', ip || 'unknown'),
      sessionTokenHash: hashSessionToken(token),
      sessionExpiresAt: new Date(now.getTime() + CUSTOMER_SESSION_LIFETIME_MS),
      now,
    });
    this.#assertVerificationResult(result);
    return { token, user: result.user };
  }

  async authenticateCustomer(token) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 256) return null;
    const session = await this.repository.findCustomerSession(hashSessionToken(token), this.now());
    if (!session || session.revokedAt || session.expiresAt <= this.now()) return null;
    if (session.user?.status !== 'active' || !session.user.phoneVerifiedAt) return null;
    return {
      ...session.user,
      sessionExpiresAt: session.expiresAt,
    };
  }

  async logoutCustomer(token, deviceId = null) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 256) return;
    await this.repository.revokeCustomerSession(
      hashSessionToken(token),
      this.now(),
      deviceId,
    );
  }

  async deleteCustomerAccount(customerId) {
    if (!customerId) throw new CustomerAuthError('unauthorized', 401, 'Customer authentication is required.');
    return this.repository.deleteCustomerAccount(customerId, this.now());
  }

  async updateCustomerName(customerId, rawName) {
    if (!customerId) throw new CustomerAuthError('unauthorized', 401, 'Customer authentication is required.');
    const fullName = typeof rawName === 'string' ? rawName.trim() : '';
    if (!fullName || fullName.length > 150 || /[\u0000-\u001f\u007f]/.test(fullName)) {
      throw new CustomerAuthError('invalid_name', 400, 'Enter a valid name of at most 150 characters.');
    }
    const customer = await this.repository.updateCustomerName({
      customerId,
      fullName,
      now: this.now(),
    });
    if (!customer) throw new CustomerAuthError('customer_not_found', 404, 'Customer account not found.');
    return customer;
  }

  #validateVerification(challengeId, code) {
    if (typeof challengeId !== 'string' || challengeId.length < 8 || challengeId.length > 128 ||
        typeof code !== 'string' || !OTP_PATTERN.test(code)) {
      throw new CustomerAuthError('invalid_or_expired', 400, 'The verification code is invalid or expired.');
    }
    return { challengeId, code };
  }

  #assertVerificationResult(result) {
    if (result?.status === 'phone_unavailable') {
      throw new CustomerAuthError('phone_unavailable', 409, 'This phone number cannot be used.');
    }
    if (result?.status === 'rate_limited') {
      throw new CustomerAuthError('rate_limited', 429, 'Too many verification attempts. Try again later.');
    }
    if (result?.status !== 'verified' || !result.user?.id || !result.user?.phoneVerifiedAt) {
      throw new CustomerAuthError('invalid_or_expired', 400, 'The verification code is invalid or expired.');
    }
  }
}
