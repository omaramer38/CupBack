import {
  LEDGER_ACCOUNTS,
  PAYMENT_STATUS_RANK,
  assertPaymentGateway,
  getGatewayContractConfig,
} from './payment-gateway.interface.js';

function assertSafeNonNegativeInt(value, fieldName) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${fieldName} must be a non-negative safe integer in piasters`);
  }
  return value;
}

function assertSafePositiveInt(value, fieldName) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${fieldName} must be a positive safe integer in piasters`);
  }
  return value;
}

function toSafeNumber(value) {
  return typeof value === 'bigint' ? Number(value) : Number(value || 0);
}

function serializeIntent(row) {
  if (!row) return null;
  return {
    id: row.id,
    orderId: row.orderId,
    idempotencyKey: row.idempotencyKey,
    gatewayName: row.gatewayName,
    gatewayIntentId: row.gatewayIntentId,
    gatewayTransactionId: row.gatewayTransactionId || null,
    amountPiasters: toSafeNumber(row.amountPiasters),
    itemsSubtotalPiasters: toSafeNumber(row.itemsSubtotalPiasters),
    deliveryFeePiasters: toSafeNumber(row.deliveryFeePiasters),
    commissionPiasters: toSafeNumber(row.commissionPiasters),
    gatewayFeePiasters: toSafeNumber(row.gatewayFeePiasters),
    refundedPiasters: toSafeNumber(row.refundedPiasters),
    currency: row.currency,
    status: row.status,
    metadata: row.metadata || {},
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function serializeLedgerRow(row) {
  return {
    id: row.id,
    orderId: row.orderId,
    cafeId: row.cafeId,
    paymentIntentId: row.paymentIntentId,
    refundId: row.refundId || null,
    entryType: row.entryType,
    account: row.account,
    amountPiasters: toSafeNumber(row.amountPiasters),
    currency: row.currency,
    gatewayName: row.gatewayName,
    gatewayTransactionId: row.gatewayTransactionId,
    gatewayEventId: row.gatewayEventId,
    metadata: row.metadata || {},
    createdAt: row.createdAt,
  };
}

function computeStatusRank(status) {
  return PAYMENT_STATUS_RANK[String(status || '').toLowerCase()] || 0;
}

async function hasCafeOrderRecordsTable(db) {
  const rows = await db.$queryRaw`
    SELECT to_regclass('public.cafe_order_records')::text AS tbl
  `;
  return Boolean(rows[0]?.tbl);
}

async function resolveOrderCafeContext(db, orderId) {
  const orderRow = await db.order.findUnique({ where: { id: orderId } });
  if (orderRow?.cafeId) {
    return { cafeId: orderRow.cafeId, orderRow, orderRecord: null };
  }

  const hasRecordsTable = await hasCafeOrderRecordsTable(db);
  const orderRecord = hasRecordsTable
    ? await db.cafeOrderRecord.findUnique({ where: { id: orderId } })
    : null;
  if (orderRecord?.cafeId) {
    return { cafeId: orderRecord.cafeId, orderRow: null, orderRecord };
  }

  throw new Error(`Cannot post payment ledger entries without a cafe for orderId=${orderId}`);
}

/**
 * Creates (or idempotently returns) a PaymentIntent for an order.
 * Protects against double-tap Pay with (orderId, idempotencyKey) uniqueness
 * and rejects creating a second active/paid intent for an already-paid order.
 */
export async function createPaymentIntent({
  prisma,
  gateway,
  orderId,
  idempotencyKey,
  itemsSubtotalPiasters,
  deliveryFeePiasters = 0,
  commissionPiasters,
  currency = 'EGP',
  metadata = {},
}) {
  assertPaymentGateway(gateway);
  if (!orderId || typeof orderId !== 'string') {
    throw new Error('orderId is required');
  }
  if (!idempotencyKey || typeof idempotencyKey !== 'string') {
    throw new Error('idempotencyKey is required');
  }

  const subtotal = assertSafeNonNegativeInt(itemsSubtotalPiasters, 'itemsSubtotalPiasters');
  const delivery = assertSafeNonNegativeInt(deliveryFeePiasters, 'deliveryFeePiasters');
  const commission = assertSafeNonNegativeInt(commissionPiasters, 'commissionPiasters');
  if (commission > subtotal) {
    throw new RangeError('commissionPiasters cannot exceed itemsSubtotalPiasters');
  }
  const gross = assertSafePositiveInt(subtotal + delivery, 'amountPiasters');

  const existingByKey = await prisma.paymentIntent.findUnique({
    where: {
      uq_payment_intent_order_idempotency: { orderId, idempotencyKey },
    },
  });
  if (existingByKey) {
    return { intent: serializeIntent(existingByKey), created: false };
  }

  // If the customer already has an open or paid intent on this order (e.g. pressed Pay twice
  // without reusing the client key, or after a paid intent exists), return it instead of double-charging.
  const existingForOrder = await prisma.paymentIntent.findFirst({
    where: {
      orderId,
      status: { in: ['pending', 'authorized', 'paid', 'partially_refunded', 'refunded'] },
    },
    orderBy: { createdAt: 'asc' },
  });
  if (existingForOrder) {
    return { intent: serializeIntent(existingForOrder), created: false };
  }

  const gwIntent = await gateway.createIntent({
    orderId,
    idempotencyKey,
    amountPiasters: gross,
    currency,
    metadata,
  });

  try {
    const created = await prisma.paymentIntent.create({
      data: {
        orderId,
        idempotencyKey,
        gatewayName: gateway.name,
        gatewayIntentId: gwIntent.gatewayIntentId,
        gatewayTransactionId: gwIntent.gatewayTransactionId || null,
        amountPiasters: BigInt(gross),
        itemsSubtotalPiasters: BigInt(subtotal),
        deliveryFeePiasters: BigInt(delivery),
        commissionPiasters: BigInt(commission),
        gatewayFeePiasters: BigInt(gwIntent.gatewayFeePiasters || 0),
        currency,
        status: gwIntent.status || 'pending',
        metadata,
      },
    });
    return { intent: serializeIntent(created), created: true };
  } catch (error) {
    if (error?.code === 'P2002') {
      const winner = await prisma.paymentIntent.findUnique({
        where: {
          uq_payment_intent_order_idempotency: { orderId, idempotencyKey },
        },
      });
      if (winner) {
        return { intent: serializeIntent(winner), created: false };
      }
    }
    throw error;
  }
}

/**
 * Builds the balanced double-entry rows for a paid order.
 * Every row stores gatewayTransactionId and gatewayEventId, and the sum of
 * amountPiasters across all rows is strictly 0.
 */
function buildPaidOrderLedgerRows({
  intent,
  cafeId,
  gatewayTransactionId,
  gatewayEventId,
  gatewayFeePiasters,
}) {
  const gross = toSafeNumber(intent.amountPiasters);
  const itemsSubtotal = toSafeNumber(intent.itemsSubtotalPiasters);
  const deliveryFee = toSafeNumber(intent.deliveryFeePiasters);
  const commission = toSafeNumber(intent.commissionPiasters);
  const cafePayable = itemsSubtotal - commission + deliveryFee;
  const gwFee = assertSafeNonNegativeInt(gatewayFeePiasters, 'gatewayFeePiasters');

  const common = {
    orderId: intent.orderId,
    cafeId,
    paymentIntentId: intent.id,
    refundId: null,
    currency: intent.currency,
    gatewayName: intent.gatewayName,
    gatewayTransactionId,
    gatewayEventId,
  };

  const rows = [
    {
      ...common,
      entryType: 'customer_payment_received',
      account: LEDGER_ACCOUNTS.GATEWAY_CLEARING,
      amountPiasters: BigInt(gross),
      metadata: { itemsSubtotalPiasters: itemsSubtotal, deliveryFeePiasters: deliveryFee },
    },
    {
      ...common,
      entryType: 'cupback_commission',
      account: LEDGER_ACCOUNTS.CUPBACK_REVENUE,
      amountPiasters: BigInt(-commission),
      metadata: { commissionBasePiasters: itemsSubtotal, excludesDeliveryFee: true },
    },
    {
      ...common,
      entryType: 'cafe_payable',
      account: LEDGER_ACCOUNTS.CAFE_PAYABLE,
      amountPiasters: BigInt(-cafePayable),
      metadata: { itemsSubtotalPiasters: itemsSubtotal, commissionPiasters: commission, deliveryFeePiasters: deliveryFee },
    },
  ];

  if (gwFee > 0) {
    rows.push(
      {
        ...common,
        entryType: 'gateway_fee',
        account: LEDGER_ACCOUNTS.CUPBACK_GATEWAY_FEE_EXPENSE,
        amountPiasters: BigInt(gwFee),
        metadata: { borneBy: 'cupback', deductedFromCafePayable: false },
      },
      {
        ...common,
        entryType: 'gateway_fee_clearing',
        account: LEDGER_ACCOUNTS.GATEWAY_CLEARING,
        amountPiasters: BigInt(-gwFee),
        metadata: { borneBy: 'cupback' },
      },
    );
  }

  return rows;
}

/**
 * Processes an incoming gateway webhook idempotently and enforces monotonic
 * state transitions so late or out-of-order events never move an order backwards.
 */
export async function processPaymentWebhook({
  prisma,
  gateway,
  rawPayload,
  headers = {},
}) {
  assertPaymentGateway(gateway);
  const event = gateway.parseWebhook(rawPayload, headers);
  const occurredAt = event.occurredAt ? new Date(event.occurredAt) : new Date();

  return prisma.$transaction(async (tx) => {
    const existingEvent = await tx.paymentWebhookEvent.findUnique({
      where: {
        uq_payment_webhook_gateway_event: {
          gatewayName: gateway.name,
          gatewayEventId: event.gatewayEventId,
        },
      },
    });
    if (existingEvent) {
      return {
        duplicate: true,
        applied: false,
        processingResult: 'duplicate',
        gatewayEventId: event.gatewayEventId,
      };
    }

    const lockedRows = await tx.$queryRaw`
      SELECT *
      FROM "payment_intents"
      WHERE "gateway_name" = ${gateway.name}
        AND "gateway_intent_id" = ${event.gatewayIntentId}
      FOR UPDATE
    `;
    const locked = lockedRows[0];
    if (!locked) {
      throw new Error(
        `PaymentIntent not found for gateway=${gateway.name} gatewayIntentId=${event.gatewayIntentId}`,
      );
    }

    const intent = {
      id: locked.id,
      orderId: locked.order_id,
      idempotencyKey: locked.idempotency_key,
      gatewayName: locked.gateway_name,
      gatewayIntentId: locked.gateway_intent_id,
      gatewayTransactionId: locked.gateway_transaction_id,
      amountPiasters: locked.amount_piasters,
      itemsSubtotalPiasters: locked.items_subtotal_piasters,
      deliveryFeePiasters: locked.delivery_fee_piasters,
      commissionPiasters: locked.commission_piasters,
      gatewayFeePiasters: locked.gateway_fee_piasters,
      refundedPiasters: locked.refunded_piasters,
      currency: locked.currency,
      status: locked.status,
    };

    const currentRank = computeStatusRank(intent.status);
    const incomingStatus = String(event.status || '').toLowerCase();
    const incomingRank = computeStatusRank(incomingStatus);

    const isBackwards = incomingRank < currentRank;
    const isDuplicateTerminalSameRank =
      currentRank >= PAYMENT_STATUS_RANK.paid &&
      incomingRank === PAYMENT_STATUS_RANK.paid;
    const isFailedAfterPaid =
      currentRank >= PAYMENT_STATUS_RANK.paid &&
      (incomingStatus === 'failed' || incomingStatus === 'cancelled' || incomingStatus === 'authorized' || incomingStatus === 'pending');

    if (isBackwards || isDuplicateTerminalSameRank || isFailedAfterPaid) {
      await tx.paymentWebhookEvent.create({
        data: {
          gatewayName: gateway.name,
          gatewayEventId: event.gatewayEventId,
          gatewayTransactionId: event.gatewayTransactionId || intent.gatewayTransactionId || null,
          gatewayIntentId: event.gatewayIntentId,
          eventType: event.eventType,
          occurredAt,
          payload: event.raw ?? rawPayload,
          processingResult: 'ignored_out_of_order',
        },
      });
      return {
        duplicate: false,
        applied: false,
        ignoredOutOfOrder: true,
        processingResult: 'ignored_out_of_order',
        currentStatus: intent.status,
        gatewayEventId: event.gatewayEventId,
      };
    }

    const gwTxId = event.gatewayTransactionId || intent.gatewayTransactionId || event.gatewayIntentId;
    if (incomingStatus === 'paid') {
      const postedTransaction = await tx.ledgerEntry.findFirst({
        where: {
          gatewayName: gateway.name,
          gatewayTransactionId: gwTxId,
          entryType: 'customer_payment_received',
        },
        select: { id: true, orderId: true },
      });
      if (postedTransaction) {
        await tx.paymentWebhookEvent.create({
          data: {
            gatewayName: gateway.name,
            gatewayEventId: event.gatewayEventId,
            gatewayTransactionId: gwTxId,
            gatewayIntentId: event.gatewayIntentId,
            eventType: event.eventType,
            occurredAt,
            payload: event.raw ?? rawPayload,
            processingResult: 'duplicate_transaction',
          },
        });
        const duplicateIntent = postedTransaction.orderId === intent.orderId
          ? await tx.paymentIntent.update({
              where: { id: intent.id },
              data: { status: 'paid', gatewayTransactionId: gwTxId },
            })
          : intent;
        return {
          duplicate: true,
          applied: false,
          transactionAlreadyPosted: true,
          processingResult: 'duplicate_transaction',
          intent: serializeIntent(duplicateIntent),
          gatewayEventId: event.gatewayEventId,
        };
      }
    }

    try {
      await tx.paymentWebhookEvent.create({
        data: {
          gatewayName: gateway.name,
          gatewayEventId: event.gatewayEventId,
          gatewayTransactionId: event.gatewayTransactionId || null,
          gatewayIntentId: event.gatewayIntentId,
          eventType: event.eventType,
          occurredAt,
          payload: event.raw ?? rawPayload,
          processingResult: 'applied',
        },
      });
    } catch (error) {
      if (error?.code === 'P2002') {
        return {
          duplicate: true,
          applied: false,
          processingResult: 'duplicate',
          gatewayEventId: event.gatewayEventId,
        };
      }
      throw error;
    }

    if (incomingStatus === 'paid') {
      const gwFee =
        event.gatewayFeePiasters !== undefined && event.gatewayFeePiasters !== null
          ? assertSafeNonNegativeInt(event.gatewayFeePiasters, 'gatewayFeePiasters')
          : toSafeNumber(intent.gatewayFeePiasters);

      const { cafeId, orderRow, orderRecord } = await resolveOrderCafeContext(
        tx,
        intent.orderId,
      );
      const ledgerRows = buildPaidOrderLedgerRows({
        intent,
        cafeId,
        gatewayTransactionId: gwTxId,
        gatewayEventId: event.gatewayEventId,
        gatewayFeePiasters: gwFee,
      });
      const insertResult = await tx.ledgerEntry.createMany({
        data: ledgerRows,
        skipDuplicates: true,
      });
      if (insertResult.count === 0) {
        await tx.paymentWebhookEvent.update({
          where: {
            uq_payment_webhook_gateway_event: {
              gatewayName: gateway.name,
              gatewayEventId: event.gatewayEventId,
            },
          },
          data: { processingResult: 'duplicate_transaction' },
        });
        const existingPosting = await tx.ledgerEntry.findFirst({
          where: {
            gatewayName: gateway.name,
            gatewayTransactionId: gwTxId,
            entryType: 'customer_payment_received',
          },
          select: { orderId: true },
        });
        const duplicateIntent = existingPosting?.orderId === intent.orderId
          ? await tx.paymentIntent.update({
              where: { id: intent.id },
              data: { status: 'paid', gatewayTransactionId: gwTxId },
            })
          : intent;
        return {
          duplicate: true,
          applied: false,
          transactionAlreadyPosted: true,
          processingResult: 'duplicate_transaction',
          intent: serializeIntent(duplicateIntent),
          gatewayEventId: event.gatewayEventId,
        };
      }
      if (insertResult.count !== ledgerRows.length) {
        throw new Error(`Incomplete ledger posting for gateway transaction ${gwTxId}`);
      }
      const updatedIntent = await tx.paymentIntent.update({
        where: { id: intent.id },
        data: {
          status: 'paid',
          gatewayTransactionId: gwTxId,
          gatewayFeePiasters: BigInt(gwFee),
        },
      });

      // Update Order / CafeOrderRecord + emit OutboxEvent if an order record exists for this orderId.
      if (orderRow && orderRow.status === 'pending_payment') {
        await tx.order.update({
          where: { id: intent.orderId },
          data: { status: 'pending', updatedAt: new Date() },
        });
      }

      if (orderRecord) {
        const nextState = orderRecord.state === 'pending_payment' ? 'pending' : orderRecord.state;
        const nextMeta = {
          ...(orderRecord.metadata && typeof orderRecord.metadata === 'object' ? orderRecord.metadata : {}),
          paymentStatus: 'paid',
          gatewayName: gateway.name,
          gatewayTransactionId: gwTxId,
        };
        await tx.cafeOrderRecord.update({
          where: { id: intent.orderId },
          data: { state: nextState, metadata: nextMeta },
        });
        await tx.outboxEvent.create({
          data: {
            eventType: 'payment.confirmed',
            aggregateId: intent.orderId,
            priority: 10,
            payload: {
              orderId: intent.orderId,
              cafeId: orderRecord.cafeId,
              paymentIntentId: intent.id,
              gatewayTransactionId: gwTxId,
              amountPiasters: toSafeNumber(intent.amountPiasters),
              paymentStatus: 'paid',
            },
          },
        });
      } else if (orderRow) {
        await tx.outboxEvent.create({
          data: {
            eventType: 'payment.confirmed',
            aggregateId: intent.orderId,
            priority: 10,
            payload: {
              orderId: intent.orderId,
              cafeId: orderRow.cafeId,
              paymentIntentId: intent.id,
              gatewayTransactionId: gwTxId,
              amountPiasters: toSafeNumber(intent.amountPiasters),
              paymentStatus: 'paid',
            },
          },
        });
      }

      return {
        duplicate: false,
        applied: true,
        processingResult: 'applied',
        intent: serializeIntent(updatedIntent),
        ledgerEntriesWritten: ledgerRows.length,
        gatewayEventId: event.gatewayEventId,
      };
    }

    const updatedIntent = await tx.paymentIntent.update({
      where: { id: intent.id },
      data: {
        status: incomingStatus,
        gatewayTransactionId: gwTxId,
      },
    });

    return {
      duplicate: false,
      applied: true,
      processingResult: 'applied',
      intent: serializeIntent(updatedIntent),
      ledgerEntriesWritten: 0,
      gatewayEventId: event.gatewayEventId,
    };
  });
}

/**
 * Refunds all or part of a paid order, reversing commission proportionally and
 * applying the per-gateway contract term for who bears the original gateway fee.
 */
export async function refundOrderPayment({
  prisma,
  gateway,
  orderId,
  refundAmountPiasters,
  refundedItemsPiasters = null,
  reason = 'refund',
  idempotencyKey,
  contractOverrides = {},
}) {
  assertPaymentGateway(gateway);
  if (!orderId) throw new Error('orderId is required');
  if (!idempotencyKey) throw new Error('idempotencyKey is required');
  const refundAmount = assertSafePositiveInt(refundAmountPiasters, 'refundAmountPiasters');

  const existingRefundEventId = `refund:${idempotencyKey}`;
  const existingLedgerForKey = await prisma.ledgerEntry.findFirst({
    where: {
      orderId,
      gatewayEventId: existingRefundEventId,
    },
  });
  if (existingLedgerForKey) {
    const existingIntent = await prisma.paymentIntent.findFirst({ where: { orderId } });
    return {
      duplicate: true,
      intent: serializeIntent(existingIntent),
      refundAmountPiasters: refundAmount,
    };
  }

  return prisma.$transaction(async (tx) => {
    const lockedRows = await tx.$queryRaw`
      SELECT *
      FROM "payment_intents"
      WHERE "order_id" = ${orderId}
      ORDER BY "created_at" ASC
      LIMIT 1
      FOR UPDATE
    `;
    const locked = lockedRows[0];
    if (!locked) {
      throw new Error(`PaymentIntent not found for orderId=${orderId}`);
    }
    if (locked.status !== 'paid' && locked.status !== 'partially_refunded') {
      throw new Error(`Cannot refund order ${orderId} in status=${locked.status}`);
    }

    const gross = toSafeNumber(locked.amount_piasters);
    const alreadyRefunded = toSafeNumber(locked.refunded_piasters);
    const remainingRefundable = gross - alreadyRefunded;
    if (refundAmount > remainingRefundable) {
      throw new RangeError(
        `Refund amount ${refundAmount} exceeds remaining refundable ${remainingRefundable}`,
      );
    }

    const itemsSubtotal = toSafeNumber(locked.items_subtotal_piasters);
    const originalCommission = toSafeNumber(locked.commission_piasters);
    const originalGatewayFee = toSafeNumber(locked.gateway_fee_piasters);

    const priorRefundAgg = await tx.$queryRaw`
      SELECT
        COALESCE(SUM(CASE WHEN "entry_type" = 'refund_cupback_commission' THEN "amount_piasters" ELSE 0 END), 0) AS reversed_commission,
        COALESCE(SUM(CASE WHEN "entry_type" = 'refund_cafe_payable' THEN "amount_piasters" ELSE 0 END), 0) AS reversed_cafe_payable
      FROM "ledger_entries"
      WHERE "order_id" = ${orderId}
    `;
    const alreadyReversedCommission = toSafeNumber(priorRefundAgg[0]?.reversed_commission || 0);
    const remainingCommission = Math.max(0, originalCommission - alreadyReversedCommission);

    const isFullRemainingRefund = refundAmount === remainingRefundable;
    let reversedCommission;
    if (isFullRemainingRefund) {
      reversedCommission = remainingCommission;
    } else {
      const basisItems =
        refundedItemsPiasters !== null && refundedItemsPiasters !== undefined
          ? assertSafeNonNegativeInt(refundedItemsPiasters, 'refundedItemsPiasters')
          : refundAmount;
      const proportional =
        itemsSubtotal > 0
          ? Math.round((originalCommission * basisItems) / itemsSubtotal)
          : 0;
      reversedCommission = Math.min(remainingCommission, proportional);
    }

    const cafePayableReduction = refundAmount - reversedCommission;

    const { cafeId, orderRow, orderRecord } = await resolveOrderCafeContext(tx, orderId);

    const gwRefund = await gateway.refund({
      gatewayIntentId: locked.gateway_intent_id,
      gatewayTransactionId: locked.gateway_transaction_id,
      amountPiasters: refundAmount,
      reason,
      idempotencyKey,
    });

    const gatewayTransactionId =
      gwRefund.gatewayTransactionId || locked.gateway_transaction_id || locked.gateway_intent_id;
    const gatewayEventId = gwRefund.gatewayEventId || existingRefundEventId;
    const refundId = gwRefund.gatewayRefundId || `rf_${idempotencyKey}`;

    const common = {
      orderId,
      cafeId,
      paymentIntentId: locked.id,
      refundId,
      currency: locked.currency,
      gatewayName: locked.gateway_name,
      gatewayTransactionId,
      gatewayEventId,
    };

    const ledgerRows = [
      {
        ...common,
        entryType: 'refund_customer_payment',
        account: LEDGER_ACCOUNTS.GATEWAY_CLEARING,
        amountPiasters: BigInt(-refundAmount),
        metadata: { reason, isFullRemainingRefund },
      },
      {
        ...common,
        entryType: 'refund_cupback_commission',
        account: LEDGER_ACCOUNTS.CUPBACK_REVENUE,
        amountPiasters: BigInt(reversedCommission),
        metadata: { reason, proportional: !isFullRemainingRefund },
      },
      {
        ...common,
        entryType: 'refund_cafe_payable',
        account: LEDGER_ACCOUNTS.CAFE_PAYABLE,
        amountPiasters: BigInt(cafePayableReduction),
        metadata: { reason },
      },
    ];

    const contract = getGatewayContractConfig(locked.gateway_name, contractOverrides);
    const feeShare =
      originalGatewayFee > 0
        ? isFullRemainingRefund
          ? originalGatewayFee - Math.round((originalGatewayFee * alreadyRefunded) / gross)
          : Math.round((originalGatewayFee * refundAmount) / gross)
        : 0;

    if (feeShare > 0 && contract.refundFeeBearer === 'cafe') {
      ledgerRows.push(
        {
          ...common,
          entryType: 'refund_gateway_fee_recovery',
          account: LEDGER_ACCOUNTS.CAFE_PAYABLE,
          amountPiasters: BigInt(feeShare),
          metadata: { refundFeeBearer: 'cafe' },
        },
        {
          ...common,
          entryType: 'refund_gateway_fee_recovery_offset',
          account: LEDGER_ACCOUNTS.CUPBACK_GATEWAY_FEE_EXPENSE,
          amountPiasters: BigInt(-feeShare),
          metadata: { refundFeeBearer: 'cafe' },
        },
      );
    } else if (feeShare > 0 && contract.refundFeeBearer === 'gateway') {
      ledgerRows.push(
        {
          ...common,
          entryType: 'refund_gateway_fee_reversal',
          account: LEDGER_ACCOUNTS.GATEWAY_CLEARING,
          amountPiasters: BigInt(feeShare),
          metadata: { refundFeeBearer: 'gateway' },
        },
        {
          ...common,
          entryType: 'refund_gateway_fee_reversal_offset',
          account: LEDGER_ACCOUNTS.CUPBACK_GATEWAY_FEE_EXPENSE,
          amountPiasters: BigInt(-feeShare),
          metadata: { refundFeeBearer: 'gateway' },
        },
      );
    }

    await tx.ledgerEntry.createMany({ data: ledgerRows });

    const nextRefunded = alreadyRefunded + refundAmount;
    const nextStatus = nextRefunded >= gross ? 'refunded' : 'partially_refunded';

    const updatedIntent = await tx.paymentIntent.update({
      where: { id: locked.id },
      data: {
        refundedPiasters: BigInt(nextRefunded),
        status: nextStatus,
      },
    });

    if (nextStatus === 'refunded') {
      if (orderRow && orderRow.status !== 'cancelled') {
        await tx.order.update({
          where: { id: orderId },
          data: { status: 'cancelled', updatedAt: new Date() },
        });
      }
    }

    if (orderRecord) {
      const nextMeta = {
        ...(orderRecord.metadata && typeof orderRecord.metadata === 'object' ? orderRecord.metadata : {}),
        paymentStatus: nextStatus,
        refundedPiasters: nextRefunded,
      };
      await tx.cafeOrderRecord.update({
        where: { id: orderId },
        data: {
          state: nextStatus === 'refunded' ? 'cancelled' : orderRecord.state,
          metadata: nextMeta,
        },
      });
    }

    return {
      duplicate: false,
      intent: serializeIntent(updatedIntent),
      refundId,
      refundFeeBearer: contract.refundFeeBearer,
      reversedCommissionPiasters: reversedCommission,
      cafePayableReductionPiasters: cafePayableReduction,
      ledgerEntriesWritten: ledgerRows.length,
    };
  });
}

/**
 * Recovers full payment + ledger state for an order (used on app reopen after
 * dropped connection).
 */
export async function getOrderPaymentState({ prisma, orderId }) {
  const hasRecordsTable = await hasCafeOrderRecordsTable(prisma);
  const [intent, orderRow, orderRecord, entries] = await Promise.all([
    prisma.paymentIntent.findFirst({
      where: { orderId },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.order.findUnique({ where: { id: orderId } }),
    hasRecordsTable
      ? prisma.cafeOrderRecord.findUnique({ where: { id: orderId } })
      : Promise.resolve(null),
    prisma.ledgerEntry.findMany({
      where: { orderId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }),
  ]);

  let ledgerSumPiasters = 0;
  let cafePayableNetPiasters = 0;
  let cupbackCommissionNetPiasters = 0;
  let gatewayFeeExpenseNetPiasters = 0;
  let gatewayClearingNetPiasters = 0;

  for (const row of entries) {
    const amt = toSafeNumber(row.amountPiasters);
    ledgerSumPiasters += amt;
    if (row.account === LEDGER_ACCOUNTS.CAFE_PAYABLE) cafePayableNetPiasters += amt;
    if (row.account === LEDGER_ACCOUNTS.CUPBACK_REVENUE) cupbackCommissionNetPiasters += amt;
    if (row.account === LEDGER_ACCOUNTS.CUPBACK_GATEWAY_FEE_EXPENSE) gatewayFeeExpenseNetPiasters += amt;
    if (row.account === LEDGER_ACCOUNTS.GATEWAY_CLEARING) gatewayClearingNetPiasters += amt;
  }

  return {
    orderId,
    paymentIntent: serializeIntent(intent),
    orderState: orderRecord?.state || orderRow?.status || null,
    orderMetadataPaymentStatus: orderRecord?.metadata?.paymentStatus || intent?.status || null,
    summary: {
      ledgerSumPiasters,
      cafePayableOwedPiasters: cafePayableNetPiasters === 0 ? 0 : -cafePayableNetPiasters,
      cupbackCommissionEarnedPiasters:
        cupbackCommissionNetPiasters === 0 ? 0 : -cupbackCommissionNetPiasters,
      gatewayFeeBornePiasters: gatewayFeeExpenseNetPiasters,
      gatewayClearingNetPiasters,
    },
    ledgerEntries: entries.map(serializeLedgerRow),
  };
}

/**
 * Reconciles pending/authorized PaymentIntents against gateway settlement data
 * so no paid order remains pending if a webhook was missed.
 */
export async function reconcilePendingPayments({ prisma, gateway, limit = 100 }) {
  assertPaymentGateway(gateway);
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 100));

  const pendingIntents = await prisma.paymentIntent.findMany({
    where: {
      gatewayName: gateway.name,
      status: { in: ['pending', 'authorized'] },
    },
    orderBy: { createdAt: 'asc' },
    take: safeLimit,
  });

  if (pendingIntents.length === 0) {
    return { checkedCount: 0, resolvedCount: 0, resolvedOrderIds: [] };
  }

  const settlement = await gateway.fetchSettlement({
    gatewayIntentIds: pendingIntents.map((item) => item.gatewayIntentId),
  });
  const byIntentId = new Map(
    (settlement.transactions || []).map((tx) => [tx.gatewayIntentId, tx]),
  );

  const resolvedOrderIds = [];
  for (const intent of pendingIntents) {
    const tx = byIntentId.get(intent.gatewayIntentId);
    if (!tx) continue;
    const status = String(tx.status || '').toLowerCase();
    if (status === 'paid' || status === 'succeeded') {
      const res = await processPaymentWebhook({
        prisma,
        gateway,
        rawPayload: {
          gatewayEventId: `reconcile:${tx.gatewayTransactionId || intent.gatewayIntentId}`,
          gatewayIntentId: intent.gatewayIntentId,
          gatewayTransactionId: tx.gatewayTransactionId,
          orderId: intent.orderId,
          eventType: 'payment.succeeded',
          status: 'paid',
          amountPiasters: tx.grossPiasters ?? toSafeNumber(intent.amountPiasters),
          gatewayFeePiasters: tx.gatewayFeePiasters ?? toSafeNumber(intent.gatewayFeePiasters),
          occurredAt: tx.settledAt || new Date().toISOString(),
        },
      });
      if (res.applied) {
        resolvedOrderIds.push(intent.orderId);
      }
    }
  }

  return {
    checkedCount: pendingIntents.length,
    resolvedCount: resolvedOrderIds.length,
    resolvedOrderIds,
  };
}

/**
 * Imports gateway settlement transactions and produces a mismatch report naming
 * every differing transaction between CupBack's ledger and the gateway.
 */
export async function importSettlement({ prisma, gateway, from = null, to = null }) {
  assertPaymentGateway(gateway);
  const settlement = await gateway.fetchSettlement({ from, to });
  const gatewayTxs = settlement.transactions || [];

  const ledgerAggRows = await prisma.$queryRaw`
    SELECT
      "gateway_transaction_id" AS gateway_transaction_id,
      MIN("order_id") AS order_id,
      COALESCE(SUM(CASE WHEN "entry_type" = 'customer_payment_received' THEN "amount_piasters" ELSE 0 END), 0) AS gross_piasters,
      COALESCE(SUM(CASE WHEN "entry_type" = 'gateway_fee' THEN "amount_piasters" ELSE 0 END), 0) AS gateway_fee_piasters,
      COALESCE(SUM(CASE WHEN "account" = 'gateway_clearing' THEN "amount_piasters" ELSE 0 END), 0) AS net_clearing_piasters
    FROM "ledger_entries"
    WHERE "gateway_name" = ${gateway.name}
    GROUP BY "gateway_transaction_id"
  `;

  const ledgerByTxId = new Map();
  for (const row of ledgerAggRows) {
    ledgerByTxId.set(row.gateway_transaction_id, {
      gatewayTransactionId: row.gateway_transaction_id,
      orderId: row.order_id,
      grossPiasters: toSafeNumber(row.gross_piasters),
      gatewayFeePiasters: toSafeNumber(row.gateway_fee_piasters),
      netClearingPiasters: toSafeNumber(row.net_clearing_piasters),
    });
  }

  const seenTxIds = new Set();
  const mismatches = [];
  let matchedCount = 0;

  for (const gwTx of gatewayTxs) {
    const txId = gwTx.gatewayTransactionId;
    seenTxIds.add(txId);
    const gwGross = toSafeNumber(gwTx.grossPiasters);
    const gwFee = toSafeNumber(gwTx.gatewayFeePiasters);
    const gwNet = gwTx.netPiasters !== undefined ? toSafeNumber(gwTx.netPiasters) : gwGross - gwFee;

    const ledgerTx = ledgerByTxId.get(txId);
    if (!ledgerTx) {
      mismatches.push({
        gatewayTransactionId: txId,
        orderId: gwTx.orderId || null,
        reason: 'missing_in_ledger',
        cupbackGrossPiasters: 0,
        gatewayGrossPiasters: gwGross,
        cupbackFeePiasters: 0,
        gatewayFeePiasters: gwFee,
        cupbackNetPiasters: 0,
        gatewayNetPiasters: gwNet,
        deltaPiasters: -gwNet,
      });
      continue;
    }

    if (
      ledgerTx.grossPiasters !== gwGross ||
      ledgerTx.gatewayFeePiasters !== gwFee ||
      ledgerTx.netClearingPiasters !== gwNet
    ) {
      mismatches.push({
        gatewayTransactionId: txId,
        orderId: ledgerTx.orderId || gwTx.orderId || null,
        reason: 'amount_mismatch',
        cupbackGrossPiasters: ledgerTx.grossPiasters,
        gatewayGrossPiasters: gwGross,
        cupbackFeePiasters: ledgerTx.gatewayFeePiasters,
        gatewayFeePiasters: gwFee,
        cupbackNetPiasters: ledgerTx.netClearingPiasters,
        gatewayNetPiasters: gwNet,
        deltaPiasters: ledgerTx.netClearingPiasters - gwNet,
      });
      continue;
    }

    matchedCount += 1;
  }

  for (const [txId, ledgerTx] of ledgerByTxId.entries()) {
    if (!seenTxIds.has(txId)) {
      mismatches.push({
        gatewayTransactionId: txId,
        orderId: ledgerTx.orderId,
        reason: 'missing_in_settlement',
        cupbackGrossPiasters: ledgerTx.grossPiasters,
        gatewayGrossPiasters: 0,
        cupbackFeePiasters: ledgerTx.gatewayFeePiasters,
        gatewayFeePiasters: 0,
        cupbackNetPiasters: ledgerTx.netClearingPiasters,
        gatewayNetPiasters: 0,
        deltaPiasters: ledgerTx.netClearingPiasters,
      });
    }
  }

  return {
    gatewayName: gateway.name,
    totalSettlementTx: gatewayTxs.length,
    totalLedgerTx: ledgerByTxId.size,
    matchedCount,
    mismatchCount: mismatches.length,
    mismatches,
  };
}
