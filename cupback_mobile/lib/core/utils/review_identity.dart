String resolveReviewPhone({String? orderPhone, String? sessionPhone}) {
  final orderCustomerPhone = orderPhone?.trim();
  if (orderCustomerPhone != null && orderCustomerPhone.isNotEmpty) {
    return orderCustomerPhone;
  }
  return sessionPhone?.trim() ?? '';
}
