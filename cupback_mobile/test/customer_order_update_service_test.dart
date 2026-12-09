import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/models/order_model.dart';
import 'package:cupback_mobile/core/services/customer_order_notification_handler.dart';
import 'package:cupback_mobile/core/services/customer_order_update_service.dart';

OrderModel _order(String id, String state) => OrderModel.fromJson({
  'id': id,
  'cafeId': 'cafe-1',
  'cafeName': 'Cafe One',
  'state': state,
  'orderType': 'pickup',
  'amount': 100,
  'items': const [],
});

void main() {
  test('signal-driven tracking performs no periodic database reads', () async {
    var calls = 0;
    final service = CustomerOrderUpdateService(
      loadOrder: (_) async {
        calls++;
        return _order('order-1', 'preparing');
      },
      onOrder: (_) {},
      onError: (_, _) {},
      pollingInterval: const Duration(milliseconds: 20),
    );

    await service.startTracking('order-1');
    await Future<void>.delayed(const Duration(milliseconds: 55));

    expect(calls, 1);
    service.dispose();
  });

  test(
    'tracking fetches immediately and uses the required 90-second interval',
    () async {
      final loadedIds = <String>[];
      final updates = <OrderModel>[];
      final service = CustomerOrderUpdateService(
        loadOrder: (id) async {
          loadedIds.add(id);
          return _order(id, 'preparing');
        },
        onOrder: updates.add,
        onError: (_, _) {},
      );

      expect(service.pollingInterval, const Duration(seconds: 90));
      await service.startTracking('order-1');

      expect(loadedIds, ['order-1']);
      expect(updates.single.status, OrderStatus.preparing);
      service.dispose();
    },
  );

  test(
    'repeated screen registration does not start duplicate polling',
    () async {
      var calls = 0;
      final service = CustomerOrderUpdateService(
        loadOrder: (id) async {
          calls++;
          return _order(id, 'preparing');
        },
        onOrder: (_) {},
        onError: (_, _) {},
        pollingInterval: const Duration(hours: 1),
      );

      await service.startTracking('order-1');
      await service.startTracking('order-1');

      expect(calls, 1);
      service.dispose();
    },
  );

  test(
    'polling pauses in the background and refreshes immediately on resume',
    () async {
      var calls = 0;
      final service = CustomerOrderUpdateService(
        loadOrder: (id) async {
          calls++;
          return _order(id, 'preparing');
        },
        onOrder: (_) {},
        onError: (_, _) {},
        pollingInterval: const Duration(milliseconds: 20),
      );

      await service.startTracking('order-1');
      service.pause();
      final pausedCalls = calls;
      await Future<void>.delayed(const Duration(milliseconds: 55));
      expect(calls, pausedCalls);

      await service.resume();
      expect(calls, pausedCalls + 1);
      service.stopTracking();
      final stoppedCalls = calls;
      await Future<void>.delayed(const Duration(milliseconds: 45));
      expect(calls, stoppedCalls);
      service.dispose();
    },
  );

  test(
    'same-order signal refreshes are serialized rather than overlapped',
    () async {
      final first = Completer<OrderModel?>();
      final second = Completer<OrderModel?>();
      var calls = 0;
      var inFlight = 0;
      var maxInFlight = 0;
      final updates = <OrderModel>[];
      final service = CustomerOrderUpdateService(
        loadOrder: (_) async {
          calls++;
          inFlight++;
          if (inFlight > maxInFlight) maxInFlight = inFlight;
          final result = await (calls == 1 ? first.future : second.future);
          inFlight--;
          return result;
        },
        onOrder: updates.add,
        onError: (_, _) {},
        pollingInterval: const Duration(hours: 1),
      );

      final initial = service.startTracking('order-1');
      await Future<void>.delayed(Duration.zero);
      final signalRefresh = service.refreshOrder('order-1');
      first.complete(_order('order-1', 'preparing'));
      await Future<void>.delayed(Duration.zero);
      expect(calls, 2);
      second.complete(_order('order-1', 'ready'));

      await Future.wait<OrderModel?>([initial, signalRefresh]);
      expect(maxInFlight, 1);
      expect(updates.map((order) => order.status), [
        OrderStatus.preparing,
        OrderStatus.ready,
      ]);
      service.dispose();
    },
  );

  test('logout discards pending customer order results', () async {
    final request = Completer<OrderModel?>();
    final updates = <OrderModel>[];
    final service = CustomerOrderUpdateService(
      loadOrder: (_) => request.future,
      onOrder: updates.add,
      onError: (_, _) {},
      pollingInterval: const Duration(hours: 1),
    );

    final refresh = service.startTracking('order-1');
    await Future<void>.delayed(Duration.zero);
    service.clear();
    request.complete(_order('order-1', 'preparing'));
    await refresh;

    expect(updates, isEmpty);
    service.dispose();
  });

  test(
    'terminal backend states stop tracking without inventing a status',
    () async {
      OrderModel? updatedOrder;
      final service = CustomerOrderUpdateService(
        loadOrder: (id) async => _order(id, 'rejected'),
        onOrder: (order) => updatedOrder = order,
        onError: (_, _) {},
        pollingInterval: const Duration(milliseconds: 20),
      );

      await service.startTracking('order-1');

      expect(service.isTracking, isFalse);
      expect(updatedOrder?.isRejected, isTrue);
      expect(updatedOrder?.statusTextEn, 'Rejected');
      service.dispose();
    },
  );

  test(
    'network errors are reported and retain a safe tracking state',
    () async {
      var errors = 0;
      final service = CustomerOrderUpdateService(
        loadOrder: (_) async => throw StateError('offline'),
        onOrder: (_) {},
        onError: (_, _) => errors++,
        pollingInterval: const Duration(hours: 1),
      );

      await service.startTracking('order-1');

      expect(errors, 1);
      expect(service.isTracking, isTrue);
      service.dispose();
    },
  );

  test('foreground order signals refresh REST state without trusting payload state', () async {
    final loadedIds = <String>[];
    final updates = <OrderModel>[];
    final service = CustomerOrderUpdateService(
      loadOrder: (id) async {
        loadedIds.add(id);
        return _order(id, 'ready');
      },
      onOrder: updates.add,
      onError: (_, _) {},
    );
    final handler = CustomerOrderNotificationHandler(
      updates: service,
      onOpenOrder: (_) {},
    );

    await handler.handleForegroundSignal('order-1');

    expect(loadedIds, ['order-1']);
    expect(updates.single.status, OrderStatus.ready);
    service.dispose();
  });

  test(
    'notification taps route only after the latest REST order is fetched',
    () async {
      OrderModel? openedOrder;
      final service = CustomerOrderUpdateService(
        loadOrder: (id) async => _order(id, 'completed'),
        onOrder: (_) {},
        onError: (_, _) {},
      );
      final handler = CustomerOrderNotificationHandler(
        updates: service,
        onOpenOrder: (order) => openedOrder = order,
      );

      await handler.handleNotificationTap('order-1');

      expect(openedOrder, isA<OrderModel>());
      expect(openedOrder!.status, OrderStatus.completed);
      service.dispose();
    },
  );
}
