import 'dart:async';

import 'package:flutter/material.dart';

import '../core/models/app_notification.dart';
import '../core/services/notification_inbox_service.dart';
import '../core/state/app_state.dart';
import '../core/theme/app_palette.dart';

class NotificationInboxScreen extends StatefulWidget {
  const NotificationInboxScreen({super.key});

  @override
  State<NotificationInboxScreen> createState() =>
      _NotificationInboxScreenState();
}

class _NotificationInboxScreenState extends State<NotificationInboxScreen> {
  List<AppNotification> _notifications = const [];
  StreamSubscription<List<AppNotification>>? _subscription;

  @override
  void initState() {
    super.initState();
    _subscription = NotificationInboxService.updates.listen((items) {
      if (mounted) setState(() => _notifications = items);
    });
    _load();
  }

  Future<void> _load() async {
    final items = await NotificationInboxService.load();
    if (mounted) setState(() => _notifications = items);
  }

  @override
  void dispose() {
    _subscription?.cancel();
    super.dispose();
  }

  String _timeLabel(DateTime value, bool isArabic) {
    final local = value.toLocal();
    final hour = local.hour.toString().padLeft(2, '0');
    final minute = local.minute.toString().padLeft(2, '0');
    final day = local.day.toString().padLeft(2, '0');
    final month = local.month.toString().padLeft(2, '0');
    return isArabic ? '$day/$month · $hour:$minute' : '$month/$day · $hour:$minute';
  }

  @override
  Widget build(BuildContext context) {
    final isArabic = AppStateScope.maybeOf(context)?.strings.isArabic ?? true;
    final palette = context.appPalette;

    return Scaffold(
      backgroundColor: palette.background,
      appBar: AppBar(
        title: Text(isArabic ? 'الإشعارات' : 'Notifications'),
        backgroundColor: palette.background,
        foregroundColor: palette.textMain,
      ),
      body: _notifications.isEmpty
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(32),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      Icons.notifications_none_rounded,
                      size: 48,
                      color: palette.textMuted,
                    ),
                    const SizedBox(height: 12),
                    Text(
                      isArabic ? 'لا توجد إشعارات محفوظة' : 'No saved notifications',
                      style: TextStyle(
                        color: palette.textMain,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      isArabic
                          ? 'ستظهر هنا آخر 3 إشعارات عند وصولها.'
                          : 'Your latest 3 notifications will appear here.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: palette.textMuted, fontSize: 12),
                    ),
                  ],
                ),
              ),
            )
          : ListView.separated(
              padding: const EdgeInsets.fromLTRB(18, 12, 18, 100),
              itemCount: _notifications.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final notification = _notifications[index];
                return Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: palette.surface,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: palette.border),
                    boxShadow: const [],
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 38,
                        height: 38,
                        decoration: BoxDecoration(
                          color: palette.primary.withValues(alpha: 0.1),
                          shape: BoxShape.circle,
                        ),
                        child: Icon(
                          notification.orderId == null
                              ? Icons.notifications_active_outlined
                              : Icons.coffee_rounded,
                          color: palette.primary,
                          size: 19,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              notification.title,
                              style: TextStyle(
                                color: palette.textMain,
                                fontWeight: FontWeight.w800,
                                fontSize: 14,
                              ),
                            ),
                            if (notification.body.isNotEmpty) ...[
                              const SizedBox(height: 4),
                              Text(
                                notification.body,
                                style: TextStyle(
                                  color: palette.textMuted,
                                  fontSize: 12,
                                  height: 1.4,
                                ),
                              ),
                            ],
                            const SizedBox(height: 8),
                            Text(
                              _timeLabel(notification.createdAt, isArabic),
                              style: TextStyle(
                                color: palette.textMuted,
                                fontSize: 10,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
    );
  }
}
