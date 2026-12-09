import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/cafe.dart';
import '../models/cafe_offer.dart';
import '../models/product.dart';
import '../models/order_model.dart';
import '../models/cafe_customer.dart';
import '../models/app_config_model.dart';
import '../utils/live_event_connection_policy.dart';
import '../utils/phone_normalization.dart';

class BackendService {
  static final BackendService _instance = BackendService._internal();
  factory BackendService() => _instance;
  BackendService._internal();

  @visibleForTesting
  BackendService.forTest();

  static const String _configuredApiBase = String.fromEnvironment(
    'CUPBACK_API_BASE_URL',
  );
  static const String _pinnedCertSha1 = String.fromEnvironment(
    'CUPBACK_CERT_SHA1',
  );
  static const bool _isReleaseBuild = bool.fromEnvironment('dart.vm.product');
  static const FlutterSecureStorage _secureStorage = FlutterSecureStorage();
  static const String _customerTokenStorageKey = 'cupback.customer.session.v1';
  static const Set<String> _etagCacheablePaths = {
    '/app-config',
    '/cafes',
    '/offers',
    '/public/areas',
  };
  static const List<String> _developmentApiBases = [
    'http://10.0.2.2:3000/api', // Android Emulator only
    'http://127.0.0.1:3000/api', // Desktop development
    'http://localhost:3000/api',
  ];

  final HttpClient _sharedClient = HttpClient()
    ..connectionTimeout = const Duration(seconds: 4)
    ..idleTimeout = const Duration(seconds: 15);
  final Map<String, ({String etag, String body})> _memoryEtagCache = {};

  bool _verifyPinnedCertificate(HttpClientResponse res) {
    final expected = _pinnedCertSha1.trim().toLowerCase().replaceAll(':', '');
    if (expected.isEmpty) return true;
    final cert = res.certificate;
    if (cert == null) return false;
    final actual = cert.sha1
        .map((b) => b.toRadixString(16).padLeft(2, '0'))
        .join();
    return actual == expected;
  }

  Future<({String? etag, String? body})> _readCachedEtagEntry(
    String path,
  ) async {
    final mem = _memoryEtagCache[path];
    if (mem != null) return (etag: mem.etag, body: mem.body);
    try {
      final prefs = await SharedPreferences.getInstance();
      final body = prefs.getString('cupback.http_cache.v1.body.$path');
      final etag = prefs.getString('cupback.http_cache.v1.etag.$path');
      if (body != null && body.isNotEmpty) {
        if (etag != null && etag.isNotEmpty) {
          _memoryEtagCache[path] = (etag: etag, body: body);
        }
        return (etag: etag, body: body);
      }
    } catch (_) {}
    return (etag: null, body: null);
  }

  Future<void> _writeCachedEtagEntry(
    String path,
    String? etag,
    String body,
  ) async {
    if (etag != null && etag.isNotEmpty) {
      _memoryEtagCache[path] = (etag: etag, body: body);
    }
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('cupback.http_cache.v1.body.$path', body);
      if (etag != null && etag.isNotEmpty) {
        await prefs.setString('cupback.http_cache.v1.etag.$path', etag);
      }
    } catch (_) {}
  }

  static String _opaqueOrderKey(String identifier) {
    var hash = 0xcbf29ce484222325;
    for (final byte in utf8.encode(identifier.trim())) {
      hash ^= byte;
      hash = (hash * 0x100000001b3) & 0x7fffffffffffffff;
    }
    return 'cupback.secure.orders.v1.${hash.toRadixString(16)}';
  }

  Future<String?> readSecureCustomerOrdersJson(String identifier) async {
    try {
      return await _secureStorage.read(key: _opaqueOrderKey(identifier));
    } catch (_) {
      return null;
    }
  }

  Future<void> writeSecureCustomerOrdersJson(
    String identifier,
    String jsonPayload,
  ) async {
    try {
      await _secureStorage.write(
        key: _opaqueOrderKey(identifier),
        value: jsonPayload,
      );
    } catch (_) {}
  }

  Future<void> deleteSecureCustomerOrdersJson(String identifier) async {
    try {
      await _secureStorage.delete(key: _opaqueOrderKey(identifier));
    } catch (_) {}
  }

  Future<dynamic> getCachedPublicJson(String path) async {
    final cached = await _readCachedEtagEntry(path);
    if (cached.body == null) return null;
    try {
      return jsonDecode(cached.body!);
    } catch (_) {
      return null;
    }
  }

  List<String> get _candidateBases {
    final configured = _configuredApiBase.trim().replaceFirst(
      RegExp(r'/+$'),
      '',
    );
    if (configured.isNotEmpty) return [configured];
    if (_isReleaseBuild) return const [];
    return _developmentApiBases;
  }

  String? _workingBaseUrl;
  String? _ownerToken;
  String? _ownerCafeId;
  String? _ownerName;
  String? _customerToken;
  Completer<String?>? _resolveCompleter;
  bool _isOnline = false;
  String? lastError;
  String? lastErrorCode;
  int? lastStatusCode;
  bool ownerSessionRejected = false;
  bool customerSessionRejected = false;
  Map<String, int>? lastCustomerLoyaltySummary;

  bool get isOnline => _isOnline;
  String? get activeBaseUrl => _workingBaseUrl;
  String? get ownerCafeId => _ownerCafeId;
  String? get ownerName => _ownerName;

  void _attachOwnerToken(HttpClientRequest request, String path) {
    final protected = _requiresOwner(path);
    if (protected && _ownerToken != null) {
      final bearer = _ownerToken != null
          ? 'Bearer $_ownerToken'
          : customerBearerAuthorizationHeader(_customerToken);
      if (bearer != null) {
        request.headers.set(HttpHeaders.authorizationHeader, bearer);
      }
    }
  }

  void _attachCustomerToken(
    HttpClientRequest request,
    String path, {
    String? tokenOverride,
  }) {
    final authorizationHeader = _requiresCustomer(path)
        ? customerBearerAuthorizationHeader(tokenOverride ?? _customerToken)
        : null;
    if (authorizationHeader != null) {
      request.headers.set(HttpHeaders.authorizationHeader, authorizationHeader);
    }
  }

  void _beginRequest(String path) {
    lastError = null;
    lastErrorCode = null;
    lastStatusCode = null;
    if (_requiresOwner(path)) ownerSessionRejected = false;
    if (_requiresCustomer(path)) customerSessionRejected = false;
  }

  bool _requiresCustomer(String path) =>
      customerPathRequiresAuthorization(path) ||
      path.startsWith('/customer/auth/session') ||
      path.startsWith('/customer/auth/phone-change/') ||
      path == '/customer/auth/logout' ||
      path.startsWith('/push/devices') ||
      path.startsWith('/customer/loyalty') ||
      path.startsWith('/customer/cafes/') ||
      path.startsWith('/customer/favorite-cafes') ||
      path.startsWith('/customer/marketing-preferences') ||
      path.startsWith('/customer/marketing/') ||
      path.startsWith('/customer/preferred-areas') ||
      path.startsWith('/customer/preferred-area-offers') ||
      path.startsWith('/customer/offers/nearby') ||
      path.startsWith('/offers/nearby') ||
      path == '/orders' ||
      path.startsWith('/orders/') ||
      (path.startsWith('/cafes/') &&
          (path.endsWith('/reviews') || path.endsWith('/offers/validate')));

  void _setNetworkError() {
    _isOnline = false;
    lastError = 'Could not reach the server.';
    lastErrorCode = 'network_error';
    lastStatusCode = null;
  }

  Future<String?> _baseForRequest(String path) async {
    _beginRequest(path);
    final base = await _resolveBaseUrl();
    if (base == null) _isOnline = false;
    return base;
  }

  bool _requiresOwner(String path) {
    if (path.startsWith('/owner/cafes/') ||
        RegExp(r'^/orders/[^/]+/(status|confirm)$').hasMatch(path) ||
        path.contains('/stamps')) {
      return true;
    }
    if (path.startsWith('/cafes/')) {
      final segments = path.split('/').where((s) => s.isNotEmpty).toList();
      if (segments.length >= 3) {
        final section = segments[2];
        if (section == 'reviews' || section == 'public-reviews') return false;
        return const {
          'orders',
          'offers',
          'customers',
          'branding',
          'menu',
          'status',
        }.contains(section);
      }
    }
    return false;
  }

  Future<Map<String, dynamic>?> loginCafeOwner(
    String phone,
    String password,
  ) async {
    final result = await _post('/owner/login', {
      'phone': phone,
      'password': password,
    });
    if (result is Map && result['success'] == true && result['data'] is Map) {
      final data = Map<String, dynamic>.from(result['data'] as Map);
      if (data['token'] is String && data['cafeId'] is String) {
        _ownerToken = data['token'] as String;
        _ownerCafeId = data['cafeId'] as String;
        _ownerName = data['name']?.toString();
        startLiveEventsStream();
        return data;
      }
    }
    return null;
  }

  void logoutCafeOwner() {
    _ownerToken = null;
    _ownerCafeId = null;
    _ownerName = null;
    stopLiveEventsStream();
  }

  void refreshLiveEventsAuthentication({bool connect = true}) {
    _skipNextReconnectRefresh = true;
    stopLiveEventsStream();
    if (connect) {
      startLiveEventsStream();
    }
  }

  Future<String?> _resolveBaseUrl() async {
    if (_workingBaseUrl != null) return _workingBaseUrl;
    if (_resolveCompleter != null) return _resolveCompleter!.future;

    final completer = Completer<String?>();
    _resolveCompleter = completer;
    final candidates = _candidateBases;

    if (candidates.isEmpty) {
      lastError =
          'CUPBACK_API_BASE_URL must be set to the deployed HTTPS API URL.';
      _resolveCompleter = null;
      completer.complete(null);
      return completer.future;
    }

    if (_configuredApiBase.trim().isNotEmpty) {
      final configuredUri = Uri.tryParse(candidates.first);
      if (configuredUri == null ||
          !configuredUri.hasAuthority ||
          !['http', 'https'].contains(configuredUri.scheme)) {
        lastError = 'CUPBACK_API_BASE_URL is not a valid HTTP API URL.';
        _resolveCompleter = null;
        completer.complete(null);
        return completer.future;
      }
      if (_isReleaseBuild && configuredUri.scheme != 'https') {
        lastError = 'Release builds require an HTTPS CUPBACK_API_BASE_URL.';
        _resolveCompleter = null;
        completer.complete(null);
        return completer.future;
      }
      _workingBaseUrl = candidates.first;
      _resolveCompleter = null;
      completer.complete(_workingBaseUrl);
      return completer.future;
    }

    String? found;
    List<String> errors = [];
    for (final base in candidates) {
      try {
        final client = HttpClient()
          ..connectionTimeout = const Duration(seconds: 3);
        final uri = Uri.parse('$base/health');
        final request = await client.getUrl(uri);
        final response = await request.close().timeout(
          const Duration(seconds: 3),
        );
        if (response.statusCode == 200) {
          found = base;
          _workingBaseUrl = base;
          _isOnline = true;
          lastError = null;
          print('✅ [CupBack LiveSync] Connected to Backend Server at: $base');
          client.close();
          break;
        }
        client.close();
      } catch (e) {
        errors.add('$base ($e)');
        print('⚠️ [CupBack LiveSync] Probe failed for $base: $e');
      }
    }
    if (found == null) {
      lastError = 'تعذر الاتصال بالسيرفر: ${errors.join(" | ")}';
    }
    _resolveCompleter = null;
    completer.complete(found);
    return found;
  }

  Future<dynamic> _get(String path) async {
    final base = await _baseForRequest(path);
    if (base == null) return null;

    final basePath = path.split('?').first;
    final isEtagCacheable = _etagCacheablePaths.contains(basePath);
    final cachedEntry = isEtagCacheable
        ? await _readCachedEtagEntry(path)
        : (etag: null, body: null);

    try {
      final uri = Uri.parse('$base$path');
      final req = await _sharedClient.getUrl(uri);
      _attachOwnerToken(req, path);
      _attachCustomerToken(req, path);
      req.headers.set(HttpHeaders.contentTypeHeader, 'application/json');
      req.headers.set(HttpHeaders.acceptHeader, 'application/json');
      if (cachedEntry.etag != null && cachedEntry.etag!.isNotEmpty) {
        req.headers.set(HttpHeaders.ifNoneMatchHeader, cachedEntry.etag!);
      }

      final res = await req.close().timeout(const Duration(seconds: 5));
      if (!_verifyPinnedCertificate(res)) {
        await res.drain<void>();
        _setNetworkError();
        return null;
      }

      if (res.statusCode == HttpStatus.notModified &&
          cachedEntry.body != null) {
        await res.drain<void>();
        _isOnline = true;
        lastError = null;
        lastErrorCode = null;
        lastStatusCode = HttpStatus.ok;
        return jsonDecode(cachedEntry.body!);
      }

      final responseBody = await res.transform(utf8.decoder).join();

      if (res.statusCode >= 200 && res.statusCode < 300) {
        _isOnline = true;
        lastError = null;
        lastErrorCode = null;
        lastStatusCode = res.statusCode;
        if (isEtagCacheable && responseBody.isNotEmpty) {
          final etag = res.headers.value(HttpHeaders.etagHeader);
          unawaited(_writeCachedEtagEntry(path, etag, responseBody));
        }
        return jsonDecode(responseBody);
      } else {
        _setResponseError(res.statusCode, responseBody, path: path);
        return null;
      }
    } catch (e) {
      _setNetworkError();
      return null;
    }
  }

  Future<dynamic> _post(
    String path,
    Map<String, dynamic> body, {
    Duration timeout = const Duration(seconds: 5),
  }) async {
    final base = await _baseForRequest(path);
    if (base == null) return null;

    try {
      final uri = Uri.parse('$base$path');
      final req = await _sharedClient.postUrl(uri);
      _attachOwnerToken(req, path);
      _attachCustomerToken(req, path);
      req.headers.set(HttpHeaders.contentTypeHeader, 'application/json');
      req.headers.set(HttpHeaders.acceptHeader, 'application/json');

      final jsonBytes = utf8.encode(jsonEncode(body));
      req.add(jsonBytes);

      final res = await req.close().timeout(timeout);
      if (!_verifyPinnedCertificate(res)) {
        await res.drain<void>();
        _setNetworkError();
        return null;
      }
      final responseBody = await res.transform(utf8.decoder).join();

      if (res.statusCode >= 200 && res.statusCode < 300) {
        _isOnline = true;
        lastError = null;
        lastErrorCode = null;
        lastStatusCode = res.statusCode;
        return jsonDecode(responseBody);
      } else {
        _setResponseError(res.statusCode, responseBody, path: path);
        return null;
      }
    } catch (e) {
      _setNetworkError();
      return null;
    }
  }

  Future<dynamic> _patch(String path, Map<String, dynamic> body) async {
    final base = await _baseForRequest(path);
    if (base == null) return null;

    try {
      final uri = Uri.parse('$base$path');
      final req = await _sharedClient.patchUrl(uri);
      _attachOwnerToken(req, path);
      _attachCustomerToken(req, path);
      req.headers.set(HttpHeaders.contentTypeHeader, 'application/json');
      req.headers.set(HttpHeaders.acceptHeader, 'application/json');

      final jsonBytes = utf8.encode(jsonEncode(body));
      req.add(jsonBytes);

      final res = await req.close().timeout(const Duration(seconds: 5));
      if (!_verifyPinnedCertificate(res)) {
        await res.drain<void>();
        _setNetworkError();
        return null;
      }
      final responseBody = await res.transform(utf8.decoder).join();

      if (res.statusCode >= 200 && res.statusCode < 300) {
        _isOnline = true;
        lastStatusCode = res.statusCode;
        lastError = null;
        lastErrorCode = null;
        return jsonDecode(responseBody);
      } else {
        _setResponseError(res.statusCode, responseBody, path: path);
        return null;
      }
    } catch (e) {
      _setNetworkError();
      return null;
    }
  }

  Future<dynamic> _put(
    String path,
    Map<String, dynamic> body, {
    String? customerToken,
  }) async {
    final base = await _baseForRequest(path);
    if (base == null) return null;
    try {
      final uri = Uri.parse('$base$path');
      final req = await _sharedClient.putUrl(uri);
      _attachOwnerToken(req, path);
      _attachCustomerToken(req, path, tokenOverride: customerToken);
      req.headers.set(HttpHeaders.contentTypeHeader, 'application/json');
      req.headers.set(HttpHeaders.acceptHeader, 'application/json');
      req.add(utf8.encode(jsonEncode(body)));
      final res = await req.close().timeout(const Duration(seconds: 5));
      if (!_verifyPinnedCertificate(res)) {
        await res.drain<void>();
        _setNetworkError();
        return null;
      }
      final responseBody = await res.transform(utf8.decoder).join();
      if (res.statusCode >= 200 && res.statusCode < 300) {
        _isOnline = true;
        lastError = null;
        lastErrorCode = null;
        lastStatusCode = res.statusCode;
        return jsonDecode(responseBody);
      }
      _setResponseError(res.statusCode, responseBody, path: path);
      return null;
    } catch (_) {
      _setNetworkError();
      return null;
    }
  }

  Future<dynamic> _delete(String path) async {
    final base = await _baseForRequest(path);
    if (base == null) return null;

    try {
      final uri = Uri.parse('$base$path');
      final req = await _sharedClient.deleteUrl(uri);
      _attachOwnerToken(req, path);
      _attachCustomerToken(req, path);
      req.headers.set(HttpHeaders.contentTypeHeader, 'application/json');

      final res = await req.close().timeout(const Duration(seconds: 5));
      if (!_verifyPinnedCertificate(res)) {
        await res.drain<void>();
        _setNetworkError();
        return null;
      }
      final responseBody = await res.transform(utf8.decoder).join();

      if (res.statusCode >= 200 && res.statusCode < 300) {
        _isOnline = true;
        lastStatusCode = res.statusCode;
        lastError = null;
        lastErrorCode = null;
        return jsonDecode(responseBody);
      } else {
        _setResponseError(res.statusCode, responseBody, path: path);
        return null;
      }
    } catch (e) {
      _setNetworkError();
      return null;
    }
  }

  // --------------------------------------------------------------------------
  // PUBLIC API METHODS
  // --------------------------------------------------------------------------

  void _setResponseError(
    int statusCode,
    String responseBody, {
    required String path,
  }) {
    lastStatusCode = statusCode;
    ownerSessionRejected =
        _requiresOwner(path) && (statusCode == 401 || statusCode == 403);
    customerSessionRejected =
        _requiresCustomer(path) && statusCode == HttpStatus.unauthorized;
    try {
      final decoded = jsonDecode(responseBody);
      if (decoded is Map) {
        lastError = decoded['error']?.toString() ?? 'The request failed.';
        lastErrorCode = decoded['code']?.toString();
        return;
      }
    } on FormatException {
      lastError = null;
      lastErrorCode = null;
    }
    lastError = 'The request failed.';
    lastErrorCode = null;
  }

  Future<Map<String, dynamic>?> requestCustomerOtp({
    required String name,
    required String phone,
  }) async {
    final canonicalPhone = canonicalizeEgyptianPhone(phone);
    if (canonicalPhone == null) return null;
    final response = await _post('/customer/auth/otp/request', {
      'name': name,
      'phone': canonicalPhone,
    });
    if (response is Map &&
        response['success'] == true &&
        response['data'] is Map) {
      return Map<String, dynamic>.from(response['data'] as Map);
    }
    return null;
  }

  Future<Map<String, dynamic>?> verifyCustomerOtp({
    required String challengeId,
    required String code,
    required String name,
  }) async {
    final response = await _post('/customer/auth/otp/verify', {
      'challengeId': challengeId,
      'code': code,
      'name': name,
    });
    return _acceptCustomerSession(response);
  }

  Future<Map<String, dynamic>?> requestPhoneChangeOtp(String phone) async {
    final canonicalPhone = canonicalizeEgyptianPhone(phone);
    if (canonicalPhone == null) return null;
    final response = await _post('/customer/auth/phone-change/request', {
      'phone': canonicalPhone,
    });
    if (response is Map &&
        response['success'] == true &&
        response['data'] is Map) {
      return Map<String, dynamic>.from(response['data'] as Map);
    }
    return null;
  }

  Future<Map<String, dynamic>?> verifyPhoneChangeOtp({
    required String challengeId,
    required String code,
  }) async {
    final response = await _post('/customer/auth/phone-change/verify', {
      'challengeId': challengeId,
      'code': code,
    });
    return _acceptCustomerSession(response);
  }

  Future<Map<String, dynamic>?> _acceptCustomerSession(dynamic response) async {
    if (response is! Map ||
        response['success'] != true ||
        response['data'] is! Map) {
      return null;
    }
    final data = Map<String, dynamic>.from(response['data'] as Map);
    final token = data['token'];
    if (token is! String || data['customer'] is! Map) return null;
    final customer = Map<String, dynamic>.from(data['customer'] as Map);
    data.remove('token');
    data['customer'] = customer;
    await _secureStorage.write(key: _customerTokenStorageKey, value: token);
    _customerToken = token;
    return data;
  }

  Future<Map<String, dynamic>?> restoreCustomerSession() async {
    final token = await _secureStorage.read(key: _customerTokenStorageKey);
    if (token == null || token.isEmpty) return null;
    _customerToken = token;
    final response = await _get('/customer/auth/session');
    if (response is Map &&
        response['success'] == true &&
        response['data'] is Map) {
      final data = Map<String, dynamic>.from(response['data'] as Map);
      if (data['customer'] is Map) {
        return Map<String, dynamic>.from(data['customer'] as Map);
      }
    }
    if (lastStatusCode == 401 || lastStatusCode == 403) {
      await clearCustomerSession();
    }
    return null;
  }

  Future<Map<String, dynamic>?> getMarketingPreferences() async {
    final response = await _get('/customer/marketing-preferences');
    if (response is Map &&
        response['success'] == true &&
        response['data'] is Map) {
      return Map<String, dynamic>.from(response['data'] as Map);
    }
    return null;
  }

  Future<Map<String, dynamic>?> updateCustomerName(String name) async {
    final sessionToken = _customerToken;
    if (sessionToken == null || name.trim().isEmpty) return null;
    final response = await _put('/customer/auth/profile', {
      'name': name.trim(),
    }, customerToken: sessionToken);
    if (response is Map &&
        response['success'] == true &&
        response['data'] is Map) {
      final data = Map<String, dynamic>.from(response['data'] as Map);
      if (data['customer'] is Map) {
        return Map<String, dynamic>.from(data['customer'] as Map);
      }
    }
    return null;
  }

  Future<bool> setMarketingConsent(bool enabled) async {
    final response = await _put('/customer/marketing-preferences', {
      'enabled': enabled,
      'disclosureVersion': 'marketing-v1',
    });
    return response is Map && response['success'] == true;
  }

  Future<bool> setCafeMarketingMute(String cafeId, bool muted) async {
    final response = await _put(
      '/customer/marketing-preferences/cafes/${Uri.encodeComponent(cafeId)}',
      {'muted': muted},
    );
    return response is Map && response['success'] == true;
  }

  Future<List<String>> getFavoriteCafes() async {
    final response = await _get('/customer/favorite-cafes');
    if (response is! Map ||
        response['success'] != true ||
        response['data'] is! List)
      return const [];
    return (response['data'] as List).whereType<String>().toList(
      growable: false,
    );
  }

  Future<bool> setFavoriteCafe(String cafeId, bool favorite) async {
    final response = await _put(
      '/customer/favorite-cafes/${Uri.encodeComponent(cafeId)}',
      {'favorite': favorite},
    );
    return response is Map && response['success'] == true;
  }

  Future<List<Map<String, dynamic>>> fetchNearbyCafeCoordinates() async {
    if (_customerToken != null && _customerToken!.isNotEmpty) {
      final response = await _get('/customer/offers/nearby/coordinates');
      if (response is Map &&
          response['success'] == true &&
          response['data'] is List) {
        return (response['data'] as List)
            .whereType<Map>()
            .map((row) => Map<String, dynamic>.from(row))
            .toList(growable: false);
      }
    }
    return fetchPublicNearbyCafeCoordinates();
  }

  Future<List<Map<String, dynamic>>> fetchPublicNearbyCafeCoordinates() async {
    final response = await _get('/public/nearby-cafes');
    if (response is! Map ||
        response['success'] != true ||
        response['data'] is! List) {
      return const [];
    }
    return (response['data'] as List)
        .whereType<Map>()
        .map((row) => Map<String, dynamic>.from(row))
        .toList(growable: false);
  }

  Future<List<CafeOffer>?> fetchCafeOffers(String cafeId) async {
    final response = await _get(
      '/cafes/${Uri.encodeComponent(cafeId)}/public-offers',
    );
    if (response is! Map ||
        response['success'] != true ||
        response['data'] is! List) {
      return null;
    }
    return (response['data'] as List)
        .whereType<Map>()
        .map((row) => CafeOffer.fromJson(Map<String, dynamic>.from(row)))
        .toList(growable: false);
  }

  Future<Map<String, dynamic>?> validateCafeOfferCode({
    required String cafeId,
    required String code,
    required List<Map<String, dynamic>> items,
  }) async {
    final response = await _post(
      '/cafes/${Uri.encodeComponent(cafeId)}/offers/validate',
      {'code': code.trim(), 'items': items},
      timeout: const Duration(seconds: 8),
    );
    if (response is Map &&
        response['success'] == true &&
        response['data'] is Map) {
      return Map<String, dynamic>.from(response['data'] as Map);
    }
    return null;
  }

  Future<Map<String, dynamic>?> fetchNearbyOffer(String cafeId) async {
    final response = await _get(
      '/offers/nearby?cafe_id=${Uri.encodeComponent(cafeId)}',
    );
    if (response is Map &&
        response['success'] == true &&
        response['data'] is Map) {
      return Map<String, dynamic>.from(response['data'] as Map);
    }
    return null;
  }

  Future<bool> logoutCustomer({String? deviceId}) async {
    var confirmed = true;
    if (_customerToken != null) {
      final response = await _post(
        '/customer/auth/logout',
        customerLogoutRequestBody(deviceId),
      );
      confirmed = response is Map && response['success'] == true;
    }
    await clearCustomerSession();
    return confirmed;
  }

  Future<bool> deleteCustomerAccount() async {
    if (_customerToken == null) return false;
    final response = await _delete('/customer/auth/account');
    if (response is Map && response['success'] == true) {
      await clearCustomerSession();
      return true;
    }
    return false;
  }

  Future<void> clearCustomerSession() async {
    _customerToken = null;
    await _secureStorage.delete(key: _customerTokenStorageKey);
    if (_ownerToken == null) stopLiveEventsStream();
  }

  String? resolveMediaUrl(String? rawUrl) {
    final value = rawUrl?.trim();
    if (value == null || value.isEmpty) return rawUrl;
    final uri = Uri.tryParse(value);
    final baseStr =
        _workingBaseUrl ??
        (_candidateBases.isNotEmpty ? _candidateBases.first : '');
    final base = Uri.tryParse(baseStr);
    if (uri == null || base == null || !base.hasAuthority) return rawUrl;
    final isUploadPath =
        uri.path.startsWith('/uploads/') ||
        uri.path.startsWith('/api/uploads/');
    final isLocalUpload =
        (uri.host == 'localhost' || uri.host == '127.0.0.1') && isUploadPath;
    final isRelativeUpload = !uri.hasAuthority && isUploadPath;
    if (!isLocalUpload && !isRelativeUpload) return rawUrl;
    final origin = Uri(
      scheme: base.scheme,
      host: base.host,
      port: base.hasPort ? base.port : null,
    );
    return origin
        .resolveUri(
          Uri(
            path: uri.path,
            query: uri.query.isEmpty ? null : uri.query,
            fragment: uri.fragment.isEmpty ? null : uri.fragment,
          ),
        )
        .toString();
  }

  Map<String, dynamic> _normalizeCafePayloadMedia(
    Map<String, dynamic> rawCafe,
  ) {
    final normalized = Map<String, dynamic>.from(rawCafe);
    for (final key in ['image', 'logo']) {
      final v = normalized[key]?.toString();
      if (v != null && v.isNotEmpty) {
        normalized[key] = resolveMediaUrl(v);
      }
    }
    if (normalized['gallery'] is List) {
      normalized['gallery'] = (normalized['gallery'] as List)
          .map((item) => resolveMediaUrl(item?.toString()) ?? '')
          .where((item) => item.isNotEmpty)
          .toList(growable: false);
    }
    if (normalized['branding'] is Map) {
      final branding = Map<String, dynamic>.from(normalized['branding'] as Map);
      for (final key in ['coverImage', 'logoImage']) {
        final v = branding[key]?.toString();
        if (v != null && v.isNotEmpty) {
          branding[key] = resolveMediaUrl(v);
        }
      }
      if (branding['gallery'] is List) {
        branding['gallery'] = (branding['gallery'] as List)
            .map((item) => resolveMediaUrl(item?.toString()) ?? '')
            .where((item) => item.isNotEmpty)
            .toList(growable: false);
      }
      normalized['branding'] = branding;
    }
    if (normalized['menu'] is List) {
      normalized['menu'] = (normalized['menu'] as List)
          .map((entry) {
            if (entry is! Map) return entry;
            final prod = Map<String, dynamic>.from(entry);
            final img = prod['image']?.toString();
            if (img != null && img.isNotEmpty) {
              prod['image'] = resolveMediaUrl(img);
            }
            return prod;
          })
          .toList(growable: false);
    }
    return normalized;
  }

  AppConfigModel? _parseAppConfigResponse(dynamic res) {
    if (res is! Map || res['success'] != true || res['data'] is! Map) {
      return null;
    }
    final config = Map<String, dynamic>.from(res['data'] as Map);
    Map<String, dynamic> resolveBannerImages(Map<String, dynamic> banner) {
      final resolved = Map<String, dynamic>.from(banner);
      for (final key in ['sideImageUrl', 'imageUrl', 'backgroundImageUrl']) {
        final value = resolved[key]?.toString();
        if (value == null || value.isEmpty) continue;
        resolved[key] = resolveMediaUrl(value) ?? value;
      }
      return resolved;
    }

    if (config['heroBanner'] is Map) {
      config['heroBanner'] = resolveBannerImages(
        Map<String, dynamic>.from(config['heroBanner'] as Map),
      );
    }
    if (config['banners'] is List) {
      config['banners'] = (config['banners'] as List)
          .whereType<Map>()
          .map(
            (banner) => resolveBannerImages(Map<String, dynamic>.from(banner)),
          )
          .toList();
    }
    return AppConfigModel.fromJson(config);
  }

  Future<AppConfigModel?> getCachedAppConfig() async {
    try {
      return _parseAppConfigResponse(await getCachedPublicJson('/app-config'));
    } catch (_) {
      return null;
    }
  }

  /// Fetch platform app config (dynamic theme, hero banner, search, categories, sections)
  Future<AppConfigModel?> fetchAppConfig() async {
    try {
      return _parseAppConfigResponse(await _get('/app-config'));
    } catch (_) {
      return null;
    }
  }

  List<Cafe>? _parseCafesResponse(dynamic res) {
    if (res is Map && res['success'] == true && res['data'] is List) {
      return (res['data'] as List)
          .whereType<Map>()
          .map(
            (item) => Cafe.fromJson(
              _normalizeCafePayloadMedia(Map<String, dynamic>.from(item)),
            ),
          )
          .toList();
    }
    return null;
  }

  static const int _compactPageSize = 100;
  static const int _maxDirectoryPages = 10;
  static const String _compactDirectoryPath =
      '/cafes?compact=true&limit=100&offset=0';

  Future<List<Cafe>?> getCachedCafes() async =>
      _parseCafesResponse(await getCachedPublicJson(_compactDirectoryPath));

  /// Fetch paginated compact cafes directory (header + branding + featured trending drink;
  /// automatically loads subsequent ETag-cached pages if count >= page size so no cafés
  /// beyond the first page are ever truncated, while full menus load lazily via fetchCafe()).
  Future<List<Cafe>?> fetchCafes() async {
    final all = <Cafe>[];
    final seenIds = <String>{};
    for (var pageIdx = 0; pageIdx < _maxDirectoryPages; pageIdx++) {
      final offset = pageIdx * _compactPageSize;
      final page = _parseCafesResponse(
        await _get(
          '/cafes?compact=true&limit=$_compactPageSize&offset=$offset',
        ),
      );
      if (page == null) {
        return pageIdx == 0 ? null : all;
      }
      for (final cafe in page) {
        if (seenIds.add(cafe.id)) {
          all.add(cafe);
        }
      }
      if (page.length < _compactPageSize) break;
    }
    return all;
  }

  /// Fetch single cafe
  Future<Cafe?> fetchCafe(String cafeId) async {
    final res = await _get('/cafes/${Uri.encodeComponent(cafeId)}');
    if (res is Map && res['success'] == true && res['data'] is Map) {
      return Cafe.fromJson(
        _normalizeCafePayloadMedia(
          Map<String, dynamic>.from(res['data'] as Map),
        ),
      );
    }
    return null;
  }

  List<CafeOffer>? _parseOffersResponse(dynamic res) {
    if (res is! Map || res['success'] != true || res['data'] is! List) {
      return null;
    }
    return (res['data'] as List)
        .whereType<Map>()
        .map((row) => CafeOffer.fromJson(Map<String, dynamic>.from(row)))
        .where((offer) => offer.isActive)
        .toList(growable: false);
  }

  Future<List<CafeOffer>?> getCachedPublicOffers() async =>
      _parseOffersResponse(await getCachedPublicJson('/offers'));

  Future<({List<CafeOffer> offers, bool hasMore})?> fetchPublicOffersPage({
    int limit = 60,
    int offset = 0,
  }) async {
    final safeLimit = limit.clamp(1, 100);
    final safeOffset = offset < 0 ? 0 : offset;
    final res = await _get('/offers?limit=$safeLimit&offset=$safeOffset');
    final parsed = _parseOffersResponse(res);
    if (parsed == null) return null;
    var hasMore = parsed.length >= safeLimit;
    if (res is Map && res['pagination'] is Map) {
      hasMore = (res['pagination'] as Map)['hasMore'] == true;
    }
    return (offers: parsed, hasMore: hasMore);
  }

  Future<List<CafeOffer>?> fetchPublicOffers() async {
    final page = await fetchPublicOffersPage(limit: 60, offset: 0);
    return page?.offers;
  }

  Future<Map<String, dynamic>?> fetchOwnerDashboard(String cafeId) async {
    final res = await _get('/owner/cafes/$cafeId');
    if (res is Map && res['success'] == true && res['data'] is Map) {
      return Map<String, dynamic>.from(res['data'] as Map);
    }
    return null;
  }

  /// Fetch customer's active (non-terminal) order from backend
  bool lastActiveOrderFetchSucceeded = false;
  bool lastOrderHistoryFetchSucceeded = false;

  Future<OrderModel?> fetchActiveOrder() async {
    lastActiveOrderFetchSucceeded = false;
    final res = await _get('/orders/active');
    if (res is Map && res['success'] == true && res['data'] is Map) {
      lastActiveOrderFetchSucceeded = true;
      final data = res['data'] as Map;
      if (data['has_active_order'] == true && data['order'] is Map) {
        final orderMap = Map<String, dynamic>.from(data['order'] as Map);
        return OrderModel.fromJson({
          ...orderMap,
          'itemsText': orderMap['items'],
          'items': orderMap['itemsDetails'] is List
              ? orderMap['itemsDetails']
              : const [],
        });
      }
    }
    return null;
  }

  Future<OrderModel?> fetchCustomerOrder(String orderId) async {
    final normalizedId = orderId.trim().replaceFirst(RegExp(r'^#'), '');
    if (normalizedId.isEmpty) return null;
    final res = await _get('/orders/${Uri.encodeComponent(normalizedId)}');
    if (res is Map && res['success'] == true && res['data'] is Map) {
      final orderMap = Map<String, dynamic>.from(res['data'] as Map);
      if (orderMap['id']?.toString().replaceFirst(RegExp(r'^#'), '') !=
          normalizedId) {
        return null;
      }
      return OrderModel.fromJson({
        ...orderMap,
        'itemsText': orderMap['items'],
        'items': orderMap['itemsDetails'] is List
            ? orderMap['itemsDetails']
            : orderMap['items'] is List
            ? orderMap['items']
            : const [],
      });
    }
    return null;
  }

  Future<List<Map<String, dynamic>>> fetchOrderHistory() async {
    lastCustomerLoyaltySummary = null;
    lastOrderHistoryFetchSucceeded = false;
    final res = await _get('/orders/history');
    if (res is Map && res['success'] == true && res['data'] is List) {
      lastOrderHistoryFetchSucceeded = true;
      final rawSummary = res['loyaltySummary'];
      if (rawSummary is List) {
        lastCustomerLoyaltySummary = {
          for (final row in rawSummary.whereType<Map>())
            if (row['cafeId']?.toString().isNotEmpty == true)
              row['cafeId'].toString():
                  (row['orderCount'] as num?)?.toInt() ??
                  int.tryParse('${row['orderCount'] ?? 0}') ??
                  0,
        };
      }
      return (res['data'] as List)
          .whereType<Map>()
          .map((item) => Map<String, dynamic>.from(item))
          .toList();
    }
    return const [];
  }

  Future<bool> confirmOrderReceived(String orderId) async {
    final res = await _post(
      '/orders/${Uri.encodeComponent(orderId)}/confirm',
      const {},
    );
    return res is Map && res['success'] == true;
  }

  Future<bool> submitCafeReview({
    required String cafeId,
    required String orderId,
    required String customerName,
    required double rating,
    required String comment,
    required List<String> tags,
  }) async {
    final res = await _post('/cafes/${Uri.encodeComponent(cafeId)}/reviews', {
      'orderId': orderId,
      'customerName': customerName,
      'rating': rating,
      'comment': comment,
      'tags': tags,
    });
    return res is Map && res['success'] == true;
  }

  Future<bool> reportCafeReview({
    required String cafeId,
    required String reviewId,
    String reason = 'inappropriate',
  }) async {
    final res = await _post(
      '/cafes/${Uri.encodeComponent(cafeId)}/reviews/${Uri.encodeComponent(reviewId)}/report',
      {'reason': reason},
    );
    return res is Map && res['success'] == true;
  }

  Future<bool> registerPushDevice({
    required String deviceId,
    required String pushToken,
  }) async {
    if (_customerToken == null) return false;
    final res = await _post('/push/devices', {
      'deviceId': deviceId,
      'pushToken': pushToken,
      'platform': Platform.isIOS ? 'ios' : 'android',
    });
    return res is Map && res['success'] == true;
  }

  Future<bool> unregisterPushDevice(String deviceId) async {
    if (_customerToken == null) return false;
    final res = await _delete('/push/devices/${Uri.encodeComponent(deviceId)}');
    return res is Map && res['success'] == true;
  }

  Future<bool> reportMarketingNotificationOpened(String campaignId) async {
    if (_customerToken == null || campaignId.trim().isEmpty) return false;
    try {
      final res = await _post('/customer/marketing/opened', {
        'campaignId': campaignId.trim(),
      });
      return res is Map && res['success'] == true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> reportMarketingNotificationDelivered(String campaignId) async {
    if (_customerToken == null || campaignId.trim().isEmpty) return false;
    try {
      final res = await _post('/customer/marketing/delivered', {
        'campaignId': campaignId.trim(),
      });
      return res is Map && res['success'] == true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> reportMarketingOfferViewed({
    required String campaignId,
    required String offerId,
  }) async {
    if (_customerToken == null ||
        campaignId.trim().isEmpty ||
        offerId.trim().isEmpty) {
      return false;
    }
    try {
      final res = await _post('/customer/marketing/offer-viewed', {
        'campaignId': campaignId.trim(),
        'offerId': offerId.trim(),
      });
      return res is Map && res['success'] == true;
    } catch (_) {
      return false;
    }
  }

  Future<List<Map<String, dynamic>>> getPublicAreas() async {
    final res = await _get('/public/areas');
    if (res is Map && res['success'] == true && res['data'] is List) {
      return (res['data'] as List)
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .where((e) => e['isActive'] != false)
          .toList();
    }
    return const [];
  }

  Future<Map<String, dynamic>?> getPreferredAreas() async {
    final res = _customerToken != null
        ? await _get('/customer/preferred-areas')
        : null;
    if (res is Map && res['success'] == true && res['data'] is Map) {
      return Map<String, dynamic>.from(res['data'] as Map);
    }
    final publicAreas = await getPublicAreas();
    if (publicAreas.isNotEmpty) {
      return {
        'areas': publicAreas,
        'selectedAreaIds': const <String>[],
        'marketingConsent': false,
        'requiresAuth': _customerToken == null,
      };
    }
    return null;
  }

  Future<Map<String, dynamic>?> updatePreferredAreas(
    List<String> areaIds,
  ) async {
    if (_customerToken == null) return null;
    final res = await _put('/customer/preferred-areas', {'areaIds': areaIds});
    if (res is Map && res['success'] == true && res['data'] is Map) {
      return Map<String, dynamic>.from(res['data'] as Map);
    }
    return null;
  }

  Future<List<Map<String, dynamic>>> getPreferredAreaOffers({
    String? campaignId,
  }) async {
    if (_customerToken == null) return const [];
    final q = campaignId != null && campaignId.trim().isNotEmpty
        ? '?campaignId=${Uri.encodeQueryComponent(campaignId.trim())}'
        : '';
    final res = await _get('/customer/preferred-area-offers$q');
    if (res is Map && res['success'] == true && res['data'] is List) {
      return (res['data'] as List)
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
    }
    return const [];
  }

  Future<Map<String, dynamic>?> fetchPublicCafeReviews(String cafeId) async {
    final res = await _get(
      '/cafes/${Uri.encodeComponent(cafeId)}/public-reviews',
    );
    if (res is Map && res['success'] == true && res['data'] is Map) {
      return Map<String, dynamic>.from(res['data'] as Map);
    }
    return null;
  }

  Future<Map<String, dynamic>?> fetchCustomerPersonalDiscount(
    String cafeId,
  ) async {
    final res = await _get(
      '/customer/cafes/${Uri.encodeComponent(cafeId)}/personal-discount',
    );
    if (res is Map && res['success'] == true && res['data'] is Map) {
      return Map<String, dynamic>.from(res['data'] as Map);
    }
    return null;
  }

  Future<Map<String, dynamic>?> fetchCheckoutContext(String cafeId) async {
    final res = await _get(
      '/customer/cafes/${Uri.encodeComponent(cafeId)}/checkout-context',
    );
    if (res is Map && res['success'] == true && res['data'] is Map) {
      return Map<String, dynamic>.from(res['data'] as Map);
    }
    return null;
  }

  Future<Map<String, dynamic>?> fetchCustomerLoyalty({
    bool includeAllPartners = false,
  }) async {
    final path = includeAllPartners
        ? '/customer/loyalty?includeAll=true'
        : '/customer/loyalty';
    final res = await _get(path);
    if (res is Map && res['success'] == true && res['data'] is Map) {
      return Map<String, dynamic>.from(res['data'] as Map);
    }
    return null;
  }

  /// Customer places order from mobile app
  Future<OrderModel?> placeOrder(
    OrderModel order, {
    String? discountSource,
    String? loyaltyProgramId,
  }) async {
    final payload = order.toJson();
    if (discountSource != null && discountSource.isNotEmpty) {
      payload['discountSource'] = discountSource;
    }
    if (loyaltyProgramId != null && loyaltyProgramId.isNotEmpty) {
      payload['loyaltyProgramId'] = loyaltyProgramId;
    }
    final res = await _post(
      '/orders',
      payload,
      timeout: const Duration(seconds: 15),
    );
    if (res is Map && res['success'] == true && res['data'] is Map) {
      return OrderModel.fromJson(res['data'] as Map<String, dynamic>);
    }
    return null;
  }

  /// Update order status (accept, prepare, ready, complete)
  Future<bool> updateOrderStatus(String orderId, OrderStatus status) async {
    String stateStr = 'new';
    switch (status) {
      case OrderStatus.received:
        stateStr = 'new';
        break;
      case OrderStatus.preparing:
        stateStr = 'preparing';
        break;
      case OrderStatus.ready:
        stateStr = 'ready';
        break;
      case OrderStatus.completed:
        stateStr = 'done';
        break;
    }

    final res = await _patch('/orders/${Uri.encodeComponent(orderId)}/status', {
      'state': stateStr,
    });
    return res is Map && res['success'] == true;
  }

  /// Fetch live orders for cafe (used by KDS / counter)
  Future<List<OrderModel>?> fetchOrders(String cafeId) async {
    final res = await _get('/cafes/$cafeId/orders');
    if (res is Map && res['success'] == true && res['data'] is List) {
      final list = (res['data'] as List).map((item) {
        final raw = Map<String, dynamic>.from(item as Map);
        return OrderModel.fromJson({
          ...raw,
          'itemsText': raw['items'],
          'items': raw['itemsDetails'] is List ? raw['itemsDetails'] : const [],
        });
      }).toList();
      return list;
    }
    return null;
  }

  Future<List<CafeCustomer>?> fetchCafeCustomers(String cafeId) async {
    final res = await _get('/cafes/$cafeId/customers');
    if (res is! Map || res['success'] != true || res['data'] is! List)
      return null;
    return (res['data'] as List).whereType<Map>().map((raw) {
      final item = Map<String, dynamic>.from(raw);
      return CafeCustomer(
        id: item['id']?.toString() ?? '',
        name: item['name']?.toString() ?? '',
        phone: item['phone']?.toString() ?? '',
        totalOrders: (item['orders'] as num?)?.toInt() ?? 0,
        stampsCount: (item['stampsCount'] as num?)?.toInt() ?? 0,
        totalSpent: (item['totalSpent'] as num?)?.toDouble() ?? 0,
        isVip: item['segmentKey']?.toString() == 'vip',
        lastVisit:
            DateTime.tryParse(item['lastVisit']?.toString() ?? '') ??
            DateTime.now(),
      );
    }).toList();
  }

  /// Toggle product availability (Quick 86 Out of Stock)
  Future<bool> toggleProductStock(
    String cafeId,
    String productId,
    bool stock,
  ) async {
    final res = await _patch(
      '/cafes/$cafeId/menu/${Uri.encodeComponent(productId)}/stock',
      {'stock': stock},
    );
    return res is Map && res['success'] == true;
  }

  /// Add new product
  Future<Product?> addProduct(String cafeId, Product product) async {
    final res = await _post('/cafes/$cafeId/menu', product.toJson());
    if (res is Map && res['success'] == true && res['data'] is Map) {
      return Product.fromJson(res['data'] as Map<String, dynamic>);
    }
    return null;
  }

  /// Update product
  Future<bool> updateProduct(String cafeId, Product product) async {
    final res = await _patch(
      '/cafes/$cafeId/menu/${Uri.encodeComponent(product.id)}',
      product.toJson(),
    );
    return res is Map && res['success'] == true;
  }

  /// Delete product
  Future<bool> deleteProduct(String cafeId, String productId) async {
    final res = await _delete(
      '/cafes/$cafeId/menu/${Uri.encodeComponent(productId)}',
    );
    return res is Map && res['success'] == true;
  }

  /// Counter stamps loyalty cup (+1)
  Future<bool> recordCustomerStamp(
    String cafeId,
    String phone,
    int cups,
  ) async {
    final res = await _post('/cafes/$cafeId/stamps', {
      'phone': phone,
      'cups': cups,
    });
    return res is Map && res['success'] == true;
  }

  /// Update cafe operating status (Open / Closed / Maintenance note)
  Future<bool> updateCafeStatus(String cafeId, bool isOpen, String note) async {
    final res = await _patch('/cafes/$cafeId/status', {
      'isOpen': isOpen,
      'note': note,
    });
    return res is Map && res['success'] == true;
  }

  /// Check sync version for efficient polling
  Future<Map<String, dynamic>?> getSyncState() async {
    final res = await _get('/sync-state');
    if (res is Map && res['version'] != null) {
      return Map<String, dynamic>.from(res);
    }
    return null;
  }

  // =========================================================================
  // REAL-TIME EVENT-DRIVEN SSE (Eliminates 3s polling, handles 200k users)
  // =========================================================================
  StreamSubscription? _sseSubscription;
  HttpClient? _sseClient;
  bool _hasConnectedSse = false;
  bool _skipNextReconnectRefresh = false;
  bool _isSseConnecting = false;
  int _reconnectAttempt = 0;
  int _sseGeneration = 0;
  String? _sseConnectionKey;
  final SseEventCheckpointTracker _sseCheckpointTracker =
      SseEventCheckpointTracker();
  int? _serverSuggestedRetryMs;
  Timer? _reconnectTimer;
  final StreamController<Map<String, dynamic>> _eventController =
      StreamController<Map<String, dynamic>>.broadcast();

  Stream<Map<String, dynamic>> get liveEvents => _eventController.stream;

  void Function()? _onSseConnectedCallback;
  void Function()? _onSseReconnectedCallback;

  void startLiveEventsStream({
    void Function()? onConnected,
    void Function()? onReconnected,
  }) {
    if (onConnected != null) _onSseConnectedCallback = onConnected;
    if (onReconnected != null) _onSseReconnectedCallback = onReconnected;
    final connectionKey = liveEventConnectionKey(
      ownerToken: _ownerToken,
      customerToken: _customerToken,
    );
    if (connectionKey == null) {
      stopLiveEventsStream();
      return;
    }
    if (_sseConnectionKey == connectionKey &&
        (_isSseConnecting || _sseSubscription != null)) {
      return;
    }

    _stopSseConnection();
    _sseConnectionKey = connectionKey;
    _reconnectAttempt = 0;
    final generation = _sseGeneration;
    unawaited(_connectLiveEvents(connectionKey, generation));
  }

  Future<void> _connectLiveEvents(String connectionKey, int generation) async {
    _isSseConnecting = true;
    try {
      final base = await _resolveBaseUrl();
      if (!_isCurrentSseConnection(connectionKey, generation)) return;
      if (base == null) {
        _isOnline = false;
        return;
      }

      final client = HttpClient()
        ..connectionTimeout = const Duration(seconds: 5);
      _sseClient = client;
      final uri = Uri.parse('$base/events');
      final request = await client.getUrl(uri);
      request.headers.set(HttpHeaders.acceptHeader, 'text/event-stream');
      request.headers.set(HttpHeaders.cacheControlHeader, 'no-cache');
      final authorization = liveEventAuthorizationHeader(
        ownerToken: _ownerToken,
        customerToken: _customerToken,
      );
      if (authorization != null) {
        request.headers.set(HttpHeaders.authorizationHeader, authorization);
      }
      final lastEventId = _sseCheckpointTracker.lastEventId?.trim();
      if (lastEventId != null && lastEventId.isNotEmpty) {
        request.headers.set('Last-Event-ID', lastEventId);
      }
      final lastEventTimestamp = _sseCheckpointTracker.lastEventTimestamp
          ?.trim();
      if (lastEventTimestamp != null && lastEventTimestamp.isNotEmpty) {
        request.headers.set('X-Last-Event-Timestamp', lastEventTimestamp);
      }
      final response = await request.close();
      if (!_isCurrentSseConnection(connectionKey, generation)) {
        client.close(force: true);
        return;
      }
      if (response.statusCode == 200) {
        _reconnectAttempt = 0;
        _isOnline = true;
        if (_hasConnectedSse) {
          if (_skipNextReconnectRefresh) {
            _skipNextReconnectRefresh = false;
          } else {
            _onSseReconnectedCallback?.call();
          }
        } else {
          _hasConnectedSse = true;
          _skipNextReconnectRefresh = false;
          _onSseConnectedCallback?.call();
        }
        final parser = SseLineParser();
        _sseSubscription = response
            .transform(utf8.decoder)
            .transform(const LineSplitter())
            .listen(
              (line) {
                final parsed = parser.addLine(line);
                if (parser.retryMs != null) {
                  _serverSuggestedRetryMs = parser.retryMs;
                }
                if (parsed == null) return;
                final rawJson = parsed.data.trim();
                if (rawJson.isEmpty) return;
                try {
                  final decoded = jsonDecode(rawJson);
                  if (decoded is Map<String, dynamic>) {
                    final eventName = parsed.event?.trim();
                    final eventTimestamp =
                        (decoded['createdAt'] ?? decoded['lastUpdated'])
                            ?.toString();
                    final shouldProcess = _sseCheckpointTracker
                        .recordAndShouldProcess(
                          id: parsed.id,
                          timestamp: eventTimestamp,
                          eventName: eventName,
                        );
                    if (!shouldProcess) return;
                    if (eventName != null &&
                        eventName.isNotEmpty &&
                        eventName != 'message') {
                      decoded['type'] = eventName;
                    }
                    if (parsed.id != null && parsed.id!.isNotEmpty) {
                      decoded['eventId'] = parsed.id;
                    }
                    _eventController.add(decoded);
                  }
                } catch (_) {}
              },
              onError: (_) {
                _isOnline = false;
                _scheduleSseReconnect(connectionKey, generation);
              },
              onDone: () {
                _scheduleSseReconnect(connectionKey, generation);
              },
              cancelOnError: true,
            );
      } else if (response.statusCode == HttpStatus.unauthorized ||
          response.statusCode == HttpStatus.forbidden) {
        ownerSessionRejected = true;
        _onSseReconnectedCallback?.call();
        stopLiveEventsStream();
      } else {
        _scheduleSseReconnect(connectionKey, generation);
      }
    } catch (_) {
      _scheduleSseReconnect(connectionKey, generation);
    } finally {
      if (generation == _sseGeneration) _isSseConnecting = false;
    }
  }

  bool _isCurrentSseConnection(String connectionKey, int generation) =>
      generation == _sseGeneration && connectionKey == _sseConnectionKey;

  void _scheduleSseReconnect(String connectionKey, int generation) {
    if (!_isCurrentSseConnection(connectionKey, generation)) return;
    if (_reconnectTimer != null) return;
    _sseSubscription?.cancel();
    _sseSubscription = null;
    _sseClient?.close(force: true);
    _sseClient = null;
    _isOnline = false;
    _reconnectAttempt = (_reconnectAttempt + 1).clamp(1, 5);
    final delaySeconds = 1 << (_reconnectAttempt - 1);
    final jitterMilliseconds = Random().nextInt(1000);
    final suggestedMs = _serverSuggestedRetryMs;
    _serverSuggestedRetryMs = null;
    final delay = suggestedMs != null
        ? Duration(milliseconds: suggestedMs + jitterMilliseconds)
        : Duration(seconds: delaySeconds, milliseconds: jitterMilliseconds);
    _reconnectTimer?.cancel();
    _reconnectTimer = Timer(
      delay,
      () {
        _reconnectTimer = null;
        if (_isCurrentSseConnection(connectionKey, generation)) {
          unawaited(_connectLiveEvents(connectionKey, generation));
        }
      },
    );
  }

  void _stopSseConnection() {
    _sseGeneration++;
    _sseConnectionKey = null;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _sseSubscription?.cancel();
    _sseSubscription = null;
    _sseClient?.close(force: true);
    _sseClient = null;
    _isSseConnecting = false;
    _isOnline = false;
  }

  void stopLiveEventsStream() {
    _stopSseConnection();
    _hasConnectedSse = false;
    _skipNextReconnectRefresh = false;
    _sseCheckpointTracker.clear();
    _serverSuggestedRetryMs = null;
    _reconnectAttempt = 0;
  }

  void dispose() {
    stopLiveEventsStream();
    _eventController.close();
  }
}

bool customerPathRequiresAuthorization(String path) =>
    path == '/customer/auth/account' || path == '/customer/auth/profile';
