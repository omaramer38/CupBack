import { normalizeOwnerPhone } from '../auth/security.js';

export function validateCafeReview({ order, rating, comment, customerPhone, orderPhone }) {
  if (!order || !['done', 'completed', 'fulfilled', 'مكتمل', 'تم الاستلام'].includes(String(order.state || order.status || '').toLowerCase())) {
    return { valid: false, error: 'يمكن تقييم الطلب بعد اكتمال استلامه فقط.' };
  }
  const customer = normalizeOwnerPhone(String(customerPhone || '')).replace(/[^0-9]/g, '').slice(-9);
  const orderedBy = normalizeOwnerPhone(String(orderPhone || '')).replace(/[^0-9]/g, '').slice(-9);
  if (!customer || customer !== orderedBy) {
    return { valid: false, error: 'لا تملك صلاحية تقييم هذا الطلب.' };
  }
  if (!Number.isFinite(Number(rating)) || Number(rating) < 1 || Number(rating) > 5) {
    return { valid: false, error: 'التقييم يجب أن يكون من 1 إلى 5.' };
  }
  const cleanComment = String(comment || '').trim();
  if (cleanComment.length > 1000) {
    return { valid: false, error: 'التعليق طويل جدًا.' };
  }
  return { valid: true, comment: cleanComment };
}
