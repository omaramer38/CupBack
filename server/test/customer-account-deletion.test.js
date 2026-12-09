import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CustomerAuthError, CustomerAuthService } from '../services/customer-auth.service.js';
import { PrismaCustomerAuthRepository } from '../services/customer-auth.repository.js';

test('CustomerAuthService.deleteCustomerAccount requires a customerId and delegates to repository', async () => {
  let calledWith = null;
  const fixedNow = new Date('2026-12-04T15:00:00.000Z');
  const service = new CustomerAuthService({
    repository: {
      async deleteCustomerAccount(customerId, now) {
        calledWith = { customerId, now };
        return true;
      },
    },
    smsProvider: { sendSms: async () => ({ accepted: true }) },
    otpHashSecret: '0123456789abcdef0123456789abcdef',
    environment: 'test',
    now: () => fixedNow,
  });

  await assert.rejects(() => service.deleteCustomerAccount(null), (err) => err instanceof CustomerAuthError && err.statusCode === 401);
  const ok = await service.deleteCustomerAccount('cust-uuid-1234');
  assert.equal(ok, true);
  assert.deepEqual(calledWith, { customerId: 'cust-uuid-1234', now: fixedNow });
});

test('PrismaCustomerAuthRepository.deleteCustomerAccount anonymizes PII, revokes sessions, and removes push devices', async () => {
  const updates = [];
  const deletes = [];
  const tx = {
    customerAccount: {
      findUnique: async () => ({ id: 'abcdef12-3456-7890-abcd-ef1234567890', deletedAt: null }),
      update: async (args) => { updates.push({ model: 'customerAccount', args }); },
    },
    customerSession: {
      updateMany: async (args) => { updates.push({ model: 'customerSession', args }); },
    },
    customerPushDevice: {
      deleteMany: async (args) => { deletes.push({ model: 'customerPushDevice', args }); },
    },
    customerMarketingPreference: {
      updateMany: async (args) => { updates.push({ model: 'customerMarketingPreference', args }); },
    },
    customerOtpChallenge: {
      updateMany: async (args) => { updates.push({ model: 'customerOtpChallenge', args }); },
    },
  };
  const repo = new PrismaCustomerAuthRepository({
    $transaction: async (fn) => fn(tx),
  });

  const now = new Date('2026-12-04T15:00:00.000Z');
  const res = await repo.deleteCustomerAccount('abcdef12-3456-7890-abcd-ef1234567890', now);
  assert.equal(res, true);
  assert.equal(deletes.length, 1);
  assert.equal(deletes[0].model, 'customerPushDevice');

  const acctUpdate = updates.find((u) => u.model === 'customerAccount');
  assert.equal(acctUpdate.args.data.status, 'deleted');
  assert.equal(acctUpdate.args.data.deletedAt, now);
  assert.equal(acctUpdate.args.data.fullName, 'Deleted User');
  assert.match(acctUpdate.args.data.phoneNumber, /^del_abcdef123456789$/);
  assert.equal(acctUpdate.args.data.phoneVerifiedAt, null);
});

test('server/index.js exposes DELETE /api/customer/auth/account and ETag/rate-limit on public mobile endpoints', async () => {
  const src = await fs.promises.readFile(new URL('../index.js', import.meta.url), 'utf8');
  assert.match(src, /pathname === '\/api\/customer\/auth\/account' && method === 'DELETE'/);
  assert.match(src, /pathname === '\/api\/cafes'[\s\S]*?allowRate\(req,\s*`public-cafes:/);
  assert.match(src, /pathname === '\/api\/public\/areas'[\s\S]*?sendJsonWithEtag/);
});
