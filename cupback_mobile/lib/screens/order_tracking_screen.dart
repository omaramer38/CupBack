import 'dart:async';

import 'package:flutter/material.dart';

import '../core/theme/app_colors.dart';
import '../core/theme/app_palette.dart';
import '../core/theme/app_theme.dart';
import '../core/state/app_state.dart';
import '../core/models/order_model.dart';
import '../core/navigation/order_tracking_route_observer.dart';
import '../core/widgets/pressable_scale.dart';
import '../core/widgets/rating_modal.dart';

class OrderTrackingScreen extends StatefulWidget {
  final OrderModel order;

  const OrderTrackingScreen({super.key, required this.order});

  @override
  State<OrderTrackingScreen> createState() => _OrderTrackingScreenState();
}

class _OrderTrackingScreenState extends State<OrderTrackingScreen>
    with RouteAware {
  bool _confirming = false;
  AppState? _appState;
  String? _trackingOrderId;
  ModalRoute<dynamic>? _route;
  bool _routeIsActive = true;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final route = ModalRoute.of(context);
    if (_route != route) {
      if (_route != null) orderTrackingRouteObserver.unsubscribe(this);
      _route = route;
      if (route != null) orderTrackingRouteObserver.subscribe(this, route);
    }
    _syncTrackingOrder();
  }

  @override
  void didPush() {
    _routeIsActive = true;
    _startTracking();
  }

  @override
  void didPushNext() {
    _routeIsActive = false;
    _stopTracking();
  }

  @override
  void didPopNext() {
    _routeIsActive = true;
    _startTracking();
  }

  @override
  void didPop() {
    _routeIsActive = false;
    _stopTracking();
  }

  @override
  void didUpdateWidget(covariant OrderTrackingScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.order.id == widget.order.id) return;
    _stopTracking();
    _trackingOrderId = widget.order.id.trim().replaceFirst(RegExp(r'^#'), '');
    _startTracking();
  }

  void _syncTrackingOrder() {
    final appState = AppStateScope.of(context);
    final nextOrderId = widget.order.id.trim().replaceFirst(RegExp(r'^#'), '');
    if (identical(_appState, appState) && _trackingOrderId == nextOrderId) {
      return;
    }
    _stopTracking();
    _appState = appState;
    _trackingOrderId = nextOrderId;
    _startTracking();
  }

  void _startTracking() {
    if (!_routeIsActive || _appState == null || _trackingOrderId == null) {
      return;
    }
    unawaited(_appState!.startOrderTracking(_trackingOrderId!));
  }

  void _stopTracking() {
    if (_appState != null && _trackingOrderId != null) {
      _appState!.stopOrderTracking(_trackingOrderId!);
    }
  }

  @override
  void dispose() {
    orderTrackingRouteObserver.unsubscribe(this);
    _stopTracking();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final strings = appState.strings;
    final isArabic = strings.isArabic;
    final order = appState.customerOrderById(widget.order.id) ?? widget.order;

    final orderCount = appState.getOrdersCountForCafe(order.cafeId);
    final remainingOrders = appState.getRemainingOrdersForReward(order.cafeId);

    return Scaffold(
      backgroundColor: context.appPalette.background,
      appBar: AppBar(
        backgroundColor: context.appPalette.surface,
        elevation: 0,
        title: Text(
          isArabic ? 'تتبع حالة الطلب' : 'Track Active Order',
          style: TextStyle(
            fontWeight: FontWeight.w800,
            fontSize: 17,
            color: context.appPalette.textMain,
          ),
        ),
        leading: IconButton(
          icon: Icon(
            Icons.arrow_back_rounded,
            color: context.appPalette.textMain,
          ),
          onPressed: () => Navigator.pop(context),
        ),
        actions: [
          IconButton(
            tooltip: isArabic ? 'مساعدة' : 'Help',
            icon: Icon(
              Icons.help_outline_rounded,
              color: context.appPalette.textMain,
            ),
            onPressed: () {
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(
                  content: Text(
                    isArabic
                        ? 'تواصل مع كافيه ${order.cafeName}'
                        : 'Contacting ${order.cafeName}',
                  ),
                  backgroundColor: context.appPalette.primary,
                ),
              );
            },
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // 1. Time Remaining & Live Status Hero Banner
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  colors: [
                    context.appPalette.textMain,
                    context.appPalette.primaryDeep,
                  ],
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                ),
                borderRadius: BorderRadius.circular(22),
                boxShadow: AppDecorations.elevatedCardShadow,
              ),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          'طلب #${order.id}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: Colors.white70,
                            fontSize: 13,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: context.appPalette.secondary.withValues(
                            alpha: 0.3,
                          ),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: context.appPalette.secondary.withValues(
                              alpha: 0.6,
                            ),
                          ),
                        ),
                        child: Text(
                          order.orderType,
                          style: TextStyle(
                            color: context.appPalette.accent,
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  Icon(
                    order.isRejected || order.isCancelled
                        ? Icons.cancel_rounded
                        : order.status == OrderStatus.ready
                        ? Icons.check_circle_rounded
                        : Icons.access_time_filled_rounded,
                    color: context.appPalette.accent,
                    size: 40,
                  ),
                  const SizedBox(height: 10),
                  Text(
                    order.isRejected
                        ? (isArabic ? 'تعذر قبول الطلب' : 'Order was rejected')
                        : order.isCancelled
                        ? (isArabic ? 'تم إلغاء الطلب' : 'Order was cancelled')
                        : order.status == OrderStatus.ready
                        ? (isArabic
                              ? 'طلبك جاهز للاستلام الآن! ☕'
                              : 'Your order is ready for pickup! ☕')
                        : (order.status == OrderStatus.completed
                              ? (isArabic
                                    ? 'تم استلام الطلب بنجاح 🎉'
                                    : 'Order Completed 🎉')
                              : (isArabic
                                    ? 'متبقي حوالي ${order.estimatedMinutesRemaining} دقائق'
                                    : 'Approx. ${order.estimatedMinutesRemaining} mins remaining')),
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 19,
                      fontWeight: FontWeight.w900,
                    ),
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${order.cafeName} • ${isArabic ? order.statusTextAr : order.statusTextEn}',
                    style: TextStyle(
                      color: Colors.white.withValues(alpha: 0.8),
                      fontSize: 12,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            // 2. Step-by-Step Progress Timeline
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: context.appPalette.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: context.appPalette.border, width: 1),
                boxShadow: AppDecorations.softCardShadow,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isArabic ? 'مراحل تجهيز الطلب' : 'Preparation Timeline',
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: context.appPalette.textMain,
                    ),
                  ),
                  const SizedBox(height: 16),
                  _buildTimelineStep(
                    title: isArabic
                        ? 'تم استلام وتأكيد الطلب'
                        : 'Order Received & Confirmed',
                    time: isArabic ? 'منذ دقائق' : 'Minutes ago',
                    isPassed: true,
                    isCurrent: order.status == OrderStatus.received,
                  ),
                  _buildTimelineConnector(
                    isPassed: order.status.index >= OrderStatus.preparing.index,
                  ),
                  _buildTimelineStep(
                    title: isArabic
                        ? 'قيد التحضير في الكافيه'
                        : 'Preparing at the Café',
                    time: order.status == OrderStatus.preparing
                        ? (isArabic
                              ? 'متبقي ${order.estimatedMinutesRemaining} د'
                              : '${order.estimatedMinutesRemaining}m left')
                        : '',
                    isPassed: order.status.index >= OrderStatus.preparing.index,
                    isCurrent: order.status == OrderStatus.preparing,
                  ),
                  _buildTimelineConnector(
                    isPassed: order.status.index >= OrderStatus.ready.index,
                  ),
                  _buildTimelineStep(
                    title: isArabic
                        ? 'جاهز للاستلام عند الكاشير'
                        : 'Ready for Pickup at Counter',
                    time: order.status == OrderStatus.ready
                        ? (isArabic ? 'الآن' : 'Now')
                        : '',
                    isPassed: order.status.index >= OrderStatus.ready.index,
                    isCurrent: order.status == OrderStatus.ready,
                  ),
                  _buildTimelineConnector(
                    isPassed: order.status == OrderStatus.completed,
                  ),
                  _buildTimelineStep(
                    title: isArabic
                        ? 'تم الاستلام وإضافة الأكواب'
                        : 'Completed & Stamped',
                    time: '',
                    isPassed: order.status == OrderStatus.completed,
                    isCurrent: order.status == OrderStatus.completed,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            // 3. Cafe Loyalty & Stamp Milestone Card (المطلوب نصاً من المستخدم)
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: context.appPalette.surfaceAlt,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: context.appPalette.secondary.withValues(alpha: 0.35),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: context.appPalette.secondary,
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(
                          Icons.loyalty_rounded,
                          color: Colors.white,
                          size: 18,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isArabic
                                  ? 'رميات الولاء في ${order.cafeName}'
                                  : 'Loyalty Stamps at ${order.cafeName}',
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                fontSize: 13.5,
                                color: context.appPalette.textMain,
                              ),
                            ),
                            Text(
                              isArabic
                                  ? 'إجمالي طلباتك: $orderCount طلبات مسجلة'
                                  : 'Total orders: $orderCount recorded',
                              style: TextStyle(
                                fontSize: 11,
                                color: context.appPalette.textMuted,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: context.appPalette.surface,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.card_giftcard_rounded,
                          color: context.appPalette.secondary,
                          size: 18,
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            isArabic
                                ? '🎉 باقي لك $remainingOrders طلبات وتكسب المشروب المجاني القادم!'
                                : '🎉 Just $remainingOrders more orders to claim your free reward!',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                              color: context.appPalette.secondary,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            // 4. Order Items & Cash Due Summary
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: context.appPalette.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: context.appPalette.border, width: 1),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    isArabic ? 'تفاصيل الفاتورة والدفع' : 'Payment & Items',
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: context.appPalette.textMain,
                    ),
                  ),
                  const SizedBox(height: 12),
                  ...order.items.map((item) {
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            '${item.quantity}x ${item.product.name}',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                              color: context.appPalette.textMain,
                            ),
                          ),
                          Text(
                            '${item.totalPrice.toStringAsFixed(0)} ج.م',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.bold,
                              color: context.appPalette.textMain,
                            ),
                          ),
                        ],
                      ),
                    );
                  }),
                  Divider(height: 20, color: context.appPalette.surfaceAlt),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          isArabic
                              ? 'المبلغ المطلوب دفعه كاش'
                              : 'Cash Amount Due',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w900,
                            color: context.appPalette.textMain,
                          ),
                        ),
                      ),
                      Text(
                        '${order.total.toStringAsFixed(0)} ج.م',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w900,
                          color: context.appPalette.secondary,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),

            if (order.status == OrderStatus.ready) ...[
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: _confirming
                      ? null
                      : () async {
                          final messenger = ScaffoldMessenger.of(context);
                          setState(() => _confirming = true);
                          final confirmed = await appState.confirmOrderReceived(
                            order.id,
                          );
                          if (!mounted) return;
                          setState(() => _confirming = false);
                          messenger.showSnackBar(
                            SnackBar(
                              content: Text(
                                confirmed
                                    ? (isArabic
                                          ? 'تم تأكيد استلام الطلب'
                                          : 'Order receipt confirmed')
                                    : (isArabic
                                          ? 'تعذر تأكيد الاستلام. حاول مرة أخرى'
                                          : 'Could not confirm receipt. Try again'),
                              ),
                            ),
                          );
                        },
                  icon: _confirming
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.check_circle_outline_rounded),
                  label: Text(
                    isArabic ? 'استلمت طلبي بالفعل' : 'I received my order',
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF327253),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 15),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 20),
            ],

            // 5. Post-Delivery Review & Rating Prompt
            if (order.status == OrderStatus.completed) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    colors: [context.appPalette.surfaceAlt, Color(0xFFFDF2E3)],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(
                    color: context.appPalette.secondary.withValues(alpha: 0.4),
                  ),
                  boxShadow: AppDecorations.softCardShadow,
                ),
                child: Column(
                  children: [
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: context.appPalette.secondary.withValues(
                              alpha: 0.15,
                            ),
                            shape: BoxShape.circle,
                          ),
                          child: Icon(
                            Icons.rate_review_rounded,
                            color: context.appPalette.secondary,
                            size: 24,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                order.hasBeenRated
                                    ? (isArabic
                                          ? 'تم تقييم هذا الطلب بنجاح! 🌟'
                                          : 'Order Rated! 🌟')
                                    : (isArabic
                                          ? 'كيف كانت قهوتك وتجربتك اليوم؟'
                                          : 'How was your coffee & experience?'),
                                style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w900,
                                  color: context.appPalette.textMain,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                order.hasBeenRated
                                    ? (isArabic
                                          ? 'شكراً لرأيك، يساعدنا على تقديم أفضل جودة دائماً.'
                                          : 'Thank you for your valuable feedback.')
                                    : (isArabic
                                          ? 'شاركنا تقييمك لـ ${order.cafeName} في ثوانٍ معدودة'
                                          : 'Rate ${order.cafeName} in just a few seconds'),
                                style: TextStyle(
                                  fontSize: 11.5,
                                  color: context.appPalette.textMuted,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    if (!order.hasBeenRated)
                      PressableScale(
                        scaleFactor: 0.95,
                        onTap: () {
                          RatingModal.show(
                            context,
                            order,
                            onSubmitted: () => setState(() {}),
                          );
                        },
                        child: Container(
                          width: double.infinity,
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          decoration: BoxDecoration(
                            gradient: LinearGradient(
                              colors: [
                                context.appPalette.primary,
                                context.appPalette.secondary,
                              ],
                            ),
                            borderRadius: BorderRadius.circular(14),
                            boxShadow: [
                              BoxShadow(
                                color: context.appPalette.textMain.withValues(
                                  alpha: 0.25,
                                ),
                                blurRadius: 8,
                                offset: const Offset(0, 3),
                              ),
                            ],
                          ),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              const Icon(
                                Icons.star_rounded,
                                color: Color(0xFFF59E0B),
                                size: 18,
                              ),
                              const SizedBox(width: 6),
                              Text(
                                isArabic
                                    ? 'قيّم التجربة والكافيه الآن ⭐'
                                    : 'Rate Your Experience Now ⭐',
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w900,
                                  fontSize: 13,
                                ),
                              ),
                            ],
                          ),
                        ),
                      )
                    else
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 8,
                        ),
                        decoration: BoxDecoration(
                          color: context.appPalette.surface,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: context.appPalette.border),
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            const Icon(
                              Icons.check_circle_rounded,
                              color: AppColors.success,
                              size: 16,
                            ),
                            const SizedBox(width: 6),
                            Text(
                              isArabic
                                  ? 'تم حفظ التقييم وحساب النقاط والكوبون'
                                  : 'Review recorded successfully',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                                color: context.appPalette.textMain,
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 20),
            ],

            // Return to Home Button
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                onPressed: () => Navigator.pop(context),
                style: ElevatedButton.styleFrom(
                  backgroundColor: context.appPalette.primary,
                  padding: const EdgeInsets.symmetric(vertical: 15),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
                child: Text(
                  isArabic ? 'العودة للرئيسية' : 'Return to Home',
                  style: TextStyle(
                    color: context.appPalette.onPrimary,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 20),
          ],
        ),
      ),
    );
  }

  Widget _buildTimelineStep({
    required String title,
    required String time,
    required bool isPassed,
    required bool isCurrent,
  }) {
    Color nodeColor = context.appPalette.border;
    if (isPassed) nodeColor = context.appPalette.textMain;
    if (isCurrent) nodeColor = context.appPalette.secondary;

    return Row(
      children: [
        Container(
          width: 24,
          height: 24,
          decoration: BoxDecoration(
            color: nodeColor,
            shape: BoxShape.circle,
            border: Border.all(
              color: isCurrent ? context.appPalette.accent : Colors.transparent,
              width: 2,
            ),
          ),
          child: isPassed
              ? const Icon(Icons.check, size: 14, color: Colors.white)
              : null,
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Text(
            title,
            style: TextStyle(
              fontSize: 13,
              fontWeight: isCurrent || isPassed
                  ? FontWeight.bold
                  : FontWeight.w500,
              color: isPassed
                  ? context.appPalette.textMain
                  : context.appPalette.textMuted,
            ),
          ),
        ),
        if (time.isNotEmpty)
          Text(
            time,
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.bold,
              color: context.appPalette.secondary,
            ),
          ),
      ],
    );
  }

  Widget _buildTimelineConnector({required bool isPassed}) {
    return Container(
      margin: const EdgeInsetsDirectional.only(start: 11),
      width: 2,
      height: 20,
      color: isPassed ? context.appPalette.textMain : context.appPalette.border,
    );
  }
}
