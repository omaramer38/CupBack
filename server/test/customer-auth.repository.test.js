import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaCustomerAuthRepository } from '../services/customer-auth.repository.js';

test('logout atomically removes only the session owner device and revokes that session', async () => {
  const calls = [];
  const tx = {
    customerSession: {
      async findUnique(input) {
        calls.push(['findSession', input]);
        return { customerId: 'customer-a' };
      },
      async updateMany(input) {
        calls.push(['revokeSession', input]);
      },
    },
    customerPushDevice: {
      async deleteMany(input) {
        calls.push(['deleteDevice', input]);
      },
    },
  };
  const prisma = {
    async $transaction(operation) {
      calls.push(['transaction']);
      return operation(tx);
    },
  };
  const repository = new PrismaCustomerAuthRepository(prisma);
  const revokedAt = new Date('2026-11-22T12:00:00.000Z');

  await repository.revokeCustomerSession('hashed-session-token', revokedAt, 'device-a');

  assert.deepEqual(calls, [
    ['transaction'],
    ['findSession', {
      where: { tokenHash: 'hashed-session-token' },
      select: { customerId: true },
    }],
    ['deleteDevice', {
      where: { deviceId: 'device-a', customerId: 'customer-a' },
    }],
    ['revokeSession', {
      where: { tokenHash: 'hashed-session-token', revokedAt: null },
      data: { revokedAt },
    }],
  ]);
});

test('logout without a stored device still revokes the session', async () => {
  const calls = [];
  const tx = {
    customerSession: {
      async updateMany() {
        calls.push('revokeSession');
      },
    },
    customerPushDevice: {
      async deleteMany() {
        calls.push('deleteDevice');
      },
    },
  };
  const repository = new PrismaCustomerAuthRepository({
    async $transaction(operation) {
      return operation(tx);
    },
  });

  await repository.revokeCustomerSession('hashed-session-token', new Date(), null);

  assert.deepEqual(calls, ['revokeSession']);
});

test('logout never deletes a device when the session token has no customer', async () => {
  const calls = [];
  const tx = {
    customerSession: {
      async findUnique() {
        calls.push('findSession');
        return null;
      },
      async updateMany() {
        calls.push('revokeSession');
      },
    },
    customerPushDevice: {
      async deleteMany() {
        calls.push('deleteDevice');
      },
    },
  };
  const repository = new PrismaCustomerAuthRepository({
    async $transaction(operation) {
      calls.push('transaction');
      return operation(tx);
    },
  });

  await repository.revokeCustomerSession('unknown-session-hash', new Date(), 'device-a');

  assert.deepEqual(calls, ['transaction', 'findSession', 'revokeSession']);
});
