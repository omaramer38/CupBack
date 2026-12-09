import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/localization/app_strings.dart';
import 'package:cupback_mobile/core/models/order_model.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/screens/order_tracking_screen.dart';

void main() {
  testWidgets('long order IDs do not overflow the tracking status card', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final order = OrderModel(
      id: '3ee65b01-9d78-495c-b73a-8a8c0f6c4a11',
      cafeId: 'cafe-1',
      cafeName: 'مقهى الزيتون',
      items: const [],
      subtotal: 0,
      total: 0,
      orderType: 'استلام من الكافيه',
      createdAt: DateTime.utc(2026, 11, 21),
    );
    final appState = _TrackingAppState(order);

    await tester.pumpWidget(
      MaterialApp(
        home: Directionality(
          textDirection: TextDirection.rtl,
          child: AppStateScope(
            notifier: appState,
            child: OrderTrackingScreen(order: order),
          ),
        ),
      ),
    );
    await tester.pump();

    expect(tester.takeException(), isNull);
  });
}

class _TrackingAppState implements AppState {
  _TrackingAppState(this.order);

  final OrderModel order;

  @override
  AppStrings get strings => const AppStrings('ar');

  @override
  OrderModel? customerOrderById(String orderId) => order;

  @override
  int getOrdersCountForCafe(String cafeId) => 0;

  @override
  int getRemainingOrdersForReward(String cafeId) => 1;

  @override
  Future<void> startOrderTracking(String orderId) async {}

  @override
  void stopOrderTracking(String orderId) {}

  @override
  void addListener(VoidCallback listener) {}

  @override
  void removeListener(VoidCallback listener) {}

  @override
  void dispose() {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
