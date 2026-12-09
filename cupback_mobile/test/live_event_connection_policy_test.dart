import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:cupback_mobile/core/models/cafe.dart';
import 'package:cupback_mobile/core/models/order_model.dart';
import 'package:cupback_mobile/core/models/user_session.dart';
import 'package:cupback_mobile/core/services/backend_service.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/core/utils/live_event_connection_policy.dart';

class _FakeReconnectBackendService extends BackendService {
  _FakeReconnectBackendService() : super.forTest();

  int fetchCafesCalls = 0;
  int fetchActiveOrderCalls = 0;
  int fetchOrderHistoryCalls = 0;
  bool cafesShouldFail = false;
  OrderModel? nextActiveOrder;
  List<Map<String, dynamic>> nextHistoryRows = const [];

  @override
  Future<List<Cafe>?> fetchCafes() async {
    fetchCafesCalls++;
    if (cafesShouldFail) {
      lastStatusCode = 503;
      lastError = 'Backend unavailable';
      return null;
    }
    return const [];
  }

  @override
  Future<OrderModel?> fetchActiveOrder() async {
    fetchActiveOrderCalls++;
    lastActiveOrderFetchSucceeded = true;
    lastStatusCode = 200;
    return nextActiveOrder;
  }

  @override
  Future<List<Map<String, dynamic>>> fetchOrderHistory() async {
    fetchOrderHistoryCalls++;
    lastOrderHistoryFetchSucceeded = true;
    lastStatusCode = 200;
    return nextHistoryRows;
  }
}

void main() {
  group('live event connection policy', () {
    test('customer sessions open their authenticated SSE connection', () {
      expect(
        liveEventConnectionKey(
          ownerToken: null,
          customerToken: 'customer-token',
        ),
        'customer:customer-token',
      );
    });

    test('keeps owner event streams available without a customer order', () {
      expect(
        liveEventConnectionKey(ownerToken: 'signed-owner-token'),
        'owner:signed-owner-token',
      );
    });

    test('ignores blank owner credentials', () {
      expect(liveEventConnectionKey(ownerToken: '  '), isNull);
    });
  });

  group('customer bearer request authentication', () {
    test('uses the current customer bearer token when available', () {
      expect(
        customerBearerAuthorizationHeader('current-session-token'),
        'Bearer current-session-token',
      );
    });

    test(
      'does not construct customer authorization from missing session data',
      () {
        expect(customerBearerAuthorizationHeader(null), isNull);
        expect(customerBearerAuthorizationHeader('  '), isNull);
      },
    );
  });

  group('live event authorization', () {
    test('uses the authenticated customer token for customer SSE', () {
      expect(
        liveEventAuthorizationHeader(
          ownerToken: null,
          customerToken: 'current-customer-token',
        ),
        'Bearer current-customer-token',
      );
    });

    test('preserves owner authentication for owner SSE', () {
      expect(
        liveEventAuthorizationHeader(
          ownerToken: 'current-owner-token',
          customerToken: 'customer-token',
        ),
        'Bearer current-owner-token',
      );
    });

    test('does not create authorization without a session', () {
      expect(
        liveEventAuthorizationHeader(ownerToken: null, customerToken: null),
        isNull,
      );
    });
  });

  group('customer logout request', () {
    test('includes only a valid stored device ID for server-side cleanup', () {
      expect(customerLogoutRequestBody(' device_customer_a '), {
        'deviceId': 'device_customer_a',
      });
      expect(customerLogoutRequestBody('invalid device id'), isEmpty);
      expect(customerLogoutRequestBody(null), isEmpty);
    });
  });

  group('SSE line parser', () {
    test('tracks monotonic id, retry hint, and named resync/reconnect events', () {
      final parser = SseLineParser();
      expect(parser.addLine('id: 12'), isNull);
      expect(parser.addLine('data: {"action":"order_status_updated"}'), isNull);
      final regular = parser.addLine('');
      expect(regular, isNotNull);
      expect(regular!.id, '12');
      expect(regular.event, isNull);
      expect(parser.lastEventId, '12');

      expect(parser.addLine('retry: 2500'), isNull);
      expect(parser.addLine('event: reconnect'), isNull);
      expect(parser.addLine('data: {"type":"reconnect"}'), isNull);
      final reconnect = parser.addLine('');
      expect(reconnect, isNotNull);
      expect(reconnect!.event, 'reconnect');
      expect(reconnect.retryMs, 2500);
      expect(parser.lastEventId, '12');

      expect(parser.addLine('event: resync'), isNull);
      expect(parser.addLine('data: {"type":"resync"}'), isNull);
      final resync = parser.addLine('');
      expect(resync, isNotNull);
      expect(resync!.event, 'resync');
    });
  });

  group('AppState reconnect correctness', () {
    test('refetches active order and order history unconditionally even when fetchCafes fails', () async {
      TestWidgetsFlutterBinding.ensureInitialized();
      SharedPreferences.setMockInitialValues({});
      final fakeBackend = _FakeReconnectBackendService()
        ..cafesShouldFail = true
        ..nextActiveOrder = OrderModel.fromJson({
          'id': 'ord_live_1',
          'cafeId': 'cafe_1',
          'cafeName': 'Test Cafe',
          'state': 'ready',
          'orderType': 'pickup',
          'amount': 65,
          'items': const [],
        })
        ..nextHistoryRows = [
          {
            'id': 'ord_hist_1',
            'cafeId': 'cafe_1',
            'cafeName': 'Test Cafe',
            'state': 'done',
            'status': 'مكتمل',
            'orderType': 'pickup',
            'amount': 50,
            'createdAt': '2026-12-09T10:00:00.000Z',
          },
        ];

      final appState = AppState(backendService: fakeBackend, skipInitialSync: true);
      appState.setCustomerSessionForTest(
        UserSession(
          id: 'cust_1',
          name: 'Customer One',
          phone: '01012345678',
          role: UserRole.customer,
          isActivated: true,
        ),
      );

      await appState.handleLiveReconnect();

      expect(fakeBackend.fetchCafesCalls, 1);
      expect(fakeBackend.fetchActiveOrderCalls, 1);
      expect(fakeBackend.fetchOrderHistoryCalls, 1);
      expect(appState.activeOrder?.id, 'ord_live_1');
      expect(appState.activeOrder?.status, OrderStatus.ready);
      expect(appState.orderHistory.any((o) => o.id == 'ord_hist_1'), isTrue);
      appState.dispose();
    });

    test(
      'SseEventCheckpointTracker tracks timestamp alongside seq and dedupes replayed seqs without dropping earlier out-of-order seqs',
      () {
        final tracker = SseEventCheckpointTracker();
        expect(
          tracker.recordAndShouldProcess(
            id: '102',
            timestamp: '2026-12-09T17:30:00.000Z',
          ),
          isTrue,
        );
        expect(tracker.lastEventId, '102');
        expect(tracker.lastEventTimestamp, '2026-12-09T17:30:00.000Z');

        // Replayed T1 (seq 101) arrives after T2 (seq 102): must be processed
        expect(
          tracker.recordAndShouldProcess(
            id: '101',
            timestamp: '2026-12-09T17:29:59.000Z',
          ),
          isTrue,
        );
        // Replayed T2 (seq 102) arrives again: must be deduped
        expect(
          tracker.recordAndShouldProcess(
            id: '102',
            timestamp: '2026-12-09T17:30:00.000Z',
          ),
          isFalse,
        );
      },
    );
  });
}
