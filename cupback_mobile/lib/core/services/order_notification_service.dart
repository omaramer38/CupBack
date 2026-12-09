import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

class OrderNotificationService {
  OrderNotificationService._();

  static final FlutterLocalNotificationsPlugin _plugin =
      FlutterLocalNotificationsPlugin();
  static final StreamController<String> _tappedOrderIds =
      StreamController<String>.broadcast();
  static final StreamController<Map<String, String>> _tappedMarketingPayloads =
      StreamController<Map<String, String>>.broadcast();
  static bool _initialized = false;

  static Stream<String> get tappedOrderIds => _tappedOrderIds.stream;
  static Stream<Map<String, String>> get tappedMarketingPayloads =>
      _tappedMarketingPayloads.stream;

  static Future<void> initialize() async {
    if (_initialized) return;
    const android = AndroidInitializationSettings('@mipmap/ic_launcher');
    const ios = DarwinInitializationSettings(
      requestAlertPermission: true,
      requestBadgePermission: true,
      requestSoundPermission: true,
    );
    await _plugin.initialize(
      const InitializationSettings(android: android, iOS: ios),
      onDidReceiveNotificationResponse: _handleNotificationResponse,
    );
    final launchDetails = await _plugin.getNotificationAppLaunchDetails();
    if (launchDetails?.didNotificationLaunchApp == true) {
      _emitPayloadTap(launchDetails?.notificationResponse?.payload);
    }
    final androidPlugin = _plugin
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >();
    await androidPlugin?.createNotificationChannel(
      const AndroidNotificationChannel(
        'cupback_order_updates',
        'Order updates',
        description: 'Live status updates for CupBack orders',
        importance: Importance.high,
      ),
    );
    await androidPlugin?.createNotificationChannel(
      const AndroidNotificationChannel(
        'cupback_marketing_offers',
        'Marketing offers',
        description: 'Cafe and preferred-area offers from CupBack',
        importance: Importance.high,
      ),
    );
    await androidPlugin?.requestNotificationsPermission();
    _initialized = true;
  }

  static Future<void> show({
    required int id,
    required String title,
    required String body,
    String? orderId,
    Map<String, String>? marketingData,
  }) async {
    await initialize();
    final normalizedOrderId = orderId?.trim();
    final hasOrderId = normalizedOrderId?.isNotEmpty == true;
    final hasMarketing = !hasOrderId && marketingData != null && marketingData.isNotEmpty;
    final payload = hasOrderId
        ? normalizedOrderId
        : hasMarketing
            ? jsonEncode({'type': 'marketing', ...marketingData})
            : null;
    final channelId = hasMarketing ? 'cupback_marketing_offers' : 'cupback_order_updates';
    final channelName = hasMarketing ? 'Marketing offers' : 'Order updates';
    final channelDesc = hasMarketing
        ? 'Cafe and preferred-area offers from CupBack'
        : 'Live status updates for CupBack orders';
    await _plugin.show(
      id,
      title,
      body,
      NotificationDetails(
        android: AndroidNotificationDetails(
          channelId,
          channelName,
          channelDescription: channelDesc,
          importance: Importance.high,
          priority: Priority.high,
        ),
        iOS: const DarwinNotificationDetails(),
      ),
      payload: payload,
    );
  }

  static void _handleNotificationResponse(NotificationResponse response) {
    _emitPayloadTap(response.payload);
  }

  @visibleForTesting
  static void handleRawPayloadForTest(String? rawPayload) {
    _emitPayloadTap(rawPayload);
  }

  static void _emitPayloadTap(String? rawPayload) {
    final trimmed = rawPayload?.trim();
    if (trimmed == null || trimmed.isEmpty) return;
    if (trimmed.startsWith('{')) {
      try {
        final decoded = jsonDecode(trimmed);
        if (decoded is Map && decoded['type'] == 'marketing') {
          final data = <String, String>{};
          for (final key in const ['campaignId', 'cafeId', 'offerId', 'screen']) {
            final value = decoded[key]?.toString().trim() ?? '';
            if (value.isNotEmpty) data[key] = value;
          }
          if (data.isNotEmpty) {
            _tappedMarketingPayloads.add(data);
          }
          return;
        }
      } catch (_) {
        // Fall through to orderId handling if not valid JSON.
      }
    }
    _tappedOrderIds.add(trimmed);
  }
}
