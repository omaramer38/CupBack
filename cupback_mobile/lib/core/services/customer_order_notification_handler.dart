import '../models/order_model.dart';
import 'customer_order_update_service.dart';

class CustomerOrderNotificationHandler {
  const CustomerOrderNotificationHandler({
    required CustomerOrderUpdateService updates,
    required void Function(OrderModel order) onOpenOrder,
  }) : _updates = updates,
       _onOpenOrder = onOpenOrder;

  final CustomerOrderUpdateService _updates;
  final void Function(OrderModel order) _onOpenOrder;

  Future<void> handleForegroundSignal(String orderId) async {
    await _updates.refreshOrder(orderId);
  }

  Future<void> handleNotificationTap(String orderId) async {
    final order = await _updates.refreshOrder(orderId);
    if (order != null) _onOpenOrder(order);
  }
}
