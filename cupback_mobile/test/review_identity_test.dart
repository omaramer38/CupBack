import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/utils/review_identity.dart';

void main() {
  test('uses the order customer phone when the app session has another phone', () {
    expect(
      resolveReviewPhone(
        orderPhone: '01123456789',
        sessionPhone: '01012345678',
      ),
      '01123456789',
    );
  });

  test('falls back to the session phone when the order phone is blank', () {
    expect(
      resolveReviewPhone(orderPhone: '  ', sessionPhone: '01012345678'),
      '01012345678',
    );
  });
}
