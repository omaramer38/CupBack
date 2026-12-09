import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/core/widgets/customer_otp_verification_sheet.dart';

void main() {
  testWidgets('requires six digits and verifies the supplied code', (
    tester,
  ) async {
    final verifiedCodes = <String>[];
    Future<AuthResult?>? sheetResult;

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => ElevatedButton(
              onPressed: () {
                sheetResult = showCustomerOtpVerificationSheet(
                  context: context,
                  isArabic: false,
                  phone: '201012345678',
                  initialRequest: const AuthResult(
                    success: true,
                    challengeId: 'challenge-1',
                    developmentCode: '123456',
                    expiresInSeconds: 300,
                    resendAfterSeconds: 60,
                  ),
                  onVerify: (challengeId, code) async {
                    verifiedCodes.add(code);
                    return const AuthResult(success: true);
                  },
                  onResend: () async => const AuthResult(success: true),
                );
              },
              child: const Text('Open verification'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open verification'));
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Local development code: 123456'),
      findsOneWidget,
    );

    await tester.enterText(find.byType(TextField), '12345');
    await tester.tap(find.text('Verify & Continue'));
    await tester.pumpAndSettle();
    expect(find.text('Enter the six-digit verification code.'), findsOneWidget);
    expect(verifiedCodes, isEmpty);

    await tester.enterText(find.byType(TextField), '123456');
    await tester.tap(find.text('Verify & Continue'));
    await tester.pumpAndSettle();

    expect(verifiedCodes, ['123456']);
    expect((await sheetResult)?.success, isTrue);
  });
}
