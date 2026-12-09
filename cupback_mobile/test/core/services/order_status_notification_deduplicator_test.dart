import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/services/order_status_notification_deduplicator.dart';

void main() {
  test('shows an order status only once across duplicate delivery paths', () {
    final deduplicator = OrderStatusNotificationDeduplicator();

    expect(
      deduplicator.shouldDisplay(orderId: 'order-1', state: 'ready'),
      isTrue,
    );
    expect(
      deduplicator.shouldDisplay(orderId: 'order-1', state: 'ready'),
      isFalse,
    );
  });

  test('allows a new status or another order to notify', () {
    final deduplicator = OrderStatusNotificationDeduplicator();

    expect(
      deduplicator.shouldDisplay(orderId: 'order-1', state: 'preparing'),
      isTrue,
    );
    expect(
      deduplicator.shouldDisplay(orderId: 'order-1', state: 'ready'),
      isTrue,
    );
    expect(
      deduplicator.shouldDisplay(orderId: 'order-2', state: 'ready'),
      isTrue,
    );
  });
}
