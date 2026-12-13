const VALID_REFUND_FEE_BEARERS = new Set(['cupback', 'cafe', 'gateway']);

const DEFAULT_GATEWAY_CONTRACTS = Object.freeze({
  default: Object.freeze({
    refundFeeBearer: 'cupback',
  }),
});

export const LEDGER_ACCOUNTS = Object.freeze({
  GATEWAY_CLEARING: 'gateway_clearing',
  CUPBACK_REVENUE: 'cupback_revenue',
  CAFE_PAYABLE: 'cafe_payable',
  CUPBACK_GATEWAY_FEE_EXPENSE: 'cupback_gateway_fee_expense',
});

export const PAYMENT_STATUS_RANK = Object.freeze({
  pending: 1,
  authorized: 2,
  failed: 2,
  cancelled: 2,
  paid: 3,
  partially_refunded: 4,
  refunded: 5,
});

/**
 * Resolves per-gateway contract terms (e.g. who bears the original gateway fee
 * on a refund). Reads from `PAYMENT_GATEWAY_CONTRACTS_JSON` env var, falling
 * back to per-gateway defaults and finally `cupback` as the default bearer.
 *
 * @param {string} gatewayName
 * @param {object} [overrides]
 * @returns {{ gatewayName: string, refundFeeBearer: 'cupback'|'cafe'|'gateway' }}
 */
export function getGatewayContractConfig(gatewayName, overrides = {}) {
  let envContracts = {};
  const rawEnv = process.env.PAYMENT_GATEWAY_CONTRACTS_JSON;
  if (rawEnv && rawEnv.trim()) {
    try {
      const parsed = JSON.parse(rawEnv);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        envContracts = parsed;
      }
    } catch {
      throw new Error('Invalid PAYMENT_GATEWAY_CONTRACTS_JSON configuration');
    }
  }

  const base = DEFAULT_GATEWAY_CONTRACTS[gatewayName] || DEFAULT_GATEWAY_CONTRACTS.default;
  const fromEnv = envContracts[gatewayName] || {};
  const merged = {
    ...base,
    ...fromEnv,
    ...overrides,
  };

  const bearer = String(merged.refundFeeBearer || 'cupback').toLowerCase();
  if (!VALID_REFUND_FEE_BEARERS.has(bearer)) {
    throw new Error(`Unsupported refundFeeBearer "${bearer}" for gateway "${gatewayName}"`);
  }

  return {
    gatewayName,
    refundFeeBearer: bearer,
  };
}

/**
 * Abstract PaymentGateway interface.
 * Concrete providers (and test FakeGateway) must implement all four methods.
 */
export class PaymentGateway {
  constructor(name) {
    if (!name || typeof name !== 'string') {
      throw new Error('PaymentGateway requires a non-empty gateway name');
    }
    this.name = name;
  }

  // eslint-disable-next-line no-unused-vars
  async createIntent(_params) {
    throw new Error(`${this.constructor.name}.createIntent() is not implemented`);
  }

  // eslint-disable-next-line no-unused-vars
  async refund(_params) {
    throw new Error(`${this.constructor.name}.refund() is not implemented`);
  }

  // eslint-disable-next-line no-unused-vars
  async fetchSettlement(_params) {
    throw new Error(`${this.constructor.name}.fetchSettlement() is not implemented`);
  }

  // eslint-disable-next-line no-unused-vars
  parseWebhook(_rawPayload, _headers = {}) {
    throw new Error(`${this.constructor.name}.parseWebhook() is not implemented`);
  }
}

/**
 * Validates that a gateway object implements the PaymentGateway contract.
 *
 * @param {unknown} gateway
 * @returns {PaymentGateway}
 */
export function assertPaymentGateway(gateway) {
  const required = ['createIntent', 'refund', 'fetchSettlement', 'parseWebhook'];
  if (!gateway || typeof gateway !== 'object' || typeof gateway.name !== 'string') {
    throw new TypeError('Invalid PaymentGateway instance: missing name');
  }
  for (const method of required) {
    if (typeof gateway[method] !== 'function') {
      throw new TypeError(`Invalid PaymentGateway "${gateway.name}": missing ${method}()`);
    }
  }
  return gateway;
}
