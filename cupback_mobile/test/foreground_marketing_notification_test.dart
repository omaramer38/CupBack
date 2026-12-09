import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/services/order_notification_service.dart';
import 'package:cupback_mobile/core/services/push_notification_service.dart';

void main() {
  test(
    'OrderNotificationService routes marketing JSON payload without triggering order stream',
    () async {
      final marketingEvents = <Map<String, String>>[];
      final orderEvents = <String>[];
      final subMarketing = OrderNotificationService.tappedMarketingPayloads
          .listen(marketingEvents.add);
      final subOrder = OrderNotificationService.tappedOrderIds.listen(
        orderEvents.add,
      );

      OrderNotificationService.handleRawPayloadForTest(
        '{"type":"marketing","campaignId":"camp-123","screen":"preferred_area_offers"}',
      );
      await Future<void>.delayed(Duration.zero);

      expect(orderEvents, isEmpty);
      expect(marketingEvents, hasLength(1));
      expect(marketingEvents.first['campaignId'], 'camp-123');
      expect(marketingEvents.first['screen'], 'preferred_area_offers');

      await subMarketing.cancel();
      await subOrder.cancel();
    },
  );

  test(
    'OrderNotificationService preserves plain orderId tap routing without triggering marketing stream',
    () async {
      final marketingEvents = <Map<String, String>>[];
      final orderEvents = <String>[];
      final subMarketing = OrderNotificationService.tappedMarketingPayloads
          .listen(marketingEvents.add);
      final subOrder = OrderNotificationService.tappedOrderIds.listen(
        orderEvents.add,
      );

      OrderNotificationService.handleRawPayloadForTest('ORD-9876');
      await Future<void>.delayed(Duration.zero);

      expect(marketingEvents, isEmpty);
      expect(orderEvents, ['ORD-9876']);

      await subMarketing.cancel();
      await subOrder.cancel();
    },
  );

  test(
    'PushNotificationService emits marketing tap once and deduplicates rapid duplicate taps',
    () async {
      PushNotificationService.resetMarketingTapDeduplicationForTest();
      final opened = <Map<String, String>>[];
      final sub = PushNotificationService.marketingNotificationOpens.listen(
        opened.add,
      );

      PushNotificationService.handleLocalMarketingTapForTest({
        'campaignId': 'camp-555',
        'screen': 'preferred_area_offers',
      });
      // Immediate duplicate tap should be ignored
      PushNotificationService.handleLocalMarketingTapForTest({
        'campaignId': 'camp-555',
        'screen': 'preferred_area_offers',
      });
      await Future<void>.delayed(Duration.zero);

      expect(opened, hasLength(1));
      expect(opened.first['campaignId'], 'camp-555');
      expect(opened.first['screen'], 'preferred_area_offers');

      await sub.cancel();
    },
  );
}
