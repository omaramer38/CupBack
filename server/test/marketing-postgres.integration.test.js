import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import {
  getLocalPostgresTestAdminUrl,
  isSafeLocalAdminUrl,
} from './helpers/local-postgres-test-admin.js';
import { createMarketingDispatchService } from '../modules/marketing/marketing-dispatch.service.js';
import { createMarketingCampaignService } from '../modules/marketing/campaign.service.js';
import { getCairoDayBounds } from '../modules/marketing/marketing-policy.js';
import { sendOrderPushNotifications, shouldSendOrderStatusNotification } from '../services/push-notification.service.js';

const adminUrl = getLocalPostgresTestAdminUrl(
  process.env.CUPBACK_MARKETING_TEST_DATABASE_URL,
);

const schema = [
  `CREATE TABLE customer_accounts(id TEXT PRIMARY KEY,phone_number TEXT,status TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),deleted_at TIMESTAMPTZ)`,
  `CREATE TABLE cafes(id TEXT PRIMARY KEY,name TEXT NOT NULL,"nameEn" TEXT)`,
  `CREATE TABLE cafe_suspensions(id TEXT PRIMARY KEY,cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,lifted_at TIMESTAMPTZ)`,
  `CREATE TABLE customer_favorite_cafes(customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(customer_id,cafe_id))`,
  `CREATE TABLE customer_marketing_state(customer_id TEXT PRIMARY KEY REFERENCES customer_accounts(id) ON DELETE CASCADE,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE TABLE customer_marketing_preferences(customer_id TEXT PRIMARY KEY REFERENCES customer_accounts(id),marketing_consent BOOLEAN NOT NULL DEFAULT FALSE)`,
  `CREATE TABLE customer_cafe_marketing_preferences(customer_id TEXT NOT NULL REFERENCES customer_accounts(id),cafe_id TEXT NOT NULL REFERENCES cafes(id),muted BOOLEAN NOT NULL DEFAULT FALSE,PRIMARY KEY(customer_id,cafe_id))`,
  `CREATE TABLE marketing_policy(id VARCHAR(20) PRIMARY KEY,timezone VARCHAR(50) NOT NULL,push_daily_limit INTEGER NOT NULL,min_gap_hours INTEGER NOT NULL,cafe_cooldown_hours INTEGER NOT NULL,cohort_windows_per_day INTEGER NOT NULL,in_app_cooldown_hours INTEGER NOT NULL,nearby_radius_meters INTEGER NOT NULL,enabled BOOLEAN NOT NULL,version INTEGER NOT NULL,updated_at TIMESTAMPTZ NOT NULL,cafe_daily_push_limit INTEGER NOT NULL DEFAULT 1000)`,
  `CREATE TABLE marketing_campaigns(id TEXT PRIMARY KEY,cafe_id TEXT NOT NULL REFERENCES cafes(id),offer_id TEXT,kind VARCHAR(30) NOT NULL,status VARCHAR(30) NOT NULL,version INTEGER NOT NULL,title VARCHAR(160) NOT NULL,body VARCHAR(1000) NOT NULL,title_en VARCHAR(160),body_en VARCHAR(1000),image_url TEXT,image_display_mode VARCHAR(20) NOT NULL DEFAULT 'both',audience JSONB NOT NULL,scheduled_at TIMESTAMPTZ,window_start TIMESTAMPTZ,expires_at TIMESTAMPTZ,priority INTEGER NOT NULL,approved_by TEXT,approved_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL,updated_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE campaign_state_history(id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id),actor_id TEXT,action VARCHAR(40) NOT NULL,reason TEXT,campaign_version INTEGER NOT NULL,created_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE campaign_recipients(id TEXT PRIMARY KEY,campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id),customer_id TEXT NOT NULL REFERENCES customer_accounts(id),cohort_window_id TEXT NOT NULL,plan_version INTEGER NOT NULL,planned_send_at TIMESTAMPTZ,status VARCHAR(20) NOT NULL,reason_code VARCHAR(64),reserved_at TIMESTAMPTZ,attempt_count INTEGER NOT NULL DEFAULT 0,last_attempt_at TIMESTAMPTZ,last_error_code VARCHAR(120),created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),CONSTRAINT campaign_recipients_status_check CHECK(status IN ('proposed','queued','reserved','sending','accepted','unknown','rejected','deferred','skipped','failed','superseded')))`,
  `CREATE TABLE campaign_recipient_offers(id TEXT PRIMARY KEY,recipient_id TEXT NOT NULL REFERENCES campaign_recipients(id) ON DELETE CASCADE,campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE CASCADE,area_id TEXT,cafe_id TEXT NOT NULL REFERENCES cafes(id),offer_id TEXT,viewed_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE UNIQUE INDEX uq_recipient_campaign_customer_active ON campaign_recipients(campaign_id,customer_id) WHERE status <> 'superseded'`,
  `CREATE UNIQUE INDEX uq_recipient_cohort_customer_active ON campaign_recipients(cohort_window_id,customer_id) WHERE status <> 'superseded'`,
  `CREATE TABLE marketing_exposures(id TEXT PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES customer_accounts(id),cafe_id TEXT NOT NULL REFERENCES cafes(id),campaign_id TEXT REFERENCES marketing_campaigns(id),channel VARCHAR(12) NOT NULL,sent_at TIMESTAMPTZ,served_at TIMESTAMPTZ,outcome VARCHAR(24) NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE TABLE customer_push_devices(device_id VARCHAR(128) PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES customer_accounts(id),push_token TEXT NOT NULL,platform VARCHAR(20) NOT NULL DEFAULT 'android',enabled BOOLEAN NOT NULL,updated_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE delivery_attempts(id TEXT PRIMARY KEY,recipient_id TEXT NOT NULL REFERENCES campaign_recipients(id),device_id VARCHAR(128) NOT NULL,provider_status VARCHAR(24) NOT NULL,error_code VARCHAR(120),provider_message_id VARCHAR(160),attempted_at TIMESTAMPTZ NOT NULL)`,
  `CREATE TABLE orders(id TEXT PRIMARY KEY,customer_id TEXT NOT NULL REFERENCES customer_accounts(id),"cafeId" TEXT,"customerPhone" TEXT,state TEXT NOT NULL,status TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
];

test('local PostgreSQL marketing concurrency, order isolation, and replan acceptance', {
  skip: !isSafeLocalAdminUrl(adminUrl)
    ? 'Set CUPBACK_MARKETING_TEST_DATABASE_URL to a loopback postgres/template1/cupback_test admin URL; test creates and drops a uniquely named database.'
    : false,
}, async (t) => {
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl } } });
  const databaseName = `cupback_marketing_test_${process.pid}_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  let db;
  let databaseCreated = false;
  try {
    try {
      await admin.$connect();
      await admin.$executeRawUnsafe(`CREATE DATABASE "${databaseName}"`);
      databaseCreated = true;
    } catch (error) {
      t.skip(`Local test PostgreSQL is unavailable or cannot create a disposable DB: ${error.message}`);
      return;
    }
    const dbUrl = new URL(adminUrl);
    dbUrl.pathname = `/${databaseName}`;
    dbUrl.searchParams.set('connection_limit', '10');
    db = new PrismaClient({
      datasources: { db: { url: dbUrl.toString() } },
      transactionOptions: { maxWait: 10_000, timeout: 15_000 },
    });
    await db.$connect();
    for (const statement of schema) await db.$executeRawUnsafe(statement);
    await db.$executeRawUnsafe(`INSERT INTO marketing_policy VALUES('global','Africa/Cairo',4,4,240,4,24,200,TRUE,1,NOW(),1000)`);

    const insertCafe = async (id) => db.$executeRawUnsafe('INSERT INTO cafes(id,name,"nameEn") VALUES($1,$2,$3)', id, id, id);
    const insertCustomer = async (id, consent = true) => {
      await db.$executeRawUnsafe("INSERT INTO customer_accounts(id,status) VALUES($1,'active')", id);
      await db.$executeRawUnsafe('INSERT INTO customer_marketing_preferences(customer_id,marketing_consent) VALUES($1,$2)', id, consent);
      await db.$executeRawUnsafe('INSERT INTO customer_push_devices(device_id,customer_id,push_token,platform,enabled,updated_at) VALUES($1,$2,$3,\'android\',TRUE,NOW())', `device-${id}`, id, `test-token-${id}`);
    };
    const insertCampaign = async (id, cafeId, status = 'scheduled') => db.$executeRawUnsafe(`
      INSERT INTO marketing_campaigns(id,cafe_id,kind,status,version,title,body,audience,priority,created_at,updated_at)
      VALUES($1,$2,'scheduled_offer',$3,1,'Title','Body','{"type":"consented_push_users"}'::jsonb,10,NOW(),NOW())
    `, id, cafeId, status);
    const now = new Date();
    const day = getCairoDayBounds(now).localDate;
    const addRecipient = async (id, customerId, campaignId, cohort, plannedAt = now) => db.$executeRawUnsafe(`
      INSERT INTO campaign_recipients(id,campaign_id,customer_id,cohort_window_id,plan_version,planned_send_at,status,created_at)
      VALUES($1,$2,$3,$4,1,$5,'queued',NOW())
    `, id, campaignId, customerId, cohort, plannedAt);
    for (const id of ['cafe-1', 'cafe-2', 'cafe-3']) await insertCafe(id);

    await t.test('parallel marketing reservations respect daily cap, minimum gap, and cafe cooldown', async () => {
      await insertCustomer('limit-user');
      await insertCampaign('limit-c1', 'cafe-1');
      await insertCampaign('limit-c2', 'cafe-2');
      await addRecipient('limit-r1', 'limit-user', 'limit-c1', `${day}:1`);
      await addRecipient('limit-r2', 'limit-user', 'limit-c2', `${day}:2`);
      const sentTokens = [];
      const firebaseAdmin = { messaging: () => ({ async sendEachForMulticast({ tokens }) {
        sentTokens.push(...tokens);
        return { successCount: tokens.length, failureCount: 0, responses: tokens.map(() => ({ success: true, messageId: 'accepted' })) };
      } }) };
      const dispatch = createMarketingDispatchService({ prisma: db, firebaseAdmin });
      await db.$executeRawUnsafe('UPDATE marketing_policy SET push_daily_limit=1,min_gap_hours=1,cafe_cooldown_hours=0 WHERE id=\'global\'');
      const [first, second] = await Promise.all([
        dispatch.dispatchRecipient('limit-r1'),
        dispatch.dispatchRecipient('limit-r2'),
      ]);
      const bounds = getCairoDayBounds(new Date());
      const exposures = await db.$queryRawUnsafe(`
        SELECT COUNT(*)::int AS count FROM marketing_exposures
        WHERE customer_id='limit-user' AND channel='push' AND sent_at >= $1 AND sent_at < $2
      `, bounds.start, bounds.end);
      assert.ok(exposures[0].count <= 1, `got ${exposures[0].count} accepted/unknown exposure(s)`);
      assert.ok(sentTokens.length <= 1);
      assert.ok(first.skipped || second.skipped || first.status === 'accepted' || second.status === 'accepted');

      await insertCustomer('gap-user');
      await insertCampaign('gap-c1', 'cafe-1');
      await insertCampaign('gap-c2', 'cafe-2');
      await addRecipient('gap-r1', 'gap-user', 'gap-c1', `${day}:3`, new Date(Date.now() - 2 * 3600000));
      await addRecipient('gap-r2', 'gap-user', 'gap-c2', `${day}:4`, new Date(Date.now() - 2 * 3600000));
      await db.$executeRawUnsafe('UPDATE marketing_policy SET push_daily_limit=4,min_gap_hours=4,cafe_cooldown_hours=0 WHERE id=\'global\'');
      const gapResults = await Promise.all([dispatch.dispatchRecipient('gap-r1'), dispatch.dispatchRecipient('gap-r2')]);
      assert.ok(gapResults.filter((result) => result.status === 'accepted').length <= 1);
      assert.ok(gapResults.some((result) => result.skipped === 'cooldown'));

      await insertCustomer('cooldown-user');
      await insertCampaign('cooldown-c1', 'cafe-3');
      await insertCampaign('cooldown-c2', 'cafe-3');
      await addRecipient('cooldown-r1', 'cooldown-user', 'cooldown-c1', `${day}:1`, new Date(Date.now() - 2 * 3600000));
      await addRecipient('cooldown-r2', 'cooldown-user', 'cooldown-c2', `${day}:2`, new Date(Date.now() - 2 * 3600000));
      await db.$executeRawUnsafe('UPDATE marketing_policy SET push_daily_limit=4,min_gap_hours=1,cafe_cooldown_hours=240 WHERE id=\'global\'');
      const cooldownResults = await Promise.all([dispatch.dispatchRecipient('cooldown-r1'), dispatch.dispatchRecipient('cooldown-r2')]);
      assert.ok(cooldownResults.filter((result) => result.status === 'accepted').length <= 1);
      assert.ok(cooldownResults.some((result) => result.skipped === 'cooldown'));
    });

    await t.test('an open marketing state-row lock does not block order create or status update', async () => {
      await insertCustomer('order-lock-user', false);
      await db.$executeRawUnsafe("INSERT INTO orders(id,customer_id,state) VALUES('order-lock-1','order-lock-user','received')");
      let locked;
      const lockReady = new Promise((resolve) => { locked = resolve; });
      let release;
      const hold = new Promise((resolve) => { release = resolve; });
      const marketingTransaction = db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('INSERT INTO customer_marketing_state(customer_id) VALUES($1) ON CONFLICT(customer_id) DO NOTHING', 'order-lock-user');
        await tx.$queryRawUnsafe('SELECT customer_id FROM customer_marketing_state WHERE customer_id=$1 FOR UPDATE', 'order-lock-user');
        locked();
        await hold;
      });
      await lockReady;
      try {
        const orderOps = (async () => {
          await db.$executeRawUnsafe("INSERT INTO orders(id,customer_id,state) VALUES('order-lock-2','order-lock-user','received')");
          await db.$executeRawUnsafe("UPDATE orders SET state='ready' WHERE id='order-lock-1'");
        })();
        let timeoutId;
        const completed = await Promise.race([
          orderOps.then(() => true),
          new Promise((resolve) => {
            timeoutId = setTimeout(() => resolve(false), 5000);
          }),
        ]);
        clearTimeout(timeoutId);
        assert.equal(completed, true, 'order insert/status update waited on the marketing transaction');
      } finally {
        release();
        await marketingTransaction;
      }
    });

    await t.test('order push sender ignores marketing cap, consent, and marketing-worker availability', async () => {
      await insertCustomer('order-push-capped', true);
      await insertCustomer('order-push-optout', false);
      await insertCustomer('order-push-worker-off', false);
      const bounds = getCairoDayBounds(new Date());
      for (let i = 0; i < 4; i++) {
        await db.$executeRawUnsafe(`
          INSERT INTO marketing_exposures(id,customer_id,cafe_id,channel,sent_at,outcome,created_at)
          VALUES($1,'order-push-capped','cafe-1','push',$2,'accepted',NOW())
        `, `cap-exposure-${i}`, new Date(Date.now() - i * 1000));
      }
      const sent = [];
      const firebaseAdmin = {
        messaging: () => ({
          async sendEachForMulticast(payload) {
            sent.push(payload);
            return {
              successCount: payload.tokens.length,
              failureCount: 0,
              responses: payload.tokens.map(() => ({ success: true, messageId: 'order-message-id' })),
            };
          },
        }),
      };
      for (const customerId of ['order-push-capped', 'order-push-optout', 'order-push-worker-off']) {
        const result = await sendOrderPushNotifications({
          orderId: `order-${customerId}`, state: 'ready', cafeName: 'Test cafe', customerId,
          firebaseAdmin, prismaClient: db,
        });
        assert.equal(result.sent, 1);
      }
      assert.equal(sent.length, 3);
      assert.ok(shouldSendOrderStatusNotification({ eventType: 'order.updated', statusChanged: true, order: { state: 'ready' } }));
      assert.ok(bounds.start < new Date() && bounds.end > new Date());
    });

    await t.test('replanning supersedes history and honors both partial unique indexes with per-window versions', async () => {
      await insertCustomer('replan-user');
      await insertCampaign('replan-c1', 'cafe-1', 'draft');
      await insertCampaign('replan-c2', 'cafe-2', 'draft');
      const replanDay = getCairoDayBounds(new Date(now.getTime() + 86400_000)).localDate;
      const service = createMarketingCampaignService({ prisma: db, now: () => now });
      await service.saveCohortPlan({ campaignIds: ['replan-c1'], cairoDate: replanDay }, 'admin-1');
      await service.saveCohortPlan({ campaignIds: ['replan-c2'], cairoDate: replanDay }, 'admin-1');
      await service.saveCohortPlan({ campaignIds: ['replan-c1'], cairoDate: replanDay }, 'admin-1');
      const rows = await db.$queryRawUnsafe(`
        SELECT campaign_id AS "campaignId",status,plan_version AS "planVersion"
        FROM campaign_recipients WHERE customer_id='replan-user' ORDER BY plan_version
      `);
      assert.equal(rows.length, 3);
      assert.deepEqual(rows.map((row) => row.status).sort(), ['proposed', 'superseded', 'superseded']);
      assert.deepEqual(rows.map((row) => row.planVersion).sort((a, b) => a - b), [1, 2, 3]);
      assert.equal(rows.find((row) => row.status === 'proposed').campaignId, 'replan-c1');
    });
  } finally {
    await db?.$disconnect().catch(() => {});
    if (databaseCreated) {
      await admin.$queryRawUnsafe(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()',
        databaseName,
      ).catch(() => {});
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch((error) => {
        console.error(`Could not drop disposable integration database ${databaseName}: ${error.message}`);
      });
    }
    await admin.$disconnect().catch(() => {});
  }
});
