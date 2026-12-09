import 'dart:async';

import 'package:flutter/material.dart';

import '../core/models/cafe.dart';
import '../core/models/cafe_offer.dart';
import '../core/models/app_config_model.dart';
import '../core/models/loyalty_models.dart';
import '../core/theme/app_colors.dart';
import '../core/theme/app_palette.dart';
import '../core/theme/app_theme.dart';
import '../core/state/app_state.dart';
import '../core/utils/fair_random_order.dart';
import '../core/widgets/cached_network_image_view.dart';
import '../core/widgets/pressable_scale.dart';
import '../core/widgets/responsive_layout.dart';
import 'cafe_details_screen.dart';

class CafesScreen extends StatefulWidget {
  final int visitToken;
  final String? requestedFilter;
  final int filterRequestToken;

  const CafesScreen({
    super.key,
    this.visitToken = 0,
    this.requestedFilter,
    this.filterRequestToken = 0,
  });

  @override
  State<CafesScreen> createState() => _CafesScreenState();
}

class _CafesScreenState extends State<CafesScreen> {
  final _searchController = TextEditingController();
  Timer? _searchDebounce;
  String _searchQuery = '';
  late String _selectedFilter = widget.requestedFilter ?? 'all';
  final FairRandomOrder _cafeRandomOrder = FairRandomOrder();

  @override
  void didUpdateWidget(covariant CafesScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.visitToken != oldWidget.visitToken) {
      _cafeRandomOrder.reset();
    }
    if (widget.filterRequestToken != oldWidget.filterRequestToken &&
        widget.requestedFilter != null) {
      _selectedFilter = widget.requestedFilter!;
    }
  }

  String _offerSummary(CafeOffer offer, bool isArabic) {
    final discount = switch (offer.discountType) {
      OfferDiscountType.percentage => isArabic
          ? 'خصم ${offer.discountValue.toInt()}%'
          : '${offer.discountValue.toInt()}% off',
      OfferDiscountType.fixedAmount => isArabic
          ? 'خصم ${offer.discountValue.toInt()} ج.م'
          : 'EGP ${offer.discountValue.toInt()} off',
      OfferDiscountType.freeItem => '',
    };
    final scope = switch (offer.scope) {
      OfferScope.entireMenu => isArabic ? 'على المنيو كله' : 'on the full menu',
      OfferScope.specificCategory => isArabic
          ? 'على ${offer.targetCategory ?? 'قسم محدد'}'
          : 'on ${offer.targetCategory ?? 'a category'}',
      OfferScope.specificProduct => isArabic
          ? 'على ${offer.targetProductName ?? 'صنف محدد'}'
          : 'on ${offer.targetProductName ?? 'a product'}',
      OfferScope.unspecified => '',
    };
    return [discount, scope].where((s) => s.trim().isNotEmpty).join(' · ');
  }

  String _remainingBadgeLabel(CustomerLoyaltyCard card, bool isArabic) {
    if (card.isRewardUnlocked) {
      final badge = card.program.rewardBadge(isArabic);
      return isArabic ? '$badge جاهز! 🎁' : '$badge ready! 🎁';
    }
    final rem = card.remainingCups;
    if (!isArabic) {
      return '$rem ${rem == 1 ? 'cup' : 'cups'} left';
    }
    if (rem == 1) return 'باقي كوب واحد فقط!';
    if (rem == 2) return 'باقي كوبان للمكافأة';
    return 'باقي $rem أكواب';
  }

  void _handleFavoriteTap(AppState appState, Cafe cafe, bool isArabic) {
    if (!appState.isCustomer) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'سجّل دخولك لحفظ المقاهي في قائمتك المفضلة.'
                : 'Sign in to save cafés to your favorites.',
          ),
        ),
      );
      return;
    }
    appState.toggleFavorite(cafe.id);
  }

  void _resetFilters() {
    _searchDebounce?.cancel();
    _searchController.clear();
    setState(() {
      _searchQuery = '';
      _selectedFilter = 'all';
    });
  }

  void _onSearchChanged(String val) {
    _searchDebounce?.cancel();
    if (val.trim().isEmpty) {
      if (_searchQuery.isNotEmpty) {
        setState(() => _searchQuery = '');
      }
      return;
    }
    _searchDebounce = Timer(const Duration(milliseconds: 150), () {
      if (!mounted) return;
      if (_searchQuery != val) {
        setState(() => _searchQuery = val);
      }
    });
  }

  @override
  void dispose() {
    _searchDebounce?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final isArabic = appState.strings.isArabic;
    final palette = context.appPalette;
    final cfg = appState.cafesScreenConfig;
    final cafes =
        appState.cafeDirectoryLoaded ? appState.cafes : const <Cafe>[];

    final categoryFilters = appState.directoryFilters
        .where(
          (category) =>
              category.nameAr.trim().isNotEmpty ||
              category.nameEn.trim().isNotEmpty,
        )
        .toList(growable: false);

    final filters = <Map<String, String>>[
      {'id': 'all', 'label': isArabic ? 'الكل ☕' : 'All ☕'},
      if (cfg.showFavoritesFilter)
        {'id': 'favorites', 'label': isArabic ? 'المفضلة ❤️' : 'Favorites ❤️'},
      if (cfg.showOpenNowFilter)
        {'id': 'open_now', 'label': isArabic ? 'مفتوح الآن' : 'Open now'},
      ...categoryFilters.map(
        (category) => {
          'id': 'category:${category.id}',
          'label': isArabic
              ? (category.nameAr.isNotEmpty ? category.nameAr : category.nameEn)
              : (category.nameEn.isNotEmpty
                  ? category.nameEn
                  : category.nameAr),
        },
      ),
    ];

    final selectedFilterId =
        filters.any((filter) => filter['id'] == _selectedFilter)
            ? _selectedFilter
            : 'all';
    CategoryConfig? selectedCategory;
    for (final category in categoryFilters) {
      if (selectedFilterId == 'category:${category.id}') {
        selectedCategory = category;
        break;
      }
    }
    final activeCategory = selectedCategory;

    bool matchesCategory(Cafe cafe, String value) {
      final query = value
          .toLowerCase()
          .replaceFirst(RegExp(r'^[^a-zA-Z\u0600-\u06FF]+'), '')
          .trim();
      if (query.isEmpty) return false;
      final cafeCategories = <String>[
        cafe.category,
        cafe.categoryEn,
        ...cafe.menuCategories,
        ...cafe.menu.map((product) => product.category),
      ].map((item) => item.toLowerCase()).toList();
      return cafeCategories.any((category) => category.contains(query));
    }

    final directoryOffers = <String, CafeOffer>{};
    for (final offer in appState.offers) {
      final isPublicMenuDiscount = offer.isActive &&
          offer.requiredCups == 0 &&
          offer.targetAudience == OfferTargetAudience.allCustomers &&
          offer.discountType != OfferDiscountType.freeItem &&
          offer.scope != OfferScope.unspecified;
      if (isPublicMenuDiscount) {
        directoryOffers.putIfAbsent(offer.cafeId, () => offer);
      }
    }

    final filteredCafes = _cafeRandomOrder.arrangeWithPins(
      cafes.where((cafe) {
      if (cfg.hideClosedCafesByDefault &&
          !cafe.isOpen &&
          selectedFilterId == 'all') {
        return false;
      }
      if (_searchQuery.trim().isNotEmpty) {
        final query = _searchQuery.trim().toLowerCase();
        final matchesName = cafe.name.toLowerCase().contains(query) ||
            cafe.nameEn.toLowerCase().contains(query);
        final matchesLocation = cafe.location.toLowerCase().contains(query) ||
            cafe.category.toLowerCase().contains(query) ||
            cafe.categoryEn.toLowerCase().contains(query) ||
            cafe.menuCategories.any((c) => c.toLowerCase().contains(query));
        final matchesDrink = cafe.menu.any(
          (p) =>
              p.name.toLowerCase().contains(query) ||
              p.nameEn.toLowerCase().contains(query) ||
              p.category.toLowerCase().contains(query),
        );
        if (!matchesName && !matchesLocation && !matchesDrink) {
          return false;
        }
      }

      if (selectedFilterId == 'favorites') {
        return appState.isFavorite(cafe.id);
      }
      if (selectedFilterId == 'open_now') {
        return cafe.isOpen;
      }
      if (activeCategory != null) {
        return matchesCategory(cafe, activeCategory.nameAr) ||
            matchesCategory(cafe, activeCategory.nameEn);
      }

      return true;
    }),
      (cafe) => cafe.id,
      orderMode: cfg.orderMode,
      pinnedIds: cfg.pinnedCafeIds,
      pinnedCount: cfg.pinnedCount,
    );

    final bottomInset = MediaQuery.paddingOf(context).bottom + 110;
    final hasActiveFilterOrSearch =
        _searchQuery.trim().isNotEmpty || selectedFilterId != 'all';

    return Scaffold(
      backgroundColor: palette.background,
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          color: palette.primary,
          onRefresh: () async {
            if (mounted) setState(() => _cafeRandomOrder.reset());
            await Future.wait([
              appState.refreshAppConfig(),
              appState.syncWithBackend(),
              appState.refreshCustomerLoyalty(),
            ]);
          },
          child: ResponsiveLayout.centeredBody(
            maxWidth: 980,
            child: CustomScrollView(
            physics: const AlwaysScrollableScrollPhysics(
              parent: BouncingScrollPhysics(),
            ),
            slivers: [
              // 1. Header
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 14, 20, 8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isArabic ? cfg.pageTitleAr : cfg.pageTitleEn,
                        style: TextStyle(
                          fontWeight: FontWeight.w900,
                          fontSize: 21,
                          color: palette.textMain,
                          letterSpacing: -0.2,
                        ),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        isArabic ? cfg.subtitleAr : cfg.subtitleEn,
                        style: TextStyle(
                          fontSize: 12,
                          color: palette.textMuted,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ),

              // 2. Search Input Bar
              if (cfg.showSearchBar)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 6, 20, 10),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: palette.surface,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(
                          color: palette.border,
                          width: 1,
                        ),
                        boxShadow: AppDecorations.softCardShadow,
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.search_rounded,
                            color: palette.secondary,
                            size: 21,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: TextField(
                              controller: _searchController,
                              onChanged: _onSearchChanged,
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: palette.textMain,
                              ),
                              decoration: InputDecoration(
                                hintText: isArabic
                                    ? cfg.searchPlaceholderAr
                                    : cfg.searchPlaceholderEn,
                                hintStyle: TextStyle(
                                  fontSize: 12,
                                  color: palette.textMuted,
                                  fontWeight: FontWeight.w500,
                                ),
                                border: InputBorder.none,
                                isDense: true,
                                contentPadding: const EdgeInsets.symmetric(
                                  vertical: 11,
                                ),
                              ),
                            ),
                          ),
                          if (_searchController.text.isNotEmpty || _searchQuery.isNotEmpty)
                            GestureDetector(
                              onTap: () {
                                _searchDebounce?.cancel();
                                _searchController.clear();
                                setState(() {
                                  _searchQuery = '';
                                });
                              },
                              child: Icon(
                                Icons.close_rounded,
                                size: 18,
                                color: palette.textMuted,
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),

              // 3. Category Filter Chips
              if (cfg.showFilterBar)
                SliverToBoxAdapter(
                  child: SizedBox(
                    height: 38,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      physics: const BouncingScrollPhysics(),
                      padding: const EdgeInsets.symmetric(horizontal: 20),
                      itemCount: filters.length,
                      separatorBuilder: (_, _) => const SizedBox(width: 8),
                      itemBuilder: (context, index) {
                        final filter = filters[index];
                        final isSelected = selectedFilterId == filter['id'];
                        return PressableScale(
                          scaleFactor: 0.94,
                          onTap: () {
                            setState(() {
                              _selectedFilter = filter['id']!;
                            });
                          },
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 200),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 7,
                            ),
                            decoration: BoxDecoration(
                              color: isSelected
                                  ? palette.primary
                                  : palette.surface,
                              borderRadius: BorderRadius.circular(20),
                              border: Border.all(
                                color: isSelected
                                    ? palette.primary
                                    : palette.border,
                              ),
                              boxShadow: isSelected
                                  ? AppDecorations.softCardShadow
                                  : null,
                            ),
                            alignment: Alignment.center,
                            child: Text(
                              filter['label']!,
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: isSelected
                                    ? FontWeight.w800
                                    : FontWeight.w600,
                                color: isSelected
                                    ? palette.onPrimary
                                    : palette.textMain,
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                ),

              const SliverToBoxAdapter(child: SizedBox(height: 12)),

              // 4. Cafes Feed States / Virtualized List
              if (!appState.cafeDirectoryLoaded &&
                  appState.cafeDirectoryError == null)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.only(top: 72),
                    child: Center(
                      child: CircularProgressIndicator(
                        color: palette.primary,
                      ),
                    ),
                  ),
                )
              else if (!appState.cafeDirectoryLoaded)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(28, 56, 28, 24),
                    child: Column(
                      children: [
                        Text(
                          isArabic
                              ? 'تعذر تحميل الكافيهات'
                              : 'Could not load cafés',
                          style: TextStyle(
                            color: palette.textMain,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        const SizedBox(height: 10),
                        ElevatedButton(
                          onPressed: () => appState.syncWithBackend(),
                          child: Text(isArabic ? 'إعادة المحاولة' : 'Try again'),
                        ),
                      ],
                    ),
                  ),
                )
              else if (filteredCafes.isEmpty)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(24, 56, 24, 24),
                    child: Center(
                      child: Column(
                        children: [
                          Icon(
                            selectedFilterId == 'favorites'
                                ? Icons.favorite_border_rounded
                                : Icons.coffee_outlined,
                            size: 48,
                            color: palette.textMuted,
                          ),
                          const SizedBox(height: 10),
                          Text(
                            selectedFilterId == 'favorites' &&
                                    !appState.isCustomer
                                ? (isArabic
                                    ? 'سجّل دخولك لمشاهدة مقاهيك المفضلة'
                                    : 'Sign in to view your favorite cafés')
                                : (isArabic
                                    ? 'لم يتم العثور على مقاهٍ مطابقة'
                                    : 'No cafés match your selection'),
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 14,
                              color: palette.textMain,
                            ),
                          ),
                          if (hasActiveFilterOrSearch) ...[
                            const SizedBox(height: 12),
                            OutlinedButton.icon(
                              onPressed: _resetFilters,
                              icon: const Icon(Icons.refresh_rounded, size: 16),
                              label: Text(
                                isArabic ? 'إعادة ضبط الفلاتر' : 'Reset filters',
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                )
              else
                ResponsiveLayout.adaptiveSliverList<Cafe>(
                  context: context,
                  items: filteredCafes,
                  itemBuilder: (context, cafe) {
                    final offer =
                        cafe.activePublicOffer ?? directoryOffers[cafe.id];
                    final offerSummaryText =
                        offer != null ? _offerSummary(offer, isArabic) : '';
                    final isFav = appState.isFavorite(cafe.id);
                    final loyaltyCard =
                        appState.getLoyaltyCardForCafe(cafe.id);

                    return _CafeDirectoryCard(
                      cafe: cafe,
                      cfg: cfg,
                      isArabic: isArabic,
                      palette: palette,
                      isFavorite: isFav,
                      offerSummaryText: offerSummaryText,
                      loyaltyCard: loyaltyCard,
                      remainingLabel: loyaltyCard != null
                          ? _remainingBadgeLabel(loyaltyCard, isArabic)
                          : '',
                      onTap: () {
                        Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => CafeDetailsScreen(cafe: cafe),
                          ),
                        );
                      },
                      onToggleFavorite: () =>
                          _handleFavoriteTap(appState, cafe, isArabic),
                    );
                  },
                ),

              SliverToBoxAdapter(child: SizedBox(height: bottomInset)),
            ],
          ),
          ),
        ),
      ),
    );
  }
}

class _CafeDirectoryCard extends StatelessWidget {
  final Cafe cafe;
  final CafesScreenConfig cfg;
  final bool isArabic;
  final AppPalette palette;
  final bool isFavorite;
  final String offerSummaryText;
  final CustomerLoyaltyCard? loyaltyCard;
  final String remainingLabel;
  final VoidCallback onTap;
  final VoidCallback onToggleFavorite;

  const _CafeDirectoryCard({
    required this.cafe,
    required this.cfg,
    required this.isArabic,
    required this.palette,
    required this.isFavorite,
    required this.offerSummaryText,
    required this.loyaltyCard,
    required this.remainingLabel,
    required this.onTap,
    required this.onToggleFavorite,
  });

  @override
  Widget build(BuildContext context) {
    final locationParts = [cafe.location, cafe.distance]
        .where((s) => s.trim().isNotEmpty)
        .join(' • ');
    final imageUrl =
        (cafe.image != null && cafe.image!.isNotEmpty) ? cafe.image! : cafe.logo;

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: PressableScale(
        scaleFactor: 0.98,
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: palette.surface,
            borderRadius: BorderRadius.circular(22),
            border: Border.all(
              color: palette.border,
              width: 1,
            ),
            boxShadow: AppDecorations.softCardShadow,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Top row: cached thumbnail + details
              Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(16),
                    child: Container(
                      width: 72,
                      height: 72,
                      color: palette.surfaceAlt,
                      child: (imageUrl != null && imageUrl.isNotEmpty)
                          ? CachedAppImage(
                              imageUrl: imageUrl,
                              fit: BoxFit.cover,
                              cacheWidth: 240,
                              cacheHeight: 240,
                              fallbackBuilder: (_) => Center(
                                child: Icon(
                                  Icons.coffee_rounded,
                                  color: palette.textMain,
                                  size: 28,
                                ),
                              ),
                            )
                          : Center(
                              child: Icon(
                                Icons.coffee_rounded,
                                color: palette.textMain,
                                size: 28,
                              ),
                            ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Row(
                                children: [
                                  Flexible(
                                    child: Text(
                                      cafe.localizedName(isArabic),
                                      style: TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w900,
                                        color: palette.textMain,
                                      ),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 7,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: cafe.isOpen
                                          ? const Color(0xFFEBF7EE)
                                          : const Color(0xFFFDF0ED),
                                      borderRadius: BorderRadius.circular(8),
                                    ),
                                    child: Text(
                                      cafe.isOpen
                                          ? (isArabic ? 'مفتوح' : 'Open')
                                          : (isArabic ? 'مغلق' : 'Closed'),
                                      style: TextStyle(
                                        color: cafe.isOpen
                                            ? const Color(0xFF2B833A)
                                            : const Color(0xFFC94332),
                                        fontSize: 9.5,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            PressableScale(
                              scaleFactor: 0.85,
                              onTap: onToggleFavorite,
                              child: Padding(
                                padding: const EdgeInsets.all(4),
                                child: Icon(
                                  isFavorite
                                      ? Icons.favorite_rounded
                                      : Icons.favorite_border_rounded,
                                  color: isFavorite
                                      ? const Color(0xFFF43F5E)
                                      : palette.textMuted,
                                  size: 20,
                                ),
                              ),
                            ),
                          ],
                        ),
                        if (locationParts.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(
                            locationParts,
                            style: TextStyle(
                              fontSize: 11,
                              color: palette.textMuted,
                              fontWeight: FontWeight.w500,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ],
                        const SizedBox(height: 4),
                        Row(
                          children: [
                            if (cfg.showRatingBadge && cafe.rating > 0) ...[
                              const Icon(
                                Icons.star_rounded,
                                size: 14,
                                color: Color(0xFFF59E0B),
                              ),
                              const SizedBox(width: 2),
                              Text(
                                cafe.rating.toStringAsFixed(1),
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w800,
                                  color: palette.textMain,
                                ),
                              ),
                              const SizedBox(width: 8),
                            ],
                            Flexible(
                              child: Text(
                                cafe.localizedCategory(isArabic),
                                style: TextStyle(
                                  fontSize: 11,
                                  color: palette.textMuted,
                                  fontWeight: FontWeight.w600,
                                ),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                        if (cfg.showActiveOfferBadge &&
                            offerSummaryText.isNotEmpty) ...[
                          const SizedBox(height: 4),
                          Row(
                            children: [
                              Icon(
                                Icons.local_offer_outlined,
                                size: 13,
                                color: palette.secondary,
                              ),
                              const SizedBox(width: 4),
                              Expanded(
                                child: Text(
                                  offerSummaryText,
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w800,
                                    color: palette.secondary,
                                  ),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),

              // Bottom section: Overflow-safe Loyalty Stamps Wrap
              if (cfg.showLoyaltyProgress && loyaltyCard != null) ...[
                const SizedBox(height: 10),
                Divider(
                  height: 1,
                  thickness: 0.8,
                  color: palette.surfaceAlt,
                ),
                const SizedBox(height: 10),
                Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    Wrap(
                      spacing: 5,
                      runSpacing: 5,
                      children: List.generate(
                        loyaltyCard!.requiredOrders,
                        (cupIdx) {
                          final isFilled = cupIdx < loyaltyCard!.progressCups;
                          final isLastSlot =
                              cupIdx == loyaltyCard!.requiredOrders - 1;
                          final activeColor = loyaltyCard!.isRewardUnlocked
                              ? AppColors.success
                              : palette.primary;

                          return Container(
                            width: 28,
                            height: 28,
                            decoration: BoxDecoration(
                              color: isFilled
                                  ? activeColor
                                  : palette.surfaceAlt,
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: isFilled
                                    ? activeColor
                                    : (isLastSlot
                                        ? palette.secondary
                                            .withValues(alpha: 0.7)
                                        : palette.border),
                                width: 1.2,
                              ),
                            ),
                            child: Center(
                              child: isFilled
                                  ? const Icon(
                                      Icons.coffee_rounded,
                                      color: Colors.white,
                                      size: 14,
                                    )
                                  : (isLastSlot
                                      ? Icon(
                                          Icons.card_giftcard_rounded,
                                          color: palette.secondary,
                                          size: 13,
                                        )
                                      : Icon(
                                          Icons.coffee_rounded,
                                          color: palette.border,
                                          size: 13,
                                        )),
                            ),
                          );
                        },
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 9,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: loyaltyCard!.isRewardUnlocked
                            ? const Color(0xFFEBF7EE)
                            : palette.surfaceAlt,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Text(
                        remainingLabel,
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w800,
                          color: loyaltyCard!.isRewardUnlocked
                              ? const Color(0xFF2B833A)
                              : (loyaltyCard!.remainingCups == 1
                                  ? palette.secondary
                                  : palette.textMain),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
