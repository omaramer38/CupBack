import 'dart:async';
import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import '../models/app_notification.dart';

class NotificationInboxService {
  NotificationInboxService._();

  static const _storageKey = 'cupback.notification-inbox.v1';
  static const _maxNotifications = 3;
  static final SharedPreferencesAsync _preferences = SharedPreferencesAsync();
  static final StreamController<List<AppNotification>> _updates =
      StreamController<List<AppNotification>>.broadcast();
  static Future<void> _writeQueue = Future<void>.value();

  static Stream<List<AppNotification>> get updates => _updates.stream;

  static Future<List<AppNotification>> load() async {
    try {
      final encoded = await _preferences.getStringList(_storageKey) ?? const [];
      return encoded
          .map((row) => AppNotification.fromJson(
                Map<String, dynamic>.from(jsonDecode(row) as Map),
              ))
          .where((item) => item.id.isNotEmpty && item.title.isNotEmpty)
          .take(_maxNotifications)
          .toList(growable: false);
    } catch (_) {
      return const [];
    }
  }

  static Future<void> add({
    required String id,
    required String title,
    required String body,
    String? orderId,
    DateTime? createdAt,
  }) async {
    final cleanTitle = title.trim();
    if (id.trim().isEmpty || cleanTitle.isEmpty) return;

    final operation = _writeQueue.then((_) async {
      try {
        final current = await load();
        final next = <AppNotification>[
          AppNotification(
            id: id,
            title: cleanTitle,
            body: body.trim(),
            createdAt: createdAt ?? DateTime.now(),
            orderId: orderId,
          ),
          ...current.where((item) => item.id != id),
        ].take(_maxNotifications).toList(growable: false);
        await _preferences.setStringList(
          _storageKey,
          next.map((item) => jsonEncode(item.toJson())).toList(),
        );
        _updates.add(next);
      } catch (_) {
        // Notification caching is best effort and must not interrupt push handling.
      }
    });
    _writeQueue = operation.catchError((_) {});
    await operation;
  }
}
