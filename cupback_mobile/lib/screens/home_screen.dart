import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/theme/app_colors.dart';
import '../core/theme/app_palette.dart';
import '../core/theme/app_theme.dart';
import '../core/state/app_state.dart';
import '../core/models/cafe.dart';
import '../core/models/app_config_model.dart';
import '../core/models/product.dart';
import '../core/models/order_model.dart';
import '../core/utils/fair_random_order.dart';
import '../core/widgets/cached_network_image_view.dart';
import '../core/widgets/fade_slide_transition.dart';
import '../core/widgets/home_section_widgets.dart';
import '../core/widgets/pressable_scale.dart';
import '../core/widgets/responsive_layout.dart';
import '../core/widgets/bouncing_cart_badge.dart';
import 'cafe_details_screen.dart';
import 'order_tracking_screen.dart';
import 'cart_screen.dart';
import 'product_details_screen.dart';
import 'profile_screen.dart';
import 'notification_inbox_screen.dart';

class HomeScreen extends StatefulWidget {
  final VoidCallback onNavigateToOffers;
  final VoidCallback onNavigateToRewards;
  final int visitToken;

  const HomeScreen({
    super.key,
    required this.onNavigateToOffers,
    required this.onNavigateToRewards,
    this.visitToken = 0,
  });

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _selectedCategoryIndex = 0;
  final _searchController = TextEditingController();
  String _searchQuery = '';
  final FairRandomOrder _cafeRandomOrder = FairRandomOrder();

  @override
  void didUpdateWidget(covariant HomeScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.visitToken != oldWidget.visitToken) {
      _cafeRandomOrder.reset();
    }
  }

  bool _containsText(String value, String query) =>
      value.toLowerCase().contains(query.toLowerCase());

  bool _cafeMatchesQuery(Cafe cafe, String query) {
    if (query.isEmpty) return true;
    return _containsText(cafe.name, query) ||
        _containsText(cafe.nameEn, query) ||
        _containsText(cafe.category, query) ||
        cafe.menu.any(
          (product) =>
              _containsText(product.name, query) ||
              _containsText(product.nameEn, query) ||
              _containsText(product.category, query),
        );
  }

  bool _cafeMatchesCategory(Cafe cafe, CategoryConfig? category) {
    if (category == null || category.id == 'all') return true;
    return cafe.menu.any((product) => _productMatchesCategory(product, category)) ||
        _matchesCategoryText(cafe.category, category);
  }

  bool _productMatchesCategory(Product product, CategoryConfig? category) {
    if (category == null || category.id == 'all') return true;
    return _matchesCategoryText(product.category, category);
  }

  bool _matchesCategoryText(String value, CategoryConfig category) {
    String normalize(String value) => value
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9ء-ي]'), '');
    final idTerms = switch (category.id.toLowerCase()) {
      'v60' || 'specialty' => ['مختصة', 'v60', 'specialty'],
      'cold_brew' || 'iced' => ['باردة', 'مثلجات', 'cold', 'iced', 'brew'],
      'espresso' => ['إسبريسو', 'اسبريسو', 'espresso'],
      'bakery' => ['مخبوزات', 'حلويات', 'bakery'],
      _ => <String>[],
    };
    final terms = [...idTerms, category.id, category.nameAr, category.nameEn]
        .map(normalize)
        .where((value) => value.length >= 2)
        .toList();
    final normalized = normalize(value);
    if (normalized.isEmpty) return false;
    return terms.any((term) => normalized.contains(term) || term.contains(normalized));
  }

  final List<String> _categoriesAr = [
    '☕ الكل',
    '✨ قهوة مختصة',
    '❄️ مثلجات وكولد برو',
    '⚡ إسبريسو',
    '🥐 مخبوزات',
  ];

  final List<String> _categoriesEn = [
    '☕ All',
    '✨ Specialty V60',
    '❄️ Iced & Cold Brew',
    '⚡ Espresso',
    '🥐 Bakery',
  ];

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _showCityPicker(
    BuildContext context,
    AppState? appState,
    bool isArabic,
  ) async {
    if (appState != null && appState.publicAreas.isEmpty) {
      await appState.refreshPublicAreas();
    }
    if (!context.mounted) return;
    final dynamicCities = <String>[];
    for (final area in appState?.publicAreas ?? const <Map<String, dynamic>>[]) {
      final city = isArabic
          ? (area['cityNameAr']?.toString().trim() ?? area['nameAr']?.toString().trim() ?? '')
          : (area['cityNameEn']?.toString().trim().isNotEmpty == true
                ? area['cityNameEn'].toString().trim()
                : area['nameEn']?.toString().trim().isNotEmpty == true
                    ? area['nameEn'].toString().trim()
                    : area['cityNameAr']?.toString().trim() ?? area['nameAr']?.toString().trim() ?? '');
      if (city.isNotEmpty && !dynamicCities.contains(city)) {
        dynamicCities.add(city);
      }
    }
    final allLabel = isArabic ? 'كل المناطق' : 'All Regions';
    final options = [allLabel, ...dynamicCities];
    final currentCity = (appState?.selectedCity.isNotEmpty == true)
        ? appState!.selectedCity
        : allLabel;

    showModalBottomSheet(
      context: context,
      backgroundColor: context.appPalette.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 36,
                  height: 4,
                  decoration: BoxDecoration(
                    color: context.appPalette.border,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
              ),
              const SizedBox(height: 18),
              Text(
                isArabic ? 'اختر المدينة أو المنطقة' : 'Select City or Region',
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w800,
                  color: context.appPalette.textMain,
                ),
              ),
              const SizedBox(height: 12),
              Flexible(
                child: ListView(
                  shrinkWrap: true,
                  children: options.map((city) {
                    final isCurrent = city == currentCity;
                    return ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: Icon(
                        Icons.location_on_rounded,
                        color: isCurrent
                            ? context.appPalette.secondary
                            : context.appPalette.textMuted,
                      ),
                      title: Text(
                        city,
                        style: TextStyle(
                          fontWeight: isCurrent ? FontWeight.w800 : FontWeight.w600,
                          color: isCurrent
                              ? context.appPalette.textMain
                              : context.appPalette.textMuted,
                          fontSize: 14,
                        ),
                      ),
                      trailing: isCurrent
                          ? Icon(
                              Icons.check_circle_rounded,
                              color: context.appPalette.secondary,
                              size: 20,
                            )
                          : null,
                      onTap: () {
                        appState?.setSelectedCity(city == allLabel ? '' : city);
                        Navigator.pop(ctx);
                      },
                    );
                  }).toList(),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showCategoryFilter(List<CategoryConfig> categories, bool isArabic) {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: context.appPalette.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (sheetContext) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.symmetric(vertical: 12),
          children: [
            for (var index = 0; index < categories.length; index++)
              ListTile(
                title: Text(isArabic ? categories[index].nameAr : categories[index].nameEn),
                trailing: index == _selectedCategoryIndex
                    ? Icon(Icons.check_rounded, color: context.appPalette.secondary)
                    : null,
                onTap: () {
                  setState(() => _selectedCategoryIndex = index);
                  Navigator.pop(sheetContext);
                },
              ),
          ],
        ),
      ),
    );
  }

  String _getTimeGreeting(
    String? userName,
    bool isArabic, [
    AppCopyConfig? appCopy,
  ]) {
    final copy = appCopy ?? const AppCopyConfig();
    final prefix = copy.localizedGreetingPrefix(DateTime.now().hour, isArabic);

    if (userName != null && userName.trim().isNotEmpty) {
      final firstName = userName.trim().split(' ').first;
      return '$prefix، $firstName ☕';
    }
    return '$prefix ☕';
  }

  void _quickAddToCart(
    Product product,
    Cafe cafe,
    AppState appState,
    bool isArabic, {
    String? selectedSize,
    String? selectedSweetness,
  }) {
    final resolvedSize = (selectedSize != null && selectedSize.isNotEmpty)
        ? selectedSize
        : (product.sizeOptions.isNotEmpty ? product.sizeOptions.first.name : null);
    final resolvedSweetness = (selectedSweetness != null && selectedSweetness.isNotEmpty)
        ? selectedSweetness
        : (product.sweetnessOptions.isNotEmpty ? product.sweetnessOptions.first : null);

    appState.addToCart(
      product,
      cafe.name,
      quantity: 1,
      selectedSize: resolvedSize,
      selectedSweetness: resolvedSweetness,
      unitPrice: product.discountedPrice,
    );

    HapticFeedback.selectionClick();
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.maybeOf(context);
    final userName = appState?.session?.name;
    final isArabic = appState?.strings.isArabic ?? true;
    final activeOrder = appState?.activeOrder;
    final isOrderLive =
        activeOrder != null && activeOrder.status != OrderStatus.completed;
    final categories =
        appState?.categories
            .map((c) => isArabic ? c.nameAr : c.nameEn)
            .toList() ??
        (isArabic ? _categoriesAr : _categoriesEn);
    final hero = appState?.heroBanner ?? const HeroBannerConfig();
    final visibleBanners = appState?.visibleBanners ?? const <HeroBannerConfig>[];
    final bannerConfig = appState?.bannerConfig ?? const BannerDisplayConfig();
    final categoriesConfig = appState?.categories ?? const <CategoryConfig>[];
    final selectedCategoryIndex = _selectedCategoryIndex < categoriesConfig.length
        ? _selectedCategoryIndex
        : 0;
    final selectedCategory = selectedCategoryIndex < categoriesConfig.length
        ? categoriesConfig[selectedCategoryIndex]
        : null;
    final selectedCity = appState?.selectedCity ?? '';
    final displayedCity = selectedCity.isNotEmpty
        ? selectedCity
        : (isArabic ? 'كل المناطق' : 'All Regions');
    final allCafes = appState?.cafes ?? const <Cafe>[];
    final cityFilteredCafes = selectedCity.isEmpty
        ? allCafes
        : allCafes.where((cafe) {
            final matchesLoc = _containsText(cafe.location, selectedCity);
            return matchesLoc;
          }).toList();
    final cafesAfterCity = cityFilteredCafes.isNotEmpty || selectedCity.isEmpty
        ? cityFilteredCafes
        : allCafes;
    final filteredCafes = cafesAfterCity
        .where((cafe) =>
            _cafeMatchesQuery(cafe, _searchQuery) &&
            _cafeMatchesCategory(cafe, selectedCategory))
        .toList();
    final visibleCafes = _cafeRandomOrder.arrange(filteredCafes, (c) => c.id);
    final trendingProducts = <({Product product, Cafe cafe})>[];
    if (appState != null) {
      final maxTrendingProducts = appState.getSectionItemCount(
        'top_products',
        fallback: 4,
      );
      for (final cafe in visibleCafes) {
        if (trendingProducts.length >= maxTrendingProducts) break;
        final productId = cafe.mostOrderedProductId;
        if (productId == null || productId.isEmpty) continue;
        final product = cafe.menu.where((item) => item.id == productId).firstOrNull;
        if (product == null || !product.isAvailable) continue;
        if (!_productMatchesCategory(product, selectedCategory)) continue;
        if (_searchQuery.isNotEmpty &&
            !_containsText(product.name, _searchQuery) &&
            !_containsText(product.nameEn, _searchQuery) &&
            !_containsText(product.category, _searchQuery)) {
          continue;
        }
        trendingProducts.add((product: product, cafe: cafe));
      }
    }
    final closestRewardCafe = appState == null
        ? null
        : (allCafes
                .where((cafe) => appState.getRemainingOrdersForReward(cafe.id) == 1)
                .firstOrNull ??
            allCafes
                .where((cafe) => appState.getOrdersCountForCafe(cafe.id) > 0)
                .firstOrNull);
    final quickReorder = appState == null
        ? null
        : QuickReorderCandidate.resolve(
            orderHistory: appState.orderHistory,
            cafes: allCafes,
          );
    final orderedSections = appState?.orderedHomeSections ?? const AppConfigModel().sections;
    final maxCafesLimit = appState?.getSectionItemCount('cafes_list', fallback: 8) ?? 8;
    final displayedCafes = _searchQuery.isEmpty && visibleCafes.length > maxCafesLimit
        ? visibleCafes.take(maxCafesLimit).toList()
        : visibleCafes;
    final searchHint = isArabic
        ? (appState?.searchConfig.placeholderAr ??
              'ابحث عن قهوة، كافيه، أو مشروب...')
        : (appState?.searchConfig.placeholderEn ??
              'Search coffee, cafe, or drink...');

    return Scaffold(
      backgroundColor: context.appPalette.background,
      body: Stack(
        children: [
          SafeArea(
            bottom: false,
            child: ResponsiveLayout.centeredBody(
              maxWidth: 960,
              child: RefreshIndicator(
              color: context.appPalette.secondary,
              onRefresh: () async {
                if (mounted) {
                  setState(() => _cafeRandomOrder.reset());
                }
                await Future.wait([
                  appState?.refreshAppConfig() ?? Future.value(),
                  appState?.syncWithBackend() ?? Future.value(),
                  appState?.refreshPublicOffers() ?? Future.value(),
                  appState?.refreshPublicAreas() ?? Future.value(),
                ]);
              },
              child: CustomScrollView(
                physics: const AlwaysScrollableScrollPhysics(
                  parent: BouncingScrollPhysics(),
                ),
                slivers: [
                  // 1. Sleek Airy Header (HCI Simplified)
                  SliverToBoxAdapter(
                    child: FadeSlideTransition(
                      delay: const Duration(milliseconds: 50),
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(20, 12, 20, 8),
                        child: Row(
                          children: [
                            // App Branding
                            Container(
                              width: 42,
                              height: 42,
                              decoration: BoxDecoration(
                                color: context.appPalette.surface,
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(
                                  color: context.appPalette.border,
                                  width: 1,
                                ),
                                boxShadow: AppDecorations.softCardShadow,
                              ),
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(14),
                                child: Image.asset(
                                  'assets/images/cupback_logo.png',
                                  fit: BoxFit.cover,
                                  errorBuilder: (_, __, ___) => Icon(
                                    Icons.coffee_rounded,
                                    color: context.appPalette.textMain,
                                    size: 22,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            // Location & Title
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    (appState?.appCopy ?? const AppCopyConfig())
                                        .localizedBrandName(isArabic),
                                    style: TextStyle(
                                      fontSize: 18,
                                      fontWeight: FontWeight.w900,
                                      color: context.appPalette.textMain,
                                      letterSpacing: 0.2,
                                      height: 1.1,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  PressableScale(
                                    onTap: () => _showCityPicker(
                                      context,
                                      appState,
                                      isArabic,
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(
                                          Icons.location_on_rounded,
                                          size: 13,
                                          color: context.appPalette.secondary,
                                        ),
                                        const SizedBox(width: 3),
                                        Text(
                                          displayedCity,
                                          style: TextStyle(
                                            fontSize: 11.5,
                                            fontWeight: FontWeight.w700,
                                            color: context.appPalette.textMuted,
                                          ),
                                        ),
                                        const SizedBox(width: 1),
                                        Icon(
                                          Icons.keyboard_arrow_down_rounded,
                                          size: 15,
                                          color: context.appPalette.textMuted,
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            // Cart Quick Button with Animated Bouncing Badge
                            Stack(
                              clipBehavior: Clip.none,
                              children: [
                                _buildTopIconButton(
                                  icon: Icons.shopping_bag_outlined,
                                  tooltip: isArabic ? 'سلة الطلبات' : 'Cart',
                                  onTap: () {
                                    Navigator.push(
                                      context,
                                      MaterialPageRoute(
                                        builder: (_) => const CartScreen(),
                                      ),
                                    );
                                  },
                                ),
                                if (appState != null &&
                                    appState.cartTotalItems > 0)
                                  Positioned(
                                    top: -3,
                                    right: -3,
                                    child: BouncingBadge(
                                      count: appState.cartTotalItems,
                                    ),
                                  ),
                              ],
                            ),
                            const SizedBox(width: 8),
                            // Notifications
                            _buildTopIconButton(
                              icon: Icons.notifications_none_rounded,
                              tooltip: isArabic ? 'الإشعارات' : 'Notifications',
                              onTap: () {
                                Navigator.push(
                                  context,
                                  MaterialPageRoute(
                                    builder: (_) =>
                                        const NotificationInboxScreen(),
                                  ),
                                );
                              },
                            ),
                            const SizedBox(width: 8),
                            // User Avatar
                            PressableScale(
                              scaleFactor: 0.92,
                              onTap: () {
                                Navigator.push(
                                  context,
                                  MaterialPageRoute(
                                    builder: (_) => const ProfileScreen(),
                                  ),
                                );
                              },
                              child: Container(
                                width: 38,
                                height: 38,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: context.appPalette.surfaceAlt,
                                  border: Border.all(
                                    color: context.appPalette.border,
                                    width: 1.2,
                                  ),
                                ),
                                alignment: Alignment.center,
                                child: (userName != null && userName.trim().isNotEmpty)
                                    ? Text(
                                        userName.trim()[0].toUpperCase(),
                                        style: TextStyle(
                                          fontSize: 15,
                                          fontWeight: FontWeight.bold,
                                          color: context.appPalette.textMain,
                                        ),
                                      )
                                    : Icon(
                                        Icons.person_outline_rounded,
                                        size: 19,
                                        color: context.appPalette.textMain,
                                      ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),

                  // 2. Greeting & Search (Cleaned & De-cluttered)
                  SliverToBoxAdapter(
                    child: FadeSlideTransition(
                      delay: const Duration(milliseconds: 100),
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(20, 10, 20, 10),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _getTimeGreeting(
                                userName,
                                isArabic,
                                appState?.appCopy,
                              ),
                              style: TextStyle(
                                fontSize: 21,
                                fontWeight: FontWeight.w900,
                                color: context.appPalette.textMain,
                                height: 1.2,
                              ),
                            ),
                            const SizedBox(height: 12),
                            // Clean Search Bar
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 2,
                              ),
                              decoration: BoxDecoration(
                                color: context.appPalette.surface,
                                borderRadius: BorderRadius.circular(16),
                                border: Border.all(
                                  color: context.appPalette.border,
                                  width: 1,
                                ),
                                boxShadow: AppDecorations.softCardShadow,
                              ),
                              child: Row(
                                children: [
                                  Icon(
                                    Icons.search_rounded,
                                    color: context.appPalette.secondary,
                                    size: 21,
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: TextField(
                                      controller: _searchController,
                                      onChanged: (val) {
                                        setState(() {
                                          _searchQuery = val.trim();
                                        });
                                      },
                                      style: TextStyle(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w600,
                                        color: context.appPalette.textMain,
                                      ),
                                      decoration: InputDecoration(
                                        hintText: searchHint,
                                        hintStyle: TextStyle(
                                          fontSize: 12.5,
                                          color: context.appPalette.textMuted,
                                          fontWeight: FontWeight.w500,
                                        ),
                                        border: InputBorder.none,
                                        isDense: true,
                                        contentPadding:
                                            const EdgeInsets.symmetric(
                                              vertical: 11,
                                            ),
                                      ),
                                    ),
                                  ),
                                  if (_searchQuery.isNotEmpty)
                                    GestureDetector(
                                      onTap: () {
                                        _searchController.clear();
                                        setState(() => _searchQuery = '');
                                      },
                                      child: Icon(
                                        Icons.close_rounded,
                                        size: 18,
                                        color: context.appPalette.textMuted,
                                      ),
                                    )
                                  else if (appState?.searchConfig.showFilterButton ?? true)
                                    InkWell(
                                      borderRadius: BorderRadius.circular(10),
                                      onTap: () => _showCategoryFilter(
                                        categoriesConfig,
                                        isArabic,
                                      ),
                                      child:
                                    Container(
                                      padding: const EdgeInsets.all(6),
                                      decoration: BoxDecoration(
                                        color: context.appPalette.surfaceAlt,
                                        borderRadius: BorderRadius.circular(10),
                                      ),
                                      child: Icon(
                                        Icons.tune_rounded,
                                        size: 16,
                                        color: context.appPalette.textMain,
                                      ),
                                    ),
                                    )
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),

                  // Dynamic Platform-Admin Controlled Sections (Order, Visibility, Titles & Limits)
                  for (var secIdx = 0; secIdx < orderedSections.length; secIdx++)
                    ..._buildHomeSectionSlivers(
                      context,
                      section: orderedSections[secIdx],
                      staggerMs: 140 + (secIdx * 35),
                      appState: appState,
                      isArabic: isArabic,
                      categories: categories,
                      selectedCategoryIndex: selectedCategoryIndex,
                      activeOrder: activeOrder,
                      isOrderLive: isOrderLive,
                      quickReorder: quickReorder,
                      hero: hero,
                      visibleBanners: visibleBanners,
                      bannerConfig: bannerConfig,
                      closestRewardCafe: closestRewardCafe,
                      displayedCafes: displayedCafes,
                      trendingProducts: trendingProducts,
                    ),

                  // Clearance for bottom floating navbar & optional floating cart bar
                  SliverToBoxAdapter(
                    child: SizedBox(
                      height: (appState != null && appState.cart.isNotEmpty ? 84 : 20) +
                          MediaQuery.paddingOf(context).bottom,
                    ),
                  ),
                ],
              ),
              ),
            ),
          ),

          // Floating Cart Indicator if items exist (sits neatly right above the floating bottom nav bar)
          if (appState != null && appState.cart.isNotEmpty)
            Positioned(
              left: 20,
              right: 20,
              bottom: 10 + MediaQuery.paddingOf(context).bottom,
              child: ResponsiveLayout.centeredBody(
                maxWidth: 520,
                child: PressableScale(
                  onTap: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => const CartScreen()),
                    );
                  },
                  child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 12,
                  ),
                  decoration: BoxDecoration(
                    color: context.appPalette.primary,
                    borderRadius: BorderRadius.circular(20),
                    boxShadow: [
                      BoxShadow(
                        color: context.appPalette.textMain.withValues(
                          alpha: 0.35,
                        ),
                        blurRadius: 18,
                        offset: const Offset(0, 6),
                      ),
                    ],
                  ),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.all(6),
                        decoration: BoxDecoration(
                          color: context.appPalette.secondary,
                          shape: BoxShape.circle,
                        ),
                        child: Text(
                          '${appState.cartTotalItems}',
                          style: TextStyle(
                            color: context.appPalette.onSecondary,
                            fontSize: 12,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          isArabic ? 'السلة جاهزة للطلب' : 'Cart Ready',
                          style: TextStyle(
                            color: context.appPalette.onPrimary,
                            fontWeight: FontWeight.bold,
                            fontSize: 13,
                          ),
                        ),
                      ),
                      Text(
                        '${appState.cartSubtotal.toStringAsFixed(0)} ${isArabic ? 'ج.م' : 'EGP'}',
                        style: TextStyle(
                          color: context.appPalette.accent,
                          fontWeight: FontWeight.w900,
                          fontSize: 13.5,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Icon(
                        Icons.arrow_forward_ios_rounded,
                        color: context.appPalette.onPrimary.withValues(
                          alpha: 0.7,
                        ),
                        size: 12,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  List<Widget> _buildHomeSectionSlivers(
    BuildContext context, {
    required SectionConfig section,
    required int staggerMs,
    required AppState? appState,
    required bool isArabic,
    required List<String> categories,
    required int selectedCategoryIndex,
    required OrderModel? activeOrder,
    required bool isOrderLive,
    required QuickReorderCandidate? quickReorder,
    required HeroBannerConfig hero,
    required List<HeroBannerConfig> visibleBanners,
    required BannerDisplayConfig bannerConfig,
    required Cafe? closestRewardCafe,
    required List<Cafe> displayedCafes,
    required List<({Product product, Cafe cafe})> trendingProducts,
  }) {
    if (!section.isVisible) return const <Widget>[];
    final delay = Duration(milliseconds: staggerMs.clamp(0, 320));
    final sectionTitle = section.localizedTitle(isArabic);
    final sectionSubtitle = section.localizedSubtitle(isArabic);

    switch (section.id) {
      case 'categories':
        return [
          SliverToBoxAdapter(
            child: FadeSlideTransition(
              delay: delay,
              child: SizedBox(
                height: 38,
                child: ShaderMask(
                  shaderCallback: (bounds) => const LinearGradient(
                    begin: Alignment.centerLeft,
                    end: Alignment.centerRight,
                    colors: [
                      Colors.transparent,
                      Colors.white,
                      Colors.white,
                      Colors.transparent,
                    ],
                    stops: [0.0, 0.035, 0.965, 1.0],
                  ).createShader(bounds),
                  blendMode: BlendMode.dstIn,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.symmetric(horizontal: 20),
                    itemCount: categories.length,
                    separatorBuilder: (_, __) => const SizedBox(width: 8),
                    itemBuilder: (context, index) {
                      final isSelected = selectedCategoryIndex == index;
                      return PressableScale(
                        scaleFactor: 0.95,
                        onTap: () => setState(() => _selectedCategoryIndex = index),
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 220),
                          curve: Curves.easeOutCubic,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 7,
                          ),
                          decoration: BoxDecoration(
                            color: isSelected
                                ? context.appPalette.primary
                                : context.appPalette.surface,
                            borderRadius: BorderRadius.circular(20),
                            border: Border.all(
                              color: isSelected
                                  ? context.appPalette.primary
                                  : context.appPalette.border,
                            ),
                            boxShadow: isSelected
                                ? AppDecorations.softCardShadow
                                : null,
                          ),
                          alignment: Alignment.center,
                          child: Text(
                            categories[index],
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: isSelected
                                  ? FontWeight.w800
                                  : FontWeight.w600,
                              color: isSelected
                                  ? context.appPalette.onPrimary
                                  : context.appPalette.textMain,
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ),
            ),
          ),
          const SliverToBoxAdapter(child: SizedBox(height: 14)),
        ];

      case 'active_order':
        if (!isOrderLive || activeOrder == null) return const <Widget>[];
        return [
          SliverToBoxAdapter(
            child: FadeSlideTransition(
              delay: delay,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: PressableScale(
                  onTap: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => OrderTrackingScreen(order: activeOrder),
                      ),
                    );
                  },
                  child: Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: context.appPalette.surface,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(
                        color: context.appPalette.secondary.withValues(alpha: 0.5),
                        width: 1.2,
                      ),
                      boxShadow: AppDecorations.softCardShadow,
                    ),
                    child: Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.all(9),
                          decoration: BoxDecoration(
                            color: context.appPalette.secondary.withValues(alpha: 0.12),
                            shape: BoxShape.circle,
                          ),
                          child: Icon(
                            Icons.access_time_filled_rounded,
                            color: context.appPalette.secondary,
                            size: 22,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${isArabic ? 'طلب نشط' : 'Active Order'} #${activeOrder.id} • ${activeOrder.cafeName}',
                                style: TextStyle(
                                  fontWeight: FontWeight.w800,
                                  fontSize: 13,
                                  color: context.appPalette.textMain,
                                ),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '${isArabic ? activeOrder.statusTextAr : activeOrder.statusTextEn} (${isArabic ? 'متبقي ${activeOrder.estimatedMinutesRemaining} د' : '${activeOrder.estimatedMinutesRemaining}m left'})',
                                style: TextStyle(
                                  fontSize: 11.5,
                                  color: context.appPalette.secondary,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                          decoration: BoxDecoration(
                            color: context.appPalette.primary,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Text(
                            isArabic ? 'تتبع ➔' : 'Track ➔',
                            style: TextStyle(
                              color: context.appPalette.onPrimary,
                              fontSize: 11,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
          const SliverToBoxAdapter(child: SizedBox(height: 14)),
        ];

      case 'quick_reorder':
        if (appState == null || quickReorder == null) return const <Widget>[];
        return [
          SliverToBoxAdapter(
            child: FadeSlideTransition(
              delay: delay,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: QuickReorderCard(
                  candidate: quickReorder,
                  sectionTitle: sectionTitle ??
                      (isArabic ? 'مشروبك المعتاد بلمسة' : 'Your Usual in One Tap'),
                  isArabic: isArabic,
                  onReorder: () => _quickAddToCart(
                    quickReorder.product,
                    quickReorder.cafe,
                    appState,
                    isArabic,
                    selectedSize: quickReorder.selectedSize,
                    selectedSweetness: quickReorder.selectedSweetness,
                  ),
                  onOpenProduct: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => ProductDetailsScreen(
                          product: quickReorder.product,
                          cafe: quickReorder.cafe,
                        ),
                      ),
                    );
                  },
                ),
              ),
            ),
          ),
          const SliverToBoxAdapter(child: SizedBox(height: 14)),
        ];

      case 'hero_banner':
        if (!hero.isVisible && visibleBanners.isEmpty) return const <Widget>[];
        return [
          SliverToBoxAdapter(
            child: FadeSlideTransition(
              delay: delay,
              child: _buildBannerSection(
                context,
                hero: hero,
                visibleBanners: visibleBanners,
                bannerConfig: bannerConfig,
                appState: appState,
                isArabic: isArabic,
              ),
            ),
          ),
          const SliverToBoxAdapter(child: SizedBox(height: 16)),
        ];

      case 'loyalty_program':
        if (appState == null || closestRewardCafe == null) return const <Widget>[];
        return [
          SliverToBoxAdapter(
            child: FadeSlideTransition(
              delay: delay,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: _buildLoyaltyTeaser(
                  cafe: closestRewardCafe,
                  orderCount: appState.getOrdersCountForCafe(closestRewardCafe.id),
                  remainingOrders: appState.getRemainingOrdersForReward(closestRewardCafe.id),
                  sectionTitle: sectionTitle,
                  isArabic: isArabic,
                ),
              ),
            ),
          ),
          const SliverToBoxAdapter(child: SizedBox(height: 18)),
        ];

      case 'cafes_list':
        return [
          SliverToBoxAdapter(
            child: FadeSlideTransition(
              delay: delay,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(
                        sectionTitle ?? (isArabic ? 'المقاهي المميزة' : 'Featured Cafés'),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 16.5,
                          fontWeight: FontWeight.w900,
                          color: context.appPalette.textMain,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      sectionSubtitle ??
                          (isArabic ? 'شركاء معتمدون' : 'Verified Partners'),
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                        color: context.appPalette.secondary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SliverToBoxAdapter(child: SizedBox(height: 10)),
          if (appState != null && displayedCafes.isNotEmpty)
            SliverToBoxAdapter(
              child: FadeSlideTransition(
                delay: delay,
                child: SizedBox(
                  height: 232,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.symmetric(horizontal: 20),
                    itemCount: displayedCafes.length,
                    separatorBuilder: (_, __) => const SizedBox(width: 12),
                    itemBuilder: (context, index) {
                      final cafe = displayedCafes[index];
                      return PressableScale(
                        onTap: () {
                          Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => CafeDetailsScreen(cafe: cafe),
                            ),
                          );
                        },
                        child: _buildCafeCard(cafe: cafe, isArabic: isArabic),
                      );
                    },
                  ),
                ),
              ),
            ),
          if (displayedCafes.isEmpty)
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 4),
                child: Text(
                  isArabic
                      ? 'مفيش نتائج مطابقة للبحث أو التصنيف.'
                      : 'No cafés match this search or category.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: context.appPalette.textMuted,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
          const SliverToBoxAdapter(child: SizedBox(height: 18)),
        ];

      case 'top_products':
        if (appState == null || trendingProducts.isEmpty) return const <Widget>[];
        return [
          SliverToBoxAdapter(
            child: FadeSlideTransition(
              delay: delay,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(
                        sectionTitle ?? (isArabic ? 'المشروبات الأكثر طلباً' : 'Trending Drinks'),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 16.5,
                          fontWeight: FontWeight.w900,
                          color: context.appPalette.textMain,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      sectionSubtitle ??
                          (isArabic ? 'منتج من كل كافيه' : 'One per café'),
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                        color: context.appPalette.secondary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SliverToBoxAdapter(child: SizedBox(height: 10)),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: ResponsiveLayout.isTablet(context)
                  ? Column(
                      children: [
                        for (var row = 0; row < (trendingProducts.length / 2).ceil(); row++) ...[
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(
                                child: _buildTrendingTile(
                                  delayIndex: row * 2,
                                  product: trendingProducts[row * 2].product,
                                  cafe: trendingProducts[row * 2].cafe,
                                  isArabic: isArabic,
                                  appState: appState,
                                ),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: (row * 2 + 1) < trendingProducts.length
                                    ? _buildTrendingTile(
                                        delayIndex: row * 2 + 1,
                                        product: trendingProducts[row * 2 + 1].product,
                                        cafe: trendingProducts[row * 2 + 1].cafe,
                                        isArabic: isArabic,
                                        appState: appState,
                                      )
                                    : const SizedBox.shrink(),
                              ),
                            ],
                          ),
                          if (row < (trendingProducts.length / 2).ceil() - 1)
                            const SizedBox(height: 10),
                        ],
                      ],
                    )
                  : Column(
                      children: [
                        for (var index = 0; index < trendingProducts.length; index++) ...[
                          _buildTrendingTile(
                            delayIndex: index,
                            product: trendingProducts[index].product,
                            cafe: trendingProducts[index].cafe,
                            isArabic: isArabic,
                            appState: appState,
                          ),
                          if (index < trendingProducts.length - 1)
                            const SizedBox(height: 10),
                        ],
                      ],
                    ),
            ),
          ),
          const SliverToBoxAdapter(child: SizedBox(height: 16)),
        ];

      default:
        return const <Widget>[];
    }
  }

  Widget _buildTrendingTile({
    required int delayIndex,
    required Product product,
    required Cafe cafe,
    required bool isArabic,
    required AppState appState,
  }) {
    return FadeSlideTransition(
      delay: Duration(milliseconds: 380 + (delayIndex * 60)),
      child: PressableScale(
        onTap: () {
          Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) =>
                  ProductDetailsScreen(product: product, cafe: cafe),
            ),
          );
        },
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: context.appPalette.surface,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: context.appPalette.border, width: 1),
            boxShadow: AppDecorations.softCardShadow,
          ),
          child: Row(
            children: [
              // Hero Photo
              Hero(
                tag: 'product-img-${product.id}',
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: Container(
                    width: 70,
                    height: 70,
                    color: context.appPalette.surfaceAlt,
                    child: product.image != null && product.image!.isNotEmpty
                        ? CachedAppImage(
                            imageUrl: product.image!,
                            fit: BoxFit.cover,
                            fallbackBuilder: (_) => Center(
                              child: Icon(
                                Icons.coffee_rounded,
                                color: context.appPalette.textMain,
                                size: 28,
                              ),
                            ),
                          )
                        : Center(
                            child: Icon(
                              Icons.coffee_rounded,
                              color: context.appPalette.textMain,
                              size: 28,
                            ),
                          ),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              // Info Column
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      isArabic
                          ? product.name
                          : (product.nameEn.isNotEmpty
                                ? product.nameEn
                                : product.name),
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: context.appPalette.textMain,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      isArabic
                          ? cafe.name
                          : (cafe.nameEn.isNotEmpty ? cafe.nameEn : cafe.name),
                      style: TextStyle(
                        fontSize: 11,
                        color: context.appPalette.textMuted,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        const Icon(
                          Icons.star_rounded,
                          size: 13,
                          color: Color(0xFFF59E0B),
                        ),
                        const SizedBox(width: 2),
                        Text(
                          '${cafe.rating}',
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.bold,
                            color: context.appPalette.textMain,
                          ),
                        ),
                        const SizedBox(width: 6),
                        if (product.hasActiveProductDiscount &&
                            product.discountedPrice < product.price) ...[
                          Text(
                            '${product.price.toStringAsFixed(2)} ${isArabic ? 'ج.م' : 'EGP'}',
                            style: TextStyle(
                              fontSize: 10.5,
                              color: context.appPalette.textMuted,
                              decoration: TextDecoration.lineThrough,
                            ),
                          ),
                          const SizedBox(width: 5),
                        ],
                        Text(
                          '${product.discountedPrice.toStringAsFixed(2)} ${isArabic ? 'ج.م' : 'EGP'}',
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w900,
                            color: context.appPalette.secondary,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              // Circular Add Button with Tactile Checkmark Feedback
              QuickAddAnimatedButton(
                onAdd: () => _quickAddToCart(product, cafe, appState, isArabic),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildTopIconButton({
    required IconData icon,
    required String tooltip,
    required VoidCallback onTap,
    bool hasBadge = false,
  }) {
    return PressableScale(
      scaleFactor: 0.92,
      onTap: onTap,
      child: Container(
        width: 38,
        height: 38,
        decoration: BoxDecoration(
          color: context.appPalette.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: context.appPalette.border, width: 1),
          boxShadow: AppDecorations.softCardShadow,
        ),
        alignment: Alignment.center,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Icon(icon, color: context.appPalette.textMain, size: 20),
            if (hasBadge)
              Positioned(
                top: 0,
                right: 0,
                child: Container(
                  width: 7,
                  height: 7,
                  decoration: BoxDecoration(
                    color: context.appPalette.secondary,
                    shape: BoxShape.circle,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildLoyaltyTeaser({
    required Cafe cafe,
    required int orderCount,
    required int remainingOrders,
    String? sectionTitle,
    required bool isArabic,
  }) {
    return VisualLoyaltyStampCard(
      cafe: cafe,
      orderCount: orderCount,
      remainingOrders: remainingOrders,
      sectionTitle: sectionTitle,
      isArabic: isArabic,
      onTap: widget.onNavigateToRewards,
    );
  }

  Widget _buildCafeCard({required Cafe cafe, required bool isArabic}) {
    return Container(
      width: 220,
      decoration: BoxDecoration(
        color: context.appPalette.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: context.appPalette.border, width: 1),
        boxShadow: AppDecorations.softCardShadow,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Cafe Photo Header
          ClipRRect(
            borderRadius: const BorderRadius.vertical(top: Radius.circular(19)),
            child: SizedBox(
              height: 115,
              width: double.infinity,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (cafe.image != null && cafe.image!.isNotEmpty)
                    CachedAppImage(
                      imageUrl: cafe.image!,
                      fit: BoxFit.cover,
                      fallbackBuilder: (_) => Container(
                        color: context.appPalette.textMain,
                        child: const Icon(
                          Icons.coffee_rounded,
                          size: 36,
                          color: Colors.white24,
                        ),
                      ),
                    )
                  else
                    Container(
                      color: context.appPalette.textMain,
                      child: const Icon(
                        Icons.coffee_rounded,
                        size: 36,
                        color: Colors.white24,
                      ),
                    ),
                  // Subtle top/bottom vignette
                  Container(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        colors: [
                          Colors.black.withValues(alpha: 0.3),
                          Colors.transparent,
                          Colors.black.withValues(alpha: 0.45),
                        ],
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                      ),
                    ),
                  ),
                  // Status badge
                  Positioned(
                    top: 8,
                    right: isArabic ? 8 : null,
                    left: isArabic ? null : 8,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 7,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: cafe.isOpen
                            ? AppColors.success
                            : AppColors.error,
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        cafe.isOpen
                            ? (isArabic ? 'مفتوح' : 'Open')
                            : (isArabic ? 'مغلق' : 'Closed'),
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 9.5,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),
                  ),
                  // Star rating tag
                  Positioned(
                    top: 8,
                    left: isArabic ? 8 : null,
                    right: isArabic ? null : 8,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2.5,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.black.withValues(alpha: 0.65),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(
                            Icons.star_rounded,
                            size: 12,
                            color: Color(0xFFF59E0B),
                          ),
                          const SizedBox(width: 2),
                          Text(
                            '${cafe.rating}',
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 10.5,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: context.appPalette.surfaceAlt,
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          cafe.category,
                          style: TextStyle(
                            fontSize: 9.5,
                            fontWeight: FontWeight.bold,
                            color: context.appPalette.textMain,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                    const SizedBox(width: 6),
                    if (cafe.activeOffer.isNotEmpty)
                      Flexible(
                        child: Text(
                          cafe.activeOffer,
                          style: TextStyle(
                            fontSize: 9.5,
                            fontWeight: FontWeight.w900,
                            color: context.appPalette.secondary,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          textAlign: TextAlign.end,
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 5),
                Text(
                  isArabic
                      ? cafe.name
                      : (cafe.nameEn.isNotEmpty ? cafe.nameEn : cafe.name),
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w900,
                    color: context.appPalette.textMain,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                const SizedBox(height: 3),
                Row(
                  children: [
                    Icon(
                      Icons.near_me_rounded,
                      size: 11,
                      color: context.appPalette.textMuted,
                    ),
                    const SizedBox(width: 3),
                    Expanded(
                      child: Text(
                        '${cafe.location} • ${cafe.distance}',
                        style: TextStyle(
                          fontSize: 10.5,
                          color: context.appPalette.textMuted,
                          fontWeight: FontWeight.w500,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBannerSection(
    BuildContext context, {
    required HeroBannerConfig hero,
    required List<HeroBannerConfig> visibleBanners,
    required BannerDisplayConfig bannerConfig,
    required AppState? appState,
    required bool isArabic,
  }) {
    final scheduledFallback = hero.isScheduledNow() ? [hero] : const <HeroBannerConfig>[];
    final activeList = visibleBanners.isNotEmpty ? visibleBanners : scheduledFallback;
    if (activeList.isEmpty) return const SizedBox.shrink();
    final isCombined = bannerConfig.mode == 'carousel_plus_fixed' ||
        bannerConfig.mode == 'fixed_plus_carousel';

    if (isCombined && activeList.length >= 2) {
      final fixed = activeList.firstWhere(
        (b) => b.id == bannerConfig.fixedBannerId,
        orElse: () => activeList.firstWhere(
          (b) => b.isActive,
          orElse: () => activeList.last,
        ),
      );
      final carouselItems = activeList.where((b) => b.id != fixed.id).toList();
      final fixedWidget = Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: _buildSingleBannerCard(context, fixed, appState, isArabic),
      );
      final carouselWidget = carouselItems.length > 1
          ? _HeroBannerCarousel(
              banners: carouselItems,
              autoPlaySeconds: bannerConfig.autoPlaySeconds,
              itemBuilder: (b) => _buildSingleBannerCard(
                context,
                b,
                appState,
                isArabic,
                compactCarousel: true,
              ),
            )
          : Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: _buildSingleBannerCard(context, carouselItems.first, appState, isArabic),
            );

      return Column(
        children: bannerConfig.mode == 'fixed_plus_carousel'
            ? [
                fixedWidget,
                const SizedBox(height: 12),
                carouselWidget,
              ]
            : [
                carouselWidget,
                const SizedBox(height: 12),
                fixedWidget,
              ],
      );
    }

    if (bannerConfig.mode == 'carousel') {
      if (activeList.length > 1) {
        return _HeroBannerCarousel(
          banners: activeList,
          autoPlaySeconds: bannerConfig.autoPlaySeconds,
          itemBuilder: (b) => _buildSingleBannerCard(
            context,
            b,
            appState,
            isArabic,
            compactCarousel: true,
          ),
        );
      }
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: _buildSingleBannerCard(context, activeList.first, appState, isArabic),
      );
    }

    if (isCombined && activeList.length > 1) {
      return _HeroBannerCarousel(
        banners: activeList,
        autoPlaySeconds: bannerConfig.autoPlaySeconds,
        itemBuilder: (b) => _buildSingleBannerCard(
          context,
          b,
          appState,
          isArabic,
          compactCarousel: true,
        ),
      );
    }

    final singleBanner = (bannerConfig.fixedBannerId != null &&
            bannerConfig.fixedBannerId!.isNotEmpty)
        ? activeList.firstWhere(
            (b) => b.id == bannerConfig.fixedBannerId,
            orElse: () => hero,
          )
        : hero;

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: _buildSingleBannerCard(context, singleBanner, appState, isArabic),
    );
  }

  Widget _buildSingleBannerCard(
    BuildContext context,
    HeroBannerConfig banner,
    AppState? appState,
    bool isArabic, {
    bool compactCarousel = false,
  }) {
    final displayTag = banner.localizedTag(isArabic);
    final displayTitle = banner.localizedTitle(isArabic);
    final displaySubtitle = banner.localizedSubtitle(isArabic);
    return PressableScale(
      onTap: () {
        if (banner.targetType == 'cafe' &&
            banner.targetCafeId != null &&
            banner.targetCafeId!.isNotEmpty) {
          final cafes = appState?.cafes ?? [];
          final match = cafes.where((c) => c.id == banner.targetCafeId).firstOrNull;
          if (match != null) {
            Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => CafeDetailsScreen(cafe: match)),
            );
            return;
          }
        }
        widget.onNavigateToOffers();
      },
      child: ClipRRect(
        borderRadius: BorderRadius.circular(22),
        child: Container(
          width: double.infinity,
          constraints: BoxConstraints(minHeight: banner.height > 50 ? banner.height : 170.0),
          decoration: BoxDecoration(
            color: banner.backgroundType == 'color'
                ? banner.backgroundColor
                : (banner.backgroundType == 'image' ? context.appPalette.textMain : null),
            gradient: banner.backgroundType == 'gradient'
                ? LinearGradient(
                    colors: [banner.bgGradientStart, banner.bgGradientEnd],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  )
                : null,
            borderRadius: BorderRadius.circular(22),
            boxShadow: [
              BoxShadow(
                color: context.appPalette.textMain.withValues(alpha: 0.28),
                blurRadius: 20,
                offset: const Offset(0, 7),
              ),
            ],
            border: Border.all(
              color: context.appPalette.secondary.withValues(alpha: 0.35),
              width: 1,
            ),
          ),
          child: Stack(
            children: [
              if (banner.backgroundType == 'image' && banner.backgroundImageUrl.isNotEmpty) ...[
                Positioned.fill(
                  child: CachedAppImage(
                    imageUrl: banner.backgroundImageUrl,
                    fit: BoxFit.cover,
                  ),
                ),
                Positioned.fill(
                  child: ColoredBox(
                    color: Colors.black.withValues(
                      alpha: banner.bgOverlayOpacity.clamp(0.0, 1.0),
                    ),
                  ),
                ),
              ],
              Padding(
                padding: EdgeInsets.all(compactCarousel ? 14 : 18),
                child: Row(
          children: [
            Expanded(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    children: [
                      if (banner.showTag && displayTag.isNotEmpty)
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: banner.tagBgColor,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            displayTag,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: banner.tagTextColor,
                              fontSize: 10,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                        ),
                      if (banner.targetType == 'cafe' &&
                          banner.targetCafeName != null &&
                          banner.targetCafeName!.isNotEmpty) ...[
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
                          decoration: BoxDecoration(
                            color: Colors.black.withValues(alpha: 0.4),
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(
                              color: context.appPalette.surface.withValues(alpha: 0.2),
                              width: 0.8,
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(Icons.storefront_rounded, size: 10, color: Colors.white),
                              const SizedBox(width: 4),
                              Flexible(
                                child: Text(
                                  banner.targetCafeName!,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w700),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),
                  if (banner.showTitle && displayTitle.isNotEmpty) ...[
                    SizedBox(height: compactCarousel ? 5 : 7),
                    Text(
                      displayTitle,
                      maxLines: compactCarousel ? 2 : null,
                      overflow: compactCarousel ? TextOverflow.ellipsis : null,
                      style: TextStyle(color: banner.textColor, fontSize: compactCarousel ? 16 : 18, fontWeight: FontWeight.w900, height: 1.2),
                    ),
                  ],
                  if (banner.showSubtitle && displaySubtitle.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      displaySubtitle,
                      maxLines: compactCarousel ? 2 : null,
                      overflow: compactCarousel ? TextOverflow.ellipsis : null,
                      style: TextStyle(color: banner.textColor.withValues(alpha: 0.85), fontSize: 11),
                    ),
                  ],
                  if (banner.showPromoCode && banner.promoCode.isNotEmpty) ...[
                    SizedBox(height: compactCarousel ? 7 : 10),
                    GestureDetector(
                      onTap: () {
                        Clipboard.setData(ClipboardData(text: banner.promoCode));
                        ScaffoldMessenger.of(context).hideCurrentSnackBar();
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              isArabic
                                  ? 'تم نسخ كود الخصم: ${banner.promoCode} ✅'
                                  : 'Promo code copied: ${banner.promoCode} ✅',
                              style: const TextStyle(fontWeight: FontWeight.bold),
                            ),
                            backgroundColor: context.appPalette.primary,
                            duration: const Duration(seconds: 2),
                            behavior: SnackBarBehavior.floating,
                          ),
                        );
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                        decoration: BoxDecoration(
                          color: context.appPalette.surface.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: context.appPalette.surface.withValues(alpha: 0.2)),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              '${isArabic ? 'كود' : 'CODE'}: ${banner.promoCode}',
                              style: TextStyle(color: banner.promoTextColor, fontSize: 11, fontWeight: FontWeight.w800, letterSpacing: 0.5),
                            ),
                            const SizedBox(width: 5),
                            Icon(Icons.copy_rounded, size: 12, color: banner.promoTextColor),
                          ],
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
            if (banner.showSideImage && (banner.sideImageUrl.isNotEmpty || banner.imageUrl.isNotEmpty)) ...[
              const SizedBox(width: 12),
              ClipRRect(
                borderRadius: BorderRadius.circular(18),
                child: Container(
                  width: banner.sideImageWidth > 20 ? banner.sideImageWidth : 85,
                  height: banner.sideImageHeight > 20 ? banner.sideImageHeight : 95,
                  color: Colors.white.withValues(alpha: 0.08),
                  child: CachedAppImage(
                    imageUrl: banner.sideImageUrl.isNotEmpty ? banner.sideImageUrl : banner.imageUrl,
                    fit: BoxFit.cover,
                    fallbackBuilder: (_) => const Center(
                      child: Icon(Icons.local_cafe_rounded, size: 36, color: Color(0xFFECA062)),
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _HeroBannerCarousel extends StatefulWidget {
  final List<HeroBannerConfig> banners;
  final int autoPlaySeconds;
  final Widget Function(HeroBannerConfig banner) itemBuilder;

  const _HeroBannerCarousel({
    required this.banners,
    required this.autoPlaySeconds,
    required this.itemBuilder,
  });

  @override
  State<_HeroBannerCarousel> createState() => _HeroBannerCarouselState();
}

class _HeroBannerCarouselState extends State<_HeroBannerCarousel> {
  late final PageController _controller;
  Timer? _timer;
  int _currentIndex = 0;
  bool _isUserInteracting = false;

  @override
  void initState() {
    super.initState();
    _controller = PageController(viewportFraction: 0.90);
    _startAutoPlay();
  }

  @override
  void didUpdateWidget(covariant _HeroBannerCarousel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.autoPlaySeconds != widget.autoPlaySeconds ||
        oldWidget.banners.length != widget.banners.length) {
      if (_currentIndex >= widget.banners.length) _currentIndex = 0;
      _startAutoPlay();
    }
  }

  void _startAutoPlay() {
    _timer?.cancel();
    if (widget.banners.length <= 1 || _isUserInteracting) return;
    _timer = Timer.periodic(Duration(seconds: widget.autoPlaySeconds.clamp(2, 15)), (_) {
      if (!mounted || _isUserInteracting || !_controller.hasClients || widget.banners.length <= 1) return;
      final next = (_currentIndex + 1) % widget.banners.length;
      _controller.animateToPage(
        next,
        duration: const Duration(milliseconds: 450),
        curve: Curves.easeOutQuart,
      );
    });
  }

  void _pauseAutoPlay() {
    _isUserInteracting = true;
    _timer?.cancel();
  }

  void _resumeAutoPlay() {
    _isUserInteracting = false;
    _startAutoPlay();
  }

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final maxHeight = widget.banners
        .map((b) => b.height > 50 ? b.height : 170.0)
        .reduce((a, b) => a > b ? a : b);

    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        SizedBox(
          height: maxHeight + 28,
          child: Listener(
            onPointerDown: (_) => _pauseAutoPlay(),
            onPointerUp: (_) => _resumeAutoPlay(),
            onPointerCancel: (_) => _resumeAutoPlay(),
            child: PageView.builder(
              controller: _controller,
              clipBehavior: Clip.none,
              physics: const BouncingScrollPhysics(),
              itemCount: widget.banners.length,
              onPageChanged: (idx) => setState(() => _currentIndex = idx),
              itemBuilder: (ctx, idx) => AnimatedBuilder(
                animation: _controller,
                builder: (context, child) {
                  double pageOffset = (_currentIndex - idx).abs().toDouble();
                  if (_controller.hasClients && _controller.position.haveDimensions) {
                    pageOffset = ((_controller.page ?? _currentIndex.toDouble()) - idx).abs();
                  }
                  final scale = (1.0 - (pageOffset * 0.045)).clamp(0.94, 1.0);
                  return Transform.scale(
                    scale: scale,
                    alignment: Alignment.center,
                    child: child,
                  );
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                  child: widget.itemBuilder(widget.banners[idx]),
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: 6),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: List.generate(widget.banners.length, (idx) {
            final isActive = idx == _currentIndex;
            return AnimatedContainer(
              duration: const Duration(milliseconds: 240),
              curve: Curves.easeOutCubic,
              margin: const EdgeInsets.symmetric(horizontal: 3),
              width: isActive ? 20 : 6,
              height: 6,
              decoration: BoxDecoration(
                color: isActive
                    ? context.appPalette.primary
                    : context.appPalette.textMuted.withValues(alpha: 0.28),
                borderRadius: BorderRadius.circular(99),
              ),
            );
          }),
        ),
      ],
    );
  }
}
