import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/utils/phone_normalization.dart';

void main() {
  test('Egyptian phone formats canonicalize consistently', () {
    expect(canonicalizeEgyptianPhone('01012345678'), '201012345678');
    expect(canonicalizeEgyptianPhone('201012345678'), '201012345678');
    expect(canonicalizeEgyptianPhone('+201012345678'), '201012345678');
    expect(canonicalizeEgyptianPhone('00201012345678'), '201012345678');
  });

  test('invalid phone formats are rejected', () {
    expect(canonicalizeEgyptianPhone(''), isNull);
    expect(canonicalizeEgyptianPhone('123'), isNull);
    expect(canonicalizeEgyptianPhone('441612345678'), isNull);
  });
}
