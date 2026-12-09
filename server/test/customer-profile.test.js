import test from 'node:test';
import assert from 'node:assert/strict';
import { CustomerAuthService } from '../services/customer-auth.service.js';
import { PrismaCustomerAuthRepository } from '../services/customer-auth.repository.js';
import { propagateCustomerNameToCafeRecords } from '../jobs/customer-profile-name.js';
import fs from 'node:fs/promises';

test('profile name update validates and delegates using the authenticated customer id', async () => {
  const calls = [];
  const service = new CustomerAuthService({
    repository: {
      async updateCustomerName(input) {
        calls.push(input);
        return { id: input.customerId, fullName: input.fullName, phoneNumber: '201012345678' };
      },
    },
    smsProvider: { async sendSms() { return { accepted: true }; } },
    otpHashSecret: 'test-secret-with-at-least-thirty-two-bytes',
    now: () => new Date('2026-12-08T00:00:00Z'),
  });

  await assert.rejects(service.updateCustomerName(null, 'Mina'), (error) => error.statusCode === 401);
  await assert.rejects(service.updateCustomerName('customer-1', '  '), (error) => error.code === 'invalid_name');
  await assert.rejects(service.updateCustomerName('customer-1', 'x'.repeat(151)), (error) => error.code === 'invalid_name');
  const result = await service.updateCustomerName('customer-1', '  Mina Noor  ');

  assert.equal(result.fullName, 'Mina Noor');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].customerId, 'customer-1');
  assert.equal(calls[0].fullName, 'Mina Noor');
});

test('profile name persistence and low priority outbox event commit atomically', async () => {
  const calls = [];
  const tx = {
    async $queryRawUnsafe(sql, ...params) {
      calls.push({ type: 'query', sql, params });
      return [{ id: params[2], phoneNumber: '201012345678', fullName: params[0] }];
    },
    async $executeRawUnsafe(sql, ...params) {
      calls.push({ type: 'execute', sql, params });
      return 1;
    },
  };
  const prisma = {
    async $transaction(operation) {
      calls.push({ type: 'transaction' });
      return operation(tx);
    },
  };
  const repository = new PrismaCustomerAuthRepository(prisma);

  const result = await repository.updateCustomerName({
    customerId: 'customer-1',
    fullName: 'Mina Noor',
    now: new Date('2026-12-08T00:00:00Z'),
  });

  assert.equal(result.fullName, 'Mina Noor');
  assert.equal(calls[0].type, 'transaction');
  assert.match(calls[1].sql, /UPDATE customer_accounts[\s\S]*WHERE id = \$3[\s\S]*status = 'active'[\s\S]*deleted_at IS NULL/);
  assert.equal(calls[1].params[2], 'customer-1');
  assert.match(calls[2].sql, /INSERT INTO outbox_events/);
  assert.equal(calls[2].params[1], 'customer.profile.name.updated');
  assert.equal(calls[2].params[3], 10);
  assert.equal(calls.length, 3);
});

test('profile name updates do not enqueue propagation when the name is unchanged', async () => {
  const calls = [];
  const prisma = {
    async $transaction(operation) {
      return operation({
        async $queryRawUnsafe(sql) {
          calls.push(sql);
          if (/UPDATE customer_accounts/.test(sql)) return [];
          return [{ id: 'customer-1', fullName: 'Mina Noor', phoneNumber: '201012345678' }];
        },
        async $executeRawUnsafe(sql) {
          calls.push(sql);
          return 1;
        },
      });
    },
  };
  const repository = new PrismaCustomerAuthRepository(prisma);
  const result = await repository.updateCustomerName({
    customerId: 'customer-1',
    fullName: 'Mina Noor',
    now: new Date('2026-12-08T00:00:00Z'),
  });
  assert.equal(result.fullName, 'Mina Noor');
  assert.equal(calls.length, 2);
  assert.equal(calls.some((sql) => /INSERT INTO outbox_events/.test(sql)), false);
});

test('marketing preference read does not fetch every cafe mute for the profile screen', async () => {
  const queries = [];
  const prisma = {
    async $queryRawUnsafe(sql) {
      queries.push(sql);
      return /customer_cafe_marketing_preferences/.test(sql)
        ? [{ cafeId: 'cafe-1', muted: true }]
        : [{ marketingConsent: false }];
    },
  };
  const { createCustomerMarketingService } = await import('../services/customer-marketing.service.js');
  const service = createCustomerMarketingService({ prisma });

  const result = await service.getPreferences('customer-1');

  assert.equal(result.marketingConsent, false);
  assert.deepEqual(result.cafeMutes, []);
  assert.equal(queries.length, 1);
  assert.equal(queries.some((sql) => /customer_cafe_marketing_preferences/.test(sql)), false);
});

test('customer name propagation processes indexed cafe snapshots in bounded batches', async () => {
  const statements = [];
  let orderBatch = 0;
  let runtimeBatch = 0;
  const prisma = {
    async $transaction(operation) {
      return operation({
        async $queryRawUnsafe(sql, ...params) {
          statements.push({ sql, params });
          if (/SELECT full_name/.test(sql)) {
            return [{ fullName: 'Mina Noor', phoneNumber: '201012345678' }];
          }
          if (/UPDATE runtime_records/.test(sql) && runtimeBatch++ === 0) {
            return [{ cafeId: 'cafe-1', orderId: 'order-1', customerPhone: '01099998888' }];
          }
          if (/UPDATE runtime_records/.test(sql)) return [];
          if (/UPDATE orders/.test(sql) && /ANY\(\$1::text\[\]\)/.test(sql)) {
            return [{ cafeId: 'cafe-1' }];
          }
          if (/UPDATE orders/.test(sql) && orderBatch++ === 0) {
            return [{ cafeId: 'cafe-1' }, { cafeId: 'cafe-1' }];
          }
          if (/UPDATE orders/.test(sql)) return [];
          if (/UPDATE cafe_order_records/.test(sql)) return [{ cafeId: 'cafe-2' }];
          if (/UPDATE customers/.test(sql)) return [{ cafeId: 'cafe-2' }];
          return [];
        },
        async $executeRawUnsafe(sql, ...params) {
          statements.push({ sql, params, execute: true });
          return params[1]?.length || 0;
        },
      });
    },
  };
  const idleChecks = [];
  const result = await propagateCustomerNameToCafeRecords(prisma, {
    customerId: 'customer-1',
    eventId: 'profile-event-1',
    phoneNumber: '201012345678',
    fullName: 'Mina Noor',
    batchSize: 2,
    waitUntilOrderQueueIdle: async () => idleChecks.push('idle'),
    sleep: async () => {},
  });

  assert.deepEqual(result, { stale: false, cafeIds: ['cafe-1', 'cafe-2'] });
  assert.equal(
    idleChecks.length,
    statements.filter(({ sql }) => /set_config\('lock_timeout'/.test(sql)).length,
  );
  const updateStatements = statements.filter(({ sql }) => /UPDATE (orders|cafe_order_records|customers)/.test(sql));
  assert.ok(updateStatements.length >= 3);
  assert.ok(updateStatements
    .filter(({ sql }) => /LIMIT \$3/.test(sql))
    .every(({ params }) => params.includes(2)));
  assert.ok(updateStatements.every(({ sql }) => !/regexp_replace|right\s*\(/i.test(sql)));
  assert.ok(statements.some(({ sql }) => /payload @> \$1::jsonb/.test(sql)));
  assert.ok(statements.some(({ sql }) => /\{value,customerEn\}/.test(sql)));
  const legacyPhoneUpdates = statements.filter(({ sql }) =>
    /customer_phone = ANY|phone = ANY/.test(sql),
  );
  assert.ok(legacyPhoneUpdates.every(({ params }) => params[0].includes('01099998888')));
  const cacheEvents = statements.filter(({ sql }) => /INSERT INTO outbox_events/.test(sql));
  assert.ok(cacheEvents.length >= 1);
  assert.ok(cacheEvents.every(({ params }) => params[0] === 10));
});

test('customer name propagation skips obsolete events before touching cafe data', async () => {
  let snapshotUpdates = 0;
  const prisma = {
    async $transaction(operation) {
      return operation({
        async $queryRawUnsafe(sql) {
          if (/set_config|SELECT full_name/.test(sql)) return [];
          snapshotUpdates += 1;
          return [];
        },
      });
    },
  };
  const result = await propagateCustomerNameToCafeRecords(prisma, {
    customerId: 'customer-1',
    eventId: 'obsolete-profile-event',
    phoneNumber: '201012345678',
    fullName: 'Old Name',
    waitUntilOrderQueueIdle: async () => {},
    sleep: async () => {},
  });
  assert.deepEqual(result, { stale: true, cafeIds: [] });
  assert.equal(snapshotUpdates, 0);
});

test('profile name API is authenticated, customer-scoped, and rate-limited', async () => {
  const source = await fs.readFile(new URL('../index.js', import.meta.url), 'utf8');
  const routeStart = source.indexOf("pathname === '/api/customer/auth/profile'");
  const routeEnd = source.indexOf("pathname === '/api/customer/auth/logout'", routeStart);
  const route = source.slice(routeStart, routeEnd);

  assert.ok(routeStart >= 0);
  assert.match(route, /getCustomerFromRequest\(req, customerAuthService\)/);
  assert.match(route, /customer-profile-name:\$\{customer\.id\}/);
  assert.match(route, /updateCustomerName\(customer\.id, body\?\.name\)/);
  assert.doesNotMatch(route, /body\?\.customerId|body\?\.id/);
});

test('getPreferredAreas uses bounded queries for active areas, selections, and consent', async () => {
  const queries = [];
  const prisma = {
    async $queryRawUnsafe(sql) {
      queries.push(sql);
      if (/FROM platform_areas/.test(sql)) {
        return [{ id: 'area-1', nameAr: 'المعادي', nameEn: 'Maadi' }];
      }
      if (/FROM customer_preferred_areas/.test(sql)) {
        return [{ areaId: 'area-1' }];
      }
      return [{ marketingConsent: true }];
    },
  };
  const { createCustomerMarketingService } = await import('../services/customer-marketing.service.js');
  const service = createCustomerMarketingService({ prisma });

  const result = await service.getPreferredAreas('customer-1');

  assert.equal(result.areas.length, 1);
  assert.deepEqual(result.selectedAreaIds, ['area-1']);
  assert.equal(result.marketingConsent, true);
  assert.equal(queries.length, 3);
  assert.ok(queries.every((sql) => /\bLIMIT\s+\d+/i.test(sql)));
});
