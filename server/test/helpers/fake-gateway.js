import { PaymentGateway } from '../../modules/payments/payment-gateway.interface.js';

/**
 * Test-only simulated PaymentGateway implementation.
 * Supports creating intents, issuing refunds, returning settlement records
 * (with optional overrides to simulate balance disagreements), and emitting
 * duplicate, late, and out-of-order webhooks on demand.
 */
export class FakeGateway extends PaymentGateway {
  constructor(name = 'fake_pay', options = {}) {
    super(name);
    this.feeBps = Number(options.feeBps ?? 250); // 2.5% default simulated fee
    this.fixedFeePiasters = Number(options.fixedFeePiasters ?? 50);
    this.intents = new Map();
    this.intentByIdempotency = new Map();
    this.refunds = new Map();
    this.settlementOverrides = new Map();
    this.seq = 0;
  }

  #nextId(prefix) {
    this.seq += 1;
    return `${prefix}_${this.seq}`;
  }

  computeFee(amountPiasters) {
    return Math.round((amountPiasters * this.feeBps) / 10_000) + this.fixedFeePiasters;
  }

  async createIntent({ orderId, idempotencyKey, amountPiasters, currency = 'EGP', metadata = {} }) {
    const key = `${orderId}:${idempotencyKey}`;
    if (this.intentByIdempotency.has(key)) {
      return this.intentByIdempotency.get(key);
    }

    const gatewayIntentId = this.#nextId('gw_int');
    const gatewayTransactionId = this.#nextId('gw_tx');
    const gatewayFeePiasters = this.computeFee(amountPiasters);
    const record = {
      gatewayIntentId,
      gatewayTransactionId,
      orderId,
      amountPiasters,
      gatewayFeePiasters,
      currency,
      status: 'pending',
      settledAt: null,
      metadata,
    };
    this.intents.set(gatewayIntentId, record);
    this.intentByIdempotency.set(key, record);
    return { ...record };
  }

  /**
   * Simulates the gateway marking an intent as paid (e.g. customer finished
   * 3DS/card auth on the gateway before the app or webhook saw it).
   */
  markPaidAtGateway(gatewayIntentId, { gatewayFeePiasters = null, settledAt = new Date().toISOString() } = {}) {
    const record = this.intents.get(gatewayIntentId);
    if (!record) {
      throw new Error(`FakeGateway: unknown gatewayIntentId=${gatewayIntentId}`);
    }
    record.status = 'paid';
    if (gatewayFeePiasters !== null) {
      record.gatewayFeePiasters = gatewayFeePiasters;
    }
    record.settledAt = settledAt;
    return { ...record };
  }

  /**
   * Builds a webhook payload on demand, allowing tests to emit duplicate,
   * late, or out-of-order events.
   */
  buildWebhookEvent(
    gatewayIntentId,
    {
      gatewayEventId = this.#nextId('gw_evt'),
      eventType = 'payment.succeeded',
      status = 'paid',
      amountPiasters = null,
      gatewayFeePiasters = null,
      occurredAt = new Date().toISOString(),
    } = {},
  ) {
    const record = this.intents.get(gatewayIntentId);
    if (!record) {
      throw new Error(`FakeGateway: unknown gatewayIntentId=${gatewayIntentId}`);
    }
    if (status === 'paid' && record.status === 'pending') {
      record.status = 'paid';
      record.settledAt = occurredAt;
    }
    return {
      gatewayEventId,
      gatewayIntentId,
      gatewayTransactionId: record.gatewayTransactionId,
      orderId: record.orderId,
      eventType,
      status,
      amountPiasters: amountPiasters ?? record.amountPiasters,
      gatewayFeePiasters: gatewayFeePiasters ?? record.gatewayFeePiasters,
      occurredAt,
    };
  }

  async refund({ gatewayIntentId, gatewayTransactionId, amountPiasters, reason, idempotencyKey }) {
    const key = `${gatewayIntentId}:${idempotencyKey}`;
    if (this.refunds.has(key)) {
      return this.refunds.get(key);
    }
    const result = {
      gatewayRefundId: this.#nextId('gw_rf'),
      gatewayEventId: `refund:${idempotencyKey}`,
      gatewayTransactionId: gatewayTransactionId || this.intents.get(gatewayIntentId)?.gatewayTransactionId,
      amountPiasters,
      reason,
      status: 'succeeded',
    };
    this.refunds.set(key, result);
    return result;
  }

  setSettlementOverride(gatewayTransactionId, override) {
    this.settlementOverrides.set(gatewayTransactionId, override);
  }

  async fetchSettlement({ gatewayIntentIds = null } = {}) {
    const transactions = [];
    for (const record of this.intents.values()) {
      if (Array.isArray(gatewayIntentIds) && !gatewayIntentIds.includes(record.gatewayIntentId)) {
        continue;
      }
      const override = this.settlementOverrides.get(record.gatewayTransactionId);
      if (override === null) {
        // Simulated missing transaction in gateway settlement
        continue;
      }
      const grossPiasters = override?.grossPiasters ?? record.amountPiasters;
      const gatewayFeePiasters = override?.gatewayFeePiasters ?? record.gatewayFeePiasters;
      const netPiasters = override?.netPiasters ?? grossPiasters - gatewayFeePiasters;
      transactions.push({
        gatewayIntentId: record.gatewayIntentId,
        gatewayTransactionId: record.gatewayTransactionId,
        orderId: record.orderId,
        status: override?.status ?? record.status,
        grossPiasters,
        gatewayFeePiasters,
        netPiasters,
        settledAt: record.settledAt,
      });
    }
    for (const [txId, override] of this.settlementOverrides.entries()) {
      if (override && override.syntheticOnly) {
        transactions.push({
          gatewayIntentId: override.gatewayIntentId || `syn_${txId}`,
          gatewayTransactionId: txId,
          orderId: override.orderId || null,
          status: override.status || 'paid',
          grossPiasters: override.grossPiasters,
          gatewayFeePiasters: override.gatewayFeePiasters,
          netPiasters:
            override.netPiasters ?? override.grossPiasters - override.gatewayFeePiasters,
          settledAt: override.settledAt || new Date().toISOString(),
        });
      }
    }
    return {
      gatewayName: this.name,
      transactions,
    };
  }

  parseWebhook(rawPayload) {
    const payload = typeof rawPayload === 'string' ? JSON.parse(rawPayload) : rawPayload;
    if (!payload || !payload.gatewayEventId || !payload.gatewayIntentId) {
      throw new Error('FakeGateway: malformed webhook payload');
    }
    return {
      gatewayEventId: String(payload.gatewayEventId),
      gatewayIntentId: String(payload.gatewayIntentId),
      gatewayTransactionId: payload.gatewayTransactionId ? String(payload.gatewayTransactionId) : null,
      orderId: payload.orderId ? String(payload.orderId) : null,
      eventType: String(payload.eventType || 'payment.updated'),
      status: String(payload.status || 'pending'),
      amountPiasters: payload.amountPiasters !== undefined ? Number(payload.amountPiasters) : undefined,
      gatewayFeePiasters:
        payload.gatewayFeePiasters !== undefined ? Number(payload.gatewayFeePiasters) : undefined,
      occurredAt: payload.occurredAt || new Date().toISOString(),
      raw: payload,
    };
  }
}
