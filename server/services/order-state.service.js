export function isOrderTerminal(order) {
  const state = String(order?.state || '').toLowerCase();
  const status = String(order?.status || '');
  return ['done', 'completed', 'rejected', 'cancelled'].includes(state) ||
    ['مكتمل', 'مرفوض', 'ملغي'].includes(status);
}

export function isCustomerAppOrder(order) {
  return order?.orderType !== 'pos' &&
    typeof order?.idempotencyKey === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(order.id);
}

export function canPlaceOrder(orders) {
  return !Array.isArray(orders) ||
    !orders.some((order) => isCustomerAppOrder(order) && !isOrderTerminal(order));
}

export function validateOrderStatusTransition(currentState, nextState) {
  const current = String(currentState || '').toLowerCase();
  const next = String(nextState || '').toLowerCase();
  if (isOrderTerminal({ state: current })) {
    return { valid: false, code: 'terminal_state' };
  }
  const allowed = {
    new: new Set(['preparing', 'rejected']),
    preparing: new Set(['ready', 'rejected']),
    ready: new Set(['done', 'rejected']),
  };
  if (!allowed[current]?.has(next)) {
    return { valid: false, code: 'invalid_transition' };
  }
  return { valid: true };
}
