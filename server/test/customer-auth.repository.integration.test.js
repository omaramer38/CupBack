import test from 'node:test';
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';

const enabled = process.env.RUN_CUSTOMER_AUTH_DB_TESTS === 'true';
const OTP_TEST_SECRET = 'integration-only-otp-hash-secret-32-bytes';

test('PostgreSQL OTP verification, request concurrency, and delivery failure handling', {
  skip: !enabled,
}, async () => {
  assert.notEqual(process.env.NODE_ENV, 'production');
  const [{ prisma, closeRuntimeStore }, { PrismaCustomerAuthRepository }, { CustomerAuthService }, { MockSmsProvider }, { canonicalizeEgyptianPhone }] =
    await Promise.all([
      import('../storage/runtime-store.js'),
      import('../services/customer-auth.repository.js'),
      import('../services/customer-auth.service.js'),
      import('../services/sms/mock-sms.provider.js'),
      import('../services/phone-normalization.service.js'),
    ]);

  const suffix = randomInt(10000000, 99999999);
  const concurrencySuffix = randomInt(10000000, 99999999);
  const separateSuffix = randomInt(10000000, 99999999);
  const unrelatedAccountSuffix = randomInt(10000000, 99999999);
  const originalPhone = `010${suffix}`;
  const changedPhone = `011${suffix}`;
  const sharedPurposePhone = `012${concurrencySuffix}`;
  const burstPhone = `015${suffix}`;
  const unrelatedPhoneA = `012${separateSuffix}`;
  const unrelatedPhoneB = `015${separateSuffix}`;
  const transactionFailurePhone = `011${separateSuffix}`;
  const retryPhone = `010${separateSuffix}`;
  const logoutDeviceIds = [
    `device_logout_${randomUUID().replace(/-/g, '')}`,
    `device_logout_${randomUUID().replace(/-/g, '')}`,
  ];
  const cleanupPhones = [
    originalPhone,
    changedPhone,
    `012${suffix}`,
    `010${concurrencySuffix}`,
    `011${concurrencySuffix}`,
    `010${unrelatedAccountSuffix}`,
    `011${unrelatedAccountSuffix}`,
    sharedPurposePhone,
    burstPhone,
    unrelatedPhoneA,
    unrelatedPhoneB,
    transactionFailurePhone,
    retryPhone,
    canonicalizeEgyptianPhone(originalPhone),
    canonicalizeEgyptianPhone(changedPhone),
    canonicalizeEgyptianPhone(`012${suffix}`),
    canonicalizeEgyptianPhone(`010${concurrencySuffix}`),
    canonicalizeEgyptianPhone(`011${concurrencySuffix}`),
    canonicalizeEgyptianPhone(`010${unrelatedAccountSuffix}`),
    canonicalizeEgyptianPhone(`011${unrelatedAccountSuffix}`),
    canonicalizeEgyptianPhone(sharedPurposePhone),
    canonicalizeEgyptianPhone(burstPhone),
    canonicalizeEgyptianPhone(unrelatedPhoneA),
    canonicalizeEgyptianPhone(unrelatedPhoneB),
    canonicalizeEgyptianPhone(transactionFailurePhone),
    canonicalizeEgyptianPhone(retryPhone),
  ].filter(Boolean);
  const provider = new MockSmsProvider();
  let firstInstance;
  let secondInstance;
  const auth = new CustomerAuthService({
    repository: new PrismaCustomerAuthRepository(prisma),
    smsProvider: provider,
    otpHashSecret: OTP_TEST_SECRET,
    environment: 'development',
  });
  const start = new Date();

  try {
    const request = await auth.requestLoginOtp({
      phone: originalPhone,
      name: 'OTP integration test',
      ip: `integration-${randomUUID()}`,
    });
    const code = provider.getDevelopmentCode(request.challengeId);
    assert.match(code, /^\d{6}$/);

    const verifyInput = {
      challengeId: request.challengeId,
      code,
      name: 'OTP integration test',
      ip: `integration-verify-${randomUUID()}`,
    };
    const verifications = await Promise.allSettled([
      auth.verifyLoginOtp(verifyInput),
      auth.verifyLoginOtp(verifyInput),
    ]);
    assert.equal(
      verifications.filter((result) => result.status === 'fulfilled').length,
      1,
      verifications
        .filter((result) => result.status === 'rejected')
        .map((result) => result.reason?.message)
        .join('; '),
    );
    const first = verifications.find((result) => result.status === 'fulfilled').value;
    assert.equal((await auth.authenticateCustomer(first.token)).id, first.user.id);

    const changeRequest = await auth.requestPhoneChangeOtp({
      customerId: first.user.id,
      phone: changedPhone,
      ip: `integration-change-${randomUUID()}`,
    });
    const changeCode = provider.getDevelopmentCode(changeRequest.challengeId);
    const changed = await auth.verifyPhoneChangeOtp({
      customerId: first.user.id,
      challengeId: changeRequest.challengeId,
      code: changeCode,
      ip: `integration-change-verify-${randomUUID()}`,
    });
    assert.equal(changed.user.id, first.user.id);
    assert.equal(changed.user.phoneNumber, `20${changedPhone.slice(1)}`);
    assert.equal(await auth.authenticateCustomer(first.token), null);
    assert.equal((await auth.authenticateCustomer(changed.token)).id, first.user.id);

    await prisma.customerPushDevice.createMany({
      data: logoutDeviceIds.map((deviceId) => ({
        deviceId,
        customerId: first.user.id,
        customerPhone: changed.user.phoneNumber,
        pushToken: `${randomUUID()}${randomUUID()}`,
        platform: 'android',
        enabled: true,
      })),
    });
    await auth.logoutCustomer(changed.token, logoutDeviceIds[0]);
    const remainingLogoutDevices = await prisma.customerPushDevice.findMany({
      where: { deviceId: { in: logoutDeviceIds } },
      select: { deviceId: true },
    });
    assert.deepEqual(remainingLogoutDevices.map((device) => device.deviceId), [
      logoutDeviceIds[1],
    ]);
    assert.equal(await auth.authenticateCustomer(changed.token), null);

    const [{ PrismaClient }, { MockSmsProvider: Provider }] = await Promise.all([
      import('@prisma/client'),
      import('../services/sms/mock-sms.provider.js'),
    ]);
    firstInstance = new PrismaClient();
    secondInstance = new PrismaClient();
    const firstCustomer = await prisma.customerAccount.create({
      data: {
        fullName: 'Concurrent OTP test A',
        phoneNumber: canonicalizeEgyptianPhone(`010${concurrencySuffix}`),
        phoneVerifiedAt: start,
      },
    });
    const secondCustomer = await prisma.customerAccount.create({
      data: {
        fullName: 'Concurrent OTP test B',
        phoneNumber: canonicalizeEgyptianPhone(`011${concurrencySuffix}`),
        phoneVerifiedAt: start,
      },
    });
    const unrelatedCustomerA = await prisma.customerAccount.create({
      data: {
        fullName: 'Unrelated OTP test A',
        phoneNumber: canonicalizeEgyptianPhone(`010${unrelatedAccountSuffix}`),
        phoneVerifiedAt: start,
      },
    });
    const unrelatedCustomerB = await prisma.customerAccount.create({
      data: {
        fullName: 'Unrelated OTP test B',
        phoneNumber: canonicalizeEgyptianPhone(`011${unrelatedAccountSuffix}`),
        phoneVerifiedAt: start,
      },
    });
    let acceptedSmsCount = 0;
    const countedProvider = () => {
      const mock = new Provider();
      return {
        name: mock.name,
        getDevelopmentCode: mock.getDevelopmentCode.bind(mock),
        async sendSms(request) {
          acceptedSmsCount += 1;
          return mock.sendSms(request);
        },
      };
    };
    const firstAuth = new CustomerAuthService({
      repository: new PrismaCustomerAuthRepository(firstInstance),
      smsProvider: countedProvider(),
      otpHashSecret: OTP_TEST_SECRET,
      environment: 'development',
    });
    const secondAuth = new CustomerAuthService({
      repository: new PrismaCustomerAuthRepository(secondInstance),
      smsProvider: countedProvider(),
      otpHashSecret: OTP_TEST_SECRET,
      environment: 'development',
    });
    const phoneChangeRequests = await Promise.allSettled([
      firstAuth.requestPhoneChangeOtp({
        customerId: firstCustomer.id,
        phone: `012${suffix}`,
        ip: `integration-phone-change-a-${randomUUID()}`,
      }),
      secondAuth.requestPhoneChangeOtp({
        customerId: secondCustomer.id,
        phone: `012${suffix}`,
        ip: `integration-phone-change-b-${randomUUID()}`,
      }),
    ]);
    assert.equal(
      phoneChangeRequests.filter((result) => result.status === 'fulfilled').length,
      1,
      'same-phone, same-purpose requests from independent instances must share one cooldown',
    );
    assert.equal(acceptedSmsCount, 1);

    acceptedSmsCount = 0;
    const burstRequests = await Promise.allSettled(
      Array.from({ length: 6 }, (_, index) => {
        const service = index % 2 === 0 ? firstAuth : secondAuth;
        const customerId = index % 2 === 0 ? firstCustomer.id : secondCustomer.id;
        return service.requestPhoneChangeOtp({
          customerId,
          phone: burstPhone,
          ip: `integration-burst-${index}-${randomUUID()}`,
        });
      }),
    );
    assert.equal(
      burstRequests.filter((result) => result.status === 'fulfilled').length,
      1,
      'a concurrent burst must reserve only one challenge during the cooldown',
    );
    assert.equal(acceptedSmsCount, 1);

    acceptedSmsCount = 0;
    const separatePurposeRequests = await Promise.allSettled([
      firstAuth.requestLoginOtp({
        phone: sharedPurposePhone,
        name: 'Concurrent purpose test',
        ip: `integration-purpose-login-${randomUUID()}`,
      }),
      secondAuth.requestPhoneChangeOtp({
        customerId: firstCustomer.id,
        phone: sharedPurposePhone,
        ip: `integration-purpose-change-${randomUUID()}`,
      }),
    ]);
    assert.equal(
      separatePurposeRequests.filter((result) => result.status === 'fulfilled').length,
      2,
      'different OTP purposes must have independent cooldowns',
    );
    assert.equal(acceptedSmsCount, 2);

    acceptedSmsCount = 0;
    const unrelatedCustomerRequests = await Promise.allSettled([
      firstAuth.requestPhoneChangeOtp({
        customerId: unrelatedCustomerA.id,
        phone: unrelatedPhoneA,
        ip: `integration-unrelated-a-${randomUUID()}`,
      }),
      secondAuth.requestPhoneChangeOtp({
        customerId: unrelatedCustomerB.id,
        phone: unrelatedPhoneB,
        ip: `integration-unrelated-b-${randomUUID()}`,
      }),
    ]);
    assert.equal(
      unrelatedCustomerRequests.filter((result) => result.status === 'fulfilled').length,
      2,
      'requests for unrelated phone numbers must not block each other',
    );
    assert.equal(acceptedSmsCount, 2);

    acceptedSmsCount = 0;
    await assert.rejects(firstAuth.requestPhoneChangeOtp({
      customerId: randomUUID(),
      phone: transactionFailurePhone,
      ip: `integration-transaction-failure-${randomUUID()}`,
    }));
    assert.equal(acceptedSmsCount, 0, 'SMS must not be sent before reservation commits');
    assert.equal(
      await prisma.customerOtpChallenge.count({
        where: {
          phoneNumber: canonicalizeEgyptianPhone(transactionFailurePhone),
          createdAt: { gte: start },
        },
      }),
      0,
      'a failed reservation transaction must not leave a challenge',
    );
    const recoveredReservation = await firstAuth.requestPhoneChangeOtp({
      customerId: unrelatedCustomerA.id,
      phone: transactionFailurePhone,
      ip: `integration-transaction-retry-${randomUUID()}`,
    });
    assert.ok(recoveredReservation.challengeId);
    assert.equal(acceptedSmsCount, 1, 'a rolled-back transaction must not consume resend capacity');

    let retryNow = new Date(start);
    let retrySendCount = 0;
    const retryAuth = new CustomerAuthService({
      repository: new PrismaCustomerAuthRepository(secondInstance),
      smsProvider: {
        name: 'integration-retry-provider',
        async sendSms() {
          retrySendCount += 1;
          return retrySendCount === 1
            ? { accepted: false }
            : { accepted: true, messageId: `retry-${retrySendCount}` };
        },
      },
      otpHashSecret: OTP_TEST_SECRET,
      environment: 'test',
      now: () => retryNow,
    });
    const requestAgain = () => retryAuth.requestPhoneChangeOtp({
      customerId: unrelatedCustomerA.id,
      phone: retryPhone,
      ip: `integration-retry-${randomUUID()}`,
    });
    await assert.rejects(
      requestAgain(),
      /verification message could not be sent/i,
    );
    const failedChallenge = await prisma.customerOtpChallenge.findFirst({
      where: {
        phoneNumber: canonicalizeEgyptianPhone(retryPhone),
        purpose: 'phone_change',
        customerId: unrelatedCustomerA.id,
        createdAt: { gte: start },
      },
    });
    assert.equal(failedChallenge?.status, 'failed');

    const retried = await requestAgain();
    assert.ok(retried.challengeId);
    retryNow = new Date(retryNow.getTime() + 60_001);
    const afterCooldown = await requestAgain();
    assert.ok(afterCooldown.challengeId);
    assert.equal(retrySendCount, 3);
  } finally {
    const challenges = await prisma.customerOtpChallenge.findMany({
      where: {
        phoneNumber: { in: cleanupPhones },
        createdAt: { gte: start },
      },
      select: { requestIpHash: true, phoneHash: true, accountHash: true },
    });
    const hashes = [...new Set(challenges.flatMap((challenge) => [
      challenge.requestIpHash.trim(),
      challenge.phoneHash.trim(),
      challenge.accountHash.trim(),
    ]))];
    if (hashes.length) {
      await prisma.customerAuthRateLimit.deleteMany({
        where: { keyHash: { in: hashes } },
      });
    }
    await prisma.customerPushDevice.deleteMany({
      where: { deviceId: { in: logoutDeviceIds } },
    });
    await prisma.customerAccount.deleteMany({
      where: { phoneNumber: { in: cleanupPhones } },
    });
    await prisma.customerOtpChallenge.deleteMany({
      where: {
        phoneNumber: { in: cleanupPhones },
        createdAt: { gte: start },
      },
    });
    await Promise.all([
      firstInstance?.$disconnect(),
      secondInstance?.$disconnect(),
    ]);
    await closeRuntimeStore();
  }
});
