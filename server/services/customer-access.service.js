function phoneSuffix(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length >= 9 ? digits.slice(-9) : '';
}

export function isCustomerOrderOwnedBy(order, customer) {
  if (!order || !customer?.id) return false;
  if (typeof order.customerId === 'string' && order.customerId.length > 0) {
    return order.customerId === customer.id;
  }
  const orderPhone = phoneSuffix(order.customerPhone || order.phone);
  const customerPhone = phoneSuffix(customer.phoneNumber || customer.phone);
  return Boolean(orderPhone && customerPhone && orderPhone === customerPhone);
}
