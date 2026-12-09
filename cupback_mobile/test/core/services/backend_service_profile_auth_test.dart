import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/services/backend_service.dart';

void main() {
  test('customer profile and account deletion paths require customer auth', () {
    expect(customerPathRequiresAuthorization('/customer/auth/account'), isTrue);
    expect(customerPathRequiresAuthorization('/customer/auth/profile'), isTrue);
    expect(customerPathRequiresAuthorization('/public/areas'), isFalse);
  });
}
