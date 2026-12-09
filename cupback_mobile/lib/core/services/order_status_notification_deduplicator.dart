import 'dart:collection';

class OrderStatusNotificationDeduplicator {
  static const int _maxRecentNotifications = 100;
  final Queue<String> _recentKeys = Queue<String>();
  final Set<String> _keys = <String>{};

  bool shouldDisplay({required String orderId, required String state}) {
    final key = '$orderId:$state';
    if (!_keys.add(key)) return false;
    _recentKeys.addLast(key);
    if (_recentKeys.length > _maxRecentNotifications) {
      _keys.remove(_recentKeys.removeFirst());
    }
    return true;
  }
}
