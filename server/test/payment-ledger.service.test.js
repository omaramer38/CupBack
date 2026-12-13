import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { FakeGateway } from './helpers/fake-gateway.js';
import { getGatewayContractConfig } from '../modules/payments/payment-gateway.interface.js';
import {
  createPaymentIntent,
  processPaymentWebhook,
  refundOrderPayment,
  getOrderPaymentState,
  reconcilePendingPayments,
  importSettlement,
} from '../modules/payments/payment-ledger.service.js';

const prisma = new PrismaClient();
const TEST_ORDER_PREFIX = 'test_pay_1a_';

async function cleanupTestPayments() {
  await prisma.ledgerEntry.deleteMany({
    where: { orderId: { startsWith: TEST_ORDER_PREFIX } },
  });
  await prisma.paymentWebhookEvent.deleteMany({
    where: { gatewayName: { startsWith: 'fake_pay' } },
  });
  await prisma.paymentIntent.deleteMany({
    where: { orderId: { startsWith: TEST_ORDER_PREFIX } },
  });
  await prisma.outboxEvent.deleteMany({
    where: { aggregateId: { startsWith: TEST_ORDER_PREFIX } },
  });
  await prisma.order.deleteMany({
    where: { id: { startsWith: TEST_ORDER_PREFIX } },
  });
}

async function seedPendingCafeOrder(orderId, { subtotalPiasters = 10000, totalPiasters = 12000 } = {}) {
  const cafe = await prisma.cafe.findFirst({ select: { id: true } });
  if (!cafe) return false;
  await prisma.order.create({
    data: {
      id: orderId,
      cafeId: cafe.id,
      customerName: 'Test Customer',
      customerPhone: '201000000001',
      subtotal: subtotalPiasters / 100,
      total: totalPiasters / 100,
      orderType: 'delivery',
      paymentMethod: 'card',
      status: 'pending_payment',
    },
  });
  return true;
}

async function fetchLedgerRowsFromPostgres(orderId) {
  const rows = await prisma.$queryRaw`
    SELECT
      "entry_type",
      "account",
      "amount_piasters"::int AS amount_piasters,
      "cafe_id",
      "gateway_transaction_id",
      "gateway_event_id"
    FROM "ledger_entries"
    WHERE "order_id" = ${orderId}
    ORDER BY "created_at" ASC, "id" ASC
  `;
  return rows;
}

test.before(async () => {
  await cleanupTestPayments();
});

test.after(async () => {
  await cleanupTestPayments();
  await prisma.$disconnect();
});

test('Case 1: connection drops before app sees success; webhook confirms order and app recovers state on reopen', async () => {
  const gateway = new FakeGateway('fake_pay_c1', { feeBps: 250, fixedFeePiasters: 50 });
  const orderId = `${TEST_ORDER_PREFIX}case1`;
  const hasOrderRow = await seedPendingCafeOrder(orderId, { subtotalPiasters: 10000, totalPiasters: 12000 });

  // 1. App creates intent, then drops connection before seeing confirmation
  const { intent, created } = await createPaymentIntent({
    prisma,
    gateway,
    orderId,
    idempotencyKey: 'idem_case1',
    itemsSubtotalPiasters: 10000,
    deliveryFeePiasters: 2000,
    commissionPiasters: 1000,
  });
  assert.equal(created, true);
  assert.equal(intent.status, 'pending');

  // 2. Gateway confirms via webhook alone (fee = 2.5% of 12000 + 50 = 350 piasters)
  const webhookPayload = gateway.buildWebhookEvent(intent.gatewayIntentId, {
    gatewayEventId: 'evt_c1_paid',
    eventType: 'payment.succeeded',
    status: 'paid',
  });
  const webhookResult = await processPaymentWebhook({
    prisma,
    gateway,
    rawPayload: webhookPayload,
  });
  assert.equal(webhookResult.applied, true);

  // 3. App reopens and recovers state
  const recovered = await getOrderPaymentState({ prisma, orderId });
  assert.equal(recovered.paymentIntent.status, 'paid');
  if (hasOrderRow) assert.equal(recovered.orderState, 'pending');
  assert.equal(recovered.orderMetadataPaymentStatus, 'paid');
  assert.equal(recovered.summary.cafePayableOwedPiasters, 11000); // 10000 - 1000 + 2000
  assert.equal(recovered.summary.cupbackCommissionEarnedPiasters, 1000);
  assert.equal(recovered.summary.gatewayFeeBornePiasters, 350);
  assert.equal(recovered.summary.ledgerSumPiasters, 0);

  const rows = await fetchLedgerRowsFromPostgres(orderId);
  console.log('\n[CASE 1 LEDGER ROWS]', JSON.stringify(rows));
  assert.equal(rows.length, 5);
});

test('Case 2: duplicate, late, and out-of-order webhooks are idempotent and never move order backwards', async () => {
  const gateway = new FakeGateway('fake_pay_c2', { feeBps: 250, fixedFeePiasters: 50 });
  const orderId = `${TEST_ORDER_PREFIX}case2`;
  await seedPendingCafeOrder(orderId);

  const { intent } = await createPaymentIntent({
    prisma,
    gateway,
    orderId,
    idempotencyKey: 'idem_case2',
    itemsSubtotalPiasters: 8000,
    deliveryFeePiasters: 1000,
    commissionPiasters: 800,
  });

  const paidEvent = gateway.buildWebhookEvent(intent.gatewayIntentId, {
    gatewayEventId: 'evt_c2_paid',
    eventType: 'payment.succeeded',
    status: 'paid',
  });

  // First delivery applies
  const r1 = await processPaymentWebhook({ prisma, gateway, rawPayload: paidEvent });
  assert.equal(r1.applied, true);

  // Exact duplicate event_id -> idempotent no-op
  const r2 = await processPaymentWebhook({ prisma, gateway, rawPayload: paidEvent });
  assert.equal(r2.duplicate, true);
  assert.equal(r2.applied, false);

  // Late / out-of-order failed & authorized events with new event IDs -> ignored, never move backwards
  const lateFailed = gateway.buildWebhookEvent(intent.gatewayIntentId, {
    gatewayEventId: 'evt_c2_late_failed',
    eventType: 'payment.failed',
    status: 'failed',
    occurredAt: new Date(Date.now() - 60_000).toISOString(),
  });
  const r3 = await processPaymentWebhook({ prisma, gateway, rawPayload: lateFailed });
  assert.equal(r3.ignoredOutOfOrder, true);
  assert.equal(r3.applied, false);

  const lateAuth = gateway.buildWebhookEvent(intent.gatewayIntentId, {
    gatewayEventId: 'evt_c2_late_auth',
    eventType: 'payment.authorized',
    status: 'authorized',
  });
  const r4 = await processPaymentWebhook({ prisma, gateway, rawPayload: lateAuth });
  assert.equal(r4.ignoredOutOfOrder, true);

  const state = await getOrderPaymentState({ prisma, orderId });
  assert.equal(state.paymentIntent.status, 'paid');
  assert.equal(state.summary.ledgerSumPiasters, 0);

  const rows = await fetchLedgerRowsFromPostgres(orderId);
  console.log('\n[CASE 2 LEDGER ROWS]', JSON.stringify(rows));
  assert.equal(rows.length, 5);
});

test('Case 3: customer presses Pay twice concurrently; one intent, one order, one payment', async () => {
  const gateway = new FakeGateway('fake_pay_c3', { feeBps: 200, fixedFeePiasters: 0 });
  const orderId = `${TEST_ORDER_PREFIX}case3`;
  await seedPendingCafeOrder(orderId);

  const [res1, res2] = await Promise.all([
    createPaymentIntent({
      prisma,
      gateway,
      orderId,
      idempotencyKey: 'idem_case3_double_tap',
      itemsSubtotalPiasters: 5000,
      deliveryFeePiasters: 1000,
      commissionPiasters: 500,
    }),
    createPaymentIntent({
      prisma,
      gateway,
      orderId,
      idempotencyKey: 'idem_case3_double_tap',
      itemsSubtotalPiasters: 5000,
      deliveryFeePiasters: 1000,
      commissionPiasters: 500,
    }),
  ]);

  assert.equal(res1.intent.id, res2.intent.id);
  assert.equal(res1.intent.gatewayIntentId, res2.intent.gatewayIntentId);
  assert.equal(Number(res1.created) + Number(res2.created), 1);

  // Even a second press with a different key on the same order returns the single existing intent
  const res3 = await createPaymentIntent({
    prisma,
    gateway,
    orderId,
    idempotencyKey: 'idem_case3_second_key',
    itemsSubtotalPiasters: 5000,
    deliveryFeePiasters: 1000,
    commissionPiasters: 500,
  });
  assert.equal(res3.intent.id, res1.intent.id);
  assert.equal(res3.created, false);

  const intentsCount = await prisma.paymentIntent.count({ where: { orderId } });
  assert.equal(intentsCount, 1);

  const paidEvt = gateway.buildWebhookEvent(res1.intent.gatewayIntentId, {
    gatewayEventId: 'evt_c3_paid',
    status: 'paid',
  });
  await processPaymentWebhook({ prisma, gateway, rawPayload: paidEvt });

  const rows = await fetchLedgerRowsFromPostgres(orderId);
  console.log('\n[CASE 3 LEDGER ROWS]', JSON.stringify(rows));
  assert.equal(rows.length, 5);
});

test('Case 4: cafe rejects order after payment; full refund, commission reversed, cafe payable zeroed', async () => {
  const gateway = new FakeGateway('fake_pay_c4', { feeBps: 250, fixedFeePiasters: 50 });
  const orderId = `${TEST_ORDER_PREFIX}case4`;
  await seedPendingCafeOrder(orderId, { subtotalPiasters: 10000, totalPiasters: 12000 });

  const { intent } = await createPaymentIntent({
    prisma,
    gateway,
    orderId,
    idempotencyKey: 'idem_case4',
    itemsSubtotalPiasters: 10000,
    deliveryFeePiasters: 2000,
    commissionPiasters: 1000,
  });
  await processPaymentWebhook({
    prisma,
    gateway,
    rawPayload: gateway.buildWebhookEvent(intent.gatewayIntentId, {
      gatewayEventId: 'evt_c4_paid',
      status: 'paid',
    }),
  });

  const refundRes = await refundOrderPayment({
    prisma,
    gateway,
    orderId,
    refundAmountPiasters: 12000,
    reason: 'cafe_rejected',
    idempotencyKey: 'rf_c4_full',
  });
  assert.equal(refundRes.intent.status, 'refunded');
  assert.equal(refundRes.refundFeeBearer, 'cupback');
  assert.equal(refundRes.reversedCommissionPiasters, 1000);
  assert.equal(refundRes.cafePayableReductionPiasters, 11000);

  const state = await getOrderPaymentState({ prisma, orderId });
  assert.equal(state.summary.cafePayableOwedPiasters, 0);
  assert.equal(state.summary.cupbackCommissionEarnedPiasters, 0);
  assert.equal(state.summary.gatewayFeeBornePiasters, 350); // CupBack bears original fee by default
  assert.equal(state.summary.ledgerSumPiasters, 0);

  const rows = await fetchLedgerRowsFromPostgres(orderId);
  console.log('\n[CASE 4 LEDGER ROWS]', JSON.stringify(rows));
  assert.equal(rows.length, 8);
});

test('Case 5: multiple partial refunds share the payment transaction and reduce cafe payable proportionally', async () => {
  const gateway = new FakeGateway('fake_pay_c5', { feeBps: 250, fixedFeePiasters: 50 });
  const orderId = `${TEST_ORDER_PREFIX}case5`;
  await seedPendingCafeOrder(orderId, { subtotalPiasters: 10000, totalPiasters: 12000 });

  // Items: 10000, Delivery: 2000, Gross: 12000, Commission: 1000 (10%)
  const { intent } = await createPaymentIntent({
    prisma,
    gateway,
    orderId,
    idempotencyKey: 'idem_case5',
    itemsSubtotalPiasters: 10000,
    deliveryFeePiasters: 2000,
    commissionPiasters: 1000,
  });
  await processPaymentWebhook({
    prisma,
    gateway,
    rawPayload: gateway.buildWebhookEvent(intent.gatewayIntentId, {
      gatewayEventId: 'evt_c5_paid',
      status: 'paid',
    }),
  });

  // Refund 4000 piasters of items (40% of items -> 400 commission reversed, 3600 cafe payable reduced)
  const refundRes = await refundOrderPayment({
    prisma,
    gateway,
    orderId,
    refundAmountPiasters: 4000,
    refundedItemsPiasters: 4000,
    reason: 'item_unavailable',
    idempotencyKey: 'rf_c5_part1',
  });
  assert.equal(refundRes.intent.status, 'partially_refunded');
  assert.equal(refundRes.reversedCommissionPiasters, 400);
  assert.equal(refundRes.cafePayableReductionPiasters, 3600);

  const secondRefund = await refundOrderPayment({
    prisma,
    gateway,
    orderId,
    refundAmountPiasters: 2000,
    refundedItemsPiasters: 2000,
    reason: 'second_item_unavailable',
    idempotencyKey: 'rf_c5_part2',
  });
  assert.equal(secondRefund.intent.status, 'partially_refunded');
  assert.equal(secondRefund.reversedCommissionPiasters, 200);
  assert.equal(secondRefund.cafePayableReductionPiasters, 1800);

  const state = await getOrderPaymentState({ prisma, orderId });
  assert.equal(state.summary.cafePayableOwedPiasters, 5600); // 11000 - 3600 - 1800
  assert.equal(state.summary.cupbackCommissionEarnedPiasters, 400);
  assert.equal(state.summary.ledgerSumPiasters, 0);

  const rows = await fetchLedgerRowsFromPostgres(orderId);
  console.log('\n[CASE 5 LEDGER ROWS]', JSON.stringify(rows));
  assert.equal(rows.length, 11);
  assert.equal(new Set(rows.map((row) => row.gateway_transaction_id)).size, 1);
});

test('Case 6: gateway says success while local order is pending; reconciler resolves it and no paid order stays pending', async () => {
  const gateway = new FakeGateway('fake_pay_c6', { feeBps: 250, fixedFeePiasters: 50 });
  const orderId = `${TEST_ORDER_PREFIX}case6`;
  const hasOrderRow = await seedPendingCafeOrder(orderId, { subtotalPiasters: 10000, totalPiasters: 12000 });

  const { intent } = await createPaymentIntent({
    prisma,
    gateway,
    orderId,
    idempotencyKey: 'idem_case6',
    itemsSubtotalPiasters: 10000,
    deliveryFeePiasters: 2000,
    commissionPiasters: 1000,
  });

  // Gateway succeeded without delivering webhook
  gateway.markPaidAtGateway(intent.gatewayIntentId);

  const recon = await reconcilePendingPayments({ prisma, gateway });
  assert.equal(recon.resolvedCount, 1);
  assert.deepEqual(recon.resolvedOrderIds, [orderId]);

  const state = await getOrderPaymentState({ prisma, orderId });
  assert.equal(state.paymentIntent.status, 'paid');
  if (hasOrderRow) assert.equal(state.orderState, 'pending');
  assert.equal(state.orderMetadataPaymentStatus, 'paid');
  assert.equal(state.summary.ledgerSumPiasters, 0);

  const rows = await fetchLedgerRowsFromPostgres(orderId);
  console.log('\n[CASE 6 LEDGER ROWS]', JSON.stringify(rows));
  assert.equal(rows.length, 5);
});

test('Requirement A: reconciler posting followed by a new webhook event does not post the transaction twice', async () => {
  const gateway = new FakeGateway('fake_pay_reconcile_then_webhook');
  const orderId = `${TEST_ORDER_PREFIX}reconcile_then_webhook`;
  await seedPendingCafeOrder(orderId);
  const { intent } = await createPaymentIntent({
    prisma,
    gateway,
    orderId,
    idempotencyKey: 'idem_reconcile_then_webhook',
    itemsSubtotalPiasters: 10000,
    deliveryFeePiasters: 2000,
    commissionPiasters: 1000,
  });
  gateway.markPaidAtGateway(intent.gatewayIntentId);

  const reconciled = await reconcilePendingPayments({ prisma, gateway });
  assert.equal(reconciled.resolvedCount, 1);
  await prisma.paymentIntent.update({
    where: { id: intent.id },
    data: { status: 'pending' },
  });

  const webhook = await processPaymentWebhook({
    prisma,
    gateway,
    rawPayload: gateway.buildWebhookEvent(intent.gatewayIntentId, {
      gatewayEventId: 'evt_after_reconcile',
      status: 'paid',
    }),
  });

  assert.equal(webhook.applied, false);
  assert.equal(webhook.transactionAlreadyPosted, true);
  assert.equal((await fetchLedgerRowsFromPostgres(orderId)).length, 5);
});

test('Requirement A: webhook posting followed by reconciliation does not post the transaction twice', async () => {
  const gateway = new FakeGateway('fake_pay_webhook_then_reconcile');
  const orderId = `${TEST_ORDER_PREFIX}webhook_then_reconcile`;
  await seedPendingCafeOrder(orderId);
  const { intent } = await createPaymentIntent({
    prisma,
    gateway,
    orderId,
    idempotencyKey: 'idem_webhook_then_reconcile',
    itemsSubtotalPiasters: 10000,
    deliveryFeePiasters: 2000,
    commissionPiasters: 1000,
  });
  gateway.markPaidAtGateway(intent.gatewayIntentId);

  const webhook = await processPaymentWebhook({
    prisma,
    gateway,
    rawPayload: gateway.buildWebhookEvent(intent.gatewayIntentId, {
      gatewayEventId: 'evt_before_reconcile',
      status: 'paid',
    }),
  });
  assert.equal(webhook.applied, true);
  await prisma.paymentIntent.update({
    where: { id: intent.id },
    data: { status: 'pending' },
  });

  const reconciled = await reconcilePendingPayments({ prisma, gateway });
  assert.equal(reconciled.resolvedCount, 0);
  const rows = await fetchLedgerRowsFromPostgres(orderId);
  assert.equal(rows.length, 5);
  assert.equal(new Set(rows.map((row) => row.gateway_transaction_id)).size, 1);
});

test('Requirement B: cafe payable is derived from cafe ledger entries after a partial refund and rejected order', async () => {
  const gateway = new FakeGateway('fake_pay_cafe_balance');
  const paidOrderId = `${TEST_ORDER_PREFIX}cafe_balance_paid`;
  const rejectedOrderId = `${TEST_ORDER_PREFIX}cafe_balance_rejected`;
  await seedPendingCafeOrder(paidOrderId, {
    subtotalPiasters: 10000,
    totalPiasters: 12000,
  });
  const paidOrder = await prisma.order.findUnique({ where: { id: paidOrderId } });
  assert.ok(paidOrder?.cafeId);
  await prisma.order.create({
    data: {
      id: rejectedOrderId,
      cafeId: paidOrder.cafeId,
      customerName: 'Test Customer',
      customerPhone: '201000000002',
      subtotal: 100,
      total: 120,
      orderType: 'delivery',
      paymentMethod: 'card',
      status: 'rejected',
    },
  });
  const balanceBefore = await prisma.$queryRaw`
    SELECT COALESCE(-SUM("amount_piasters") FILTER (WHERE "account" = 'cafe_payable'), 0)::bigint AS owed_piasters
    FROM "ledger_entries"
    WHERE "cafe_id" = ${paidOrder.cafeId}
  `;

  const { intent } = await createPaymentIntent({
    prisma,
    gateway,
    orderId: paidOrderId,
    idempotencyKey: 'idem_cafe_balance',
    itemsSubtotalPiasters: 10000,
    deliveryFeePiasters: 2000,
    commissionPiasters: 1000,
  });
  await processPaymentWebhook({
    prisma,
    gateway,
    rawPayload: gateway.buildWebhookEvent(intent.gatewayIntentId, {
      gatewayEventId: 'evt_cafe_balance_paid',
      status: 'paid',
    }),
  });
  await refundOrderPayment({
    prisma,
    gateway,
    orderId: paidOrderId,
    refundAmountPiasters: 4000,
    refundedItemsPiasters: 4000,
    reason: 'partial_refund',
    idempotencyKey: 'rf_cafe_balance_partial',
  });

  const balance = await prisma.$queryRaw`
    SELECT COALESCE(-SUM("amount_piasters") FILTER (WHERE "account" = 'cafe_payable'), 0)::bigint AS owed_piasters
    FROM "ledger_entries"
    WHERE "cafe_id" = ${paidOrder.cafeId}
  `;
  assert.equal(
    Number(balance[0].owed_piasters) - Number(balanceBefore[0].owed_piasters),
    7400,
  );

  const cafeLedger = await prisma.ledgerEntry.findMany({
    where: { cafeId: paidOrder.cafeId, orderId: paidOrderId },
    select: { orderId: true, cafeId: true },
  });
  assert.equal(cafeLedger.length, 8);
  assert.ok(cafeLedger.every((entry) => entry.cafeId === paidOrder.cafeId));
  assert.ok(cafeLedger.every((entry) => entry.orderId !== rejectedOrderId));
});

test('Case 7: settlement import detects balance disagreements and names each differing transaction', async () => {
  const gateway = new FakeGateway('fake_pay_c7', { feeBps: 250, fixedFeePiasters: 50 });
  const orderA = `${TEST_ORDER_PREFIX}case7_ok`;
  const orderB = `${TEST_ORDER_PREFIX}case7_mismatch`;
  const orderC = `${TEST_ORDER_PREFIX}case7_missing_gw`;

  for (const [oid, key] of [
    [orderA, 'kA'],
    [orderB, 'kB'],
    [orderC, 'kC'],
  ]) {
    await seedPendingCafeOrder(oid, { subtotalPiasters: 10000, totalPiasters: 12000 });
    const { intent } = await createPaymentIntent({
      prisma,
      gateway,
      orderId: oid,
      idempotencyKey: key,
      itemsSubtotalPiasters: 10000,
      deliveryFeePiasters: 2000,
      commissionPiasters: 1000,
    });
    await processPaymentWebhook({
      prisma,
      gateway,
      rawPayload: gateway.buildWebhookEvent(intent.gatewayIntentId, {
        gatewayEventId: `evt_${oid}`,
        status: 'paid',
      }),
    });
  }

  const intentB = await prisma.paymentIntent.findFirst({ where: { orderId: orderB } });
  const intentC = await prisma.paymentIntent.findFirst({ where: { orderId: orderC } });

  // Simulate fee/net disagreement on orderB and missing settlement row on orderC
  gateway.setSettlementOverride(intentB.gatewayTransactionId, {
    grossPiasters: 12000,
    gatewayFeePiasters: 500, // ledger has 350
    netPiasters: 11500,
  });
  gateway.setSettlementOverride(intentC.gatewayTransactionId, null);

  const report = await importSettlement({ prisma, gateway });
  console.log('\n[CASE 7 SETTLEMENT REPORT]', JSON.stringify(report));

  assert.equal(report.matchedCount, 1);
  assert.equal(report.mismatchCount, 2);
  const reasonsByTx = new Map(report.mismatches.map((m) => [m.gatewayTransactionId, m]));
  assert.equal(reasonsByTx.get(intentB.gatewayTransactionId).reason, 'amount_mismatch');
  assert.equal(reasonsByTx.get(intentB.gatewayTransactionId).deltaPiasters, 150);
  assert.equal(reasonsByTx.get(intentC.gatewayTransactionId).reason, 'missing_in_settlement');

  const rowsB = await fetchLedgerRowsFromPostgres(orderB);
  console.log('\n[CASE 7 LEDGER ROWS (ORDER B)]', JSON.stringify(rowsB));
});

test('Requirement C: refundFeeBearer is read from per-gateway config, defaulting to cupback', async () => {
  assert.equal(getGatewayContractConfig('unconfigured_gw').refundFeeBearer, 'cupback');

  const gateway = new FakeGateway('fake_pay_cfg', { feeBps: 250, fixedFeePiasters: 50 });
  const orderId = `${TEST_ORDER_PREFIX}cfg_cafe`;
  await seedPendingCafeOrder(orderId, { subtotalPiasters: 10000, totalPiasters: 12000 });
  const { intent } = await createPaymentIntent({
    prisma,
    gateway,
    orderId,
    idempotencyKey: 'idem_cfg_cafe',
    itemsSubtotalPiasters: 10000,
    deliveryFeePiasters: 2000,
    commissionPiasters: 1000,
  });
  await processPaymentWebhook({
    prisma,
    gateway,
    rawPayload: gateway.buildWebhookEvent(intent.gatewayIntentId, {
      gatewayEventId: 'evt_cfg_paid',
      status: 'paid',
    }),
  });

  const prevEnv = process.env.PAYMENT_GATEWAY_CONTRACTS_JSON;
  process.env.PAYMENT_GATEWAY_CONTRACTS_JSON = JSON.stringify({
    fake_pay_cfg: { refundFeeBearer: 'cafe' },
  });
  try {
    const res = await refundOrderPayment({
      prisma,
      gateway,
      orderId,
      refundAmountPiasters: 12000,
      reason: 'contract_cafe_fee',
      idempotencyKey: 'rf_cfg_cafe',
    });
    assert.equal(res.refundFeeBearer, 'cafe');
    const state = await getOrderPaymentState({ prisma, orderId });
    assert.equal(state.summary.gatewayFeeBornePiasters, 0);
    assert.equal(state.summary.cafePayableOwedPiasters, -350); // Cafe charged 350 gateway fee per contract
    assert.equal(state.summary.ledgerSumPiasters, 0);
  } finally {
    if (prevEnv === undefined) {
      delete process.env.PAYMENT_GATEWAY_CONTRACTS_JSON;
    } else {
      process.env.PAYMENT_GATEWAY_CONTRACTS_JSON = prevEnv;
    }
  }
});

test('Requirement D: every order ledger entries in Postgres sum to zero', async () => {
  const sums = await prisma.$queryRaw`
    SELECT "order_id", SUM("amount_piasters")::int AS net_sum
    FROM "ledger_entries"
    WHERE "order_id" LIKE ${TEST_ORDER_PREFIX + '%'}
    GROUP BY "order_id"
  `;
  assert.ok(sums.length >= 7, `Expected at least 7 test orders, got ${sums.length}`);
  for (const row of sums) {
    assert.equal(row.net_sum, 0, `Order ${row.order_id} ledger entries must sum to 0`);
  }
});
