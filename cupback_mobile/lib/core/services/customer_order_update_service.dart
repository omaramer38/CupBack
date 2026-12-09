import 'dart:async';

import '../models/order_model.dart';

typedef CustomerOrderLoader = Future<OrderModel?> Function(String orderId);
typedef CustomerOrderUpdateHandler = void Function(OrderModel order);
typedef CustomerOrderErrorHandler = void Function(
  Object error,
  StackTrace stackTrace,
);

class CustomerOrderUpdateService {
  CustomerOrderUpdateService({
    required CustomerOrderLoader loadOrder,
    required CustomerOrderUpdateHandler onOrder,
    required CustomerOrderErrorHandler onError,
    this.pollingInterval = const Duration(seconds: 90),
  }) : _loadOrder = loadOrder,
       _onOrder = onOrder,
       _onError = onError;

  final CustomerOrderLoader _loadOrder;
  final CustomerOrderUpdateHandler _onOrder;
  final CustomerOrderErrorHandler _onError;
  final Duration pollingInterval;
  final Map<String, Completer<OrderModel?>> _inFlight = {};
  final Set<String> _refreshPending = {};

  Timer? _timer;
  String? _trackedOrderId;
  bool _paused = false;
  bool _disposed = false;
  int _sessionGeneration = 0;
  int _trackingGeneration = 0;

  bool get isTracking => _trackedOrderId != null;
  String? get trackedOrderId => _trackedOrderId;

  Future<OrderModel?> startTracking(String orderId) {
    final normalizedId = _normalizeOrderId(orderId);
    if (normalizedId.isEmpty || _disposed) return Future.value(null);
    if (_trackedOrderId == normalizedId && !_paused) {
      return Future.value(null);
    }
    if (_trackedOrderId != normalizedId || _paused) {
      stopTracking();
      _trackedOrderId = normalizedId;
      _paused = false;
      _trackingGeneration++;
      _schedulePolling(normalizedId);
    }
    return refreshOrder(normalizedId);
  }

  Future<OrderModel?> refreshOrder(String orderId) {
    final normalizedId = _normalizeOrderId(orderId);
    if (normalizedId.isEmpty || _disposed) return Future.value(null);

    final existing = _inFlight[normalizedId];
    if (existing != null) {
      _refreshPending.add(normalizedId);
      return existing.future;
    }

    final completer = Completer<OrderModel?>();
    _inFlight[normalizedId] = completer;
    unawaited(_drainRefreshes(normalizedId, completer));
    return completer.future;
  }

  void pause() {
    if (_trackedOrderId == null || _paused) return;
    _paused = true;
    _trackingGeneration++;
    _timer?.cancel();
    _timer = null;
  }

  Future<OrderModel?> resume() {
    final orderId = _trackedOrderId;
    if (orderId == null || !_paused || _disposed) return Future.value(null);
    _paused = false;
    _trackingGeneration++;
    _schedulePolling(orderId);
    return refreshOrder(orderId);
  }

  void stopTracking([String? orderId]) {
    final normalizedId = orderId == null ? null : _normalizeOrderId(orderId);
    if (normalizedId != null && normalizedId != _trackedOrderId) return;
    _timer?.cancel();
    _timer = null;
    if (_trackedOrderId != null) _trackingGeneration++;
    _trackedOrderId = null;
    _paused = false;
  }

  void clear() {
    _sessionGeneration++;
    _refreshPending.clear();
    stopTracking();
  }

  void dispose() {
    clear();
    _disposed = true;
  }

  void _schedulePolling(String orderId) {
    // Status updates arrive through authenticated SSE/FCM signals.
    // Do not periodically read the order from the database.
    _timer?.cancel();
    _timer = null;
  }

  Future<void> _drainRefreshes(
    String orderId,
    Completer<OrderModel?> completer,
  ) async {
    OrderModel? latestOrder;
    do {
      _refreshPending.remove(orderId);
      final sessionGeneration = _sessionGeneration;
      final trackingGeneration = _trackingGeneration;
      final wasTracking = _trackedOrderId == orderId;
      try {
        final order = await _loadOrder(orderId);
        final belongsToRequest =
            order != null && _normalizeOrderId(order.id) == orderId;
        final sessionIsCurrent =
            sessionGeneration == _sessionGeneration && !_disposed;
        final trackingIsCurrent =
            !wasTracking ||
            (_trackedOrderId == orderId &&
                trackingGeneration == _trackingGeneration &&
                !_paused);
        if (belongsToRequest && sessionIsCurrent && trackingIsCurrent) {
          _onOrder(order);
          latestOrder = order;
          if (_trackedOrderId == orderId && order.isTerminal) {
            stopTracking(orderId);
          }
        }
      } catch (error, stackTrace) {
        _onError(error, stackTrace);
      }
    } while (_refreshPending.remove(orderId) && !_disposed);

    _inFlight.remove(orderId);
    if (!completer.isCompleted) completer.complete(latestOrder);
  }

  String _normalizeOrderId(String orderId) =>
      orderId.trim().replaceFirst(RegExp(r'^#'), '');
}
