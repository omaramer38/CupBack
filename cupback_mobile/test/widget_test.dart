import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/models/order_model.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/core/models/user_session.dart';
import 'package:cupback_mobile/screens/auth/onboarding_screen.dart';

void main() {
  test('maps live order state codes before localized status labels', () {
    expect(
      OrderModel.statusFromLiveEvent(state: 'preparing', status: 'قيد التحضير'),
      OrderStatus.preparing,
    );
    expect(
      OrderModel.statusFromLiveEvent(state: 'ready', status: 'جاهز للاستلام'),
      OrderStatus.ready,
    );
    expect(
      OrderModel.statusFromLiveEvent(state: 'done', status: 'مكتمل'),
      OrderStatus.completed,
    );
  });

  test('order cache payload never promotes history to an active order', () {
    final cache = AppState.buildOrderCachePayload(
      history: const <OrderModel>[],
      activeId: 'fake-active-id',
      cachedAt: DateTime.utc(2026, 11, 20),
    );
    expect(cache.containsKey('activeId'), isFalse);
  });

  test(
    'customer account id remains stable when the verified phone changes',
    () {
      const customer = UserSession(
        id: 'stable-customer-id',
        name: 'Customer',
        phone: '01012345678',
        role: UserRole.customer,
        isActivated: true,
      );

      expect(customer.copyWith(phone: '01099998888').id, 'stable-customer-id');
    },
  );

  test('local debug customer login defaults are Egyptian and reusable', () {
    expect(cupBackDebugCustomerName, 'Local Test Customer');
    expect(cupBackDebugCustomerPhone, '01098765432');
  });
}
