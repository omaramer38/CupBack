String? liveEventConnectionKey({
  required String? ownerToken,
  String? customerToken,
}) {
  final normalizedOwnerToken = ownerToken?.trim();
  if (normalizedOwnerToken?.isNotEmpty == true) {
    return 'owner:$normalizedOwnerToken';
  }
  final normalizedCustomerToken = customerToken?.trim();
  if (normalizedCustomerToken?.isNotEmpty == true) {
    return 'customer:$normalizedCustomerToken';
  }
  return null;
}

String? customerBearerAuthorizationHeader(String? customerToken) {
  final token = customerToken?.trim();
  if (token?.isNotEmpty != true) return null;
  return 'Bearer $token';
}

String? liveEventAuthorizationHeader({
  required String? ownerToken,
  String? customerToken,
}) {
  final normalizedOwnerToken = ownerToken?.trim();
  if (normalizedOwnerToken?.isNotEmpty == true) {
    return 'Bearer $normalizedOwnerToken';
  }
  return customerBearerAuthorizationHeader(customerToken);
}

Map<String, dynamic> customerLogoutRequestBody(String? deviceId) {
  final normalizedDeviceId = deviceId?.trim();
  if (normalizedDeviceId == null ||
      !RegExp(r'^[a-zA-Z0-9_-]{8,128}$').hasMatch(normalizedDeviceId)) {
    return const {};
  }
  return {'deviceId': normalizedDeviceId};
}

class ParsedSseMessage {
  const ParsedSseMessage({
    required this.data,
    this.id,
    this.event,
    this.retryMs,
  });

  final String data;
  final String? id;
  final String? event;
  final int? retryMs;
}

class SseLineParser {
  String? _eventName;
  String? _lastEventId;
  int? _retryMs;
  final List<String> _dataLines = [];

  String? get lastEventId => _lastEventId;
  int? get retryMs => _retryMs;

  ParsedSseMessage? addLine(String line) {
    if (line.isEmpty) {
      if (_dataLines.isEmpty) {
        _eventName = null;
        return null;
      }
      final message = ParsedSseMessage(
        data: _dataLines.join('\n'),
        id: _lastEventId,
        event: _eventName,
        retryMs: _retryMs,
      );
      _dataLines.clear();
      _eventName = null;
      return message;
    }

    if (line.startsWith(':')) {
      return null;
    }

    final colonIndex = line.indexOf(':');
    final field = colonIndex >= 0 ? line.substring(0, colonIndex) : line;
    var value = colonIndex >= 0 ? line.substring(colonIndex + 1) : '';
    if (value.startsWith(' ')) {
      value = value.substring(1);
    }

    switch (field) {
      case 'data':
        _dataLines.add(value);
        break;
      case 'event':
        _eventName = value;
        break;
      case 'id':
        if (!value.contains('\u0000')) {
          _lastEventId = value;
        }
        break;
      case 'retry':
        final parsed = int.tryParse(value.trim());
        if (parsed != null && parsed >= 0) {
          _retryMs = parsed;
        }
        break;
    }
    return null;
  }
}

class SseEventCheckpointTracker {
  SseEventCheckpointTracker({this.maxSeenIds = 2000});

  final int maxSeenIds;
  final Set<String> _seenIds = <String>{};
  String? _lastEventId;
  String? _lastEventTimestamp;

  String? get lastEventId => _lastEventId;
  String? get lastEventTimestamp => _lastEventTimestamp;

  bool recordAndShouldProcess({
    String? id,
    String? timestamp,
    String? eventName,
  }) {
    final normalizedTs = timestamp?.trim();
    if (normalizedTs != null && normalizedTs.isNotEmpty) {
      _lastEventTimestamp = normalizedTs;
    }
    final normalizedId = id?.trim();
    if (normalizedId == null || normalizedId.isEmpty) {
      return true;
    }
    _lastEventId = normalizedId;
    final isControlEvent = eventName != null &&
        eventName.trim().isNotEmpty &&
        eventName.trim() != 'message';
    if (isControlEvent) {
      return true;
    }
    if (_seenIds.contains(normalizedId)) {
      return false;
    }
    if (_seenIds.length >= maxSeenIds && _seenIds.isNotEmpty) {
      _seenIds.remove(_seenIds.first);
    }
    _seenIds.add(normalizedId);
    return true;
  }

  void clear() {
    _seenIds.clear();
    _lastEventId = null;
    _lastEventTimestamp = null;
  }
}
