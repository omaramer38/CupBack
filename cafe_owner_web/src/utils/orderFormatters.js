export const money = (n) => new Intl.NumberFormat('ar-EG').format(n) + ' ج.م';

export function getOrderIsoDate(order) {
  const raw = String(order?.createdAt || order?.date || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  return '';
}

export function getOrderAmount(order) {
  if (typeof order?.total === 'number' && Number.isFinite(order.total)) return order.total;
  if (typeof order?.amount === 'number' && Number.isFinite(order.amount)) return order.amount;
  const parsed = parseFloat(String(order?.total ?? '0').replace(/[^\d.]/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatShortOrderId(id) {
  const s = String(id || '');
  if (s.length <= 12) return s;
  return `#${s.slice(-6).toUpperCase()}`;
}

export function formatOrderDisplayTime(order, lang, todayStr) {
  const raw = order?.createdAt;
  if (raw) {
    const dt = new Date(raw);
    if (!Number.isNaN(dt.getTime())) {
      const timePart = dt.toLocaleTimeString(lang === 'en' ? 'en-US' : 'ar-EG', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const iso = dt.toISOString().slice(0, 10);
      if (iso === todayStr) return timePart;
      return `${iso.slice(5)} · ${timePart}`;
    }
  }
  return (lang === 'en' && order?.timeEn ? order.timeEn : order?.time) || '—';
}

function normalizeOrderId(id) {
  return String(id || '').replace(/^#/, '');
}

export function countNewOrders(rows = []) {
  if (!Array.isArray(rows)) return 0;
  return rows.filter((o) => (o?.state || 'new') === 'new').length;
}

export function formatOrdersBadge(count) {
  const safe = Math.max(0, Number(count) || 0);
  if (safe <= 0) return '';
  if (safe > 99) return '99+';
  return String(safe);
}

export function applyIncomingOrderCount(currentCount, { prevRows = [], incomingOrder } = {}) {
  const base = Math.max(0, Number(currentCount) || 0);
  if (!incomingOrder) return base;
  const incomingId = normalizeOrderId(incomingOrder.id);
  const alreadyPresent = prevRows.some((o) => normalizeOrderId(o?.id) === incomingId);
  if (alreadyPresent) return base;
  const state = incomingOrder.state || 'new';
  return state === 'new' ? base + 1 : base;
}

export function applyOrderStateTransitionCount(
  currentCount,
  { prevRows = [], orderId, previousState = null, nextState } = {},
) {
  const base = Math.max(0, Number(currentCount) || 0);
  const targetId = normalizeOrderId(orderId);
  const existing = prevRows.find((o) => normalizeOrderId(o?.id) === targetId);
  const oldState = existing ? (existing.state || 'new') : previousState;
  const resolvedNext = nextState || oldState;
  if (!oldState || oldState === resolvedNext) return base;
  if (oldState === 'new' && resolvedNext !== 'new') return Math.max(0, base - 1);
  if (oldState !== 'new' && resolvedNext === 'new') return base + 1;
  return base;
}
