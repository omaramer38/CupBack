import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:cupback_mobile/core/services/push_notification_service.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  test('notifications are enabled by default on Android and iOS', () async {
    expect(await PushNotificationService.notificationsEnabled(), isTrue);
  });

  test(
    'disabling notifications persists locally without Firebase calls',
    () async {
      expect(
        await PushNotificationService.setNotificationsEnabled(false),
        isTrue,
      );
      expect(await PushNotificationService.notificationsEnabled(), isFalse);
    },
  );
}
