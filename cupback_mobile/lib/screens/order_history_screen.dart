import 'package:flutter/material.dart';

import '../core/models/order_model.dart';
import '../core/state/app_state.dart';
import '../core/theme/app_palette.dart';
import 'order_tracking_screen.dart';

class OrderHistoryScreen extends StatelessWidget {
  const OrderHistoryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final isArabic = appState.strings.isArabic;
    final orders = appState.orderHistory;

    return Scaffold(
      backgroundColor: context.appPalette.background,
      appBar: AppBar(title: Text(isArabic ? 'طلباتي' : 'My Orders')),
      body: orders.isEmpty
          ? Center(
              child: Text(
                isArabic ? 'لا توجد طلبات محفوظة بعد' : 'No saved orders yet',
              ),
            )
          : ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: orders.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final order = orders[index];
                final statusText = isArabic
                    ? order.statusTextAr
                    : order.statusTextEn;
                final date = order.createdAt;
                final dateText =
                    '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')}/${date.year}';
                return InkWell(
                  onTap: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => OrderTrackingScreen(order: order),
                      ),
                    );
                  },
                  borderRadius: BorderRadius.circular(16),
                  child: Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: context.appPalette.surface,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: context.appPalette.border),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '#${order.id}',
                                style: TextStyle(
                                  fontWeight: FontWeight.w800,
                                  color: context.appPalette.textMain,
                                ),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                '${order.cafeName} • $dateText',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: context.appPalette.textMuted,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 7,
                          ),
                          decoration: BoxDecoration(
                            color: order.status == OrderStatus.completed
                                ? const Color(0xFFEAF7EF)
                                : context.appPalette.surfaceAlt,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            statusText,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              color: order.status == OrderStatus.completed
                                  ? const Color(0xFF327253)
                                  : context.appPalette.secondary,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),
    );
  }
}
