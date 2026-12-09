import 'dart:async';
import 'dart:math';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'backend_service.dart';
import 'notification_inbox_service.dart';
import 'order_notification_service.dart';
import 'order_status_notification_deduplicator.dart';

@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  await Firebase.initializeApp();
  try {
    await BackendService().restoreCustomerSession();
  } catch (_) {}
  await PushNotificationService.recordRemoteNotification(message);
}

class PushNotificationService {
  PushNotificationService._();

  static bool _started = false;
  static final OrderStatusNotificationDeduplicator _notificationDeduplicator =
      OrderStatusNotificationDeduplicator();
  static const FlutterSecureStorage _secureStorage = FlutterSecureStorage();
  static const String _deviceIdStorageKey = 'cupback.push.device-id.v1';
  static const String _notificationsEnabledStorageKey =
      'cupback.notifications.enabled.v1';
  static final StreamController<String> _orderUpdateSignals =
      StreamController<String>.broadcast();
  static final StreamController<String> _orderNotificationOpens =
      StreamController<String>.broadcast();
  static final StreamController<Map<String, String>>
  _marketingNotificationOpens =
      StreamController<Map<String, String>>.broadcast();
  static Future<String>? _deviceIdFuture;
  static StreamSubscription<String>? _localNotificationTaps;
  static StreamSubscription<Map<String, String>>? _localMarketingTaps;
  static final Set<String> _reportedOpenedCampaignIds = <String>{};
  static String? _lastMarketingTapKey;
  static DateTime? _lastMarketingTapAt;
  static bool lastNotificationPermissionDenied = false;

  static Stream<String> get orderUpdateSignals => _orderUpdateSignals.stream;
  static Stream<String> get orderNotificationOpens =>
      _orderNotificationOpens.stream;
  static Stream<Map<String, String>> get marketingNotificationOpens =>
      _marketingNotificationOpens.stream;

  static Future<bool> notificationsEnabled() async {
    try {
      final preferences = await SharedPreferences.getInstance();
      final stored = preferences.getBool(_notificationsEnabledStorageKey) ?? true;
      if (!stored) return false;
      try {
        if (Firebase.apps.isEmpty) {
          await Firebase.initializeApp();
        }
        final settings = await FirebaseMessaging.instance
            .getNotificationSettings();
        if (settings.authorizationStatus == AuthorizationStatus.denied) {
          return false;
        }
      } catch (_) {
        // Fall back to the stored in-app preference when Firebase is unavailable.
      }
      return true;
    } catch (_) {
      return true;
    }
  }

  static Future<bool> setNotificationsEnabled(bool enabled) async {
    lastNotificationPermissionDenied = false;
    try {
      final preferences = await SharedPreferences.getInstance();
      if (!enabled) {
        final saved = await preferences.setBool(
          _notificationsEnabledStorageKey,
          false,
        );
        await _unregister();
        return saved;
      }

      var permissionGranted = true;
      var firebaseReady = false;
      try {
        await Firebase.initializeApp();
        firebaseReady = true;
        final settings = await FirebaseMessaging.instance.requestPermission(
          alert: true,
          badge: true,
          sound: true,
        );
        if (settings.authorizationStatus == AuthorizationStatus.denied) {
          permissionGranted = false;
        }
      } catch (_) {
        // Allow local notification preference persistence in environments
        // where Firebase Messaging is unavailable (e.g. desktop/unit tests).
        firebaseReady = false;
      }

      if (!permissionGranted) {
        lastNotificationPermissionDenied = true;
        return false;
      }

      final saved = await preferences.setBool(
        _notificationsEnabledStorageKey,
        true,
      );
      if (!saved) return false;
      if (firebaseReady) {
        try {
          final token = await FirebaseMessaging.instance.getToken();
          if (token != null) await _register(token);
        } catch (_) {}
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  static Future<void> showOrderStatusNotification({
    required String orderId,
    required String state,
    String? title,
    String? body,
  }) async {
    if (!await notificationsEnabled()) return;
    final messages = switch (state) {
      'preparing' => ('طلبك جاري التحضير', 'بدأ المقهى تجهيز طلبك'),
      'ready' => ('طلبك جاهز للاستلام', 'طلبك جاهز الآن'),
      'done' => ('تم إكمال طلبك', 'يمكنك مراجعة تفاصيل الطلب المكتمل'),
      'rejected' => ('تم رفض طلبك', 'اعتذر المقهى عن تنفيذ الطلب'),
      _ => (null, null),
    };
    if (messages.$1 == null) return;
    if (!_notificationDeduplicator.shouldDisplay(
      orderId: orderId,
      state: state,
    )) {
      return;
    }
    await NotificationInboxService.add(
      id: 'order:$orderId:$state',
      title: title ?? messages.$1!,
      body: body ?? messages.$2!,
      orderId: orderId,
    );
    await OrderNotificationService.show(
      id: DateTime.now().millisecondsSinceEpoch.remainder(1 << 31),
      title: title ?? messages.$1!,
      body: body ?? messages.$2!,
      orderId: orderId,
    );
  }

  static Future<void> initialize() async {
    try {
      await Firebase.initializeApp();
      final messaging = FirebaseMessaging.instance;
      final notificationsAllowed = await notificationsEnabled();
      if (!_started) {
        if (notificationsAllowed) {
          await messaging.requestPermission(
            alert: true,
            badge: true,
            sound: true,
          );
        }
        FirebaseMessaging.onBackgroundMessage(
          firebaseMessagingBackgroundHandler,
        );
        _localNotificationTaps ??= OrderNotificationService.tappedOrderIds
            .listen(_emitNotificationOpen);
        _localMarketingTaps ??= OrderNotificationService.tappedMarketingPayloads
            .listen(_handleLocalMarketingTap);
        await OrderNotificationService.initialize();
        FirebaseMessaging.onMessage.listen((message) {
          unawaited(_handleForegroundMessage(message));
        });
        FirebaseMessaging.onMessageOpenedApp.listen(_handleOpenedMessage);
        messaging.onTokenRefresh.listen((newToken) {
          unawaited(_register(newToken));
        });
        _started = true;
      }
      final initialMessage = await messaging.getInitialMessage();
      if (initialMessage != null) _handleOpenedMessage(initialMessage);
      final token = await messaging.getToken();
      if (notificationsAllowed && token != null) {
        await _register(token);
      } else if (!notificationsAllowed) {
        await _unregister();
      }
    } catch (error) {
      if (kDebugMode) {
        debugPrint(
          'CupBack push initialization failed (${error.runtimeType}).',
        );
      }
    }
  }

  static Future<String> _loadDeviceId() {
    return _deviceIdFuture ??= () async {
      final stored = await _secureStorage.read(key: _deviceIdStorageKey);
      if (stored != null &&
          RegExp(r'^[a-zA-Z0-9_-]{8,128}$').hasMatch(stored)) {
        return stored;
      }
      final deviceId =
          'device_${DateTime.now().millisecondsSinceEpoch}_${Random.secure().nextInt(1 << 32)}';
      await _secureStorage.write(key: _deviceIdStorageKey, value: deviceId);
      return deviceId;
    }();
  }

  static Future<void> _register(String token) async {
    try {
      if (!await notificationsEnabled()) {
        await _unregister();
        return;
      }
      final deviceId = await _loadDeviceId();
      final registered = await BackendService().registerPushDevice(
        deviceId: deviceId,
        pushToken: token,
      );
      if (!registered && kDebugMode) {
        final statusCode = BackendService().lastStatusCode;
        debugPrint(
          'CupBack push-device registration failed'
          '${statusCode == null ? '' : ' (HTTP $statusCode)'}.',
        );
      }
    } catch (error) {
      if (kDebugMode) {
        debugPrint(
          'CupBack push-device registration failed (${error.runtimeType}).',
        );
      }
    }
  }

  static Future<void> _unregister() async {
    try {
      final deviceId = await _loadDeviceId();
      await BackendService().unregisterPushDevice(deviceId);
    } catch (_) {}
  }

  static String? _orderIdFromMessage(RemoteMessage message) {
    final orderId = message.data['orderId']?.toString().trim();
    return orderId?.isNotEmpty == true
        ? orderId!.replaceFirst(RegExp(r'^#'), '')
        : null;
  }

  static Map<String, String> _extractMarketingData(Map<String, dynamic> data) {
    final extracted = <String, String>{};
    for (final key in const ['campaignId', 'cafeId', 'offerId', 'screen']) {
      final value = data[key]?.toString().trim() ?? '';
      if (value.isNotEmpty) extracted[key] = value;
    }
    return extracted;
  }

  static void _handleOpenedMessage(RemoteMessage message) {
    unawaited(recordRemoteNotification(message));
    final orderId = _orderIdFromMessage(message);
    if (orderId != null) {
      _emitNotificationOpen(orderId);
      return;
    }
    _emitMarketingOpen(_extractMarketingData(message.data));
  }

  static void _handleLocalMarketingTap(Map<String, String> data) {
    _emitMarketingOpen(data);
  }

  @visibleForTesting
  static void handleLocalMarketingTapForTest(Map<String, String> data) {
    _emitMarketingOpen(data);
  }

  @visibleForTesting
  static void resetMarketingTapDeduplicationForTest() {
    _reportedOpenedCampaignIds.clear();
    _lastMarketingTapKey = null;
    _lastMarketingTapAt = null;
  }

  static void _emitMarketingOpen(Map<String, String> data) {
    final campaignId = data['campaignId']?.trim() ?? '';
    final cafeId = data['cafeId']?.trim() ?? '';
    final offerId = data['offerId']?.trim() ?? '';
    final screen = data['screen']?.trim() ?? '';
    if (campaignId.isEmpty && cafeId.isEmpty && screen.isEmpty) return;

    if (campaignId.isNotEmpty && _reportedOpenedCampaignIds.add(campaignId)) {
      unawaited(BackendService().reportMarketingNotificationOpened(campaignId));
    }

    final tapKey = '$campaignId|$cafeId|$offerId|$screen';
    final now = DateTime.now();
    if (_lastMarketingTapKey == tapKey &&
        _lastMarketingTapAt != null &&
        now.difference(_lastMarketingTapAt!) < const Duration(seconds: 2)) {
      return;
    }
    _lastMarketingTapKey = tapKey;
    _lastMarketingTapAt = now;

    _marketingNotificationOpens.add({
      'campaignId': campaignId,
      'cafeId': cafeId,
      'offerId': offerId,
      'screen': screen,
    });
  }

  static Future<void> recordRemoteNotification(RemoteMessage message) async {
    if (!await notificationsEnabled()) return;
    final notification = message.notification;
    final orderId = _orderIdFromMessage(message);
    final state = message.data['state']?.toString();
    final campaignId = message.data['campaignId']?.toString().trim() ?? '';
    if (campaignId.isNotEmpty) {
      unawaited(
        BackendService().reportMarketingNotificationDelivered(campaignId),
      );
    }
    final title = notification?.title ?? message.data['title']?.toString();
    final body = notification?.body ?? message.data['body']?.toString();
    if (title == null || title.trim().isEmpty) return;
    final stableId = orderId != null && state != null
        ? 'order:$orderId:$state'
        : message.messageId ??
              message.data['notificationId']?.toString() ??
              'push:${message.sentTime?.millisecondsSinceEpoch ?? DateTime.now().millisecondsSinceEpoch}';
    await NotificationInboxService.add(
      id: stableId,
      title: title,
      body: body ?? '',
      orderId: orderId,
      createdAt: message.sentTime,
    );
  }

  static Future<void> _handleForegroundMessage(RemoteMessage message) async {
    final orderId = _orderIdFromMessage(message);
    if (orderId != null) _orderUpdateSignals.add(orderId);
    if (!await notificationsEnabled()) return;
    unawaited(recordRemoteNotification(message));
    final notification = message.notification;
    final state = message.data['state']?.toString();
    if (orderId != null && state != null && notification != null) {
      await showOrderStatusNotification(
        orderId: orderId,
        state: state,
        title: notification.title,
        body: notification.body,
      );
      return;
    }
    if (notification == null) return;
    final marketingData = _extractMarketingData(message.data);
    await OrderNotificationService.show(
      id: DateTime.now().millisecondsSinceEpoch.remainder(1 << 31),
      title: notification.title ?? 'CupBack',
      body: notification.body ?? '',
      orderId: orderId,
      marketingData: orderId == null && marketingData.isNotEmpty
          ? marketingData
          : null,
    );
  }

  static void _emitNotificationOpen(String orderId) {
    final normalizedId = orderId.trim().replaceFirst(RegExp(r'^#'), '');
    if (normalizedId.isNotEmpty) _orderNotificationOpens.add(normalizedId);
  }

  static Future<void> logoutCustomerSession() async {
    String? deviceId;
    try {
      final storedDeviceId = await _secureStorage.read(
        key: _deviceIdStorageKey,
      );
      if (storedDeviceId != null &&
          RegExp(r'^[a-zA-Z0-9_-]{8,128}$').hasMatch(storedDeviceId)) {
        deviceId = storedDeviceId;
      }
    } catch (error) {
      if (kDebugMode) {
        debugPrint(
          'CupBack could not read the stored push device ID (${error.runtimeType}).',
        );
      }
    }
    final backend = BackendService();
    final confirmed = await backend.logoutCustomer(deviceId: deviceId);
    if (!confirmed && kDebugMode) {
      final statusCode = backend.lastStatusCode;
      debugPrint(
        'CupBack customer logout cleanup was not confirmed'
        '${statusCode == null ? '' : ' (HTTP $statusCode)'}.',
      );
    }
  }
}
