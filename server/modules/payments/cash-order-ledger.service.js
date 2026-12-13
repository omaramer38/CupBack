import { randomUUID } from 'node:crypto';

export const CASH_LEDGER_ACCOUNTS = Object.freeze({
  CAFE_RECEIVABLE: 'cafe_receivable',
  CUPBACK_REVENUE: 'cupback_revenue',
});

/**
 * Records balanced double-entry ledger rows when a cash order completes (`done`).
 * Because the cafe collected the cash directly, CupBack's commission is recorded as
 * a receivable from the cafe (`cafe_receivable` +commission, `cupback_revenue` -commission),
 * never touching any payment gateway or `gateway_clearing`.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {object} params
 * @returns {Promise<{ created: boolean, commissionPiasters: number }>}
 */
export async function recordCashOrderCompletionLedger(tx, {
  orderId,
  cafeId,
  subtotalPiasters = 0,
  totalPiasters = 0,
}) {
  const safeOrderId = String(orderId || '');
  const safeCafeId = String(cafeId || '');
  const gatewayName = 'cash';
  const gatewayTransactionId = `cash:${safeOrderId}`;
  const gatewayEventId = `cash_completed:${safeOrderId}`;

  const existing = await tx.$queryRawUnsafe(
    `SELECT 1 FROM ledger_entries WHERE order_id = $1 AND gateway_name = $2 AND gateway_event_id = $3 LIMIT 1`,
    safeOrderId,
    gatewayName,
    gatewayEventId,
  );
  if (existing.length > 0) {
    return { created: false, commissionPiasters: 0 };
  }

  const contracts = await tx.$queryRawUnsafe(
    `SELECT commission_bps, fixed_fee_per_order_piasters
     FROM cafe_billing_contracts
     WHERE cafe_id = $1 AND (effective_to IS NULL OR effective_to >= CURRENT_DATE)
     ORDER BY updated_at DESC NULLS LAST, created_at DESC
     LIMIT 1`,
    safeCafeId,
  ).catch(() => []);

  const contract = contracts[0] || { commission_bps: 0, fixed_fee_per_order_piasters: 0 };
  const safeSubtotal = Math.max(0, Math.round(Number(subtotalPiasters || 0)));
  const safeTotal = Math.max(0, Math.round(Number(totalPiasters || 0)));
  const bps = Math.max(0, Number(contract.commission_bps ?? 0));
  const fixedPiasters = Math.max(0, Number(contract.fixed_fee_per_order_piasters ?? 0));
  const commissionPiasters = Math.round((safeSubtotal * bps) / 10_000) + fixedPiasters;

  const metadata = JSON.stringify({
    paymentType: 'cash',
    collectedBy: 'cafe',
    subtotalPiasters: safeSubtotal,
    totalPiasters: safeTotal,
    commissionPiasters,
    commissionBps: bps,
    fixedFeePiasters: fixedPiasters,
  });

  await tx.$executeRawUnsafe(
    `INSERT INTO ledger_entries
       (id, order_id, cafe_id, payment_intent_id, refund_id, entry_type, account,
        amount_piasters, currency, gateway_name, gateway_transaction_id, gateway_event_id, metadata, created_at)
     VALUES
       ($1, $2, $3, NULL, NULL, 'cash_commission_receivable', $4, $5, 'EGP', $6, $7, $8, $9::jsonb, NOW()),
       ($10, $2, $3, NULL, NULL, 'cupback_commission', $11, $12, 'EGP', $6, $7, $8, $9::jsonb, NOW())`,
    randomUUID(),
    safeOrderId,
    safeCafeId,
    CASH_LEDGER_ACCOUNTS.CAFE_RECEIVABLE,
    BigInt(commissionPiasters),
    gatewayName,
    gatewayTransactionId,
    gatewayEventId,
    metadata,
    randomUUID(),
    CASH_LEDGER_ACCOUNTS.CUPBACK_REVENUE,
    BigInt(-commissionPiasters),
  );

  return { created: true, commissionPiasters };
}
