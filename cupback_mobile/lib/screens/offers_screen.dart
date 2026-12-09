import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/models/app_config_model.dart';
import '../core/models/cafe.dart';
import '../core/models/cafe_offer.dart';
import '../core/state/app_state.dart';
import '../core/theme/app_palette.dart';
import '../core/theme/app_theme.dart';
import '../core/utils/fair_random_order.dart';
import '../core/widgets/cached_network_image_view.dart';
import '../core/widgets/pressable_scale.dart';
import '../core/widgets/responsive_layout.dart';
import 'cafe_details_screen.dart';
import 'nearby_offer_card.dart';
import 'preferred_area_offers_screen.dart';

class OffersScreen extends StatefulWidget {
  final int visitToken;

  const OffersScreen({super.key, this.visitToken = 0});

  @override
  State<OffersScreen> createState() => _OffersScreenState();
}

class _OffersScreenState extends State<OffersScreen> {
  final FairRandomOrder _offerRandomOrder = FairRandomOrder();

  @override
  void didUpdateWidget(covariant OffersScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.visitToken != oldWidget.visitToken) {
      _offerRandomOrder.reset();
    }
  }

  void _openCafe(BuildContext context, Cafe cafe) {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => CafeDetailsScreen(cafe: cafe)),
    );
  }

  Future<void> _copyOfferCode(
    BuildContext context,
    String code,
    bool isArabic,
  ) async {
    await Clipboard.setData(ClipboardData(text: code));
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          isArabic ? 'تم نسخ كود الخصم: $code' : 'Promo code copied: $code',
        ),
        behavior: SnackBarBehavior.floating,
        duration: const Duration(seconds: 2),
      ),
    );
  }

  double _discountSortScore(CafeOffer offer) {
    switch (offer.discountType) {
      case OfferDiscountType.freeItem:
        return 100000;
      case OfferDiscountType.percentage:
        return offer.discountValue * 100;
      case OfferDiscountType.fixedAmount:
        return offer.discountValue;
    }
  }

  String _discountLabel(CafeOffer offer, bool isArabic) {
    switch (offer.discountType) {
      case OfferDiscountType.freeItem:
        return isArabic ? 'مشروب مجاني' : 'Free drink';
      case OfferDiscountType.percentage:
        return isArabic
            ? 'خصم ${offer.discountValue.toInt()}%'
            : '${offer.discountValue.toInt()}% off';
      case OfferDiscountType.fixedAmount:
        return isArabic
            ? 'خصم ${offer.discountValue.toInt()} ج.م'
            : 'EGP ${offer.discountValue.toInt()} off';
    }
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final palette = context.appPalette;
    final isArabic = appState.strings.isArabic;
    final offersConfig = appState.offersScreenConfig;
    final bottomInset = MediaQuery.paddingOf(context).bottom;

    final cafesById = {for (final cafe in appState.cafes) cafe.id: cafe};
    final eligibleOffers = appState.offers
        .where((offer) => offer.isActive && cafesById.containsKey(offer.cafeId))
        .toList();
    List<CafeOffer> arrangeTail(List<CafeOffer> list) {
      if (list.length <= 1) return list;
      if (offersConfig.autoSelectMode == 'latest') {
        return List<CafeOffer>.from(list)
          ..sort((a, b) => b.createdAt.compareTo(a.createdAt));
      }
      if (offersConfig.autoSelectMode == 'highest_discount') {
        return _offerRandomOrder.arrange(list, (o) => o.id)
          ..sort((a, b) {
            final diff = _discountSortScore(b).compareTo(_discountSortScore(a));
            if (diff != 0) return diff;
            return _offerRandomOrder
                .rankOf(a.id)
                .compareTo(_offerRandomOrder.rankOf(b.id));
          });
      }
      return _offerRandomOrder.arrange(list, (o) => o.id);
    }

    final activePins = offersConfig.activePinnedOfferIds;
    final List<CafeOffer> activeOffers;
    if (activePins.isNotEmpty) {
      final pinRank = <String, int>{
        for (var i = 0; i < activePins.length; i++) activePins[i]: i,
      };
      final pinned = <CafeOffer>[];
      final unpinned = <CafeOffer>[];
      for (final offer in eligibleOffers) {
        if (pinRank.containsKey(offer.id)) {
          pinned.add(offer);
        } else {
          unpinned.add(offer);
        }
      }
      if (pinned.length > 1) {
        pinned.sort((a, b) => pinRank[a.id]!.compareTo(pinRank[b.id]!));
      }
      activeOffers = [...pinned, ...arrangeTail(unpinned)];
    } else {
      activeOffers = arrangeTail(eligibleOffers);
    }

    final cappedOffers = activeOffers.length > offersConfig.maxOffers
        ? activeOffers.sublist(0, offersConfig.maxOffers)
        : activeOffers;
    final canShowLoadMore =
        appState.hasMorePublicOffers &&
        activeOffers.length < offersConfig.maxOffers;

    CafeOffer? featured;
    List<CafeOffer> remaining = cappedOffers;
    if (offersConfig.isFeaturedMode && cappedOffers.isNotEmpty) {
      final pinnedId = offersConfig.featuredOfferId;
      if (pinnedId != null && pinnedId.isNotEmpty) {
        featured = cappedOffers.where((o) => o.id == pinnedId).firstOrNull;
      }
      featured ??= cappedOffers.first;
      remaining = cappedOffers.where((o) => o.id != featured!.id).toList();
    }

    return Scaffold(
      appBar: AppBar(title: Text(offersConfig.pageTitle(isArabic))),
      body: RefreshIndicator(
        color: palette.primary,
        onRefresh: () async {
          if (mounted) setState(() => _offerRandomOrder.reset());
          await Future.wait([
            appState.refreshAppConfig(),
            appState.refreshPublicOffers(),
          ]);
        },
        child: ResponsiveLayout.centeredBody(
          maxWidth: 980,
          child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(
            parent: BouncingScrollPhysics(),
          ),
          slivers: [
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
              sliver: SliverList.list(
                children: [
                  if (offersConfig.showNearbyCard) const NearbyOfferCard(),
                  if (appState.isCustomer &&
                      offersConfig.showPreferredAreasCard) ...[
                    const SizedBox(height: 10),
                    _buildPreferredAreasCard(
                      context,
                      palette: palette,
                      isArabic: isArabic,
                      offersConfig: offersConfig,
                    ),
                    const SizedBox(height: 14),
                  ],
                  if (appState.isLoadingPublicOffers && cappedOffers.isEmpty)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 44),
                      child: Center(child: CircularProgressIndicator()),
                    )
                  else if (cappedOffers.isEmpty)
                    _buildEmptyState(
                      context,
                      isArabic,
                      loaded: appState.publicOffersLoaded,
                    )
                  else if (featured != null) ...[
                    _buildFeaturedOffer(
                      context,
                      offer: featured,
                      cafe: cafesById[featured.cafeId]!,
                      isArabic: isArabic,
                      offersConfig: offersConfig,
                    ),
                    if (remaining.isNotEmpty) ...[
                      const SizedBox(height: 24),
                      Text(
                        offersConfig.moreOffersTitle(isArabic),
                        style: Theme.of(context).textTheme.titleMedium?.copyWith(
                          color: palette.textMain,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                  ],
                ],
              ),
            ),
            if (remaining.isNotEmpty)
              ResponsiveLayout.adaptiveSliverList<CafeOffer>(
                context: context,
                items: remaining,
                bottomPadding: canShowLoadMore ? 16 : 114 + bottomInset,
                itemBuilder: (context, offer) {
                  final cafe = cafesById[offer.cafeId]!;
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: _buildCompactOffer(
                      context,
                      offer: offer,
                      cafe: cafe,
                      isArabic: isArabic,
                      showPromoCode: offersConfig.showPromoCode,
                    ),
                  );
                },
              ),
            if (canShowLoadMore)
              SliverPadding(
                padding: EdgeInsets.fromLTRB(20, 4, 20, 114 + bottomInset),
                sliver: SliverToBoxAdapter(
                  child: Center(
                    child: OutlinedButton.icon(
                      onPressed: appState.isLoadingMorePublicOffers
                          ? null
                          : appState.loadMorePublicOffers,
                      icon: appState.isLoadingMorePublicOffers
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.expand_more_rounded, size: 18),
                      label: Text(
                        isArabic ? 'عرض المزيد من العروض' : 'Load more offers',
                      ),
                    ),
                  ),
                ),
              )
            else if (remaining.isEmpty)
              SliverPadding(
                padding: EdgeInsets.only(bottom: 114 + bottomInset),
              ),
          ],
        ),
        ),
      ),
    );
  }

  Widget _buildPreferredAreasCard(
    BuildContext context, {
    required AppPalette palette,
    required bool isArabic,
    required OffersScreenConfig offersConfig,
  }) {
    return Card(
      color: palette.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: BorderSide(color: palette.border),
      ),
      child: ListTile(
        leading: Icon(Icons.place_rounded, color: palette.primary),
        title: Text(
          offersConfig.preferredAreasTitle(isArabic),
          style: TextStyle(
            fontWeight: FontWeight.w800,
            fontSize: 14,
            color: palette.textMain,
          ),
        ),
        subtitle: Text(
          offersConfig.preferredAreasSubtitle(isArabic),
          style: TextStyle(fontSize: 12, color: palette.textMuted),
        ),
        trailing: Icon(
          Icons.arrow_forward_ios_rounded,
          size: 16,
          color: palette.textMuted,
        ),
        onTap: () {
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => const PreferredAreaOffersScreen(),
            ),
          );
        },
      ),
    );
  }

  Widget _buildFeaturedOffer(
    BuildContext context, {
    required CafeOffer offer,
    required Cafe cafe,
    required bool isArabic,
    required OffersScreenConfig offersConfig,
  }) {
    final palette = context.appPalette;
    final radius = palette.borderRadius;
    final cafeImage = cafe.image?.isNotEmpty == true ? cafe.image : cafe.logo;
    final code = offer.code?.trim() ?? '';

    return PressableScale(
      onTap: () => _openCafe(context, cafe),
      child: Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          color: palette.surface,
          borderRadius: BorderRadius.circular(radius + 6),
          border: Border.all(color: palette.border),
          boxShadow: AppDecorations.softCardShadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            SizedBox(
              height: 190,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (cafeImage != null && cafeImage.isNotEmpty)
                    CachedAppImage(
                      imageUrl: cafeImage,
                      fit: BoxFit.cover,
                      cacheWidth: 900,
                      fallbackBuilder: _offerImageFallback,
                    )
                  else
                    _offerImageFallback(context),
                  DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [
                          Colors.black.withValues(alpha: .10),
                          Colors.transparent,
                          Colors.black.withValues(alpha: .55),
                        ],
                        stops: const [0, .48, 1],
                      ),
                    ),
                  ),
                  PositionedDirectional(
                    top: 14,
                    start: 14,
                    child: _offerTag(
                      context,
                      _discountLabel(offer, isArabic),
                    ),
                  ),
                  PositionedDirectional(
                    top: 14,
                    end: 14,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 9,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.black.withValues(alpha: .48),
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        offersConfig.featuredBadge(isArabic),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: Colors.white,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                  PositionedDirectional(
                    start: 16,
                    end: 16,
                    bottom: 14,
                    child: Text(
                      cafe.localizedName(isArabic),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w800,
                        shadows: const [
                          Shadow(blurRadius: 8, color: Colors.black54),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    offer.localizedTitle(isArabic),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                      color: palette.textMain,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  if (offer.localizedDescription(isArabic).trim().isNotEmpty) ...[
                    const SizedBox(height: 7),
                    Text(
                      offer.localizedDescription(isArabic),
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: palette.textMuted,
                        height: 1.5,
                      ),
                    ),
                  ],
                  if (offersConfig.showPromoCode && code.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    Align(
                      alignment: AlignmentDirectional.centerStart,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(8),
                        onTap: () => _copyOfferCode(context, code, isArabic),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 6,
                          ),
                          decoration: BoxDecoration(
                            color: palette.surfaceAlt,
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(color: palette.border),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                Icons.copy_rounded,
                                size: 14,
                                color: palette.primary,
                              ),
                              const SizedBox(width: 6),
                              Text(
                                isArabic ? 'كود: $code' : 'Code: $code',
                                style: Theme.of(context).textTheme.labelMedium
                                    ?.copyWith(
                                      color: palette.primary,
                                      fontWeight: FontWeight.w800,
                                    ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),
                  FilledButton.icon(
                    onPressed: () => _openCafe(context, cafe),
                    icon: const Icon(Icons.storefront_outlined, size: 18),
                    label: Text(offersConfig.openCafeButton(isArabic)),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildCompactOffer(
    BuildContext context, {
    required CafeOffer offer,
    required Cafe cafe,
    required bool isArabic,
    required bool showPromoCode,
  }) {
    final palette = context.appPalette;
    final radius = palette.borderRadius;
    final image = cafe.logo?.isNotEmpty == true ? cafe.logo : cafe.image;
    final code = offer.code?.trim() ?? '';

    return PressableScale(
      onTap: () => _openCafe(context, cafe),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: palette.surface,
          borderRadius: BorderRadius.circular(radius + 4),
          border: Border.all(color: palette.border),
          boxShadow: AppDecorations.softCardShadow,
        ),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(radius),
              child: SizedBox(
                width: 58,
                height: 58,
                child: image != null && image.isNotEmpty
                    ? CachedAppImage(
                        imageUrl: image,
                        fit: BoxFit.cover,
                        cacheWidth: 200,
                        fallbackBuilder: _offerImageFallback,
                      )
                    : _offerImageFallback(context),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    offer.localizedTitle(isArabic),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                      color: palette.textMain,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    cafe.localizedName(isArabic),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: palette.textMuted,
                    ),
                  ),
                  if (showPromoCode && code.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    GestureDetector(
                      onTap: () => _copyOfferCode(context, code, isArabic),
                      child: Text(
                        isArabic ? 'كود: $code' : 'Code: $code',
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: palette.primary,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(width: 8),
            _offerTag(context, _discountLabel(offer, isArabic)),
          ],
        ),
      ),
    );
  }

  Widget _offerTag(BuildContext context, String label) {
    final palette = context.appPalette;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(
        color: palette.secondary,
        borderRadius: BorderRadius.circular(context.appPalette.borderRadius),
      ),
      child: Text(
        label,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: palette.onSecondary,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }

  Widget _offerImageFallback(BuildContext context) => ColoredBox(
    color: context.appPalette.surfaceAlt,
    child: Center(
      child: Icon(
        Icons.local_cafe_outlined,
        size: 34,
        color: context.appPalette.secondary,
      ),
    ),
  );

  Widget _buildEmptyState(
    BuildContext context,
    bool isArabic, {
    required bool loaded,
  }) => Container(
    margin: const EdgeInsets.only(top: 10),
    padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 38),
    decoration: BoxDecoration(
      color: context.appPalette.surface,
      borderRadius: BorderRadius.circular(context.appPalette.borderRadius + 6),
      border: Border.all(color: context.appPalette.border),
    ),
    child: Column(
      children: [
        Icon(
          Icons.local_offer_outlined,
          size: 42,
          color: context.appPalette.secondary,
        ),
        const SizedBox(height: 12),
        Text(
          isArabic
              ? (loaded
                    ? 'مفيش عروض متاحة حالياً'
                    : 'تعذر تحميل العروض. اسحب لتحديث الصفحة.')
              : (loaded
                    ? 'No offers available right now'
                    : 'Offers could not load. Pull to refresh.'),
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.titleSmall?.copyWith(
            color: context.appPalette.textMain,
            fontWeight: FontWeight.w800,
          ),
        ),
      ],
    ),
  );
}
