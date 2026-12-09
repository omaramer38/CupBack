import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/user_session.dart';
import '../services/backend_service.dart';
import '../models/product.dart';
import '../models/cafe.dart';
import '../models/cart_item.dart';
import '../models/order_model.dart';
import '../models/cafe_review.dart';
import '../models/cafe_offer.dart';
import '../models/cafe_customer.dart';
import '../models/app_config_model.dart';
import '../models/loyalty_models.dart';
import '../utils/review_identity.dart';
import '../localization/app_strings.dart';
import '../services/push_notification_service.dart';
import '../services/customer_order_notification_handler.dart';
import '../services/customer_order_update_service.dart';

class AuthResult {
  final bool success;
  final String? errorMessage;
  final String? infoMessage;
  final String? challengeId;
  final String? developmentCode;
  final int? expiresInSeconds;
  final int? resendAfterSeconds;

  const AuthResult({
    required this.success,
    this.errorMessage,
    this.infoMessage,
    this.challengeId,
    this.developmentCode,
    this.expiresInSeconds,
    this.resendAfterSeconds,
  });
}

class AppState extends ChangeNotifier with WidgetsBindingObserver {
  static final Random _secureRandom = Random.secure();

  static Map<String, dynamic> buildOrderCachePayload({
    required List<OrderModel> history,
    String? activeId,
    required DateTime cachedAt,
    Map<String, int>? loyaltySummary,
  }) {
    final rows = history
        .take(2)
        .map(
          (order) => {
            'id': order.id,
            'cafeId': order.cafeId,
            'cafeName': order.cafeName,
            'state': order.backendState ?? order.stateString,
            'status': order.backendStatus ?? order.statusTextAr,
            'orderType': order.orderType,
            'amount': order.total,
            'createdAt': order.createdAt.toIso8601String(),
            'hasBeenRated': order.hasBeenRated,
          },
        )
        .toList();
    return {
      'history': rows,
      'cachedAt': cachedAt.toIso8601String(),
      if (loyaltySummary != null) 'loyaltySummary': loyaltySummary,
    };
  }

  static String _newRequestId() {
    final bytes = List<int>.generate(16, (_) => _secureRandom.nextInt(256));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    final hex = bytes
        .map((byte) => byte.toRadixString(16).padLeft(2, '0'))
        .join();
    return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
  }

  Locale _locale = const Locale('ar', 'EG');
  UserSession? _session;
  bool _isGuest = false;

  // ---------------------------------------------------------------------------
  // Cafes Catalog (Partner Network)
  // ---------------------------------------------------------------------------
  final List<Cafe> _cafes = [];
  List<Map<String, dynamic>> _publicAreas = const [];
  String _selectedCity = '';
  final BackendService _backendService;
  StreamSubscription? _liveEventsSubscription;
  StreamSubscription<String>? _orderUpdateSubscription;
  StreamSubscription<String>? _orderNotificationOpenSubscription;
  StreamSubscription<Map<String, String>>? _marketingOpenSubscription;
  final StreamController<OrderModel> _notificationOrderController =
      StreamController<OrderModel>.broadcast();
  final StreamController<Map<String, String>> _marketingNotificationController =
      StreamController<Map<String, String>>.broadcast();
  late final CustomerOrderUpdateService _customerOrderUpdates;
  late final CustomerOrderNotificationHandler _notificationHandler;
  OrderModel? _pendingNotificationOrder;
  Map<String, String>? _pendingMarketingNotificationOpen;

  Stream<Map<String, String>> get marketingNotificationRequests =>
      _marketingNotificationController.stream;

  Map<String, String>? takePendingMarketingNotificationOpen() {
    final pending = _pendingMarketingNotificationOpen;
    _pendingMarketingNotificationOpen = null;
    return pending;
  }

  Future<String>? _syncInFlight;
  bool _cafeDirectoryLoaded = false;
  String? _cafeDirectoryError;
  final Set<String> _loadedCafeDetails = {};
  final Map<String, Future<void>> _cafeDetailLoads = {};
  String? _mostRecentlyOpenedCafeId;

  // Favorites
  final Set<String> _favoriteCafeIds = {};
  final Map<String, int> _favoriteRequestSeq = {};
  final Set<String> _favoriteInFlightCafes = {};
  final Set<String> _favoriteDirtyCafes = {};

  // Loyalty progress is derived from persisted customer order history.
  String? _pendingOrderIdempotencyKey;
  String? _pendingOrderSignature;
  bool _isPlacingOrder = false;
  bool get isPlacingOrder => _isPlacingOrder;
  int? get lastBackendStatusCode => _backendService.lastStatusCode;

  // Cart
  final List<CartItem> _cart = [];
  String? _cartCafeId;
  String? _cartCafeName;

  // Active Orders
  OrderModel? _activeOrder;
  final List<OrderModel> _orderHistory = [];
  final List<OrderModel> _cafeOrders = [];
  final Map<String, int> _loyaltyOrderCounts = {};
  bool _hasLoadedLoyaltySummary = false;
  List<CustomerLoyaltyCard> _customerLoyaltyCards = [];
  final Map<String, CustomerLoyaltyCard> _loyaltyCardByCafeId = {};
  bool _hasLoadedCustomerLoyaltyCards = false;
  bool _isLoadingLoyaltyCards = false;

  // Admin Configurable Limits & Reviews
  int _adminMaxCafePhotos = 4;
  final List<CafeReview> _reviews = [];
  String? _customerAuthRestoreError;

  // Café Partner Offers & Customers
  final List<CafeOffer> _offers = [];
  List<CafeOffer> get offers => List.unmodifiable(_offers);
  bool _isLoadingPublicOffers = false;
  bool _isLoadingMorePublicOffers = false;
  bool _hasMorePublicOffers = false;
  bool _publicOffersLoaded = false;
  int _publicOffersOffset = 0;
  static const int _publicOffersPageSize = 25;
  static const int _maxLoadedPublicOffers = 300;
  bool get isLoadingPublicOffers => _isLoadingPublicOffers;
  bool get isLoadingMorePublicOffers => _isLoadingMorePublicOffers;
  bool get hasMorePublicOffers {
    final effectiveCap = min(
      _maxLoadedPublicOffers,
      offersScreenConfig.maxOffers,
    );
    return _hasMorePublicOffers && _offers.length < effectiveCap;
  }

  bool get publicOffersLoaded => _publicOffersLoaded;
  final List<CafeCustomer> _cafeCustomers = [];

  // Platform Dynamic Config & Themes
  AppConfigModel? _appConfig;
  Timer? _appConfigRefreshTimer;
  static final Random _configJitterRandom = Random();
  AppConfigModel? get appConfig => _appConfig;
  AppThemeConfig? get activeTheme => _appConfig?.theme;
  HeroBannerConfig get heroBanner =>
      _appConfig?.heroBanner ?? const HeroBannerConfig();
  List<HeroBannerConfig> get visibleBanners => (_appConfig?.banners ?? const [])
      .where((b) => b.isScheduledNow())
      .toList();
  BannerDisplayConfig get bannerConfig =>
      _appConfig?.bannerConfig ?? const BannerDisplayConfig();
  SearchConfig get searchConfig => _appConfig?.search ?? const SearchConfig();
  AppCopyConfig get appCopy => _appConfig?.appCopy ?? const AppCopyConfig();
  OffersScreenConfig get offersScreenConfig =>
      _appConfig?.offersScreen ?? const OffersScreenConfig();
  List<CategoryConfig> get categories =>
      _appConfig?.categories ??
      const [
        CategoryConfig(id: 'all', nameAr: '☕ الكل', nameEn: '☕ All'),
        CategoryConfig(
          id: 'v60',
          nameAr: '✨ قهوة مختصة',
          nameEn: '✨ Specialty V60',
        ),
        CategoryConfig(
          id: 'cold_brew',
          nameAr: '❄️ مثلجات وكولد برو',
          nameEn: '❄️ Iced & Cold Brew',
        ),
        CategoryConfig(
          id: 'espresso',
          nameAr: '⚡ إسبريسو',
          nameEn: '⚡ Espresso',
        ),
        CategoryConfig(id: 'bakery', nameAr: '🥐 مخبوزات', nameEn: '🥐 Bakery'),
      ];
  List<CategoryConfig> get directoryFilters =>
      _appConfig?.directoryFilters ??
      const [
        CategoryConfig(
          id: 'specialty',
          nameAr: 'قهوة مختصة',
          nameEn: 'Specialty Coffee',
        ),
        CategoryConfig(
          id: 'cold_drinks',
          nameAr: 'مشروبات باردة',
          nameEn: 'Cold Drinks',
        ),
        CategoryConfig(id: 'espresso', nameAr: 'إسبريسو', nameEn: 'Espresso'),
        CategoryConfig(
          id: 'bakery',
          nameAr: 'مخبوزات وحلويات',
          nameEn: 'Bakery & Desserts',
        ),
      ];

  bool isSectionVisible(String sectionId) {
    if (_appConfig?.sections == null) return true;
    final sec = _appConfig!.sections.firstWhere(
      (s) => s.id == sectionId,
      orElse: () => const SectionConfig(id: '', name: '', isVisible: true),
    );
    return sec.isVisible;
  }

  String? getSectionTitle(
    String sectionId, {
    String? fallback,
    bool isArabic = true,
  }) {
    if (_appConfig?.sections == null) return fallback;
    final sec = _appConfig!.sections.firstWhere(
      (s) => s.id == sectionId,
      orElse: () =>
          SectionConfig(id: '', name: '', title: fallback, isVisible: true),
    );
    return sec.localizedTitle(isArabic, fallback: fallback);
  }

  int getSectionItemCount(String sectionId, {int fallback = 4}) {
    if (_appConfig?.sections == null) return fallback;
    final section = _appConfig!.sections.firstWhere(
      (item) => item.id == sectionId,
      orElse: () => SectionConfig(id: '', name: '', itemCount: fallback),
    );
    return section.itemCount.clamp(1, 24).toInt();
  }

  List<SectionConfig> get orderedHomeSections {
    final fallbackSections = const AppConfigModel().sections;
    final configured = _appConfig?.sections;
    if (configured == null || configured.isEmpty) {
      return fallbackSections;
    }
    final byId = {for (final sec in configured) sec.id: sec};
    final merged = <SectionConfig>[...configured];
    for (final def in fallbackSections) {
      if (!byId.containsKey(def.id)) {
        merged.add(def);
      }
    }
    final indexed = merged.asMap().entries.toList();
    indexed.sort((a, b) {
      final orderA = a.value.order > 0 ? a.value.order : (1000 + a.key);
      final orderB = b.value.order > 0 ? b.value.order : (1000 + b.key);
      return orderA.compareTo(orderB);
    });
    return indexed.map((entry) => entry.value).toList(growable: false);
  }

  Future<void> refreshAppConfig() async {
    try {
      final config = await _backendService.fetchAppConfig();
      if (config != null) {
        _appConfig = config;
        notifyListeners();
        final activePins = config.offersScreen.activePinnedOfferIds;
        if (activePins.isNotEmpty) {
          final loadedOfferIds = _offers.map((o) => o.id).toSet();
          if (activePins.any((id) => !loadedOfferIds.contains(id))) {
            unawaited(refreshPublicOffers());
          }
        }
      }
    } catch (_) {}
  }

  AppState({
    BackendService? backendService,
    bool skipInitialSync = false,
  }) : _backendService = backendService ?? BackendService() {
    _customerOrderUpdates = CustomerOrderUpdateService(
      loadOrder: _loadCustomerOrder,
      onOrder: _applyCustomerOrderUpdate,
      onError: (error, stackTrace) {
        FlutterError.reportError(
          FlutterErrorDetails(
            exception: error,
            stack: stackTrace,
            library: 'customer order synchronization',
          ),
        );
      },
    );
    _notificationHandler = CustomerOrderNotificationHandler(
      updates: _customerOrderUpdates,
      onOpenOrder: _queueNotificationOrder,
    );
    WidgetsBinding.instance.addObserver(this);
    _orderUpdateSubscription = PushNotificationService.orderUpdateSignals
        .listen(_handleForegroundOrderSignal);
    _orderNotificationOpenSubscription = PushNotificationService
        .orderNotificationOpens
        .listen(_handleOrderNotificationOpen);
    _marketingOpenSubscription = PushNotificationService
        .marketingNotificationOpens
        .listen(_queueMarketingNotificationOpen);
    if (!skipInitialSync) {
      unawaited(_hydrateFromLocalCache());
      unawaited(refreshAppConfig());
      unawaited(refreshPublicOffers());
      unawaited(refreshPublicAreas());
      unawaited(_restoreCustomerSession());
      _initLiveSync();
    }
  }

  @visibleForTesting
  void setCustomerSessionForTest(UserSession? session) {
    _session = session;
  }

  Future<void> _hydrateFromLocalCache() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final savedCity = prefs.getString('cupback:selected_city');
      if (savedCity != null && savedCity.trim().isNotEmpty) {
        _selectedCity = savedCity.trim();
      }
      final cachedConfig = await _backendService.getCachedAppConfig();
      if (cachedConfig != null && _appConfig == null) {
        _appConfig = cachedConfig;
      }
      final cachedCafes = await _backendService.getCachedCafes();
      if (cachedCafes != null && _cafes.isEmpty) {
        _cafes.addAll(cachedCafes);
        _cafeDirectoryLoaded = true;
      }
      final cachedOffers = await _backendService.getCachedPublicOffers();
      if (cachedOffers != null && _offers.isEmpty) {
        _offers.addAll(cachedOffers);
        _publicOffersLoaded = true;
      }
      final cachedAreas = await _backendService.getCachedPublicJson(
        '/public/areas',
      );
      if (cachedAreas is Map &&
          cachedAreas['data'] is List &&
          _publicAreas.isEmpty) {
        _publicAreas = (cachedAreas['data'] as List)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .where((e) => e['isActive'] != false)
            .toList(growable: false);
      }
      notifyListeners();
    } catch (_) {}
  }

  Future<void> refreshPublicAreas() async {
    try {
      final areas = await _backendService.getPublicAreas();
      if (areas.isNotEmpty) {
        _publicAreas = areas;
        notifyListeners();
      }
    } catch (_) {}
  }

  Future<void> setSelectedCity(String city) async {
    _selectedCity = city.trim();
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      if (_selectedCity.isEmpty) {
        await prefs.remove('cupback:selected_city');
      } else {
        await prefs.setString('cupback:selected_city', _selectedCity);
      }
    } catch (_) {}
  }

  void enterGuestMode() {
    _isGuest = true;
    notifyListeners();
  }

  void exitGuestMode() {
    _isGuest = false;
    notifyListeners();
  }

  Future<void> _restoreCustomerSession() async {
    try {
      final customer = await _backendService.restoreCustomerSession();
      if (customer == null) return;
      _session = _customerSessionFromMap(customer);
      await _loadFavoriteCafes();
      _backendService.refreshLiveEventsAuthentication(connect: false);
      unawaited(PushNotificationService.initialize());
      await _restoreCachedOrders();
      await syncCustomerActiveOrder(refreshHistory: true);
      _syncSsePolicy();
      notifyListeners();
    } on PlatformException {
      _session = null;
      _customerAuthRestoreError = _locale.languageCode == 'ar'
          ? 'تعذر استعادة جلسة الحساب من التخزين الآمن.'
          : 'The customer session could not be restored from secure storage.';
      notifyListeners();
    }
  }

  Future<void> _loadFavoriteCafes() async {
    _favoriteCafeIds
      ..clear()
      ..addAll(await _backendService.getFavoriteCafes());
  }

  UserSession _customerSessionFromMap(Map<String, dynamic> customer) {
    return UserSession(
      id: customer['id']?.toString(),
      name: customer['name']?.toString() ?? '',
      phone: customer['phone']?.toString() ?? '',
      role: UserRole.customer,
      isActivated: customer['phoneVerified'] == true,
      createdAt: DateTime.tryParse(customer['createdAt']?.toString() ?? ''),
    );
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _appConfigRefreshTimer?.cancel();
    _liveEventsSubscription?.cancel();
    _orderUpdateSubscription?.cancel();
    _orderNotificationOpenSubscription?.cancel();
    _marketingOpenSubscription?.cancel();
    _notificationOrderController.close();
    _marketingNotificationController.close();
    _customerOrderUpdates.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(refreshAppConfig());
      unawaited(refreshPublicOffers());
      if (_customerOrderUpdates.isTracking) {
        unawaited(_customerOrderUpdates.resume());
      } else if (isCustomer) {
        unawaited(syncCustomerActiveOrder(refreshHistory: true));
      }
      _syncSsePolicy();
    } else if (state == AppLifecycleState.inactive ||
        state == AppLifecycleState.paused ||
        state == AppLifecycleState.detached) {
      _customerOrderUpdates.pause();
      _backendService.stopLiveEventsStream();
    }
  }

  Future<void> handleLiveReconnect() async {
    final ownerCafe = _backendService.ownerCafeId;
    if (ownerCafe != null) {
      await refreshOwnerData(ownerCafe);
      notifyListeners();
      return;
    }
    final cafeId = _mostRecentlyOpenedCafeId;
    await Future.wait([
      syncCustomerActiveOrder(refreshHistory: true),
      _syncWithBackend(includeOrderSync: false),
      if (cafeId != null) loadCafeDetails(cafeId, refresh: true),
    ]);
  }

  void _syncSsePolicy() {
    final shouldKeepSseOpen = isBusiness || (isCustomer && activeOrder != null);
    if (!shouldKeepSseOpen) {
      _backendService.stopLiveEventsStream();
      return;
    }
    _backendService.startLiveEventsStream(
      onReconnected: () {
        unawaited(handleLiveReconnect());
      },
    );
  }

  void _initLiveSync() {
    unawaited(_syncWithBackend());
    _syncSsePolicy();
    _appConfigRefreshTimer?.cancel();
    _liveEventsSubscription?.cancel();
    _liveEventsSubscription = _backendService.liveEvents.listen((event) {
      _handleLiveEvent(event);
    });
  }

  /// Public trigger to pull latest cafe data, menu & branding from backend
  Future<String> syncWithBackend() async {
    return await _syncWithBackend();
  }

  Future<Cafe?> fetchCafeById(String cafeId) async {
    final existingIdx = _cafes.indexWhere((c) => c.id == cafeId);
    if (existingIdx >= 0 && _loadedCafeDetails.contains(cafeId)) {
      return _cafes[existingIdx];
    }
    final remote = await _backendService.fetchCafe(cafeId);
    if (remote != null) {
      final idx = _cafes.indexWhere((c) => c.id == cafeId);
      if (idx >= 0) {
        _cafes[idx] = remote;
      } else {
        _cafes.add(remote);
      }
      _loadedCafeDetails.add(cafeId);
      notifyListeners();
      return remote;
    }
    return existingIdx >= 0 ? _cafes[existingIdx] : null;
  }

  bool isCafeDetailsLoaded(String cafeId) =>
      _loadedCafeDetails.contains(cafeId);

  bool isCafeDetailsLoading(String cafeId) =>
      _cafeDetailLoads.containsKey(cafeId);

  Future<void> loadCafeDetails(String cafeId, {bool refresh = false}) {
    _mostRecentlyOpenedCafeId = cafeId;
    final pending = _cafeDetailLoads[cafeId];
    if (pending != null) return pending;
    if (!refresh && _loadedCafeDetails.contains(cafeId)) return Future.value();
    final load = () async {
      final remote = await _backendService.fetchCafe(cafeId);
      if (remote == null) return;
      final index = _cafes.indexWhere((cafe) => cafe.id == cafeId);
      if (index >= 0) {
        _cafes[index] = remote;
      } else {
        _cafes.add(remote);
      }
      _loadedCafeDetails.add(cafeId);
    }();
    _cafeDetailLoads[cafeId] = load;
    notifyListeners();
    return load.whenComplete(() {
      _cafeDetailLoads.remove(cafeId);
      notifyListeners();
    });
  }

  void _handleLiveEvent(Map<String, dynamic> event) {
    try {
      final type = (event['type'] ?? event['action'])?.toString();
      final action = event['action']?.toString();
      final cafeId = event['cafeId']?.toString();

      if (type == 'resync' || action == 'resync') {
        unawaited(handleLiveReconnect());
        return;
      }

      if (type == 'app_config_updated' ||
          action == 'app_config_updated' ||
          type == 'cms_updated' ||
          action == 'cms_updated' ||
          type == 'theme_updated' ||
          action == 'theme_updated') {
        _appConfigRefreshTimer?.cancel();
        final jitterMs = 150 + _configJitterRandom.nextInt(3350);
        _appConfigRefreshTimer = Timer(Duration(milliseconds: jitterMs), () {
          unawaited(refreshAppConfig());
        });
        return;
      }

      if (const {
        'offer_created',
        'offer_toggled',
        'offer_deleted',
      }.contains(action ?? type)) {
        unawaited(refreshPublicOffers());
        return;
      }

      if (action == 'catalog_refresh' && cafeId != null) {
        unawaited(loadCafeDetails(cafeId, refresh: true));
      } else if (type == 'cafe_branding_updated' ||
          action == 'branding_updated') {
        if (cafeId != null) {
          Map<String, dynamic>? branding;
          final rawBranding = event['branding'];
          if (rawBranding is Map) {
            branding = Map<String, dynamic>.from(rawBranding);
          }
          final idx = _cafes.indexWhere((c) => c.id == cafeId);
          if (idx >= 0) {
            final c = _cafes[idx];
            final nextBranding = branding ?? c.branding;
            final rawGallery =
                event['gallery'] ??
                nextBranding['gallery'] ??
                nextBranding['ambienceGallery'];
            final nextGallery = rawGallery is List
                ? rawGallery
                      .map((g) => g.toString())
                      .where((g) => g.isNotEmpty)
                      .toList()
                : c.gallery;
            _cafes[idx] = c.copyWith(
              name:
                  event['name']?.toString() ??
                  nextBranding['name']?.toString() ??
                  c.name,
              nameEn:
                  event['nameEn']?.toString() ??
                  nextBranding['nameEn']?.toString() ??
                  c.nameEn,
              image:
                  event['image']?.toString() ??
                  nextBranding['coverImage']?.toString() ??
                  c.image,
              logo:
                  event['logo']?.toString() ??
                  nextBranding['logoImage']?.toString() ??
                  c.logo,
              gallery: nextGallery,
              branding: nextBranding,
              statusNote: event['statusNote']?.toString() ?? c.statusNote,
            );
            notifyListeners();
          }
        }
      } else if (type == 'cafe_status_updated' || action == 'status_updated') {
        if (cafeId != null) {
          final idx = _cafes.indexWhere((c) => c.id == cafeId);
          if (idx >= 0) {
            final c = _cafes[idx];
            final statusMap = event['status'];
            bool isOpen = c.isOpen;
            String? note = c.statusNote;
            if (statusMap is Map) {
              if (statusMap['isOpen'] != null)
                isOpen = statusMap['isOpen'] == true;
              if (statusMap['note'] != null)
                note = statusMap['note'].toString();
            } else if (event['isOpen'] != null) {
              isOpen = event['isOpen'] == true;
              note = event['statusNote']?.toString() ?? c.statusNote;
            }
            _cafes[idx] = c.copyWith(isOpen: isOpen, statusNote: note);
            notifyListeners();
          }
        }
      } else if (type == 'product_stock_updated' || action == 'stock_toggled') {
        final productId = event['productId']?.toString();
        final stock = event['stock'] == true;
        if (cafeId != null && productId != null) {
          final idx = _cafes.indexWhere((c) => c.id == cafeId);
          if (idx >= 0) {
            final cafe = _cafes[idx];
            final pIdx = cafe.menu.indexWhere((p) => p.id == productId);
            if (pIdx >= 0) {
              cafe.menu[pIdx] = cafe.menu[pIdx].copyWith(isAvailable: stock);
              notifyListeners();
            }
          }
        }
      } else if ([
            'product_created',
            'product_updated',
            'product_deleted',
          ].contains(type) &&
          cafeId != null) {
        final idx = _cafes.indexWhere((cafe) => cafe.id == cafeId);
        if (idx >= 0) {
          final cafe = _cafes[idx];
          final productId =
              event['productId']?.toString() ??
              (event['product'] is Map
                  ? (event['product'] as Map)['id']?.toString()
                  : null);
          if (type == 'product_deleted') {
            cafe.menu.removeWhere((product) => product.id == productId);
          } else if (event['product'] is Map) {
            final product = Product.fromJson(
              Map<String, dynamic>.from(event['product'] as Map),
            );
            final productIndex = cafe.menu.indexWhere(
              (item) => item.id == product.id,
            );
            if (productIndex >= 0)
              cafe.menu[productIndex] = product;
            else
              cafe.menu.insert(0, product);
          }
          notifyListeners();
        }
      } else if (type == 'new_order' || action == 'new_order') {
        final orderMap = event['order'];
        if (orderMap is Map) {
          final incoming = OrderModel.fromJson({
            ...Map<String, dynamic>.from(orderMap),
            'itemsText': orderMap['items'],
            'items': orderMap['itemsDetails'] is List
                ? orderMap['itemsDetails']
                : const [],
          });
          final cIdx = _cafeOrders.indexWhere((o) => o.id == incoming.id);
          if (cIdx >= 0) {
            _cafeOrders[cIdx] = incoming;
          } else {
            _cafeOrders.insert(0, incoming);
          }
          notifyListeners();
        }
      } else if (type == 'order_status_updated' || action == 'order_updated') {
        final orderMap = event['order'] is Map
            ? Map<String, dynamic>.from(event['order'] as Map)
            : const <String, dynamic>{};
        final orderId =
            event['orderId']?.toString() ?? orderMap['id']?.toString();
        final eventCustomerId = event['customerId']?.toString();
        if (isCustomer &&
            eventCustomerId != null &&
            eventCustomerId != _session?.id) {
          return;
        }
        final mapped = OrderModel.statusFromLiveEvent(
          state: (event['state'] ?? orderMap['state'])?.toString(),
          status: (event['status'] ?? orderMap['status'])?.toString(),
        );
        if (orderId != null && mapped != null) {
          final state = (event['state'] ?? orderMap['state'])?.toString();
          final status = (event['status'] ?? orderMap['status'])?.toString();
          if (isCustomer && state != null) {
            unawaited(
              PushNotificationService.showOrderStatusNotification(
                orderId: orderId,
                state: state,
              ),
            );
          }
          if (_activeOrder != null &&
              (_activeOrder!.id == orderId ||
                  '#${_activeOrder!.id}' == orderId ||
                  _activeOrder!.id == '#$orderId')) {
            _activeOrder = _activeOrder!.copyWith(
              status: mapped,
              backendState: state,
              backendStatus: status,
            );
            if (_activeOrder!.isTerminal) _activeOrder = null;
          }
          for (var i = 0; i < _orderHistory.length; i++) {
            final order = _orderHistory[i];
            if (order.id == orderId ||
                '#${order.id}' == orderId ||
                order.id == '#$orderId') {
              _orderHistory[i] = order.copyWith(
                status: mapped,
                backendState: state,
                backendStatus: status,
              );
            }
          }
          final cIdx = _cafeOrders.indexWhere(
            (o) =>
                o.id == orderId || '#${o.id}' == orderId || o.id == '#$orderId',
          );
          if (cIdx >= 0) {
            _cafeOrders[cIdx].status = mapped;
          }
          notifyListeners();
        }
      } else if (type == 'product_created' ||
          type == 'product_updated' ||
          type == 'product_deleted' ||
          action == 'product_updated' ||
          action == 'product_added' ||
          action == 'product_deleted') {
        if (cafeId != null) {
          final pMap = event['product'];
          final pId =
              event['productId']?.toString() ??
              (pMap is Map ? pMap['id']?.toString() : null);
          final idx = _cafes.indexWhere((c) => c.id == cafeId);
          if (idx >= 0 &&
              (type == 'product_deleted' || action == 'product_deleted')) {
            final menu = List<Product>.from(_cafes[idx].menu)
              ..removeWhere(
                (product) =>
                    (pId != null && product.id == pId) || product.name == pId,
              );
            _cafes[idx] = _cafes[idx].copyWith(menu: menu);
            notifyListeners();
          } else if (idx >= 0 && pMap is Map) {
            try {
              final productObj = Product.fromJson(
                Map<String, dynamic>.from(pMap),
              );
              final menu = List<Product>.from(_cafes[idx].menu);
              final pIdx = menu.indexWhere(
                (p) =>
                    (pId != null && p.id == pId) ||
                    p.id == productObj.id ||
                    p.name == productObj.name,
              );
              if (pIdx >= 0) {
                menu[pIdx] = productObj;
              } else {
                menu.insert(0, productObj);
              }
              _cafes[idx] = _cafes[idx].copyWith(menu: menu);
              notifyListeners();
            } catch (_) {}
          }
        }
      }
    } catch (_) {}
  }

  Future<String> _syncWithBackend({bool includeOrderSync = true}) {
    final activeSync = _syncInFlight;
    if (activeSync != null) return activeSync;

    final sync = _performSyncWithBackend(includeOrderSync: includeOrderSync);
    _syncInFlight = sync;
    return sync.whenComplete(() {
      if (identical(_syncInFlight, sync)) _syncInFlight = null;
    });
  }

  Future<String> _performSyncWithBackend({bool includeOrderSync = true}) async {
    try {
      final remoteCafes = await _backendService.fetchCafes();
      if (remoteCafes != null) {
        final previousCafes = {for (final cafe in _cafes) cafe.id: cafe};
        final synchronizedCafes = <Cafe>[];
        for (final remoteCafe in remoteCafes) {
          final previousCafe = previousCafes[remoteCafe.id];
          if (previousCafe != null) {
            if (_loadedCafeDetails.contains(remoteCafe.id) &&
                previousCafe.menu.isNotEmpty) {
              // Keep previously fetched full menu while refreshing header/status/offer metadata
              synchronizedCafes.add(
                remoteCafe.copyWith(menu: previousCafe.menu),
              );
            } else if (remoteCafe.menu.isEmpty &&
                previousCafe.menu.isNotEmpty) {
              // Server returned no menu -> fetch individual cafe details to get real menu
              unawaited(loadCafeDetails(remoteCafe.id, refresh: true));
              synchronizedCafes.add(
                remoteCafe.copyWith(menu: previousCafe.menu),
              );
            } else {
              synchronizedCafes.add(remoteCafe);
            }
          } else {
            synchronizedCafes.add(remoteCafe);
          }
        }
        _cafes
          ..clear()
          ..addAll(synchronizedCafes);
        _cafeDirectoryLoaded = true;
        _cafeDirectoryError = null;
        notifyListeners();

        if (includeOrderSync) {
          await syncCustomerActiveOrder();
        }
        final firstCafe = synchronizedCafes.isEmpty
            ? null
            : synchronizedCafes.first;
        final menuSummary = firstCafe == null
            ? ''
            : ' (${firstCafe.name}: ${firstCafe.menu.length} أصناف)';
        return 'SUCCESS: تم مزامنة ${remoteCafes.length} كافيه$menuSummary';
      } else {
        _cafeDirectoryError = _backendService.lastError ?? 'السيرفر لم يستجب';
        notifyListeners();
        if (includeOrderSync) {
          await syncCustomerActiveOrder();
        }
        return 'FAILED: ${_backendService.lastError ?? "السيرفر لم يستجب"}';
      }
    } catch (e) {
      _cafeDirectoryError = e.toString();
      notifyListeners();
      if (includeOrderSync) {
        await syncCustomerActiveOrder().catchError((_) {});
      }
      return 'ERROR: $e';
    }
  }

  String _legacyOrderCacheKey(String phone) => 'cupback:customer:orders:$phone';

  String? get _orderStorageIdentity {
    final id = (_session?.id ?? '').trim();
    if (id.isNotEmpty) return id;
    final phone = (_session?.phone ?? '').trim();
    return phone.isNotEmpty ? phone : null;
  }

  Future<void> _clearLegacyPrefsOrderCache(String? phone) async {
    if (phone == null || phone.isEmpty) return;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_legacyOrderCacheKey(phone));
    } catch (_) {}
  }

  Future<void> _restoreCachedOrders() async {
    final phone = _session?.phone;
    final identity = _orderStorageIdentity;
    if (identity == null) return;
    var raw = await _backendService.readSecureCustomerOrdersJson(identity);
    if ((raw == null || raw.isEmpty) && phone != null && phone.isNotEmpty) {
      try {
        final prefs = await SharedPreferences.getInstance();
        final legacyRaw = prefs.getString(_legacyOrderCacheKey(phone));
        if (legacyRaw != null && legacyRaw.isNotEmpty) {
          raw = legacyRaw;
          await _backendService.writeSecureCustomerOrdersJson(
            identity,
            legacyRaw,
          );
          await prefs.remove(_legacyOrderCacheKey(phone));
        }
      } catch (_) {}
    }
    if (raw == null || raw.isEmpty) return;
    try {
      final data = jsonDecode(raw);
      if (data is! Map) return;
      final loyaltySummary = data['loyaltySummary'];
      if (loyaltySummary is Map) {
        _loyaltyOrderCounts
          ..clear()
          ..addAll({
            for (final entry in loyaltySummary.entries)
              entry.key.toString():
                  (entry.value as num?)?.toInt() ??
                  int.tryParse('${entry.value}') ??
                  0,
          });
        _hasLoadedLoyaltySummary = true;
      }
      final rows = data['history'];
      if (rows is List) {
        for (final item in rows.take(2)) {
          if (item is! Map) continue;
          final row = Map<String, dynamic>.from(item);
          final status = OrderModel.statusFromLiveEvent(
            state: row['state']?.toString(),
            status: row['status']?.toString(),
          );
          if (status == null) continue;
          final createdAt = DateTime.tryParse(
            row['createdAt']?.toString() ?? '',
          );
          final amount = (row['amount'] as num?)?.toDouble() ?? 0;
          final order = OrderModel(
            id: row['id']?.toString() ?? '',
            cafeId: row['cafeId']?.toString() ?? '',
            cafeName: row['cafeName']?.toString() ?? '',
            customerPhone: phone ?? '',
            items: const <CartItem>[],
            subtotal: amount,
            total: amount,
            orderType: row['orderType']?.toString() ?? '',
            status: status,
            createdAt: createdAt ?? DateTime.now(),
            hasBeenRated: row['hasBeenRated'] == true,
          );
          final existing = _orderHistory.indexWhere((o) => o.id == order.id);
          if (existing >= 0) {
            _orderHistory[existing] = order;
          } else {
            _orderHistory.insert(0, order);
          }
        }
        _orderHistory.sort((a, b) => b.createdAt.compareTo(a.createdAt));
        await _cacheCustomerOrders();
        notifyListeners();
      }
    } catch (_) {
      await _backendService.deleteSecureCustomerOrdersJson(identity);
      await _clearLegacyPrefsOrderCache(phone);
    }
  }

  Future<void> _cacheCustomerOrders() async {
    final identity = _orderStorageIdentity;
    if (identity == null) return;
    final payload = buildOrderCachePayload(
      history: _orderHistory,
      cachedAt: DateTime.now(),
      loyaltySummary: _hasLoadedLoyaltySummary ? _loyaltyOrderCounts : null,
    );
    await _backendService.writeSecureCustomerOrdersJson(
      identity,
      jsonEncode(payload),
    );
    await _clearLegacyPrefsOrderCache(_session?.phone);
  }

  Future<OrderModel?> _loadCustomerOrder(String orderId) async {
    if (!isCustomer) return null;
    final order = await _backendService.fetchCustomerOrder(orderId);
    if (_backendService.customerSessionRejected) {
      unawaited(_expireCustomerSession());
      return null;
    }
    return order;
  }

  void _applyCustomerOrderUpdate(OrderModel order) {
    if (!isCustomer) return;
    final normalizedId = _normalizeOrderId(order.id);
    final activeId = _activeOrder == null
        ? null
        : _normalizeOrderId(_activeOrder!.id);
    final historyIndex = _orderHistory.indexWhere(
      (item) => _normalizeOrderId(item.id) == normalizedId,
    );
    final previousOrder = historyIndex >= 0
        ? _orderHistory[historyIndex]
        : null;
    if (!_hasLoadedLoyaltySummary && !order.isCancelled && !order.isRejected) {
      _loyaltyOrderCounts.putIfAbsent(order.cafeId, () => 0);
    } else if (_hasLoadedLoyaltySummary) {
      final previousEarnedCup =
          previousOrder?.status == OrderStatus.completed &&
          !previousOrder!.isCancelled &&
          !previousOrder.isRejected;
      final updatedEarnedCup =
          order.status == OrderStatus.completed &&
          !order.isCancelled &&
          !order.isRejected;
      final adjustment =
          (updatedEarnedCup ? 1 : 0) - (previousEarnedCup ? 1 : 0);
      if (adjustment != 0) {
        _loyaltyOrderCounts[order.cafeId] =
            (_loyaltyOrderCounts[order.cafeId] ?? 0) + adjustment;
      }
      if (!order.isCancelled && !order.isRejected) {
        _loyaltyOrderCounts.putIfAbsent(order.cafeId, () => 0);
      }
    }
    if (historyIndex >= 0) {
      _orderHistory[historyIndex] = order;
    } else {
      _orderHistory.insert(0, order);
    }
    _orderHistory.sort((a, b) => b.createdAt.compareTo(a.createdAt));

    if (order.isTerminal) {
      if (activeId == normalizedId) _activeOrder = null;
    } else if (_activeOrder == null || activeId == normalizedId) {
      _activeOrder = order;
    }
    unawaited(_cacheCustomerOrders());
    if (order.isTerminal || order.status == OrderStatus.completed) {
      unawaited(refreshCustomerLoyalty());
    }
    notifyListeners();
  }

  void _handleForegroundOrderSignal(String orderId) {
    if (!isCustomer) return;
    unawaited(_notificationHandler.handleForegroundSignal(orderId));
  }

  void _handleOrderNotificationOpen(String orderId) {
    if (!isCustomer) return;
    unawaited(_notificationHandler.handleNotificationTap(orderId));
  }

  void _queueNotificationOrder(OrderModel order) {
    if (!isCustomer) return;
    _pendingNotificationOrder = order;
    _notificationOrderController.add(order);
  }

  void _queueMarketingNotificationOpen(Map<String, String> payload) {
    _pendingMarketingNotificationOpen = payload;
    _marketingNotificationController.add(payload);
  }

  Future<void> _expireCustomerSession() async {
    if (!isCustomer) return;
    _customerOrderUpdates.clear();
    _session = null;
    _favoriteCafeIds.clear();
    _activeOrder = null;
    _orderHistory.clear();
    _loyaltyOrderCounts.clear();
    _hasLoadedLoyaltySummary = false;
    _customerLoyaltyCards = [];
    _loyaltyCardByCafeId.clear();
    _hasLoadedCustomerLoyaltyCards = false;
    _pendingNotificationOrder = null;
    _pendingMarketingNotificationOpen = null;
    await _backendService.clearCustomerSession();
    notifyListeners();
  }

  Future<void> startOrderTracking(String orderId) {
    if (!isCustomer) return Future.value(null);
    return _customerOrderUpdates.startTracking(orderId);
  }

  void stopOrderTracking(String orderId) {
    _customerOrderUpdates.stopTracking(orderId);
  }

  OrderModel? customerOrderById(String orderId) {
    final normalizedId = _normalizeOrderId(orderId);
    if (_activeOrder != null &&
        _normalizeOrderId(_activeOrder!.id) == normalizedId) {
      return _activeOrder;
    }
    for (final order in _orderHistory) {
      if (_normalizeOrderId(order.id) == normalizedId) return order;
    }
    return null;
  }

  OrderModel? takePendingNotificationOrder() {
    final order = _pendingNotificationOrder;
    _pendingNotificationOrder = null;
    _pendingMarketingNotificationOpen = null;
    return order;
  }

  Stream<OrderModel> get notificationOrderRequests =>
      _notificationOrderController.stream;

  String _normalizeOrderId(String orderId) =>
      orderId.trim().replaceFirst(RegExp(r'^#'), '');

  Future<void> syncCustomerActiveOrder({bool refreshHistory = false}) async {
    final phone = _session?.phone;
    if (phone == null || phone.isEmpty) {
      _customerOrderUpdates.clear();
      _activeOrder = null;
      notifyListeners();
      return;
    }
    final customerId = _session?.id;
    final identity = _orderStorageIdentity;
    final cachedRaw = identity != null
        ? await _backendService.readSecureCustomerOrdersJson(identity)
        : null;
    final active = await _backendService.fetchActiveOrder();
    if (_backendService.customerSessionRejected) {
      await _expireCustomerSession();
      return;
    }
    if (_session?.id != customerId) return;
    final activeFetchSucceeded =
        active != null || _backendService.lastActiveOrderFetchSucceeded;
    final shouldRefreshHistory = refreshHistory || cachedRaw == null;
    final historyRows = shouldRefreshHistory
        ? await _backendService.fetchOrderHistory()
        : const <Map<String, dynamic>>[];
    final historyFetchSucceeded =
        shouldRefreshHistory &&
        (_backendService.lastOrderHistoryFetchSucceeded ||
            historyRows.isNotEmpty);
    final loyaltySummary = _backendService.lastCustomerLoyaltySummary;
    if (shouldRefreshHistory && loyaltySummary != null) {
      _loyaltyOrderCounts
        ..clear()
        ..addAll(loyaltySummary);
      _hasLoadedLoyaltySummary = true;
    }
    if (shouldRefreshHistory) {
      unawaited(refreshCustomerLoyalty());
    }
    if (_backendService.customerSessionRejected) {
      await _expireCustomerSession();
      return;
    }
    if (!activeFetchSucceeded && !historyFetchSucceeded) return;
    if (active != null) {
      _activeOrder = active;
      final existingIdx = _orderHistory.indexWhere(
        (o) => _normalizeOrderId(o.id) == _normalizeOrderId(active.id),
      );
      if (existingIdx >= 0) {
        _orderHistory[existingIdx] = active;
      } else {
        _orderHistory.insert(0, active);
      }
    } else if (activeFetchSucceeded) {
      _activeOrder = null;
    }
    for (final row in historyRows) {
      final createdAt = DateTime.tryParse(row['createdAt']?.toString() ?? '');
      final amount =
          (row['amount'] as num?)?.toDouble() ??
          double.tryParse('${row['amount'] ?? 0}') ??
          0;
      final status = OrderModel.statusFromLiveEvent(
        state: row['state']?.toString(),
        status: row['status']?.toString(),
      );
      final existingIdx = _orderHistory.indexWhere(
        (o) =>
            _normalizeOrderId(o.id) ==
            _normalizeOrderId(row['id']?.toString() ?? ''),
      );
      if (status == null) {
        if (existingIdx >= 0) {
          _orderHistory[existingIdx] = _orderHistory[existingIdx].copyWith(
            backendState: row['state']?.toString(),
            backendStatus: row['status']?.toString(),
          );
        }
        continue;
      }
      final historyOrder = OrderModel(
        id: row['id']?.toString() ?? '',
        cafeId: row['cafeId']?.toString() ?? '',
        cafeName: row['cafeName']?.toString() ?? '',
        customerPhone: phone,
        items: const <CartItem>[],
        subtotal: amount,
        total: amount,
        orderType: row['orderType']?.toString() ?? '',
        status: status,
        createdAt: createdAt ?? DateTime.now(),
        backendState: row['state']?.toString(),
        backendStatus: row['status']?.toString(),
      );
      if (existingIdx >= 0) {
        _orderHistory[existingIdx] = historyOrder;
      } else {
        _orderHistory.add(historyOrder);
      }
    }
    _orderHistory.sort((a, b) => b.createdAt.compareTo(a.createdAt));
    await _cacheCustomerOrders();
    _syncSsePolicy();
    notifyListeners();
  }

  // ---------------------------------------------------------------------------
  // Getters
  // ---------------------------------------------------------------------------
  Locale get locale => _locale;
  String? get customerAuthRestoreError => _customerAuthRestoreError;
  UserSession? get session => _session;
  bool get isGuest => _isGuest;
  List<Map<String, dynamic>> get publicAreas => List.unmodifiable(_publicAreas);
  String get selectedCity => _selectedCity;
  List<Cafe> get cafes => _cafes;
  bool get cafeDirectoryLoaded => _cafeDirectoryLoaded;
  String? get cafeDirectoryError => _cafeDirectoryError;
  List<Cafe> get loyaltyCafes => _cafes
      .where((cafe) {
        if (_hasLoadedLoyaltySummary)
          return _loyaltyOrderCounts.containsKey(cafe.id);
        return _orderHistory.any(
          (order) =>
              order.cafeId == cafe.id &&
              !order.isCancelled &&
              !order.isRejected,
        );
      })
      .toList(growable: false);
  Set<String> get favoriteCafeIds => _favoriteCafeIds;
  List<CartItem> get cart => _cart;
  String? get cartCafeId => _cartCafeId;
  String? get cartCafeName => _cartCafeName;
  OrderModel? get activeOrder =>
      (_activeOrder != null && !_activeOrder!.isTerminal) ? _activeOrder : null;
  OrderModel? get rawActiveOrder => _activeOrder;
  List<OrderModel> get orderHistory => _orderHistory;

  void clearActiveOrder() {
    _customerOrderUpdates.stopTracking();
    _activeOrder = null;
    _syncSsePolicy();
    notifyListeners();
  }

  Future<bool> confirmOrderReceived(String orderId) async {
    if (_session == null) return false;
    final confirmed = await _backendService.confirmOrderReceived(orderId);
    if (!confirmed) return false;
    _customerOrderUpdates.stopTracking(orderId);
    if (_activeOrder?.id == orderId ||
        '#${_activeOrder?.id}' == orderId ||
        _activeOrder?.id == '#$orderId') {
      _activeOrder!.status = OrderStatus.completed;
      _activeOrder = null;
    }
    final historyIndex = _orderHistory.indexWhere(
      (order) =>
          order.id == orderId ||
          '#${order.id}' == orderId ||
          order.id == '#$orderId',
    );
    if (historyIndex >= 0) {
      _orderHistory[historyIndex].status = OrderStatus.completed;
    }
    notifyListeners();
    await syncCustomerActiveOrder(refreshHistory: true);
    return true;
  }

  bool get isLoggedIn => _session != null;
  bool get isCustomer => _session?.role == UserRole.customer;
  bool get isBusiness => _session?.role == UserRole.businessOwner;
  bool get isBusinessPending => isBusiness && !(_session?.isActivated ?? false);
  bool get isBusinessActivated =>
      isBusiness && (_session?.isActivated ?? false);

  AppStrings get strings => AppStrings(_locale.languageCode);

  int get cartTotalItems => _cart.fold(0, (sum, item) => sum + item.quantity);
  double get cartSubtotal =>
      _cart.fold(0.0, (sum, item) => sum + item.totalPrice);

  static String normalizePhone(String phone) {
    return phone.replaceAll(RegExp(r'\D'), '');
  }

  // ---------------------------------------------------------------------------
  // Localization & Language
  // ---------------------------------------------------------------------------
  void setLocale(Locale newLocale) {
    if (_locale.languageCode != newLocale.languageCode) {
      _locale = newLocale;
      notifyListeners();
    }
  }

  void toggleLanguage() {
    if (_locale.languageCode == 'ar') {
      _locale = const Locale('en', 'US');
    } else {
      _locale = const Locale('ar', 'EG');
    }
    notifyListeners();
  }

  // ---------------------------------------------------------------------------
  // Favorites Management
  // ---------------------------------------------------------------------------
  bool isFavorite(String cafeId) => _favoriteCafeIds.contains(cafeId);

  bool toggleFavorite(String cafeId) {
    if (_session == null || !isCustomer) return false;
    final favorite = !_favoriteCafeIds.contains(cafeId);
    if (favorite) {
      _favoriteCafeIds.add(cafeId);
    } else {
      _favoriteCafeIds.remove(cafeId);
    }
    _favoriteRequestSeq[cafeId] = (_favoriteRequestSeq[cafeId] ?? 0) + 1;
    _favoriteDirtyCafes.add(cafeId);
    notifyListeners();
    if (!_favoriteInFlightCafes.contains(cafeId)) {
      unawaited(_flushFavoriteCafe(cafeId));
    }
    return true;
  }

  Future<void> _flushFavoriteCafe(String cafeId) async {
    _favoriteInFlightCafes.add(cafeId);
    try {
      while (_favoriteDirtyCafes.remove(cafeId)) {
        if (_session == null || !isCustomer) break;
        final desired = _favoriteCafeIds.contains(cafeId);
        final seqAtDispatch = _favoriteRequestSeq[cafeId] ?? 0;
        var saved = false;
        try {
          saved = await _backendService.setFavoriteCafe(cafeId, desired);
        } catch (_) {
          saved = false;
        }
        // Revert only if no newer tap queued a fresher desired state for this cafe.
        if (!saved && (_favoriteRequestSeq[cafeId] ?? 0) == seqAtDispatch) {
          if (desired) {
            _favoriteCafeIds.remove(cafeId);
          } else {
            _favoriteCafeIds.add(cafeId);
          }
          notifyListeners();
        }
      }
    } finally {
      _favoriteInFlightCafes.remove(cafeId);
      if (_favoriteDirtyCafes.contains(cafeId)) {
        unawaited(_flushFavoriteCafe(cafeId));
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Cafe-Specific Loyalty Tracker (Single source of truth synced with Backend)
  // ---------------------------------------------------------------------------
  RewardsScreenConfig get rewardsScreenConfig =>
      _appConfig?.rewardsScreen ?? const RewardsScreenConfig();
  CafesScreenConfig get cafesScreenConfig =>
      _appConfig?.cafesScreen ?? const CafesScreenConfig();
  List<CustomerLoyaltyCard> get customerLoyaltyCards =>
      List.unmodifiable(_customerLoyaltyCards);
  bool get hasLoadedCustomerLoyaltyCards => _hasLoadedCustomerLoyaltyCards;
  bool get isLoadingLoyaltyCards => _isLoadingLoyaltyCards;

  Future<void> refreshCustomerLoyalty({bool notify = true}) async {
    if (_session == null || !isCustomer) return;
    if (_isLoadingLoyaltyCards) return;
    _isLoadingLoyaltyCards = true;
    try {
      final data = await _backendService.fetchCustomerLoyalty(
        includeAllPartners: rewardsScreenConfig.showAllPartnerCafes,
      );
      if (data == null) return;
      final rawCards = data['cards'];
      if (rawCards is List) {
        final parsed = rawCards
            .whereType<Map>()
            .map(
              (m) => CustomerLoyaltyCard.fromJson(Map<String, dynamic>.from(m)),
            )
            .toList(growable: false);
        _customerLoyaltyCards = parsed;
        _loyaltyCardByCafeId
          ..clear()
          ..addEntries(parsed.map((c) => MapEntry(c.cafeId, c)));
        _loyaltyOrderCounts
          ..clear()
          ..addEntries(parsed.map((c) => MapEntry(c.cafeId, c.currentStamps)));
        _hasLoadedLoyaltySummary = true;
        _hasLoadedCustomerLoyaltyCards = true;
        unawaited(_cacheCustomerOrders());
      }
    } finally {
      _isLoadingLoyaltyCards = false;
      if (notify) notifyListeners();
    }
  }

  CustomerLoyaltyCard _buildLocalLoyaltyCard(Cafe cafe) {
    final program =
        cafe.primaryLoyalty ??
        LoyaltyProgramInfo(
          id: 'loy_default_${cafe.id}',
          title: cafe.activeOffer.isNotEmpty
              ? cafe.activeOffer
              : 'مشروبك القادم مجاناً',
          titleEn: 'Next Drink Free',
          description: cafe.activeOfferDetails,
          requiredOrders: cafe.requiredOrdersForReward > 0
              ? cafe.requiredOrdersForReward
              : 6,
        );
    final req = program.requiredOrders.clamp(2, 30);
    final count = getOrdersCountForCafe(cafe.id);
    final unlocked = count >= req;
    final progress = unlocked ? req : count;
    final remaining = unlocked ? 0 : (req - count);
    return CustomerLoyaltyCard(
      cafeId: cafe.id,
      cafeName: cafe.name,
      cafeNameEn: cafe.nameEn,
      location: cafe.location,
      program: program,
      currentStamps: count,
      requiredOrders: req,
      progressCups: progress,
      remainingCups: remaining,
      isRewardUnlocked: unlocked,
      ordersCount: _orderHistory.where((o) => o.cafeId == cafe.id).length,
    );
  }

  CustomerLoyaltyCard? getLoyaltyCardForCafe(String cafeId) {
    final serverCard = _loyaltyCardByCafeId[cafeId];
    if (serverCard != null) return serverCard;
    final idx = _cafes.indexWhere((c) => c.id == cafeId);
    if (idx < 0) return null;
    return _buildLocalLoyaltyCard(_cafes[idx]);
  }

  List<CustomerLoyaltyCard> getLoyaltyCardsForRewardsScreen({
    bool includeAllPartners = false,
  }) {
    final cards = <CustomerLoyaltyCard>[];
    final seen = <String>{};
    for (final serverCard in _customerLoyaltyCards) {
      if (!includeAllPartners &&
          serverCard.currentStamps <= 0 &&
          serverCard.ordersCount <= 0) {
        continue;
      }
      cards.add(serverCard);
      seen.add(serverCard.cafeId);
    }
    for (final cafe in _cafes) {
      if (seen.contains(cafe.id)) continue;
      final localCard = _buildLocalLoyaltyCard(cafe);
      if (!includeAllPartners &&
          localCard.currentStamps <= 0 &&
          localCard.ordersCount <= 0) {
        continue;
      }
      cards.add(localCard);
      seen.add(cafe.id);
    }
    return cards;
  }

  int getTotalLoyaltyStamps(List<CustomerLoyaltyCard> cards) {
    return cards.fold<int>(0, (sum, c) => sum + c.currentStamps);
  }

  int getOrdersCountForCafe(String cafeId) {
    final card = _loyaltyCardByCafeId[cafeId];
    if (card != null) return card.currentStamps;
    if (_hasLoadedLoyaltySummary) return _loyaltyOrderCounts[cafeId] ?? 0;
    return _orderHistory
        .where(
          (order) =>
              order.cafeId == cafeId &&
              order.status == OrderStatus.completed &&
              !order.isCancelled &&
              !order.isRejected,
        )
        .length;
  }

  int getRemainingOrdersForReward(String cafeId) {
    final card = _loyaltyCardByCafeId[cafeId];
    if (card != null) return card.remainingCups;
    final cafeIndex = _cafes.indexWhere((c) => c.id == cafeId);
    if (cafeIndex < 0) return 0;
    final cafe = _cafes[cafeIndex];
    final count = getOrdersCountForCafe(cafeId);
    final required =
        (cafe.primaryLoyalty?.requiredOrders ?? cafe.requiredOrdersForReward)
            .clamp(2, 30);
    if (count >= required) return 0;
    return required - count;
  }

  // ---------------------------------------------------------------------------
  // Shopping Cart Logic
  // ---------------------------------------------------------------------------
  bool wouldReplaceCartCafe(String cafeId) =>
      _cart.isNotEmpty && _cartCafeId != null && _cartCafeId != cafeId;

  void addToCart(
    Product product,
    String cafeName, {
    int quantity = 1,
    String? selectedSize,
    List<String> selectedAddOns = const [],
    String? selectedSweetness,
    double? unitPrice,
    String? notes,
  }) {
    _pendingOrderIdempotencyKey = null;
    _pendingOrderSignature = null;
    // If cart has items from another cafe, reset to the new cafe
    if (_cartCafeId != null && _cartCafeId != product.cafeId) {
      _cart.clear();
    }

    _cartCafeId = product.cafeId;
    _cartCafeName = cafeName;

    final safeQuantity = quantity.clamp(1, 20);
    final normalizedNotes = notes?.trim() ?? '';
    final effectiveUnitPrice = unitPrice ?? product.price;

    final existingIndex = _cart.indexWhere(
      (item) =>
          item.product.id == product.id &&
          item.selectedSize == selectedSize &&
          item.selectedSweetness == selectedSweetness &&
          (item.notes?.trim() ?? '') == normalizedNotes &&
          _listEquals(item.selectedAddOns, selectedAddOns),
    );

    if (existingIndex >= 0) {
      _cart[existingIndex].quantity =
          (_cart[existingIndex].quantity + safeQuantity).clamp(1, 20);
    } else {
      _cart.add(
        CartItem(
          product: product,
          quantity: safeQuantity,
          selectedSize: selectedSize,
          selectedAddOns: List.from(selectedAddOns),
          selectedSweetness: selectedSweetness,
          unitPrice: effectiveUnitPrice,
          notes: normalizedNotes.isNotEmpty ? normalizedNotes : null,
        ),
      );
    }
    notifyListeners();
  }

  bool _listEquals(List<String> a, List<String> b) {
    if (a.length != b.length) return false;
    for (int i = 0; i < a.length; i++) {
      if (a[i] != b[i]) return false;
    }
    return true;
  }

  void updateCartQuantity(String productId, int delta, {String? lineKey}) {
    final index = lineKey != null
        ? _cart.indexWhere((item) => item.lineKey == lineKey)
        : _cart.indexWhere((item) => item.product.id == productId);
    if (index >= 0) {
      _pendingOrderIdempotencyKey = null;
      _pendingOrderSignature = null;
      final newQty = _cart[index].quantity + delta;
      if (newQty <= 0) {
        _cart.removeAt(index);
        if (_cart.isEmpty) {
          _cartCafeId = null;
          _cartCafeName = null;
        }
      } else {
        _cart[index].quantity = newQty.clamp(1, 20);
      }
      notifyListeners();
    }
  }

  void removeFromCart(String productId, {String? lineKey}) {
    _pendingOrderIdempotencyKey = null;
    _pendingOrderSignature = null;
    if (lineKey != null) {
      _cart.removeWhere((item) => item.lineKey == lineKey);
    } else {
      _cart.removeWhere((item) => item.product.id == productId);
    }
    if (_cart.isEmpty) {
      _cartCafeId = null;
      _cartCafeName = null;
    }
    notifyListeners();
  }

  void clearCart() {
    _cart.clear();
    _pendingOrderIdempotencyKey = null;
    _pendingOrderSignature = null;
    _cartCafeId = null;
    _cartCafeName = null;
    notifyListeners();
  }

  // ---------------------------------------------------------------------------
  // Order Placement & Tracking (Cash on Delivery/Pickup)
  // ---------------------------------------------------------------------------
  final Map<
    String,
    ({DateTime loadedAt, Map<String, dynamic>? personalDiscount})
  >
  _checkoutContextCache = {};

  Future<Map<String, dynamic>?> fetchPersonalDiscountForCafe(String cafeId) {
    return _backendService.fetchCustomerPersonalDiscount(cafeId);
  }

  /// Fetches offers, loyalty card, personal discount, and orderSettings in ONE call
  /// with a 20s in-memory TTL so reopening CartScreen avoids redundant requests.
  Future<Map<String, dynamic>?> loadCheckoutContext(
    String cafeId, {
    bool force = false,
  }) async {
    final cached = _checkoutContextCache[cafeId];
    if (!force &&
        cached != null &&
        DateTime.now().difference(cached.loadedAt) <
            const Duration(seconds: 20)) {
      return cached.personalDiscount;
    }
    final data = await _backendService.fetchCheckoutContext(cafeId);
    if (data == null) {
      return cached?.personalDiscount;
    }

    if (data['publicOffers'] is List) {
      final parsedOffers = (data['publicOffers'] as List)
          .whereType<Map>()
          .map((row) => CafeOffer.fromJson(Map<String, dynamic>.from(row)))
          .toList(growable: false);
      _offers.removeWhere((o) => o.cafeId == cafeId);
      _offers.addAll(parsedOffers);
    }

    if (data['loyaltyCard'] is Map) {
      final card = CustomerLoyaltyCard.fromJson(
        Map<String, dynamic>.from(data['loyaltyCard'] as Map),
      );
      _loyaltyCardByCafeId[cafeId] = card;
      _loyaltyOrderCounts[cafeId] = card.currentStamps;
      final existingIdx = _customerLoyaltyCards.indexWhere(
        (c) => c.cafeId == cafeId,
      );
      if (existingIdx >= 0) {
        _customerLoyaltyCards[existingIdx] = card;
      } else {
        _customerLoyaltyCards.add(card);
      }
      _hasLoadedCustomerLoyaltyCards = true;
    }

    final cafeIdx = _cafes.indexWhere((c) => c.id == cafeId);
    if (cafeIdx >= 0) {
      final rawSettings = data['orderSettings'] is Map
          ? data['orderSettings'] as Map
          : null;
      _cafes[cafeIdx] = _cafes[cafeIdx].copyWith(
        isOpen: data['isOpen'] is bool
            ? data['isOpen'] as bool
            : _cafes[cafeIdx].isOpen,
        minOrderValueEgp: rawSettings != null
            ? (rawSettings['minOrderValueEgp'] as num?)?.toDouble()
            : null,
        serviceChargePercent: rawSettings != null
            ? (rawSettings['serviceChargePercent'] as num?)?.toDouble()
            : null,
        vatRatePercent: rawSettings != null
            ? (rawSettings['vatRatePercent'] as num?)?.toDouble()
            : null,
        vatIncludedInPrice: rawSettings != null
            ? rawSettings['vatIncludedInPrice'] != false
            : null,
        allowCashOnCounter: rawSettings != null
            ? rawSettings['allowCashOnCounter'] != false
            : null,
        allowDigitalPayments: rawSettings != null
            ? rawSettings['allowDigitalPayments'] == true
            : null,
        onlinePaymentGatewayLive: rawSettings != null
            ? rawSettings['onlinePaymentGatewayLive'] == true
            : null,
      );
    }

    final pd = data['personalDiscount'] is Map
        ? Map<String, dynamic>.from(data['personalDiscount'] as Map)
        : null;
    _checkoutContextCache[cafeId] = (
      loadedAt: DateTime.now(),
      personalDiscount: pd,
    );
    notifyListeners();
    return pd;
  }

  Future<Map<String, dynamic>?> validateOfferCode({
    required String cafeId,
    required String code,
  }) {
    final itemsPayload = _cart
        .map(
          (i) => <String, dynamic>{
            'productId': i.product.id,
            'quantity': i.quantity,
            'selectedSize': i.selectedSize,
            'selectedAddOns': i.selectedAddOns,
            'selectedSweetness': i.selectedSweetness,
          },
        )
        .toList(growable: false);
    return _backendService.validateCafeOfferCode(
      cafeId: cafeId,
      code: code,
      items: itemsPayload,
    );
  }

  Future<OrderModel?> placeOrder({
    required String orderType,
    String paymentMethod = 'كاش عند الاستلام (Cash on Pickup)',
    String? notes,
    String? offerCode,
    String? discountSource,
    String? loyaltyProgramId,
    double? discount,
    String? discountReason,
  }) async {
    if (_isPlacingOrder) return null;
    if (_cart.isEmpty || _cartCafeId == null || _cartCafeName == null)
      return null;
    if (activeOrder != null) return null;
    if (_session == null || _session!.phone.trim().isEmpty) return null;

    _isPlacingOrder = true;
    notifyListeners();
    try {
      final currentCafeId = _cartCafeId!;
      final currentCafeName = _cartCafeName!;
      final itemsSig = _cart.map((i) => '${i.lineKey}x${i.quantity}').join('|');
      final signature = [
        currentCafeId,
        itemsSig,
        orderType,
        paymentMethod,
        notes ?? '',
        discountSource ?? '',
        offerCode ?? '',
        loyaltyProgramId ?? '',
      ].join('::');
      if (_pendingOrderSignature != signature ||
          _pendingOrderIdempotencyKey == null) {
        _pendingOrderSignature = signature;
        _pendingOrderIdempotencyKey = _newRequestId();
      }
      final orderId = _pendingOrderIdempotencyKey!;
      final cafeIndex = _cafes.indexWhere((c) => c.id == currentCafeId);
      final currentCafe = cafeIndex >= 0 ? _cafes[cafeIndex] : null;
      final subtotal = cartSubtotal;
      final discountAmount = (discount != null && discount > 0)
          ? discount
          : 0.0;
      final afterDiscount = (subtotal - discountAmount) > 0
          ? (subtotal - discountAmount)
          : 0.0;
      final serviceCharge = currentCafe?.serviceChargeFor(afterDiscount) ?? 0.0;
      final vatAmount =
          currentCafe?.vatFor(afterDiscount, serviceCharge) ?? 0.0;
      final total = afterDiscount + serviceCharge + vatAmount;

      final order = OrderModel(
        id: orderId,
        cafeId: currentCafeId,
        cafeName: currentCafeName,
        customerName: _session!.name.trim().isNotEmpty
            ? _session!.name.trim()
            : 'عميل جديد',
        customerPhone: _session!.phone.trim(),
        customerNotes: notes,
        items: List.from(_cart),
        subtotal: subtotal,
        serviceCharge: serviceCharge,
        vatAmount: vatAmount,
        discount: discountAmount,
        total: total,
        offerCode: offerCode,
        discountReason: discountReason,
        orderType: orderType,
        paymentMethod: paymentMethod,
        status: OrderStatus.received,
        createdAt: DateTime.now(),
        estimatedMinutesRemaining: 15,
      );

      final savedOrder = await _backendService.placeOrder(
        order,
        discountSource: discountSource,
        loyaltyProgramId: loyaltyProgramId,
      );
      if (savedOrder == null) {
        // If the network timed out after the server actually committed the order,
        // reconcile activeOrder from backend so duplicate taps won't leave stale UI.
        if (_backendService.lastErrorCode == 'network_error') {
          await syncCustomerActiveOrder(refreshHistory: true);
          final synced = activeOrder;
          if (synced != null &&
              synced.cafeId == currentCafeId &&
              DateTime.now().difference(synced.createdAt).inMinutes.abs() <=
                  2) {
            _pendingOrderIdempotencyKey = null;
            _pendingOrderSignature = null;
            _cart.clear();
            _cartCafeId = null;
            _cartCafeName = null;
            _syncSsePolicy();
            return synced;
          }
        }
        return null;
      }

      final confirmedOrder = order.copyWith(
        id: savedOrder.id,
        subtotal: savedOrder.subtotal,
        serviceCharge: savedOrder.serviceCharge,
        vatAmount: savedOrder.vatAmount,
        discount: savedOrder.discount,
        total: savedOrder.total,
        discountReason: savedOrder.discountReason ?? order.discountReason,
        paymentMethod: savedOrder.paymentMethod,
        status: savedOrder.status,
        backendState: savedOrder.backendState,
        backendStatus: savedOrder.backendStatus,
      );
      _pendingOrderIdempotencyKey = null;
      _pendingOrderSignature = null;
      _activeOrder = confirmedOrder;
      _orderHistory.insert(0, confirmedOrder);
      _cafeOrders.insert(0, confirmedOrder);
      if (discountSource == 'loyalty') {
        // Zero stamps immediately upon redemption to start a clean cycle across all views
        _loyaltyOrderCounts[currentCafeId] = 0;
        final existingCard = _loyaltyCardByCafeId[currentCafeId];
        if (existingCard != null) {
          final resetCard = existingCard.copyWith(
            currentStamps: 0,
            progressCups: 0,
            remainingCups: existingCard.requiredOrders,
            isRewardUnlocked: false,
            ordersCount: existingCard.ordersCount + 1,
          );
          _loyaltyCardByCafeId[currentCafeId] = resetCard;
          _customerLoyaltyCards = _customerLoyaltyCards
              .map((c) => c.cafeId == currentCafeId ? resetCard : c)
              .toList(growable: false);
        }
      } else if (_hasLoadedLoyaltySummary) {
        _loyaltyOrderCounts.putIfAbsent(currentCafeId, () => 0);
      }
      unawaited(_cacheCustomerOrders());
      unawaited(refreshCustomerLoyalty());

      // Clear cart & checkout context cache only after the API confirms the persisted order.
      _checkoutContextCache.remove(currentCafeId);
      _cart.clear();
      _cartCafeId = null;
      _cartCafeName = null;

      _syncSsePolicy();
      return confirmedOrder;
    } finally {
      _isPlacingOrder = false;
      notifyListeners();
    }
  }

  // ---------------------------------------------------------------------------
  // Admin Gallery Settings & Compression Limits
  // ---------------------------------------------------------------------------
  int get adminMaxCafePhotos => _adminMaxCafePhotos;

  void setAdminMaxCafePhotos(int limit) {
    if (limit > 0 && limit <= 12) {
      _adminMaxCafePhotos = limit;
      notifyListeners();
    }
  }

  bool addCafeGalleryPhoto(
    String cafeId,
    String photoUrl, {
    int? estimatedRawKb,
  }) {
    final index = _cafes.indexWhere((c) => c.id == cafeId);
    if (index < 0) return false;

    final cafe = _cafes[index];
    if (cafe.gallery.length >= _adminMaxCafePhotos) {
      return false; // Limit reached
    }

    final updatedGallery = List<String>.from(cafe.gallery)..add(photoUrl);
    _cafes[index] = cafe.copyWith(gallery: updatedGallery);
    notifyListeners();
    return true;
  }

  void removeCafeGalleryPhoto(String cafeId, int photoIndex) {
    final index = _cafes.indexWhere((c) => c.id == cafeId);
    if (index >= 0) {
      final cafe = _cafes[index];
      if (photoIndex >= 0 && photoIndex < cafe.gallery.length) {
        final updatedGallery = List<String>.from(cafe.gallery)
          ..removeAt(photoIndex);
        _cafes[index] = cafe.copyWith(gallery: updatedGallery);
        notifyListeners();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Customer Reviews & Ratings System
  // ---------------------------------------------------------------------------
  List<CafeReview> get allReviews => _reviews;

  List<CafeReview> getReviewsForCafe(String cafeId) {
    return _reviews.where((r) => r.cafeId == cafeId).take(5).toList();
  }

  Future<void> refreshPublicReviewsForCafe(String cafeId) async {
    final data = await _backendService.fetchPublicCafeReviews(cafeId);
    if (data == null) return;
    final cafeIndex = _cafes.indexWhere((c) => c.id == cafeId);
    final cafeName = cafeIndex >= 0 ? _cafes[cafeIndex].name : '';
    final rawComments = data['comments'];
    if (rawComments is List) {
      final fetched = rawComments.take(5).map((item) {
        final m = Map<String, dynamic>.from(item as Map);
        return CafeReview(
          id: m['id']?.toString() ?? '',
          cafeId: cafeId,
          cafeName: cafeName,
          orderId: '',
          customerName: m['customerName']?.toString() ?? 'عميل CupBack',
          customerPhone: '',
          rating: (m['rating'] as num?)?.toDouble() ?? 5.0,
          comment: m['comment']?.toString() ?? '',
          tags: (m['tags'] is List)
              ? (m['tags'] as List).map((e) => e.toString()).toList()
              : const [],
          ownerReply: m['ownerReply']?.toString() ?? '',
          createdAt:
              DateTime.tryParse(m['createdAt']?.toString() ?? '') ??
              DateTime.now(),
        );
      }).toList();
      _reviews.removeWhere((r) => r.cafeId == cafeId);
      _reviews.addAll(fetched);
    }
    if (cafeIndex >= 0) {
      final count = (data['reviewCount'] as num?)?.toInt();
      final avg = (data['averageRating'] as num?)?.toDouble();
      if (count != null && count >= 0 && avg != null) {
        _cafes[cafeIndex] = _cafes[cafeIndex].copyWith(
          rating: count == 0 ? 0.0 : avg,
          reviewsCount: count,
        );
      }
    }
    notifyListeners();
  }

  String? get lastBackendError => _backendService.lastError;

  bool hasCompletedOrderForCafe(String cafeId) {
    return _orderHistory.any(
      (order) =>
          order.cafeId == cafeId && order.status == OrderStatus.completed,
    );
  }

  OrderModel? latestReviewableOrderForCafe(String cafeId) {
    for (final order in _orderHistory) {
      if (order.cafeId == cafeId &&
          order.status == OrderStatus.completed &&
          !order.hasBeenRated &&
          !_reviews.any((r) => r.cafeId == cafeId && r.orderId == order.id)) {
        return order;
      }
    }
    return null;
  }

  Future<bool> reportCafeReview({
    required String cafeId,
    required String reviewId,
    String reason = 'inappropriate',
  }) {
    if (_session == null || !isCustomer) return Future.value(false);
    return _backendService.reportCafeReview(
      cafeId: cafeId,
      reviewId: reviewId,
      reason: reason,
    );
  }

  Future<bool> addCafeReview({
    required String cafeId,
    required String orderId,
    required double rating,
    required String comment,
    String? orderCustomerPhone,
    List<String> tags = const [],
  }) async {
    final cafeIndex = _cafes.indexWhere((c) => c.id == cafeId);
    final cafeName = cafeIndex >= 0 ? _cafes[cafeIndex].name : 'كافيه';
    final customerName = _session?.name ?? 'عميل كاب باك';
    final customerPhone = resolveReviewPhone(
      orderPhone: orderCustomerPhone,
      sessionPhone: _session?.phone,
    );
    final submitted = await _backendService.submitCafeReview(
      cafeId: cafeId,
      orderId: orderId,
      customerName: customerName,
      rating: rating,
      comment: comment,
      tags: tags,
    );
    if (!submitted) return false;

    final review = CafeReview(
      id: 'rev_${DateTime.now().millisecondsSinceEpoch}',
      cafeId: cafeId,
      cafeName: cafeName,
      orderId: orderId,
      customerName: customerName,
      customerPhone: customerPhone,
      rating: rating,
      comment: comment,
      tags: tags,
      createdAt: DateTime.now(),
    );

    _reviews.insert(0, review);

    // Recalculate Cafe Rating & Reviews Count
    if (cafeIndex >= 0) {
      final cafe = _cafes[cafeIndex];
      final currentTotalRating = cafe.rating * cafe.reviewsCount;
      final newReviewsCount = cafe.reviewsCount + 1;
      final newRating = double.parse(
        ((currentTotalRating + rating) / newReviewsCount).toStringAsFixed(1),
      );

      _cafes[cafeIndex] = cafe.copyWith(
        rating: newRating,
        reviewsCount: newReviewsCount,
      );
    }

    // Mark active order as rated if matches
    if (_activeOrder != null && _activeOrder!.id == orderId) {
      _activeOrder!.hasBeenRated = true;
    }
    for (final order in _orderHistory) {
      if (order.id == orderId) {
        order.hasBeenRated = true;
      }
    }

    notifyListeners();
    await _cacheCustomerOrders();
    unawaited(refreshPublicReviewsForCafe(cafeId));
    return true;
  }

  // ---------------------------------------------------------------------------
  // Café Live Orders & KDS Workflow
  // ---------------------------------------------------------------------------
  List<OrderModel> getCafeOrders(String cafeId) {
    return _cafeOrders.where((order) => order.cafeId == cafeId).toList();
  }

  void updateCafeOrderStatus(String orderId, OrderStatus newStatus) {
    final idx = _cafeOrders.indexWhere(
      (o) => o.id == orderId || '#${o.id}' == orderId,
    );
    if (idx >= 0) {
      _cafeOrders[idx].status = newStatus;
    }
    if (_activeOrder != null &&
        (_activeOrder!.id == orderId || '#${_activeOrder!.id}' == orderId)) {
      _activeOrder!.status = newStatus;
      if (newStatus == OrderStatus.completed) {
        _activeOrder!.estimatedMinutesRemaining = 0;
      }
    }
    final hIdx = _orderHistory.indexWhere(
      (o) => o.id == orderId || '#${o.id}' == orderId,
    );
    if (hIdx >= 0) {
      _orderHistory[hIdx].status = newStatus;
    }
    notifyListeners();
    _backendService
        .updateOrderStatus(orderId, newStatus)
        .catchError((_) => false);
  }

  void recordCustomerStamp({
    required String cafeId,
    required String phone,
    int cups = 1,
  }) {
    final cleanPhone = normalizePhone(phone);
    final custIdx = _cafeCustomers.indexWhere(
      (c) => normalizePhone(c.phone) == cleanPhone,
    );
    if (custIdx >= 0) {
      final current = _cafeCustomers[custIdx];
      _cafeCustomers[custIdx] = current.copyWith(
        stampsCount: current.stampsCount + cups,
        totalOrders: current.totalOrders + 1,
        lastVisit: DateTime.now(),
      );
    } else {
      _cafeCustomers.insert(
        0,
        CafeCustomer(
          id: 'cust_${DateTime.now().millisecondsSinceEpoch}',
          name: 'عميل جديد ($cleanPhone)',
          phone: cleanPhone,
          totalOrders: 1,
          stampsCount: cups,
          totalSpent: 65.0,
          isVip: false,
          lastVisit: DateTime.now(),
        ),
      );
    }
    notifyListeners();
    _backendService
        .recordCustomerStamp(cafeId, cleanPhone, cups)
        .catchError((_) => false);
  }

  // ---------------------------------------------------------------------------
  // Café Menu & Product Management (Add, Edit, Delete, Stock Toggle)
  // ---------------------------------------------------------------------------
  void toggleProductAvailability(String productId) {
    for (int i = 0; i < _cafes.length; i++) {
      final menu = _cafes[i].menu;
      final pIndex = menu.indexWhere((p) => p.id == productId);
      if (pIndex >= 0) {
        final current = menu[pIndex];
        final newAvail = !current.isAvailable;
        final updated = current.copyWith(isAvailable: newAvail);
        final newMenu = List<Product>.from(menu);
        newMenu[pIndex] = updated;
        _cafes[i] = _cafes[i].copyWith(menu: newMenu);
        notifyListeners();
        _backendService
            .toggleProductStock(_cafes[i].id, productId, newAvail)
            .catchError((_) => false);
        return;
      }
    }
  }

  void addProduct(String cafeId, Product product) {
    final cIndex = _cafes.indexWhere((c) => c.id == cafeId);
    if (cIndex >= 0) {
      final newMenu = List<Product>.from(_cafes[cIndex].menu)
        ..insert(0, product);
      _cafes[cIndex] = _cafes[cIndex].copyWith(menu: newMenu);
      notifyListeners();
      _backendService.addProduct(cafeId, product).catchError((_) => null);
    }
  }

  void updateProduct(Product product) {
    for (int i = 0; i < _cafes.length; i++) {
      final menu = _cafes[i].menu;
      final pIndex = menu.indexWhere((p) => p.id == product.id);
      if (pIndex >= 0) {
        final newMenu = List<Product>.from(menu);
        newMenu[pIndex] = product;
        _cafes[i] = _cafes[i].copyWith(menu: newMenu);
        notifyListeners();
        _backendService
            .updateProduct(_cafes[i].id, product)
            .catchError((_) => false);
        return;
      }
    }
  }

  void deleteProduct(String productId) {
    for (int i = 0; i < _cafes.length; i++) {
      final menu = _cafes[i].menu;
      final pIndex = menu.indexWhere((p) => p.id == productId);
      if (pIndex >= 0) {
        final cafeId = _cafes[i].id;
        final newMenu = List<Product>.from(menu)..removeAt(pIndex);
        _cafes[i] = _cafes[i].copyWith(menu: newMenu);
        notifyListeners();
        _backendService
            .deleteProduct(cafeId, productId)
            .catchError((_) => false);
        return;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Ultra-Flexible Offers & Loyalty Management
  // ---------------------------------------------------------------------------
  Future<void> refreshPublicOffers() async {
    if (_isLoadingPublicOffers) return;
    _isLoadingPublicOffers = true;
    notifyListeners();
    try {
      final minBatchForPins = max(
        _publicOffersPageSize,
        offersScreenConfig.activePinnedOfferIds.length,
      );
      final initialLimit = min(
        minBatchForPins,
        offersScreenConfig.maxOffers,
      ).clamp(1, 100);
      final page = await _backendService.fetchPublicOffersPage(
        limit: initialLimit,
        offset: 0,
      );
      if (page == null) return;
      _offers
        ..clear()
        ..addAll(page.offers);
      _publicOffersOffset = page.offers.length;
      _hasMorePublicOffers = page.hasMore;
      _publicOffersLoaded = true;
    } catch (_) {
    } finally {
      _isLoadingPublicOffers = false;
      notifyListeners();
    }
  }

  Future<void> loadMorePublicOffers() async {
    if (_isLoadingPublicOffers ||
        _isLoadingMorePublicOffers ||
        !hasMorePublicOffers) {
      return;
    }
    final remainingCapacity =
        min(_maxLoadedPublicOffers, offersScreenConfig.maxOffers) -
        _offers.length;
    if (remainingCapacity <= 0) return;

    _isLoadingMorePublicOffers = true;
    notifyListeners();
    try {
      final page = await _backendService.fetchPublicOffersPage(
        limit: min(_publicOffersPageSize, remainingCapacity).clamp(1, 100),
        offset: _publicOffersOffset,
      );
      if (page == null) return;
      final existingIds = _offers.map((o) => o.id).toSet();
      for (final offer in page.offers) {
        if (_offers.length >=
            min(_maxLoadedPublicOffers, offersScreenConfig.maxOffers)) {
          break;
        }
        if (existingIds.add(offer.id)) {
          _offers.add(offer);
        }
      }
      _publicOffersOffset += page.offers.length;
      _hasMorePublicOffers = page.hasMore && page.offers.isNotEmpty;
    } catch (_) {
    } finally {
      _isLoadingMorePublicOffers = false;
      notifyListeners();
    }
  }

  List<CafeOffer> getOffersForCafe(String cafeId) {
    return _offers.where((o) => o.cafeId == cafeId).toList();
  }

  Future<void> refreshOffersForCafe(String cafeId) async {
    try {
      final remoteOffers = await _backendService.fetchCafeOffers(cafeId);
      if (remoteOffers != null) {
        _offers.removeWhere((o) => o.cafeId == cafeId);
        _offers.addAll(remoteOffers);
        notifyListeners();
      }
    } catch (e) {
      // Keep existing local offers on network fallback
    }
  }

  void addCafeOffer(CafeOffer offer) {
    _offers.insert(0, offer);
    // If it's a loyalty offer, sync with cafe active offer snippet
    final cIndex = _cafes.indexWhere((c) => c.id == offer.cafeId);
    if (cIndex >= 0) {
      _cafes[cIndex] = _cafes[cIndex].copyWith(
        activeOffer: offer.title,
        activeOfferDetails: offer.description,
        requiredOrdersForReward: offer.requiredCups > 0
            ? offer.requiredCups
            : _cafes[cIndex].requiredOrdersForReward,
      );
    }
    notifyListeners();
  }

  void toggleCafeOffer(String offerId) {
    final index = _offers.indexWhere((o) => o.id == offerId);
    if (index >= 0) {
      final current = _offers[index];
      _offers[index] = current.copyWith(isActive: !current.isActive);
      notifyListeners();
    }
  }

  void deleteCafeOffer(String offerId) {
    _offers.removeWhere((o) => o.id == offerId);
    notifyListeners();
  }

  void updateCafeRequiredCups(String cafeId, int requiredCups) {
    final cIndex = _cafes.indexWhere((c) => c.id == cafeId);
    if (cIndex >= 0) {
      _cafes[cIndex] = _cafes[cIndex].copyWith(
        requiredOrdersForReward: requiredCups,
      );
      notifyListeners();
    }
  }

  // ---------------------------------------------------------------------------
  // Customers & Analytics
  // ---------------------------------------------------------------------------
  List<CafeCustomer> getCustomersForCafe(String cafeId) {
    return _cafeCustomers;
  }

  Map<String, dynamic> getCafeAnalytics(String cafeId) {
    return {
      'todayRevenue': 2150.0,
      'todayOrders': 32,
      'weekRevenue': 19850.0,
      'lastWeekRevenue': 16500.0,
      'weekGrowthPct': 20.3, // +20.3% growth
      'monthRevenue': 78400.0,
      'monthGrowthPct': 15.8,
      'totalCupsStampsGiven': 385,
      'dailySales': [
        {'day': 'السبت', 'dayEn': 'Sat', 'amount': 2400.0, 'orders': 35},
        {'day': 'الأحد', 'dayEn': 'Sun', 'amount': 2850.0, 'orders': 41},
        {'day': 'الإثنين', 'dayEn': 'Mon', 'amount': 2100.0, 'orders': 31},
        {'day': 'الثلاثاء', 'dayEn': 'Tue', 'amount': 2950.0, 'orders': 43},
        {'day': 'الأربعاء', 'dayEn': 'Wed', 'amount': 3200.0, 'orders': 47},
        {'day': 'الخميس', 'dayEn': 'Thu', 'amount': 4200.0, 'orders': 62},
        {'day': 'الجمعة', 'dayEn': 'Fri', 'amount': 3900.0, 'orders': 58},
      ],
      'topProducts': [
        {'name': 'سبانش لاتيه مثلج', 'salesCount': 84, 'revenue': 6300.0},
        {'name': 'قهوة مقطرة V60 إثيوبي', 'salesCount': 56, 'revenue': 3920.0},
        {'name': 'فلات وايت مزدوج', 'salesCount': 48, 'revenue': 3120.0},
        {'name': 'كوكيز شوكولاتة بلجيكية', 'salesCount': 62, 'revenue': 2170.0},
      ],
    };
  }

  // ---------------------------------------------------------------------------
  // Authentication & Unified Login
  // ---------------------------------------------------------------------------

  String? get ownerCafeId => _backendService.ownerCafeId;

  Future<AuthResult> loginAsCafeOwner({
    required String phone,
    required String password,
  }) async {
    final result = await _backendService.loginCafeOwner(phone, password);
    if (result == null) {
      return AuthResult(
        success: false,
        errorMessage: _locale.languageCode == 'ar'
            ? 'بيانات الدخول غير صحيحة أو تعذر الاتصال بالسيرفر.'
            : 'Invalid credentials or server unavailable.',
      );
    }
    final cafeId = result['cafeId'] as String;
    final matchingCafe = _cafes.where((cafe) => cafe.id == cafeId);
    final cafeName = matchingCafe.isEmpty ? cafeId : matchingCafe.first.name;
    _session = UserSession(
      name: result['name']?.toString() ?? 'Cafe Owner',
      phone: normalizePhone(phone),
      role: UserRole.businessOwner,
      businessName: cafeName,
      ownerContactPhone: normalizePhone(phone),
      isActivated: true,
      createdAt: DateTime.now(),
    );
    if (!await refreshOwnerData(cafeId)) {
      _backendService.logoutCafeOwner();
      _session = null;
      return AuthResult(
        success: false,
        errorMessage: _locale.languageCode == 'ar'
            ? 'تم التحقق من الدخول لكن تعذر تحميل بيانات الكافيه.'
            : 'Signed in, but cafe data could not be loaded.',
      );
    }
    _isGuest = false;
    _backendService.refreshLiveEventsAuthentication(connect: false);
    _syncSsePolicy();
    notifyListeners();
    return AuthResult(
      success: true,
      infoMessage: _locale.languageCode == 'ar'
          ? 'تم تسجيل دخول صاحب الكافيه.'
          : 'Cafe owner signed in.',
    );
  }

  Future<bool> refreshOwnerData(String cafeId) async {
    final raw = await _backendService.fetchOwnerDashboard(cafeId);
    if (raw == null) {
      if (_backendService.ownerSessionRejected) {
        _backendService.logoutCafeOwner();
        _session = null;
        notifyListeners();
      }
      return false;
    }
    final cafeIndex = _cafes.indexWhere((cafe) => cafe.id == cafeId);
    if (cafeIndex >= 0) {
      _cafes[cafeIndex] = Cafe.fromJson(raw);
      _loadedCafeDetails.add(cafeId);
    }
    final rawOrders = raw['orders'];
    if (rawOrders is List) {
      _cafeOrders.removeWhere((order) => order.cafeId == cafeId);
      _cafeOrders.addAll(
        rawOrders.whereType<Map>().map((entry) {
          final order = Map<String, dynamic>.from(entry);
          return OrderModel.fromJson({
            ...order,
            'itemsText': order['items'],
            'items': order['itemsDetails'] is List
                ? order['itemsDetails']
                : const [],
          });
        }),
      );
    }
    final rawCustomers = raw['customers'];
    if (rawCustomers is List) {
      _cafeCustomers
        ..clear()
        ..addAll(
          rawCustomers.whereType<Map>().map((entry) {
            final customer = Map<String, dynamic>.from(entry);
            return CafeCustomer(
              id: customer['id']?.toString() ?? '',
              name: customer['name']?.toString() ?? '',
              phone: customer['phone']?.toString() ?? '',
              totalOrders: (customer['orders'] as num?)?.toInt() ?? 0,
              stampsCount: (customer['stampsCount'] as num?)?.toInt() ?? 0,
              totalSpent: (customer['totalSpent'] as num?)?.toDouble() ?? 0,
              isVip: customer['segmentKey']?.toString() == 'vip',
              lastVisit:
                  DateTime.tryParse(customer['lastVisit']?.toString() ?? '') ??
                  DateTime.now(),
            );
          }),
        );
    }
    return true;
  }

  String _customerAuthErrorMessage() {
    final isArabic = _locale.languageCode == 'ar';
    switch (_backendService.lastErrorCode) {
      case 'invalid_phone':
        return isArabic
            ? 'رقم الهاتف غير صحيح.'
            : 'Enter a valid phone number.';
      case 'invalid_name':
        return isArabic ? 'يرجى إدخال اسمك.' : 'Enter your name.';
      case 'resend_cooldown':
        return isArabic
            ? 'انتظر قليلًا قبل طلب رمز جديد.'
            : 'Wait before requesting another code.';
      case 'rate_limited':
        return isArabic
            ? 'طلبات كثيرة. حاول مرة أخرى لاحقًا.'
            : 'Too many requests. Try again later.';
      case 'invalid_or_expired':
        return isArabic
            ? 'رمز التحقق غير صحيح أو انتهت صلاحيته.'
            : 'The verification code is invalid or expired.';
      case 'phone_unavailable':
        return isArabic
            ? 'لا يمكن استخدام رقم الهاتف هذا.'
            : 'This phone number cannot be used.';
      case 'sms_delivery_failed':
        return isArabic
            ? 'تعذر إرسال رسالة التحقق. حاول لاحقًا.'
            : 'The verification message could not be sent.';
      case 'network_error':
        return isArabic
            ? 'تعذر الاتصال بالخادم.'
            : 'Could not reach the server.';
      default:
        return _backendService.lastError ??
            (isArabic
                ? 'تعذر إكمال العملية.'
                : 'The request could not be completed.');
    }
  }

  Future<AuthResult> requestCustomerOtp({
    required String name,
    required String phone,
  }) async {
    final data = await _backendService.requestCustomerOtp(
      name: name.trim(),
      phone: phone.trim(),
    );
    if (data == null || data['challengeId'] is! String) {
      return AuthResult(
        success: false,
        errorMessage: _customerAuthErrorMessage(),
      );
    }
    return AuthResult(
      success: true,
      challengeId: data['challengeId'] as String,
      developmentCode: data['developmentCode']?.toString(),
      expiresInSeconds: data['expiresInSeconds'] as int?,
      resendAfterSeconds: data['resendAfterSeconds'] as int?,
      infoMessage: _locale.languageCode == 'ar'
          ? 'إذا كان الرقم صالحًا، فسيصلك رمز التحقق.'
          : 'If the number is valid, a verification code has been sent.',
    );
  }

  Future<AuthResult> verifyCustomerOtp({
    required String name,
    required String phone,
    required String challengeId,
    required String code,
  }) async {
    try {
      final customer = await _backendService.verifyCustomerOtp(
        challengeId: challengeId,
        code: code,
        name: name.trim(),
      );
      if (customer == null || customer['customer'] is! Map) {
        return AuthResult(
          success: false,
          errorMessage: _customerAuthErrorMessage(),
        );
      }
      _isGuest = false;
      _session = _customerSessionFromMap(
        Map<String, dynamic>.from(customer['customer'] as Map),
      );
      await _loadFavoriteCafes();
      _backendService.refreshLiveEventsAuthentication(connect: false);
      unawaited(PushNotificationService.initialize());
      await _restoreCachedOrders();
      await syncCustomerActiveOrder(refreshHistory: true);
      _syncSsePolicy();
      notifyListeners();
      return AuthResult(
        success: true,
        infoMessage: _locale.languageCode == 'ar'
            ? 'تم التحقق من رقمك وتسجيل الدخول بنجاح.'
            : 'Your phone was verified and you are signed in.',
      );
    } on PlatformException {
      return AuthResult(
        success: false,
        errorMessage: _locale.languageCode == 'ar'
            ? 'تعذر حفظ جلسة الدخول بأمان.'
            : 'The customer session could not be stored securely.',
      );
    }
  }

  Future<AuthResult> requestPhoneChangeOtp({required String phone}) async {
    final data = await _backendService.requestPhoneChangeOtp(phone.trim());
    if (data == null || data['challengeId'] is! String) {
      return AuthResult(
        success: false,
        errorMessage: _customerAuthErrorMessage(),
      );
    }
    return AuthResult(
      success: true,
      challengeId: data['challengeId'] as String,
      developmentCode: data['developmentCode']?.toString(),
      expiresInSeconds: data['expiresInSeconds'] as int?,
      resendAfterSeconds: data['resendAfterSeconds'] as int?,
    );
  }

  Future<AuthResult> verifyPhoneChangeOtp({
    required String challengeId,
    required String code,
  }) async {
    try {
      final result = await _backendService.verifyPhoneChangeOtp(
        challengeId: challengeId,
        code: code,
      );
      if (result == null || result['customer'] is! Map) {
        return AuthResult(
          success: false,
          errorMessage: _customerAuthErrorMessage(),
        );
      }
      _session = _customerSessionFromMap(
        Map<String, dynamic>.from(result['customer'] as Map),
      );
      await _loadFavoriteCafes();
      unawaited(PushNotificationService.initialize());
      notifyListeners();
      return AuthResult(
        success: true,
        infoMessage: _locale.languageCode == 'ar'
            ? 'تم تحديث رقم هاتفك والتحقق منه.'
            : 'Your phone number was updated and verified.',
      );
    } on PlatformException {
      return AuthResult(
        success: false,
        errorMessage: _locale.languageCode == 'ar'
            ? 'تعذر حفظ جلسة الدخول بأمان.'
            : 'The customer session could not be stored securely.',
      );
    }
  }

  Future<void> logout() async {
    final wasCustomer = _session?.isCustomer == true;
    _customerOrderUpdates.clear();
    _pendingNotificationOrder = null;
    _pendingMarketingNotificationOpen = null;
    _session = null;
    _isGuest = false;
    _favoriteCafeIds.clear();
    _activeOrder = null;
    if (wasCustomer) {
      _orderHistory.clear();
      _loyaltyOrderCounts.clear();
      _hasLoadedLoyaltySummary = false;
      _customerLoyaltyCards = [];
      _loyaltyCardByCafeId.clear();
      _hasLoadedCustomerLoyaltyCards = false;
    }
    _backendService.stopLiveEventsStream();
    notifyListeners();
    if (wasCustomer) {
      await PushNotificationService.logoutCustomerSession();
    }
    _backendService.logoutCafeOwner();
  }

  Future<bool> deleteCustomerAccount() async {
    if (!isCustomer) return false;
    final phone = _session?.phone;
    final sessionId = _session?.id;
    final deleted = await _backendService.deleteCustomerAccount();
    if (!deleted) return false;
    _customerOrderUpdates.clear();
    _pendingNotificationOrder = null;
    _pendingMarketingNotificationOpen = null;
    _session = null;
    _isGuest = false;
    _favoriteCafeIds.clear();
    _activeOrder = null;
    _orderHistory.clear();
    _loyaltyOrderCounts.clear();
    _hasLoadedLoyaltySummary = false;
    _customerLoyaltyCards = [];
    _loyaltyCardByCafeId.clear();
    _hasLoadedCustomerLoyaltyCards = false;
    _cart.clear();
    _cartCafeId = null;
    _cartCafeName = null;
    _backendService.stopLiveEventsStream();
    if (phone != null && phone.isNotEmpty) {
      await _clearLegacyPrefsOrderCache(phone);
      await _backendService.deleteSecureCustomerOrdersJson(phone);
    }
    if (sessionId != null && sessionId.isNotEmpty) {
      await _backendService.deleteSecureCustomerOrdersJson(sessionId);
    }
    notifyListeners();
    return true;
  }

  Future<bool> updateCustomerProfileName({required String name}) async {
    final current = _session;
    if (current?.isCustomer != true || current?.id == null) return false;
    final requestedName = name.trim();
    if (requestedName.isEmpty) return false;
    if (requestedName == current!.name.trim()) return true;
    final updated = await _backendService.updateCustomerName(requestedName);
    if (_session?.id != current.id || _session?.isCustomer != true) {
      return false;
    }
    if (updated == null || updated['id'] != current.id) return false;
    final canonicalName = updated['name']?.toString().trim() ?? '';
    if (canonicalName.isEmpty) return false;
    _session = current.copyWith(name: canonicalName);
    notifyListeners();
    return true;
  }
}

class AppStateScope extends InheritedNotifier<AppState> {
  const AppStateScope({
    super.key,
    required AppState super.notifier,
    required super.child,
  });

  static AppState of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<AppStateScope>();
    assert(scope != null, 'No AppStateScope found in context');
    return scope!.notifier!;
  }

  static AppState? maybeOf(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<AppStateScope>();
    return scope?.notifier;
  }
}
