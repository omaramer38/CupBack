import 'package:flutter/material.dart';

import '../core/theme/app_colors.dart';
import '../core/theme/app_palette.dart';
import '../core/state/app_state.dart';
import '../core/models/cafe.dart';
import '../core/models/loyalty_models.dart';
import '../core/models/app_config_model.dart';
import '../core/utils/fair_random_order.dart';
import '../core/widgets/cached_network_image_view.dart';
import '../core/widgets/responsive_layout.dart';
import 'cafe_details_screen.dart';
import 'cart_screen.dart';

class RewardsScreen extends StatefulWidget {
  final int visitToken;

  const RewardsScreen({super.key, this.visitToken = 0});

  @override
  State<RewardsScreen> createState() => _RewardsScreenState();
}

class _RewardsScreenState extends State<RewardsScreen> {
  String _selectedFilter = 'all'; // 'all', 'near_reward', 'favorites'
  String? _openingCafeId;
  final FairRandomOrder _cardRandomOrder = FairRandomOrder();
  DateTime? _lastAutoRefreshAt;

  @override
  void didUpdateWidget(covariant RewardsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.visitToken != oldWidget.visitToken) {
      _cardRandomOrder.reset();
      final now = DateTime.now();
      if (_lastAutoRefreshAt == null ||
          now.difference(_lastAutoRefreshAt!) >= const Duration(seconds: 5)) {
        _lastAutoRefreshAt = now;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted) return;
          AppStateScope.of(context).refreshCustomerLoyalty();
        });
      }
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      AppStateScope.of(context).refreshCustomerLoyalty();
    });
  }

  Future<void> _openCafeOrCart(
    AppState appState,
    CustomerLoyaltyCard card,
    Cafe? cafe,
    bool isArabic,
  ) async {
    if (_openingCafeId != null) return;
    final hasCartForThisCafe =
        appState.cart.isNotEmpty && appState.cartCafeId == card.cafeId;
    if (card.isRewardUnlocked && hasCartForThisCafe) {
      Navigator.push(
        context,
        MaterialPageRoute(builder: (_) => const CartScreen()),
      );
      return;
    }
    if (cafe != null) {
      Navigator.push(
        context,
        MaterialPageRoute(builder: (_) => CafeDetailsScreen(cafe: cafe)),
      );
      return;
    }
    setState(() => _openingCafeId = card.cafeId);
    Cafe? fetched;
    try {
      fetched = await appState.fetchCafeById(card.cafeId);
    } finally {
      if (mounted) {
        setState(() => _openingCafeId = null);
      }
    }
    if (!mounted) return;
    if (fetched != null) {
      Navigator.push(
        context,
        MaterialPageRoute(builder: (_) => CafeDetailsScreen(cafe: fetched!)),
      );
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'تعذر فتح المقهى حالياً، حاول مرة أخرى.'
                : 'Could not open this café right now. Please try again.',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final isArabic = appState.strings.isArabic;
    final cfg = appState.rewardsScreenConfig;
    final palette = context.appPalette;

    final allCards = appState.getLoyaltyCardsForRewardsScreen(
      includeAllPartners: cfg.showAllPartnerCafes,
    );

    final cafeById = <String, Cafe>{
      for (final cafe in appState.cafes) cafe.id: cafe,
    };

    var filteredCards = _cardRandomOrder.arrangeWithPins(
      allCards,
      (c) => c.cafeId,
      orderMode: cfg.orderMode,
      pinnedIds: cfg.pinnedCafeIds,
      pinnedCount: cfg.pinnedCount,
    );
    if (_selectedFilter == 'near_reward') {
      final baseOrder = <String, int>{
        for (var i = 0; i < filteredCards.length; i++) filteredCards[i].cafeId: i,
      };
      filteredCards.sort((a, b) {
        if (a.isRewardUnlocked != b.isRewardUnlocked) {
          return a.isRewardUnlocked ? -1 : 1;
        }
        final remDiff = a.remainingCups.compareTo(b.remainingCups);
        if (remDiff != 0) return remDiff;
        return (baseOrder[a.cafeId] ?? 0).compareTo(baseOrder[b.cafeId] ?? 0);
      });
    } else if (_selectedFilter == 'favorites') {
      filteredCards = filteredCards
          .where((c) => appState.isFavorite(c.cafeId))
          .toList();
    }

    final totalCupsCollected = appState.getTotalLoyaltyStamps(allCards);
    final unlockedRewardsCount =
        allCards.where((c) => c.isRewardUnlocked).length;
    final bottomInset = MediaQuery.paddingOf(context).bottom + 110;

    return Scaffold(
      backgroundColor: palette.background,
      body: SafeArea(
        bottom: false,
        child: RefreshIndicator(
          color: palette.primary,
          onRefresh: () async {
            if (mounted) setState(() => _cardRandomOrder.reset());
            await Future.wait([
              appState.refreshAppConfig(),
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
                  padding: const EdgeInsets.fromLTRB(20, 14, 20, 12),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          isArabic ? cfg.pageTitleAr : cfg.pageTitleEn,
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w900,
                            color: palette.textMain,
                            letterSpacing: -0.3,
                          ),
                        ),
                      ),
                      if (unlockedRewardsCount > 0)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 5,
                          ),
                          decoration: BoxDecoration(
                            color: AppColors.success.withValues(alpha: 0.14),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: AppColors.success.withValues(alpha: 0.35),
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              const Icon(
                                Icons.card_giftcard_rounded,
                                size: 14,
                                color: AppColors.success,
                              ),
                              const SizedBox(width: 4),
                              Text(
                                isArabic
                                    ? '$unlockedRewardsCount جاهزة'
                                    : '$unlockedRewardsCount ready',
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w900,
                                  color: AppColors.success,
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
              ),

              // 2. Hero Summary Card
              if (cfg.showSummaryCard)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 20),
                    child: _LoyaltySummaryBanner(
                      cfg: cfg,
                      totalCups: totalCupsCollected,
                      unlockedCount: unlockedRewardsCount,
                      isArabic: isArabic,
                      palette: palette,
                    ),
                  ),
                ),

              // 3. Filter Pills
              if (cfg.showFilterBar)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 16, 20, 14),
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: [
                          _buildFilterChip(
                            id: 'all',
                            label: isArabic ? 'جميع المقاهي' : 'All Cafés',
                            palette: palette,
                          ),
                          const SizedBox(width: 8),
                          _buildFilterChip(
                            id: 'near_reward',
                            label: isArabic
                                ? 'الأقرب للمكافأة ⚡'
                                : 'Closest to Reward ⚡',
                            palette: palette,
                          ),
                          const SizedBox(width: 8),
                          _buildFilterChip(
                            id: 'favorites',
                            label: isArabic ? 'المفضلة ❤️' : 'Favorites ❤️',
                            palette: palette,
                          ),
                        ],
                      ),
                    ),
                  ),
                )
              else
                const SliverToBoxAdapter(child: SizedBox(height: 16)),

              // 4. Empty state OR Lazy Virtualized Loyalty Cards List
              if (filteredCards.isEmpty)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 24,
                      vertical: 40,
                    ),
                    child: Center(
                      child: Column(
                        children: [
                          Icon(
                            _selectedFilter == 'favorites'
                                ? Icons.favorite_border_rounded
                                : Icons.card_giftcard_rounded,
                            size: 46,
                            color: palette.primary.withValues(alpha: 0.4),
                          ),
                          const SizedBox(height: 12),
                          Text(
                            _selectedFilter == 'favorites'
                                ? (!appState.isCustomer
                                    ? (isArabic
                                        ? 'سجّل دخولك لحفظ ومشاهدة مقاهيك المفضلة'
                                        : 'Sign in to view your favorite cafés')
                                    : (isArabic
                                        ? 'لم تقم بإضافة مقاهٍ للمفضلة بعد'
                                        : 'No favorite cafés added yet'))
                                : (!appState.isCustomer
                                    ? (isArabic
                                        ? 'سجّل دخولك لجمع الأختام ومتابعة بطاقات الولاء والمكافآت'
                                        : 'Sign in to collect stamps and track your loyalty rewards')
                                    : (isArabic
                                        ? 'ابدأ أول طلب لك من أي كافيه شريك لتظهر بطاقة ولائك هنا'
                                        : 'Place your first order at a partner café to start collecting stamps')),
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 13.5,
                              color: palette.textMuted,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          if (!appState.isCustomer) ...[
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed: () {
                                appState.exitGuestMode();
                                Navigator.of(context)
                                    .popUntil((route) => route.isFirst);
                              },
                              icon: const Icon(Icons.login_rounded, size: 18),
                              label: Text(
                                isArabic
                                    ? 'تسجيل الدخول / إنشاء حساب'
                                    : 'Sign In / Create Account',
                              ),
                              style: FilledButton.styleFrom(
                                backgroundColor: palette.primary,
                                foregroundColor: palette.onPrimary,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 18,
                                  vertical: 11,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(14),
                                ),
                              ),
                            ),
                          ] else if (_selectedFilter != 'all') ...[
                            const SizedBox(height: 14),
                            OutlinedButton.icon(
                              onPressed: () =>
                                  setState(() => _selectedFilter = 'all'),
                              icon: const Icon(Icons.refresh_rounded, size: 16),
                              label: Text(
                                isArabic ? 'عرض جميع المقاهي' : 'Show all cafés',
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                )
              else
                ResponsiveLayout.adaptiveSliverList<CustomerLoyaltyCard>(
                  context: context,
                  items: filteredCards,
                  itemBuilder: (context, card) {
                    final cafe = cafeById[card.cafeId];
                    return _LoyaltyCardTile(
                      card: card,
                      cafe: cafe,
                      cfg: cfg,
                      isArabic: isArabic,
                      palette: palette,
                      isOpening: _openingCafeId == card.cafeId,
                      onActionTap: () =>
                          _openCafeOrCart(appState, card, cafe, isArabic),
                    );
                  },
                ),

              // 5. Dynamic Rules Box ("How It Works")
              if (cfg.showHowItWorks)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(20, 6, 20, 0),
                    child: _HowLoyaltyWorksBox(
                      cfg: cfg,
                      isArabic: isArabic,
                      palette: palette,
                    ),
                  ),
                ),

              SliverToBoxAdapter(child: SizedBox(height: bottomInset)),
            ],
          ),
          ),
        ),
      ),
    );
  }

  Widget _buildFilterChip({
    required String id,
    required String label,
    required AppPalette palette,
  }) {
    final isSelected = _selectedFilter == id;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: () => setState(() => _selectedFilter = id),
        borderRadius: BorderRadius.circular(20),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
          decoration: BoxDecoration(
            color: isSelected ? palette.primary : palette.surface,
            borderRadius: BorderRadius.circular(20),
            border: Border.all(
              color: isSelected ? palette.primary : palette.border,
            ),
            boxShadow: isSelected
                ? [
                    BoxShadow(
                      color: palette.primary.withValues(alpha: 0.25),
                      blurRadius: 8,
                      offset: const Offset(0, 3),
                    ),
                  ]
                : null,
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w800,
              color: isSelected ? Colors.white : palette.textMain,
            ),
          ),
        ),
      ),
    );
  }
}

class _LoyaltySummaryBanner extends StatelessWidget {
  final RewardsScreenConfig cfg;
  final int totalCups;
  final int unlockedCount;
  final bool isArabic;
  final AppPalette palette;

  const _LoyaltySummaryBanner({
    required this.cfg,
    required this.totalCups,
    required this.unlockedCount,
    required this.isArabic,
    required this.palette,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          colors: [palette.primaryDeep, palette.primary],
          begin: Alignment.topRight,
          end: Alignment.bottomLeft,
        ),
        borderRadius: BorderRadius.circular(22),
        boxShadow: [
          BoxShadow(
            color: palette.primaryDeep.withValues(alpha: 0.25),
            blurRadius: 16,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.18),
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Text(
                    isArabic ? cfg.bannerBadgeAr : cfg.bannerBadgeEn,
                    style: const TextStyle(
                      fontSize: 10.5,
                      color: Colors.white,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                Text(
                  isArabic ? cfg.bannerTitleAr : cfg.bannerTitleEn,
                  style: const TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w900,
                    color: Colors.white,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  isArabic ? cfg.bannerSubtitleAr : cfg.bannerSubtitleEn,
                  style: TextStyle(
                    fontSize: 11.5,
                    color: Colors.white.withValues(alpha: 0.85),
                    height: 1.35,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(
                color: Colors.white.withValues(alpha: 0.28),
              ),
            ),
            child: Column(
              children: [
                Icon(
                  unlockedCount > 0
                      ? Icons.card_giftcard_rounded
                      : Icons.coffee_rounded,
                  color: Colors.white,
                  size: 24,
                ),
                const SizedBox(height: 4),
                Text(
                  '$totalCups',
                  style: const TextStyle(
                    fontSize: 21,
                    fontWeight: FontWeight.w900,
                    color: Colors.white,
                  ),
                ),
                Text(
                  isArabic ? 'أختام مسجلة' : 'Total Stamps',
                  style: const TextStyle(
                    fontSize: 10,
                    color: Colors.white70,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _LoyaltyCardTile extends StatelessWidget {
  final CustomerLoyaltyCard card;
  final Cafe? cafe;
  final RewardsScreenConfig cfg;
  final bool isArabic;
  final AppPalette palette;
  final bool isOpening;
  final VoidCallback onActionTap;

  const _LoyaltyCardTile({
    required this.card,
    required this.cafe,
    required this.cfg,
    required this.isArabic,
    required this.palette,
    this.isOpening = false,
    required this.onActionTap,
  });

  @override
  Widget build(BuildContext context) {
    final program = card.program;
    final unlocked = card.isRewardUnlocked;
    final accentColor = unlocked ? AppColors.success : palette.primary;
    final cafeLogo = cafe?.logo?.trim() ?? '';
    final cafeCover = cafe?.image?.trim() ?? '';
    final cafeThumb = cafeLogo.isNotEmpty
        ? cafeLogo
        : (cafeCover.isNotEmpty ? cafeCover : '');

    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: unlocked
              ? AppColors.success.withValues(alpha: 0.45)
              : palette.border,
          width: unlocked ? 1.4 : 1,
        ),
        boxShadow: [
          BoxShadow(
            color: (unlocked ? AppColors.success : palette.primaryDeep)
                .withValues(alpha: 0.06),
            blurRadius: 12,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // 1. Cafe Header & Count Pill
          Row(
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: palette.surfaceAlt,
                  borderRadius: BorderRadius.circular(14),
                ),
                clipBehavior: Clip.antiAlias,
                child: cafeThumb.isNotEmpty
                    ? CachedAppImage(
                        imageUrl: cafeThumb,
                        fit: BoxFit.cover,
                        cacheWidth: 160,
                        cacheHeight: 160,
                        fallbackBuilder: (_) => Center(
                          child: Icon(
                            Icons.coffee_rounded,
                            color: palette.primary,
                            size: 22,
                          ),
                        ),
                      )
                    : Center(
                        child: Icon(
                          Icons.coffee_rounded,
                          color: palette.primary,
                          size: 22,
                        ),
                      ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      card.localizedCafeName(isArabic),
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w900,
                        color: palette.textMain,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    Builder(
                      builder: (_) {
                        final loc = cafe?.location.isNotEmpty == true
                            ? cafe!.location
                            : card.location;
                        final dist = cafe?.distance ?? '';
                        final subtitle = [loc, dist]
                            .where((s) => s.trim().isNotEmpty)
                            .join(' • ');
                        if (subtitle.isEmpty) return const SizedBox.shrink();
                        return Padding(
                          padding: const EdgeInsets.only(top: 2),
                          child: Text(
                            subtitle,
                            style: TextStyle(
                              fontSize: 11,
                              color: palette.textMuted,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        );
                      },
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Flexible(
                flex: 0,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 130),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                    decoration: BoxDecoration(
                      color: unlocked
                          ? AppColors.success.withValues(alpha: 0.14)
                          : palette.background,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(
                        color: unlocked
                            ? AppColors.success.withValues(alpha: 0.35)
                            : palette.border,
                      ),
                    ),
                    child: Text(
                      '${card.progressCups} / ${card.requiredOrders} ${isArabic ? 'أختام' : 'stamps'}',
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w900,
                        color: unlocked ? AppColors.success : palette.textMain,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ),
            ],
          ),

          const SizedBox(height: 12),

          // 2. Real Loyalty Program Reward Pill
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: palette.background,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: palette.border),
            ),
            child: Row(
              children: [
                Icon(Icons.workspace_premium_rounded, size: 17, color: accentColor),
                const SizedBox(width: 8),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        program.localizedTitle(isArabic),
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w800,
                          color: palette.textMain,
                        ),
                      ),
                      if (program.minSpend > 0)
                        Text(
                          isArabic
                              ? 'الحد الأدنى للاستبدال: ${program.minSpend.toStringAsFixed(0)} ج.م'
                              : 'Min spend to redeem: ${program.minSpend.toStringAsFixed(0)} EGP',
                          style: TextStyle(
                            fontSize: 10.5,
                            color: palette.textMuted,
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Flexible(
                  flex: 0,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 110),
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: accentColor.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        program.rewardBadge(isArabic),
                        style: TextStyle(
                          fontSize: 10.5,
                          fontWeight: FontWeight.w900,
                          color: accentColor,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),

          const SizedBox(height: 12),

          // 3. Overflow-Safe Wrap Stamp Circles (Supports 2..30 stamps cleanly)
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            decoration: BoxDecoration(
              color: palette.background,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: palette.border),
            ),
            child: Wrap(
              alignment: WrapAlignment.center,
              spacing: 10,
              runSpacing: 10,
              children: List.generate(card.requiredOrders, (index) {
                final isFilled = index < card.progressCups;
                final isRewardSlot = index == card.requiredOrders - 1;
                return Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 34,
                      height: 34,
                      decoration: BoxDecoration(
                        color: isFilled
                            ? accentColor
                            : (isRewardSlot
                                ? AppColors.caramelAccent.withValues(alpha: 0.14)
                                : palette.surface),
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: isFilled
                              ? accentColor
                              : (isRewardSlot
                                  ? AppColors.caramelAccent
                                  : palette.border),
                          width: 1.4,
                        ),
                      ),
                      child: Center(
                        child: isFilled
                            ? Icon(
                                isRewardSlot
                                    ? Icons.card_giftcard_rounded
                                    : Icons.check_rounded,
                                color: Colors.white,
                                size: 17,
                              )
                            : (isRewardSlot
                                ? const Icon(
                                    Icons.card_giftcard_rounded,
                                    color: AppColors.caramelAccent,
                                    size: 16,
                                  )
                                : Icon(
                                    Icons.coffee_rounded,
                                    color: palette.textMuted.withValues(alpha: 0.45),
                                    size: 16,
                                  )),
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      '${index + 1}',
                      style: TextStyle(
                        fontSize: 9.5,
                        fontWeight: FontWeight.bold,
                        color: isFilled ? accentColor : palette.textMuted,
                      ),
                    ),
                  ],
                );
              }),
            ),
          ),

          const SizedBox(height: 12),

          // 4. Status Banner + CTA
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: unlocked
                  ? AppColors.success.withValues(alpha: 0.1)
                  : palette.accent.withValues(alpha: 0.08),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Row(
              children: [
                Icon(
                  unlocked
                      ? Icons.celebration_rounded
                      : Icons.local_fire_department_rounded,
                  size: 17,
                  color: unlocked ? AppColors.success : palette.accent,
                ),
                const SizedBox(width: 7),
                Expanded(
                  child: Text(
                    unlocked
                        ? (isArabic
                            ? 'مكافأتك جاهزة الآن! اطلب واستبدلها من السلة لتبدأ دورة جديدة فوراً 🎉'
                            : 'Reward unlocked! Order now & redeem in Cart to start a new cycle 🎉')
                        : (isArabic
                            ? 'فاضلك ${card.remainingCups} ${card.remainingCups == 1 ? 'ختم' : 'أختام'} على ${program.localizedTitle(true)}'
                            : '${card.remainingCups} more ${card.remainingCups == 1 ? 'stamp' : 'stamps'} to unlock ${program.localizedTitle(false)}'),
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w800,
                      color: unlocked ? AppColors.success : palette.textMain,
                    ),
                  ),
                ),
              ],
            ),
          ),

          const SizedBox(height: 12),

          if (program.localizedDescription(isArabic).trim().isNotEmpty) ...[
            Text(
              program.localizedDescription(isArabic),
              style: TextStyle(
                fontSize: 11.5,
                color: palette.textMuted,
                fontWeight: FontWeight.w600,
              ),
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
            ),
            const SizedBox(height: 10),
          ],

          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              onPressed: isOpening ? null : onActionTap,
              style: ElevatedButton.styleFrom(
                backgroundColor: unlocked ? AppColors.success : palette.primary,
                foregroundColor: Colors.white,
                disabledBackgroundColor:
                    (unlocked ? AppColors.success : palette.primary)
                        .withValues(alpha: 0.65),
                disabledForegroundColor: Colors.white,
                padding:
                    const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
                elevation: 0,
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (isOpening)
                    const SizedBox(
                      width: 14,
                      height: 14,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  else
                    Icon(
                      unlocked
                          ? Icons.redeem_rounded
                          : Icons.arrow_forward_ios_rounded,
                      size: 14,
                    ),
                  const SizedBox(width: 8),
                  Flexible(
                    child: Text(
                      unlocked && cfg.enableQuickRedeem
                          ? (isArabic ? cfg.redeemButtonAr : cfg.redeemButtonEn)
                          : (isArabic ? cfg.orderNowButtonAr : cfg.orderNowButtonEn),
                      style: const TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.bold,
                      ),
                      maxLines: 2,
                      textAlign: TextAlign.center,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _HowLoyaltyWorksBox extends StatelessWidget {
  final RewardsScreenConfig cfg;
  final bool isArabic;
  final AppPalette palette;

  const _HowLoyaltyWorksBox({
    required this.cfg,
    required this.isArabic,
    required this.palette,
  });

  @override
  Widget build(BuildContext context) {
    final rules = [
      (1, isArabic ? cfg.rule1Ar : cfg.rule1En),
      (2, isArabic ? cfg.rule2Ar : cfg.rule2En),
      (3, isArabic ? cfg.rule3Ar : cfg.rule3En),
    ].where((r) => r.$2.trim().isNotEmpty).toList();

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: palette.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: palette.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(Icons.info_outline_rounded, color: palette.primaryDeep, size: 19),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  isArabic ? cfg.howItWorksTitleAr : cfg.howItWorksTitleEn,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w900,
                    color: palette.textMain,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          for (var i = 0; i < rules.length; i++) ...[
            if (i > 0) const SizedBox(height: 10),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 22,
                  height: 22,
                  decoration: BoxDecoration(
                    color: palette.primary,
                    shape: BoxShape.circle,
                  ),
                  child: Center(
                    child: Text(
                      '${rules[i].$1}',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.bold,
                        color: Colors.white,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    rules[i].$2,
                    style: TextStyle(
                      fontSize: 12,
                      color: palette.textMuted,
                      height: 1.45,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
