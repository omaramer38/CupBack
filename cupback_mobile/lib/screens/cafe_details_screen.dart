import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import '../core/theme/app_colors.dart';
import '../core/theme/app_palette.dart';
import '../core/theme/app_theme.dart';
import '../core/state/app_state.dart';
import '../core/models/cafe.dart';
import '../core/models/cafe_review.dart';
import '../core/models/product.dart';
import '../core/models/cart_item.dart';
import '../core/widgets/fade_slide_transition.dart';
import '../core/widgets/pressable_scale.dart';
import '../core/widgets/bouncing_cart_badge.dart';
import '../core/widgets/cached_network_image_view.dart';
import '../core/widgets/rating_modal.dart';
import '../core/widgets/responsive_layout.dart';
import 'cart_screen.dart';
import 'product_details_screen.dart';

class CafeDetailsScreen extends StatefulWidget {
  final Cafe cafe;

  const CafeDetailsScreen({super.key, required this.cafe});

  @override
  State<CafeDetailsScreen> createState() => _CafeDetailsScreenState();
}

class _CafeDetailsScreenState extends State<CafeDetailsScreen> {
  bool _requestedCafeDetails = false;
  String? _selectedCategory;
  late final PageController _galleryPageController;
  int _currentGalleryIndex = 0;

  String _currencyLabel(bool isArabic) => isArabic ? 'ج.م' : 'EGP';

  Color _parseSafeColor(dynamic value, Color fallback) {
    final raw = value?.toString().trim();
    if (raw == null || raw.isEmpty) return fallback;
    final hex = raw.startsWith('#') ? raw.substring(1) : raw;
    if (!RegExp(r'^[0-9a-fA-F]{6}$').hasMatch(hex)) return fallback;
    return Color(int.parse('FF$hex', radix: 16));
  }

  Future<void> _refreshCafeOnly(AppState appState, String cafeId) async {
    await Future.wait([
      appState.loadCafeDetails(cafeId, refresh: true),
      appState.refreshPublicReviewsForCafe(cafeId),
      if (appState.isCustomer) appState.refreshCustomerLoyalty(notify: false),
    ]);
  }

  void _showOfferDetailsSheet(BuildContext context, Cafe cafe, bool isArabic) {
    final publicOffer = cafe.activePublicOffer;
    final title = publicOffer != null
        ? publicOffer.localizedTitle(isArabic)
        : cafe.activeOffer;
    final details = publicOffer != null
        ? publicOffer.localizedDescription(isArabic)
        : cafe.activeOfferDetails;
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (ctx) => Container(
        decoration: BoxDecoration(
          color: context.appPalette.surface,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
        ),
        padding: const EdgeInsets.fromLTRB(22, 16, 22, 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: context.appPalette.border,
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Icon(
                  Icons.local_offer_rounded,
                  color: context.appPalette.accent,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    title.isNotEmpty
                        ? title
                        : (isArabic ? 'عرض خاص' : 'Special Offer'),
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w900,
                      color: context.appPalette.textMain,
                    ),
                  ),
                ),
              ],
            ),
            if (details.trim().isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                details,
                style: TextStyle(
                  fontSize: 13,
                  color: context.appPalette.textMuted,
                  height: 1.45,
                ),
              ),
            ],
            if (publicOffer?.code != null &&
                publicOffer!.code!.trim().isNotEmpty) ...[
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: context.appPalette.surfaceAlt,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: context.appPalette.border),
                ),
                child: Text(
                  '${isArabic ? 'كود العرض:' : 'Code:'} ${publicOffer.code!}',
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w800,
                    color: context.appPalette.primary,
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _showReportReviewDialog(
    BuildContext context,
    AppState appState,
    String cafeId,
    CafeReview rev,
    bool isArabic,
  ) async {
    if (!appState.isCustomer) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'سجّل الدخول للإبلاغ عن أي تعليق غير لائق.'
                : 'Sign in to report inappropriate reviews.',
          ),
        ),
      );
      return;
    }
    String selectedReason = 'inappropriate';
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(isArabic ? 'الإبلاغ عن التقييم' : 'Report Review'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              for (final option in [
                (
                  key: 'inappropriate',
                  label: isArabic ? 'محتوى غير لائق' : 'Inappropriate content',
                ),
                (
                  key: 'spam',
                  label: isArabic ? 'إزعاج أو إعلان' : 'Spam / Advertising',
                ),
                (
                  key: 'fake',
                  label: isArabic ? 'تقييم مضلل' : 'Misleading review',
                ),
              ])
                ListTile(
                  dense: true,
                  leading: Icon(
                    selectedReason == option.key
                        ? Icons.radio_button_checked
                        : Icons.radio_button_off,
                    color: selectedReason == option.key
                        ? context.appPalette.primary
                        : context.appPalette.textMuted,
                  ),
                  title: Text(option.label),
                  onTap: () => setDialogState(() => selectedReason = option.key),
                ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(isArabic ? 'إلغاء' : 'Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(isArabic ? 'إرسال البلاغ' : 'Submit Report'),
            ),
          ],
        ),
      ),
    );
    if (confirmed != true || !context.mounted) return;
    final ok = await appState.reportCafeReview(
      cafeId: cafeId,
      reviewId: rev.id,
      reason: selectedReason,
    );
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          ok
              ? (isArabic
                    ? 'تم استلام بلاغك للمراجعة. شكراً لمساعدتك.'
                    : 'Report received for moderation. Thank you.')
              : (isArabic
                    ? 'تعذر إرسال البلاغ الآن. حاول لاحقاً.'
                    : 'Could not send report right now.'),
        ),
      ),
    );
  }

  Widget _buildVisualProductCard({
    required BuildContext context,
    required Product product,
    required Cafe cafe,
    required AppState appState,
    required bool isArabic,
    required bool featured,
    required Color cardSurface,
    required Color brandAccent,
    required Color mutedText,
    required bool showBadges,
    required bool showCalories,
    required bool showQuickAdd,
    required int index,
  }) {
    final productColor = brandAccent;
    final cartItem = appState.cart.firstWhere(
      (item) => item.product.id == product.id,
      orElse: () => CartItem(product: product, quantity: 0),
    );
    final inCart = cartItem.quantity > 0;

    void openProduct() {
      if (!product.isAvailable || !cafe.isOpen) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              !product.isAvailable
                  ? (isArabic ? 'الصنف غير متاح حالياً' : 'Item is unavailable')
                  : (isArabic
                        ? 'المقهى مغلق حالياً لاستقبال الطلبات'
                        : 'Cafe is closed right now'),
            ),
            backgroundColor: context.appPalette.textMain,
          ),
        );
        return;
      }
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => ProductDetailsScreen(product: product, cafe: cafe),
        ),
      );
    }

    return FadeSlideTransition(
      delay: Duration(milliseconds: 100 + (index * 25)),
      child: PressableScale(
        scaleFactor: 0.98,
        onTap: openProduct,
        child: Container(
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: product.isAvailable
                ? cardSurface
                : cardSurface.withValues(alpha: 0.75),
            borderRadius: BorderRadius.circular(
              featured
                  ? context.appPalette.borderRadius + 6
                  : context.appPalette.borderRadius,
            ),
            border: Border.all(
              color: brandAccent.withValues(alpha: 0.2),
              width: 1,
            ),
            boxShadow: product.isAvailable
                ? AppDecorations.softCardShadow
                : null,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SizedBox(
                height: featured ? 128 : 92,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    if (product.image != null && product.image!.isNotEmpty)
                      CachedAppImage(
                        imageUrl: product.image!,
                        fit: BoxFit.cover,
                        cacheWidth: 600,
                        fallbackBuilder: (context) =>
                            _productImageFallback(context),
                      )
                    else
                      _productImageFallback(context),
                    if (!product.isAvailable)
                      ColoredBox(color: Colors.black.withValues(alpha: 0.35)),
                    if (showBadges && product.customBadge.trim().isNotEmpty)
                      Positioned(
                        top: 7,
                        right: 7,
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 4,
                          ),
                          decoration: BoxDecoration(
                            color: brandAccent,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            isArabic
                                ? product.customBadge
                                : (product.customBadgeEn.isEmpty
                                      ? product.customBadge
                                      : product.customBadgeEn),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: Colors.white,
                              fontSize: 9,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.all(9),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        product.localizedName(isArabic),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: featured ? 14 : 12,
                          fontWeight: FontWeight.w800,
                          color: product.isAvailable
                              ? productColor
                              : mutedText,
                        ),
                      ),
                      if (showCalories && product.calories.isNotEmpty) ...[
                        const SizedBox(height: 3),
                        Text(
                          '🔥 ${product.calories}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 9, color: mutedText),
                        ),
                      ],
                      const SizedBox(height: 3),
                      Text(
                        product.localizedDescription(isArabic),
                        maxLines: featured ? 2 : 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 10,
                          color: mutedText,
                          height: 1.25,
                        ),
                      ),
                      if (product.hasSizes &&
                          product.sizeOptions.length > 1) ...[
                        const SizedBox(height: 4),
                        Text(
                          product.sizeOptions
                              .map(
                                (option) =>
                                    isArabic ? option.name : option.nameEn,
                              )
                              .join(' / '),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 9,
                            color: mutedText,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                      const Spacer(),
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              product.hasActiveProductDiscount
                                  ? '${product.discountedPrice.toStringAsFixed(2)} ${_currencyLabel(isArabic)}'
                                  : '${product.price.toStringAsFixed(0)} ${_currencyLabel(isArabic)}',
                              maxLines: 1,
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w900,
                                color: productColor,
                              ),
                            ),
                          ),
                          if (product.hasActiveProductDiscount)
                            Padding(
                              padding: const EdgeInsetsDirectional.only(start: 6),
                              child: Text(
                                '${product.price.toStringAsFixed(0)} ${_currencyLabel(isArabic)}',
                                style: TextStyle(fontSize: 10, color: mutedText, decoration: TextDecoration.lineThrough),
                              ),
                            ),
                          if (!product.isAvailable)
                            Text(
                              isArabic ? 'غير متاح' : 'Unavailable',
                              style: TextStyle(fontSize: 9, color: mutedText),
                            )
                          else if (inCart)
                            Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                _cartStepButton(
                                  Icons.remove,
                                  () => appState.updateCartQuantity(
                                    product.id,
                                    -1,
                                  ),
                                  brandAccent,
                                ),
                                Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 5,
                                  ),
                                  child: Text(
                                    '${cartItem.quantity}',
                                    style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                                _cartStepButton(
                                  Icons.add,
                                  () => appState.updateCartQuantity(
                                    product.id,
                                    1,
                                  ),
                                  brandAccent,
                                ),
                              ],
                            )
                          else if (showQuickAdd)
                            IconButton.filled(
                              visualDensity: VisualDensity.compact,
                              onPressed: openProduct,
                              style: IconButton.styleFrom(
                                backgroundColor: brandAccent,
                                foregroundColor: Colors.white,
                              ),
                              icon: Icon(Icons.add, size: 17),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _productImageFallback(BuildContext context) => ColoredBox(
    color: context.appPalette.surfaceAlt,
    child: Center(
      child: Icon(
        Icons.coffee_rounded,
        color: context.appPalette.textMain,
        size: 30,
      ),
    ),
  );

  Widget _cartStepButton(IconData icon, VoidCallback onPressed, Color accent) =>
      IconButton(
        visualDensity: VisualDensity.compact,
        constraints: const BoxConstraints.tightFor(width: 28, height: 28),
        padding: EdgeInsets.zero,
        onPressed: onPressed,
        style: IconButton.styleFrom(
          backgroundColor: accent.withValues(alpha: 0.12),
          foregroundColor: accent,
        ),
        icon: Icon(icon, size: 15),
      );

  @override
  void initState() {
    super.initState();
    _galleryPageController = PageController(viewportFraction: 0.88);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_requestedCafeDetails) return;
    _requestedCafeDetails = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        final appState = AppStateScope.of(context);
        appState.loadCafeDetails(widget.cafe.id);
        appState.refreshPublicReviewsForCafe(widget.cafe.id);
      }
    });
  }

  @override
  void dispose() {
    _galleryPageController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final strings = appState.strings;
    final isArabic = strings.isArabic;
    final cafe = appState.cafes.firstWhere(
      (c) => c.id == widget.cafe.id,
      orElse: () => widget.cafe,
    );
    final gallery = cafe.gallery;
    final reviews = appState.getReviewsForCafe(cafe.id);

    final isFav = appState.isFavorite(cafe.id);
    final loyaltyCard = appState.getLoyaltyCardForCafe(cafe.id);
    final orderCount = loyaltyCard?.currentStamps ?? appState.getOrdersCountForCafe(cafe.id);
    final requiredOrders = loyaltyCard?.requiredOrders ??
        (cafe.primaryLoyalty?.requiredOrders ?? cafe.requiredOrdersForReward).clamp(2, 30);
    final remainingOrders = loyaltyCard?.remainingCups ?? appState.getRemainingOrdersForReward(cafe.id);
    final progressCups = loyaltyCard?.progressCups ??
        (orderCount >= requiredOrders ? requiredOrders : orderCount);
    final isLoyaltyUnlocked = orderCount >= requiredOrders || remainingOrders == 0;

    // Filter categories from menu (category key stays Arabic ID while chip label localizes cleanly)
    final categoryItems = <({String? key, String label})>[
      (key: null, label: isArabic ? 'الكل' : 'All'),
    ];
    final seenCatKeys = <String>{};
    for (final p in cafe.menu) {
      if (p.category.trim().isNotEmpty && seenCatKeys.add(p.category)) {
        categoryItems.add((key: p.category, label: p.localizedCategory(isArabic)));
      }
    }
    final filteredMenu = _selectedCategory == null
        ? cafe.menu
        : cafe.menu.where((p) => p.category == _selectedCategory).toList();

    // All theme colors & typography are unified globally by Platform Admin, while owner controls layout & content.
    final inheritedTheme = Theme.of(context);
    final brand = cafe.branding;
    final rawLayout = brand['menuLayout']?.toString().trim() ?? 'grid';
    final menuLayout =
        (rawLayout == 'list' || rawLayout == 'cards' || rawLayout == 'grid')
        ? rawLayout
        : 'grid';
    final showBadges = brand['showBadges'] != false;
    final showCalories = brand['showCalories'] != false;
    final showQuickAdd = brand['showQuickAdd'] != false;
    final showRating = brand['showRating'] != false;
    final brandPrimary = inheritedTheme.colorScheme.primary;
    final brandAccent = inheritedTheme.colorScheme.secondary;
    final pageSurface = inheritedTheme.scaffoldBackgroundColor;
    final cardSurface = inheritedTheme.cardTheme.color ?? inheritedTheme.colorScheme.surface;
    final mainText = inheritedTheme.colorScheme.onSurface;
    final mutedText = inheritedTheme.textTheme.bodySmall?.color ?? AppColors.coffeeMuted;
    final cafeRadius = context.appPalette.borderRadius;
    final pageInset = ResponsiveLayout.horizontalInset(
      context,
      minPadding: 20,
      maxContentWidth: 920,
    );
    final cafePalette = AppPalette.fromTokens(
      primary: brandPrimary,
      secondary: brandAccent,
      accent: brandAccent,
      surface: cardSurface,
      background: pageSurface,
      textMain: mainText,
      textMuted: mutedText,
      borderRadius: cafeRadius,
    );
    final cafeShape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(cafeRadius),
    );
    final defaultCafeFont = isArabic
        ? GoogleFonts.tajawal().fontFamily!
        : GoogleFonts.lato().fontFamily!;
    ThemeData cafeTheme = inheritedTheme.copyWith(
      primaryColor: brandPrimary,
      scaffoldBackgroundColor: pageSurface,
      cardTheme: inheritedTheme.cardTheme.copyWith(
        color: cardSurface,
        shape: cafeShape,
      ),
      iconTheme: IconThemeData(color: brandPrimary),
      colorScheme: inheritedTheme.colorScheme.copyWith(
        primary: brandPrimary,
        onPrimary: cafePalette.onPrimary,
        primaryContainer: Color.lerp(brandPrimary, cardSurface, 0.22),
        onPrimaryContainer: cafePalette.onPrimary,
        secondary: brandAccent,
        onSecondary: cafePalette.onSecondary,
        tertiary: brandAccent,
        onTertiary: cafePalette.onAccent,
        surface: cardSurface,
        onSurface: mainText,
        onSurfaceVariant: mutedText,
        outline: cafePalette.border,
        outlineVariant: cafePalette.border.withValues(alpha: 0.65),
      ),
      appBarTheme: inheritedTheme.appBarTheme.copyWith(
        backgroundColor: brandPrimary,
        foregroundColor: Colors.white,
        iconTheme: const IconThemeData(color: Colors.white),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: brandPrimary,
          foregroundColor: cafePalette.onPrimary,
          shape: cafeShape,
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: brandPrimary,
          foregroundColor: cafePalette.onPrimary,
          shape: cafeShape,
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: brandPrimary,
          shape: cafeShape,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: brandPrimary,
          side: BorderSide(color: brandPrimary.withValues(alpha: 0.45)),
          shape: cafeShape,
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: cardSurface,
        labelStyle: TextStyle(color: mutedText, fontFamily: defaultCafeFont),
        hintStyle: TextStyle(color: mutedText, fontFamily: defaultCafeFont),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(cafeRadius),
          borderSide: BorderSide(color: cafePalette.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(cafeRadius),
          borderSide: BorderSide(color: brandPrimary, width: 1.5),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: pageSurface,
        selectedColor: brandAccent.withValues(alpha: 0.2),
        side: BorderSide(color: cafePalette.border),
        labelStyle: TextStyle(color: mainText, fontFamily: defaultCafeFont),
        secondaryLabelStyle: TextStyle(
          color: brandPrimary,
          fontFamily: defaultCafeFont,
        ),
      ),
      dividerTheme: inheritedTheme.dividerTheme.copyWith(
        color: mutedText.withValues(alpha: 0.24),
      ),
      textTheme: inheritedTheme.textTheme.apply(
        fontFamily: defaultCafeFont,
        bodyColor: mainText,
        displayColor: mainText,
      ),
      extensions: <ThemeExtension<dynamic>>[cafePalette],
    );

    final announcement = brand['announcement'] is Map
        ? Map<String, dynamic>.from(brand['announcement'] as Map)
        : const <String, dynamic>{};
    final announcementEnabled = announcement['enabled'] == true;
    final announcementText = isArabic
        ? (announcement['text']?.toString().trim() ?? '')
        : (announcement['textEn']?.toString().trim().isNotEmpty == true
              ? announcement['textEn']!.toString().trim()
              : (announcement['text']?.toString().trim() ?? ''));
    final workingHoursMap = brand['workingHours'] is Map
        ? Map<String, dynamic>.from(brand['workingHours'] as Map)
        : const <String, dynamic>{};
    final workingHoursText = isArabic
        ? (workingHoursMap['ar']?.toString().trim() ?? '')
        : (workingHoursMap['en']?.toString().trim().isNotEmpty == true
              ? workingHoursMap['en']!.toString().trim()
              : (workingHoursMap['ar']?.toString().trim() ?? ''));
    final taglineText = isArabic
        ? (brand['tagline']?.toString().trim() ??
              brand['taglineAr']?.toString().trim() ??
              '')
        : (brand['taglineEn']?.toString().trim().isNotEmpty == true
              ? brand['taglineEn']!.toString().trim()
              : (brand['tagline']?.toString().trim() ?? ''));
    final ownerBadges = showBadges && brand['badges'] is List
        ? (brand['badges'] as List)
              .whereType<Map>()
              .map((b) => Map<String, dynamic>.from(b))
              .where(
                (b) =>
                    b['enabled'] != false &&
                    (b['text']?.toString().trim().isNotEmpty == true),
              )
              .toList(growable: false)
        : const <Map<String, dynamic>>[];
    final coverOverlayOpacity =
        ((brand['coverOverlayOpacity'] as num?)?.toDouble() ?? 0.55).clamp(
          0.25,
          0.85,
        );

    return Theme(
      data: cafeTheme,
      child: Scaffold(
        backgroundColor: pageSurface,
        body: Stack(
          children: [
            RefreshIndicator(
              onRefresh: () => _refreshCafeOnly(appState, cafe.id),
              color: brandAccent,
              backgroundColor: cardSurface,
              child: CustomScrollView(
                physics: const AlwaysScrollableScrollPhysics(
                  parent: BouncingScrollPhysics(),
                ),
                slivers: [
                  // 1. Cover & App Bar with Hero Image
                  SliverAppBar(
                    expandedHeight: 205,
                    pinned: true,
                    backgroundColor: brandPrimary,
                    elevation: 0,
                    leading: Padding(
                      padding: const EdgeInsets.all(8.0),
                      child: PressableScale(
                        scaleFactor: 0.90,
                        onTap: () => Navigator.pop(context),
                        child: CircleAvatar(
                          backgroundColor: Colors.black.withValues(alpha: 0.5),
                          child: const Icon(
                            Icons.arrow_back_rounded,
                            color: Colors.white,
                            size: 20,
                          ),
                        ),
                      ),
                    ),
                    actions: [
                      Padding(
                        padding: const EdgeInsets.all(8.0),
                        child: PressableScale(
                          scaleFactor: 0.90,
                          onTap: () {
                            final toggled = appState.toggleFavorite(cafe.id);
                            if (!toggled) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(
                                    isArabic
                                        ? 'سجّل الدخول لحفظ الكافيه في المفضلة.'
                                        : 'Sign in to save cafés to favorites.',
                                  ),
                                  behavior: SnackBarBehavior.floating,
                                ),
                              );
                              return;
                            }
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: Text(
                                  isFav
                                      ? (isArabic
                                            ? 'تمت إزالة الكافيه من المفضلة'
                                            : 'Removed from favorites')
                                      : (isArabic
                                            ? 'تمت إضافة الكافيه إلى المفضلة ❤️'
                                            : 'Added to favorites ❤️'),
                                ),
                                backgroundColor: context.appPalette.textMain,
                                duration: const Duration(seconds: 1),
                                behavior: SnackBarBehavior.floating,
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(12),
                                ),
                              ),
                            );
                          },
                          child: CircleAvatar(
                            backgroundColor: Colors.black.withValues(
                              alpha: 0.5,
                            ),
                            child: Icon(
                              isFav
                                  ? Icons.favorite_rounded
                                  : Icons.favorite_border_rounded,
                              color: isFav ? AppColors.error : Colors.white,
                              size: 20,
                            ),
                          ),
                        ),
                      ),
                    ],
                    flexibleSpace: FlexibleSpaceBar(
                      background: Stack(
                        fit: StackFit.expand,
                        children: [
                          if (cafe.image != null && cafe.image!.isNotEmpty)
                            CachedAppImage(
                              imageUrl: cafe.image!,
                              fit: BoxFit.cover,
                              cacheWidth: 1200,
                              fallbackBuilder: (context) => Container(
                                color: const Color(0xFF1B110B),
                                child: const Center(
                                  child: Icon(
                                    Icons.coffee_rounded,
                                    size: 60,
                                    color: Colors.white24,
                                  ),
                                ),
                              ),
                            )
                          else
                            Container(
                              decoration: const BoxDecoration(
                                gradient: LinearGradient(
                                  colors: [
                                    Color(0xFF1B110B),
                                    Color(0xFF3E2316),
                                  ],
                                  begin: Alignment.topLeft,
                                  end: Alignment.bottomRight,
                                ),
                              ),
                              child: Center(
                                child: Icon(
                                  Icons.coffee_rounded,
                                  size: 80,
                                  color: Colors.white.withValues(alpha: 0.15),
                                ),
                              ),
                            ),
                          Container(
                            decoration: BoxDecoration(
                              gradient: LinearGradient(
                                colors: [
                                  Colors.black.withValues(alpha: 0.2),
                                  Colors.black.withValues(
                                    alpha: coverOverlayOpacity,
                                  ),
                                ],
                                begin: Alignment.topCenter,
                                end: Alignment.bottomCenter,
                              ),
                            ),
                          ),
                          Positioned(
                            bottom: 16,
                            left: pageInset,
                            right: pageInset,
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                if (cafe.logo != null &&
                                    cafe.logo!.trim().isNotEmpty) ...[
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(12),
                                    child: Container(
                                      width: 48,
                                      height: 48,
                                      decoration: BoxDecoration(
                                        color: Colors.white.withValues(
                                          alpha: 0.14,
                                        ),
                                        border: Border.all(
                                          color: Colors.white.withValues(
                                            alpha: 0.35,
                                          ),
                                        ),
                                      ),
                                      child: CachedAppImage(
                                        imageUrl: cafe.logo!,
                                        fit: BoxFit.cover,
                                        cacheWidth: 160,
                                        fallbackBuilder: (_) => const Icon(
                                          Icons.storefront_rounded,
                                          color: Colors.white70,
                                        ),
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: 12),
                                ],
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        cafe.localizedName(isArabic),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: const TextStyle(
                                          color: Colors.white,
                                          fontSize: 22,
                                          fontWeight: FontWeight.w900,
                                        ),
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                        cafe.distance.trim().isNotEmpty &&
                                                cafe.location.trim().isNotEmpty
                                            ? '${cafe.location} • ${cafe.distance}'
                                            : cafe.location.trim().isNotEmpty
                                            ? cafe.location
                                            : cafe.distance,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          color: Colors.white.withValues(
                                            alpha: 0.88,
                                          ),
                                          fontSize: 12,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 4,
                                  ),
                                  decoration: BoxDecoration(
                                    color: cafe.isOpen
                                        ? AppColors.success
                                        : AppColors.error,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Text(
                                    cafe.isOpen
                                        ? (isArabic ? 'مفتوح الآن' : 'Open')
                                        : (isArabic ? 'مغلق' : 'Closed'),
                                    style: const TextStyle(
                                      color: Colors.white,
                                      fontSize: 11,
                                      fontWeight: FontWeight.bold,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),

                  if (announcementEnabled && announcementText.isNotEmpty)
                    SliverToBoxAdapter(
                      child: Padding(
                        padding: EdgeInsets.fromLTRB(
                          pageInset,
                          14,
                          pageInset,
                          0,
                        ),
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                          decoration: BoxDecoration(
                            color: _parseSafeColor(
                              announcement['bg'],
                              brandPrimary,
                            ),
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: Row(
                            children: [
                              const Icon(
                                Icons.campaign_rounded,
                                color: Colors.white,
                                size: 18,
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  announcementText,
                                  style: TextStyle(
                                    color: _parseSafeColor(
                                      announcement['color'],
                                      Colors.white,
                                    ),
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),

                  if (workingHoursText.isNotEmpty ||
                      taglineText.isNotEmpty ||
                      ownerBadges.isNotEmpty)
                    SliverToBoxAdapter(
                      child: Padding(
                        padding: EdgeInsets.fromLTRB(
                          pageInset,
                          12,
                          pageInset,
                          0,
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            if (taglineText.isNotEmpty)
                              Text(
                                taglineText,
                                style: TextStyle(
                                  fontSize: 12.5,
                                  color: mutedText,
                                  fontWeight: FontWeight.w600,
                                  height: 1.35,
                                ),
                              ),
                            if (workingHoursText.isNotEmpty) ...[
                              if (taglineText.isNotEmpty)
                                const SizedBox(height: 6),
                              Row(
                                children: [
                                  Icon(
                                    Icons.schedule_rounded,
                                    size: 14,
                                    color: brandAccent,
                                  ),
                                  const SizedBox(width: 5),
                                  Expanded(
                                    child: Text(
                                      workingHoursText,
                                      style: TextStyle(
                                        fontSize: 11.5,
                                        color: mainText,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ],
                            if (ownerBadges.isNotEmpty) ...[
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 6,
                                runSpacing: 6,
                                children: ownerBadges.take(4).map((b) {
                                  final label = isArabic
                                      ? (b['text']?.toString() ?? '')
                                      : (b['textEn']
                                                    ?.toString()
                                                    .trim()
                                                    .isNotEmpty ==
                                                true
                                            ? b['textEn']!.toString().trim()
                                            : (b['text']?.toString() ?? ''));
                                  final icon = b['icon']?.toString() ?? '';
                                  return Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 9,
                                      vertical: 4,
                                    ),
                                    decoration: BoxDecoration(
                                      color: cafePalette.surfaceAlt,
                                      borderRadius: BorderRadius.circular(10),
                                      border: Border.all(
                                        color: cafePalette.border,
                                      ),
                                    ),
                                    child: Text(
                                      icon.isNotEmpty ? '$icon $label' : label,
                                      style: TextStyle(
                                        fontSize: 10.5,
                                        fontWeight: FontWeight.w700,
                                        color: mainText,
                                      ),
                                    ),
                                  );
                                }).toList(growable: false),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),

                  // 2. Cafe-Specific Loyalty Status & Active Offer Card
                  SliverToBoxAdapter(
                    child: FadeSlideTransition(
                      delay: const Duration(milliseconds: 100),
                      child: Padding(
                        padding: EdgeInsets.fromLTRB(pageInset, 16, pageInset, 10),
                        child: Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: cardSurface,
                            borderRadius: BorderRadius.circular(22),
                            border: Border.all(
                              color: cafePalette.border,
                              width: 1,
                            ),
                            boxShadow: AppDecorations.softCardShadow,
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              // 2.1 Title and Collected Cups Pill
                              Row(
                                mainAxisAlignment:
                                    MainAxisAlignment.spaceBetween,
                                children: [
                                  Expanded(
                                    child: Row(
                                      children: [
                                        Container(
                                          padding: const EdgeInsets.all(7),
                                          decoration: BoxDecoration(
                                            color: brandAccent.withValues(
                                              alpha: 0.12,
                                            ),
                                            shape: BoxShape.circle,
                                          ),
                                          child: Icon(
                                            Icons.loyalty_rounded,
                                            color: brandAccent,
                                            size: 18,
                                          ),
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            isArabic
                                                ? 'بطاقة ولاء ${cafe.localizedName(true)}'
                                                : '${cafe.localizedName(false)} Loyalty',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: TextStyle(
                                              fontSize: 14,
                                              fontWeight: FontWeight.w900,
                                              color: mainText,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 9,
                                      vertical: 4,
                                    ),
                                    decoration: BoxDecoration(
                                      color: cafePalette.surfaceAlt,
                                      borderRadius: BorderRadius.circular(10),
                                      border: Border.all(
                                        color: cafePalette.border,
                                      ),
                                    ),
                                    child: Text(
                                      '$progressCups / $requiredOrders ${isArabic ? 'أكواب' : 'cups'}',
                                      style: TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w900,
                                        color: isLoyaltyUnlocked
                                            ? AppColors.success
                                            : mainText,
                                      ),
                                    ),
                                  ),
                                ],
                              ),

                              const SizedBox(height: 12),

                              // 2.2 Visual Stamp Cups Wrap (supports 2..30 cups without overflow)
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                  vertical: 9,
                                ),
                                decoration: BoxDecoration(
                                  color: cafePalette.surfaceAlt,
                                  borderRadius: BorderRadius.circular(14),
                                  border: Border.all(
                                    color: cafePalette.border,
                                  ),
                                ),
                                child: Wrap(
                                  alignment: WrapAlignment.center,
                                  spacing: 10,
                                  runSpacing: 8,
                                  children: List.generate(
                                    requiredOrders,
                                    (cupIdx) {
                                      final isFilled = cupIdx < progressCups;
                                      final isLastSlot =
                                          cupIdx == requiredOrders - 1;

                                      return Column(
                                        children: [
                                          Container(
                                            width: 36,
                                            height: 36,
                                            decoration: BoxDecoration(
                                              color: isFilled
                                                  ? context.appPalette.textMain
                                                  : (isLastSlot
                                                        ? const Color(
                                                            0xFFFFF3E0,
                                                          )
                                                        : Colors.white),
                                              shape: BoxShape.circle,
                                              border: Border.all(
                                                color: isFilled
                                                    ? context
                                                          .appPalette
                                                          .textMain
                                                    : (isLastSlot
                                                          ? AppColors
                                                                .caramelAccent
                                                          : const Color(
                                                              0xFFE2D7CB,
                                                            )),
                                                width: 1.5,
                                              ),
                                              boxShadow: isFilled
                                                  ? [
                                                      BoxShadow(
                                                        color: AppColors
                                                            .deepRoast
                                                            .withValues(
                                                              alpha: 0.15,
                                                            ),
                                                        blurRadius: 4,
                                                        offset: const Offset(
                                                          0,
                                                          2,
                                                        ),
                                                      ),
                                                    ]
                                                  : null,
                                            ),
                                            child: Center(
                                              child: isFilled
                                                  ? Icon(
                                                      Icons.check_rounded,
                                                      color: Colors.white,
                                                      size: 18,
                                                    )
                                                  : (isLastSlot
                                                        ? Icon(
                                                            Icons
                                                                .card_giftcard_rounded,
                                                            color: AppColors
                                                                .caramelAccent,
                                                            size: 16,
                                                          )
                                                        : Icon(
                                                            Icons
                                                                .coffee_rounded,
                                                            color: Color(
                                                              0xFFC7B8A8,
                                                            ),
                                                            size: 16,
                                                          )),
                                            ),
                                          ),
                                          const SizedBox(height: 3),
                                          Text(
                                            '${cupIdx + 1}',
                                            style: TextStyle(
                                              fontSize: 9.5,
                                              fontWeight: FontWeight.bold,
                                              color: isFilled
                                                  ? context.appPalette.textMain
                                                  : const Color(0xFFB0A296),
                                            ),
                                          ),
                                        ],
                                      );
                                    },
                                  ),
                                ),
                              ),

                              const SizedBox(height: 12),

                              // 2.3 Prominent Countdown Highlight (فاضلي كام كوب ع الخصم)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 9,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFFDF6EE),
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(
                                    color: context.appPalette.accent.withValues(
                                      alpha: 0.35,
                                    ),
                                  ),
                                ),
                                child: Row(
                                  children: [
                                    Icon(
                                      Icons.local_fire_department_rounded,
                                      color: context.appPalette.accent,
                                      size: 20,
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            isLoyaltyUnlocked
                                                ? (isArabic
                                                    ? 'مكافأتك جاهزة للاستبدال الآن من السلة 🎉'
                                                    : 'Your reward is unlocked and ready to redeem in Cart 🎉')
                                                : (isArabic
                                                    ? 'رصيدك $orderCount أختام • فاضلك $remainingOrders ${remainingOrders == 1 ? 'كوب' : (remainingOrders == 2 ? 'كوبين' : 'أكواب')} فقط!'
                                                    : '$orderCount stamps • Just $remainingOrders more ${remainingOrders == 1 ? 'cup' : 'cups'} left!'),
                                            style: TextStyle(
                                              fontSize: 12,
                                              fontWeight: FontWeight.w900,
                                              color: isLoyaltyUnlocked
                                                  ? AppColors.success
                                                  : context.appPalette.textMain,
                                            ),
                                          ),
                                          const SizedBox(height: 1),
                                          Text(
                                            () {
                                              if (loyaltyCard == null) {
                                                return isArabic
                                                    ? 'أكمل $requiredOrders أكواب لتستلم مكافأتك 🎁'
                                                    : 'Complete $requiredOrders cups to claim your reward 🎁';
                                              }
                                              final progTitle = loyaltyCard.program
                                                  .localizedTitle(isArabic)
                                                  .trim();
                                              final progBadge = loyaltyCard.program
                                                  .rewardBadge(isArabic)
                                                  .trim();
                                              final sameLabel =
                                                  progTitle.toLowerCase() ==
                                                      progBadge.toLowerCase() ||
                                                  progTitle.contains(progBadge);
                                              return sameLabel
                                                  ? loyaltyCard.program
                                                        .localizedDescription(
                                                          isArabic,
                                                        )
                                                  : '$progTitle • $progBadge';
                                            }(),
                                            style: TextStyle(
                                              fontSize: 10.5,
                                              color:
                                                  context.appPalette.textMuted,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                              ),

                              // 2.4 Active Offer snippet (Only shown when an active offer exists; clickable for details)
                              if (cafe.activePublicOffer != null ||
                                  cafe.activeOffer.trim().isNotEmpty) ...[
                                const SizedBox(height: 10),
                                InkWell(
                                  borderRadius: BorderRadius.circular(10),
                                  onTap: () =>
                                      _showOfferDetailsSheet(context, cafe, isArabic),
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 3,
                                    ),
                                    child: Row(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.center,
                                      children: [
                                        Icon(
                                          Icons.stars_rounded,
                                          color: context.appPalette.accent,
                                          size: 17,
                                        ),
                                        const SizedBox(width: 6),
                                        Expanded(
                                          child: Text(
                                            '${isArabic ? 'العرض الساري:' : 'Active Offer:'} ${cafe.activePublicOffer?.localizedTitle(isArabic) ?? cafe.activeOffer}',
                                            style: TextStyle(
                                              fontSize: 11.5,
                                              fontWeight: FontWeight.w800,
                                              color:
                                                  context.appPalette.textMain,
                                            ),
                                          ),
                                        ),
                                        Icon(
                                          Icons.chevron_right_rounded,
                                          size: 16,
                                          color: context.appPalette.textMuted,
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),

                  // 2.5 Animated Gallery Carousel (أجواء ومعرض صور الكافيه)
                  if (gallery.isNotEmpty)
                    SliverToBoxAdapter(
                      child: FadeSlideTransition(
                        delay: const Duration(milliseconds: 130),
                        child: Padding(
                          padding: const EdgeInsets.only(top: 8, bottom: 16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Padding(
                                padding: EdgeInsets.symmetric(
                                  horizontal: pageInset,
                                ),
                                child: Row(
                                  children: [
                                    Icon(
                                      Icons.photo_library_rounded,
                                      color: context.appPalette.accent,
                                      size: 18,
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        isArabic
                                            ? 'معرض صور وأجواء الكافيه'
                                            : 'Café Atmosphere & Gallery',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          fontSize: 14,
                                          fontWeight: FontWeight.w900,
                                          color: context.appPalette.textMain,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 10),
                              SizedBox(
                                height: ResponsiveLayout.isTablet(context) ? 230 : 175,
                                child: PageView.builder(
                                  controller: _galleryPageController,
                                  onPageChanged: (idx) {
                                    setState(() => _currentGalleryIndex = idx);
                                  },
                                  itemCount: gallery.length,
                                  itemBuilder: (context, index) {
                                    final isCurrent =
                                        index == _currentGalleryIndex;
                                    return AnimatedScale(
                                      scale: isCurrent ? 1.0 : 0.93,
                                      duration: const Duration(
                                        milliseconds: 280,
                                      ),
                                      curve: Curves.easeOutCubic,
                                      child: Container(
                                        decoration: BoxDecoration(
                                          borderRadius: BorderRadius.circular(
                                            18,
                                          ),
                                          boxShadow: [
                                            BoxShadow(
                                              color: Colors.black.withValues(
                                                alpha: isCurrent ? 0.14 : 0.06,
                                              ),
                                              blurRadius: isCurrent ? 10 : 4,
                                              offset: const Offset(0, 4),
                                            ),
                                          ],
                                        ),
                                        child: ClipRRect(
                                          borderRadius: BorderRadius.circular(
                                            18,
                                          ),
                                          child: Stack(
                                            fit: StackFit.expand,
                                            children: [
                                              CachedAppImage(
                                                imageUrl: gallery[index],
                                                fit: BoxFit.cover,
                                                cacheWidth: 1000,
                                                fallbackBuilder: (context) =>
                                                    Container(
                                                      color: const Color(
                                                        0xFF2C1810,
                                                      ),
                                                      child: const Center(
                                                        child: Icon(
                                                          Icons.coffee,
                                                          color: Colors.white38,
                                                          size: 40,
                                                        ),
                                                      ),
                                                    ),
                                              ),
                                              Container(
                                                decoration: BoxDecoration(
                                                  gradient: LinearGradient(
                                                    colors: [
                                                      Colors.transparent,
                                                      Colors.black.withValues(
                                                        alpha: 0.55,
                                                      ),
                                                    ],
                                                    begin: Alignment.topCenter,
                                                    end: Alignment.bottomCenter,
                                                  ),
                                                ),
                                              ),
                                              Positioned(
                                                bottom: 10,
                                                right: 12,
                                                child: Container(
                                                  padding:
                                                      const EdgeInsets.symmetric(
                                                        horizontal: 8,
                                                        vertical: 4,
                                                      ),
                                                  decoration: BoxDecoration(
                                                    color: Colors.black
                                                        .withValues(
                                                          alpha: 0.65,
                                                        ),
                                                    borderRadius:
                                                        BorderRadius.circular(
                                                          10,
                                                        ),
                                                  ),
                                                  child: Text(
                                                    '${index + 1} / ${gallery.length}',
                                                    style: TextStyle(
                                                      color: Colors.white,
                                                      fontSize: 11,
                                                      fontWeight:
                                                          FontWeight.bold,
                                                    ),
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    );
                                  },
                                ),
                              ),
                              const SizedBox(height: 8),
                              Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: List.generate(gallery.length, (idx) {
                                  final active = idx == _currentGalleryIndex;
                                  return AnimatedContainer(
                                    duration: const Duration(milliseconds: 250),
                                    margin: const EdgeInsets.symmetric(
                                      horizontal: 3,
                                    ),
                                    width: active ? 18 : 6,
                                    height: 5,
                                    decoration: BoxDecoration(
                                      color: active
                                          ? context.appPalette.accent
                                          : const Color(0xFFDCD2C7),
                                      borderRadius: BorderRadius.circular(3),
                                    ),
                                  );
                                }),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),

                  // 2.5 Branch Closed Notice (Reflecting live toggle by Cafe Owner on Web)
                  if (!cafe.isOpen)
                    SliverToBoxAdapter(
                      child: Container(
                        margin: EdgeInsets.fromLTRB(pageInset, 8, pageInset, 14),
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFFF5F5),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: const Color(0xFFFEB2B2)),
                        ),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.do_not_disturb_on_rounded,
                              color: Color(0xFFE53E3E),
                              size: 24,
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    isArabic
                                        ? 'المقهى مغلق حالياً لاستقبال الطلبات'
                                        : 'Cafe is currently closed for orders',
                                    style: const TextStyle(
                                      color: Color(0xFF9B2C2C),
                                      fontWeight: FontWeight.bold,
                                      fontSize: 13,
                                    ),
                                  ),
                                  if (cafe.statusNote != null &&
                                      cafe.statusNote!.isNotEmpty) ...[
                                    const SizedBox(height: 3),
                                    Text(
                                      cafe.statusNote!,
                                      style: const TextStyle(
                                        color: Color(0xFFC53030),
                                        fontSize: 11.5,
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

                  // 3. Category Filter Chips
                  SliverToBoxAdapter(
                    child: FadeSlideTransition(
                      delay: const Duration(milliseconds: 150),
                      child: SizedBox(
                        height: 38,
                        child: ListView.separated(
                          scrollDirection: Axis.horizontal,
                          physics: const BouncingScrollPhysics(),
                          padding: EdgeInsets.symmetric(horizontal: pageInset),
                          itemCount: categoryItems.length,
                          separatorBuilder: (context, index) =>
                              const SizedBox(width: 8),
                          itemBuilder: (context, index) {
                            final catItem = categoryItems[index];
                            final isSelected = _selectedCategory == catItem.key;
                            return PressableScale(
                              scaleFactor: 0.94,
                              onTap: () {
                                setState(() {
                                  _selectedCategory = catItem.key;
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
                                      ? brandPrimary
                                      : cardSurface,
                                  borderRadius: BorderRadius.circular(20),
                                  border: Border.all(
                                    color: isSelected
                                        ? brandAccent
                                        : cafePalette.border,
                                  ),
                                  boxShadow: isSelected
                                      ? AppDecorations.softCardShadow
                                      : null,
                                ),
                                alignment: Alignment.center,
                                child: Text(
                                  catItem.label,
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: isSelected
                                        ? FontWeight.w800
                                        : FontWeight.w600,
                                    color: isSelected ? Colors.white : mainText,
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
                      ),
                    ),
                  ),

                  const SliverToBoxAdapter(child: SizedBox(height: 14)),

                  // 3.5 Menu Header with Targeted Cafe Refresh
                  SliverToBoxAdapter(
                    child: Padding(
                      padding: EdgeInsets.symmetric(
                        horizontal: pageInset,
                        vertical: 4,
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              isArabic
                                  ? 'قائمة الأصناف (${filteredMenu.length})'
                                  : 'Menu Items (${filteredMenu.length})',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w800,
                                color: context.appPalette.textMain,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          InkWell(
                            onTap: () async {
                              await _refreshCafeOnly(appState, cafe.id);
                              if (context.mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  SnackBar(
                                    content: Text(
                                      isArabic
                                          ? 'تم تحديث بيانات الكافيه والمنيو ✓'
                                          : 'Café details & menu refreshed ✓',
                                    ),
                                    backgroundColor: const Color(0xFF2E6B52),
                                    behavior: SnackBarBehavior.floating,
                                    duration: const Duration(seconds: 2),
                                  ),
                                );
                              }
                            },
                            borderRadius: BorderRadius.circular(12),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 4,
                              ),
                              child: Row(
                                children: [
                                  Icon(
                                    Icons.sync_rounded,
                                    size: 14,
                                    color: brandAccent,
                                  ),
                                  const SizedBox(width: 4),
                                  Text(
                                    isArabic ? 'تحديث لحظي ↻' : 'Live Sync ↻',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.bold,
                                      color: brandAccent,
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

                  const SliverToBoxAdapter(child: SizedBox(height: 8)),

                  // 4. Products Menu List
                  SliverPadding(
                    padding: EdgeInsets.symmetric(horizontal: pageInset),
                    sliver: menuLayout == 'list'
                        ? SliverList(
                            delegate: SliverChildBuilderDelegate((
                              context,
                              index,
                            ) {
                              final product = filteredMenu[index];
                              final productColor = brandAccent;
                              final productCardColor = product.isAvailable
                                  ? cardSurface
                                  : pageSurface;
                              final cartItem = appState.cart.firstWhere(
                                (item) => item.product.id == product.id,
                                orElse: () =>
                                    CartItem(product: product, quantity: 0),
                              );
                              final inCart = cartItem.quantity > 0;

                              return FadeSlideTransition(
                                delay: Duration(
                                  milliseconds: 180 + (index * 40),
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.only(bottom: 12),
                                  child: PressableScale(
                                    scaleFactor: 0.98,
                                    onTap: () {
                                      if (!product.isAvailable) {
                                        ScaffoldMessenger.of(context)
                                            .showSnackBar(
                                              SnackBar(
                                                content: Text(
                                                  isArabic
                                                      ? 'نعتذر، هذا الصنف نفد مؤقتاً (86) بناءً على تحديث كاونتر الكافيه.'
                                                      : 'Sorry, this item is temporarily sold out (86).',
                                                ),
                                                backgroundColor: const Color(
                                                  0xFFC53030,
                                                ),
                                                duration: const Duration(
                                                  seconds: 2,
                                                ),
                                              ),
                                            );
                                        return;
                                      }
                                      if (!cafe.isOpen) {
                                        ScaffoldMessenger.of(
                                          context,
                                        ).showSnackBar(
                                          SnackBar(
                                            content: Text(
                                              isArabic
                                                  ? 'المقهى مغلق حالياً لاستقبال الطلبات'
                                                  : 'Cafe is closed right now',
                                            ),
                                            backgroundColor:
                                                context.appPalette.textMain,
                                            duration: const Duration(
                                              seconds: 2,
                                            ),
                                          ),
                                        );
                                        return;
                                      }
                                      Navigator.push(
                                        context,
                                        MaterialPageRoute(
                                          builder: (_) => ProductDetailsScreen(
                                            product: product,
                                            cafe: cafe,
                                          ),
                                        ),
                                      );
                                    },
                                    child: Container(
                                      padding: const EdgeInsets.all(12),
                                      decoration: BoxDecoration(
                                        color: productCardColor,
                                        borderRadius: BorderRadius.circular(18),
                                        border: Border.all(
                                          color: product.isAvailable
                                              ? brandAccent.withValues(
                                                  alpha: 0.18,
                                                )
                                              : const Color(0xFFDFD7CC),
                                          width: 1,
                                        ),
                                        boxShadow: product.isAvailable
                                            ? AppDecorations.softCardShadow
                                            : null,
                                      ),
                                      child: Row(
                                        children: [
                                          // Hero Image
                                          Hero(
                                            tag: 'product-img-${product.id}',
                                            child: ClipRRect(
                                              borderRadius:
                                                  BorderRadius.circular(14),
                                              child: Opacity(
                                                opacity: product.isAvailable
                                                    ? 1.0
                                                    : 0.55,
                                                child: Container(
                                                  width: 70,
                                                  height: 70,
                                                  color: const Color(
                                                    0xFFF7F4EE,
                                                  ),
                                                  child:
                                                      product.image != null &&
                                                          product
                                                              .image!
                                                              .isNotEmpty
                                                      ? CachedAppImage(
                                                          imageUrl:
                                                              product.image!,
                                                          fit: BoxFit.cover,
                                                          cacheWidth: 280,
                                                          fallbackBuilder: (context) =>
                                                              const Center(
                                                                child: Icon(
                                                                  Icons
                                                                      .coffee_rounded,
                                                                  color: AppColors
                                                                      .deepRoast,
                                                                  size: 28,
                                                                ),
                                                              ),
                                                        )
                                                      : const Center(
                                                          child: Icon(
                                                            Icons
                                                                .coffee_rounded,
                                                            color: AppColors
                                                                .deepRoast,
                                                            size: 28,
                                                          ),
                                                        ),
                                                ),
                                              ),
                                            ),
                                          ),
                                          const SizedBox(width: 12),
                                          Expanded(
                                            child: Column(
                                              crossAxisAlignment:
                                                  CrossAxisAlignment.start,
                                              children: [
                                                Row(
                                                  children: [
                                                    Expanded(
                                                      child: Text(
                                                        product.localizedName(
                                                          isArabic,
                                                        ),
                                                        maxLines: 1,
                                                        overflow: TextOverflow
                                                            .ellipsis,
                                                        style: TextStyle(
                                                          fontSize: 14,
                                                          fontWeight:
                                                              FontWeight.w800,
                                                          color:
                                                              product
                                                                  .isAvailable
                                                              ? productColor
                                                              : const Color(
                                                                  0xFF7A6D63,
                                                                ),
                                                        ),
                                                      ),
                                                    ),
                                                    if (showBadges &&
                                                        product.customBadge
                                                            .trim()
                                                            .isNotEmpty) ...[
                                                      const SizedBox(width: 5),
                                                      Container(
                                                        padding:
                                                            const EdgeInsets.symmetric(
                                                              horizontal: 6,
                                                              vertical: 2,
                                                            ),
                                                        decoration: BoxDecoration(
                                                          color: brandAccent,
                                                          borderRadius:
                                                              BorderRadius.circular(
                                                                7,
                                                              ),
                                                        ),
                                                        child: Text(
                                                          isArabic
                                                              ? product
                                                                    .customBadge
                                                              : (product
                                                                        .customBadgeEn
                                                                        .isEmpty
                                                                    ? product
                                                                          .customBadge
                                                                    : product
                                                                          .customBadgeEn),
                                                          style: TextStyle(
                                                            color: Colors.white,
                                                            fontSize: 9,
                                                            fontWeight:
                                                                FontWeight.bold,
                                                          ),
                                                        ),
                                                      ),
                                                    ],
                                                  ],
                                                ),
                                                const SizedBox(height: 2),
                                                Text(
                                                  product.localizedDescription(
                                                    isArabic,
                                                  ),
                                                  style: TextStyle(
                                                    fontSize: 11,
                                                    color: mutedText,
                                                    height: 1.3,
                                                  ),
                                                  maxLines: 2,
                                                  overflow:
                                                      TextOverflow.ellipsis,
                                                ),
                                                if (showCalories &&
                                                    product
                                                        .calories
                                                        .isNotEmpty) ...[
                                                  const SizedBox(height: 3),
                                                  Text(
                                                    '🔥 ${product.calories}',
                                                    style: TextStyle(
                                                      fontSize: 9,
                                                      color: mutedText,
                                                    ),
                                                  ),
                                                ],
                                                if (product.hasSizes &&
                                                    product.sizeOptions.length >
                                                        1) ...[
                                                  const SizedBox(height: 3),
                                                  Text(
                                                    product.sizeOptions
                                                        .map(
                                                          (option) => isArabic
                                                              ? option.name
                                                              : option.nameEn,
                                                        )
                                                        .join(' / '),
                                                    maxLines: 1,
                                                    overflow:
                                                        TextOverflow.ellipsis,
                                                    style: TextStyle(
                                                      fontSize: 9.5,
                                                      color: mutedText,
                                                      fontWeight:
                                                          FontWeight.w600,
                                                    ),
                                                  ),
                                                ],
                                                const SizedBox(height: 5),
                                                Row(
                                                  children: [
                                                    Text(
                                                      product.hasActiveProductDiscount
                                  ? '${product.discountedPrice.toStringAsFixed(2)} ${_currencyLabel(isArabic)}'
                                  : '${product.price.toStringAsFixed(0)} ${_currencyLabel(isArabic)}',
                                                      style: TextStyle(
                                                        fontSize: 13.5,
                                                        fontWeight:
                                                            FontWeight.w900,
                                                        color:
                                                            product.isAvailable
                                                            ? productColor
                                                            : const Color(
                                                                0xFF9E8E81,
                                                              ),
                                                      ),
                                                    ),
                                                    if (product.hasActiveProductDiscount)
                                                      Padding(
                                                        padding: const EdgeInsetsDirectional.only(start: 6),
                                                        child: Text('${product.price.toStringAsFixed(0)} ${_currencyLabel(isArabic)}', style: TextStyle(fontSize: 10, color: mutedText, decoration: TextDecoration.lineThrough)),
                                                      ),
                                                    if (!product
                                                        .isAvailable) ...[
                                                      const SizedBox(width: 8),
                                                      Container(
                                                        padding:
                                                            const EdgeInsets.symmetric(
                                                              horizontal: 6,
                                                              vertical: 2,
                                                            ),
                                                        decoration: BoxDecoration(
                                                          color: const Color(
                                                            0xFFFDE8E8,
                                                          ),
                                                          borderRadius:
                                                              BorderRadius.circular(
                                                                6,
                                                              ),
                                                        ),
                                                        child: Text(
                                                          isArabic
                                                              ? 'نفد مؤقتاً (86)'
                                                              : 'Out of Stock',
                                                          style: TextStyle(
                                                            fontSize: 9.5,
                                                            fontWeight:
                                                                FontWeight.bold,
                                                            color: Color(
                                                              0xFFC53030,
                                                            ),
                                                          ),
                                                        ),
                                                      ),
                                                    ],
                                                  ],
                                                ),
                                              ],
                                            ),
                                          ),
                                          const SizedBox(width: 8),

                                          // Add / Stepper / Out of Stock
                                          if (!product.isAvailable)
                                            Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                    horizontal: 10,
                                                    vertical: 7,
                                                  ),
                                              decoration: BoxDecoration(
                                                color: const Color(0xFFF0EAE3),
                                                borderRadius:
                                                    BorderRadius.circular(12),
                                              ),
                                              child: Text(
                                                isArabic
                                                    ? 'نفد (86)'
                                                    : 'Sold Out',
                                                style: TextStyle(
                                                  color: Color(0xFF9E8E81),
                                                  fontSize: 11,
                                                  fontWeight: FontWeight.bold,
                                                ),
                                              ),
                                            )
                                          else if (!inCart && showQuickAdd)
                                            PressableScale(
                                              scaleFactor: 0.90,
                                              onTap: () {
                                                if (!cafe.isOpen) {
                                                  ScaffoldMessenger.of(
                                                    context,
                                                  ).showSnackBar(
                                                    SnackBar(
                                                      content: Text(
                                                        isArabic
                                                            ? 'المقهى مغلق حالياً لاستقبال الطلبات'
                                                            : 'Cafe is closed right now',
                                                      ),
                                                      backgroundColor: context
                                                          .appPalette
                                                          .textMain,
                                                      duration: const Duration(
                                                        seconds: 2,
                                                      ),
                                                    ),
                                                  );
                                                  return;
                                                }
                                                Navigator.push(
                                                  context,
                                                  MaterialPageRoute(
                                                    builder: (_) =>
                                                        ProductDetailsScreen(
                                                          product: product,
                                                          cafe: cafe,
                                                        ),
                                                  ),
                                                );
                                              },
                                              child: Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                      horizontal: 14,
                                                      vertical: 8,
                                                    ),
                                                decoration: BoxDecoration(
                                                  color: brandAccent,
                                                  borderRadius:
                                                      BorderRadius.circular(12),
                                                ),
                                                child: Text(
                                                  isArabic ? '+ أضف' : '+ Add',
                                                  style: TextStyle(
                                                    color: Colors.white,
                                                    fontSize: 12,
                                                    fontWeight: FontWeight.bold,
                                                  ),
                                                ),
                                              ),
                                            )
                                          else if (!inCart)
                                            const SizedBox.shrink()
                                          else
                                            Container(
                                              padding:
                                                  const EdgeInsets.symmetric(
                                                    horizontal: 6,
                                                    vertical: 4,
                                                  ),
                                              decoration: BoxDecoration(
                                                color: const Color(0xFFF1EBE2),
                                                borderRadius:
                                                    BorderRadius.circular(14),
                                              ),
                                              child: Row(
                                                mainAxisSize: MainAxisSize.min,
                                                children: [
                                                  PressableScale(
                                                    scaleFactor: 0.85,
                                                    onTap: () => appState
                                                        .updateCartQuantity(
                                                          product.id,
                                                          -1,
                                                        ),
                                                    child: Padding(
                                                      padding: EdgeInsets.all(
                                                        4,
                                                      ),
                                                      child: Icon(
                                                        Icons.remove,
                                                        size: 16,
                                                        color: context
                                                            .appPalette
                                                            .textMain,
                                                      ),
                                                    ),
                                                  ),
                                                  Padding(
                                                    padding:
                                                        const EdgeInsets.symmetric(
                                                          horizontal: 8,
                                                        ),
                                                    child: Text(
                                                      '${cartItem.quantity}',
                                                      style: TextStyle(
                                                        fontWeight:
                                                            FontWeight.bold,
                                                        fontSize: 13,
                                                        color: context
                                                            .appPalette
                                                            .textMain,
                                                      ),
                                                    ),
                                                  ),
                                                  PressableScale(
                                                    scaleFactor: 0.85,
                                                    onTap: () => appState
                                                        .updateCartQuantity(
                                                          product.id,
                                                          1,
                                                        ),
                                                    child: Padding(
                                                      padding: EdgeInsets.all(
                                                        4,
                                                      ),
                                                      child: Icon(
                                                        Icons.add,
                                                        size: 16,
                                                        color: context
                                                            .appPalette
                                                            .textMain,
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                              );
                            }, childCount: filteredMenu.length),
                          )
                        : SliverGrid(
                            gridDelegate: () {
                              final screenWidth =
                                  MediaQuery.sizeOf(context).width;
                              final isTablet = ResponsiveLayout.isTablet(
                                context,
                              );
                              final textScale = MediaQuery.textScalerOf(context)
                                  .scale(1.0)
                                  .clamp(1.0, 1.35);
                              final cols = menuLayout == 'cards'
                                  ? (isTablet ? 2 : 1)
                                  : (screenWidth >= 1000
                                        ? 4
                                        : (isTablet ? 3 : 2));
                              final baseExtent = menuLayout == 'cards'
                                  ? 268.0
                                  : 236.0;
                              return SliverGridDelegateWithFixedCrossAxisCount(
                                crossAxisCount: cols,
                                crossAxisSpacing: 12,
                                mainAxisSpacing: 12,
                                mainAxisExtent: baseExtent * textScale,
                              );
                            }(),
                            delegate: SliverChildBuilderDelegate(
                              (context, index) => _buildVisualProductCard(
                                context: context,
                                product: filteredMenu[index],
                                cafe: cafe,
                                appState: appState,
                                isArabic: isArabic,
                                featured: menuLayout == 'cards',
                                cardSurface: cardSurface,
                                brandAccent: brandAccent,
                                mutedText: mutedText,
                                showBadges: showBadges,
                                showCalories: showCalories,
                                showQuickAdd: showQuickAdd,
                                index: index,
                              ),
                              childCount: filteredMenu.length,
                            ),
                          ),
                  ),

                  // 4.5 Customer Reviews & Ratings Section (آراء وتقييمات العملاء)
                  SliverToBoxAdapter(
                    child: FadeSlideTransition(
                      delay: const Duration(milliseconds: 220),
                      child: Padding(
                        padding: EdgeInsets.fromLTRB(pageInset, 20, pageInset, 16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            // Reviews Header with Average Rating & Write Review CTA
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      isArabic
                                          ? 'آراء وتقييمات العملاء'
                                          : 'Customer Reviews',
                                      style: TextStyle(
                                        fontSize: 16,
                                        fontWeight: FontWeight.w900,
                                        color: context.appPalette.textMain,
                                      ),
                                    ),
                                    if (showRating) ...[
                                      const SizedBox(height: 2),
                                      Row(
                                        children: [
                                          Icon(
                                            cafe.reviewsCount > 0
                                                ? Icons.star_rounded
                                                : Icons.star_outline_rounded,
                                            color: cafe.reviewsCount > 0
                                                ? const Color(0xFFF59E0B)
                                                : cafePalette.textMuted,
                                            size: 18,
                                          ),
                                          const SizedBox(width: 4),
                                          Text(
                                            cafe.reviewsCount > 0
                                                ? '${cafe.rating.toStringAsFixed(1)} (${cafe.reviewsCount} ${isArabic ? 'تقييم' : 'reviews'})'
                                                : (isArabic
                                                      ? 'بدون تقييمات بعد'
                                                      : 'No reviews yet'),
                                            style: TextStyle(
                                              fontSize: 12.5,
                                              fontWeight: FontWeight.bold,
                                              color: cafe.reviewsCount > 0
                                                  ? context.appPalette.textMain
                                                  : cafePalette.textMuted,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ],
                                  ],
                                ),
                                PressableScale(
                                  scaleFactor: 0.92,
                                  onTap: () {
                                    if (!appState.isCustomer) {
                                      ScaffoldMessenger.of(
                                        context,
                                      ).showSnackBar(
                                        SnackBar(
                                          content: Text(
                                            isArabic
                                                ? 'سجّل الدخول بحسابك لإضافة تقييم موثق.'
                                                : 'Sign in with your account to add a verified review.',
                                          ),
                                          behavior: SnackBarBehavior.floating,
                                        ),
                                      );
                                      return;
                                    }
                                    final reviewableOrder = appState
                                        .latestReviewableOrderForCafe(cafe.id);
                                    if (reviewableOrder == null) {
                                      final alreadyRated = appState
                                          .hasCompletedOrderForCafe(cafe.id);
                                      ScaffoldMessenger.of(
                                        context,
                                      ).showSnackBar(
                                        SnackBar(
                                          content: Text(
                                            alreadyRated
                                                ? (isArabic
                                                      ? 'تم تقييم جميع طلباتك المكتملة من هذا الكافيه مسبقاً ✓'
                                                      : 'All completed orders at this café have already been reviewed ✓')
                                                : (isArabic
                                                      ? 'يمكنك تقييم الكافيه بعد استلام طلب مكتمل واحد على الأقل.'
                                                      : 'Complete at least one pickup order at this café first to leave a verified review.'),
                                          ),
                                          behavior: SnackBarBehavior.floating,
                                        ),
                                      );
                                      return;
                                    }
                                    RatingModal.show(
                                      context,
                                      reviewableOrder,
                                      onSubmitted: () => setState(() {}),
                                    );
                                  },
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 12,
                                      vertical: 7,
                                    ),
                                    decoration: BoxDecoration(
                                      color: context.appPalette.textMain,
                                      borderRadius: BorderRadius.circular(12),
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        const Icon(
                                          Icons.rate_review_rounded,
                                          color: Colors.white,
                                          size: 14,
                                        ),
                                        const SizedBox(width: 5),
                                        Text(
                                          isArabic
                                              ? '+ قيّم الآن'
                                              : '+ Rate Café',
                                          style: const TextStyle(
                                            color: Colors.white,
                                            fontSize: 11.5,
                                            fontWeight: FontWeight.bold,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ],
                            ),

                            const SizedBox(height: 14),

                            if (reviews.isEmpty)
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.all(20),
                                decoration: BoxDecoration(
                                  color: cardSurface,
                                  borderRadius: BorderRadius.circular(16),
                                  border: Border.all(
                                    color: cafePalette.border,
                                  ),
                                ),
                                child: Column(
                                  children: [
                                    Icon(
                                      Icons.chat_bubble_outline_rounded,
                                      color: cafePalette.textMuted,
                                      size: 36,
                                    ),
                                    const SizedBox(height: 8),
                                    Text(
                                      isArabic
                                          ? 'كن أول من يقيّم هذا الكافيه!'
                                          : 'Be the first to review this café!',
                                      style: TextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.bold,
                                        color: context.appPalette.textMain,
                                      ),
                                    ),
                                  ],
                                ),
                              )
                            else
                              ...reviews.map((rev) {
                                return Padding(
                                  padding: const EdgeInsets.only(bottom: 10),
                                  child: Container(
                                    padding: const EdgeInsets.all(14),
                                    decoration: BoxDecoration(
                                      color: cardSurface,
                                      borderRadius: BorderRadius.circular(16),
                                      border: Border.all(
                                        color: cafePalette.border,
                                      ),
                                      boxShadow: AppDecorations.softCardShadow,
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          mainAxisAlignment:
                                              MainAxisAlignment.spaceBetween,
                                          children: [
                                            Expanded(
                                              child: Row(
                                                children: [
                                                  CircleAvatar(
                                                    radius: 14,
                                                    backgroundColor: AppColors
                                                        .caramelAccent
                                                        .withValues(alpha: 0.15),
                                                    child: Text(
                                                      rev.customerName.isNotEmpty
                                                          ? rev.customerName[0]
                                                          : (isArabic ? 'ع' : 'C'),
                                                      style: TextStyle(
                                                        color: context
                                                            .appPalette
                                                            .accentDeep,
                                                        fontWeight:
                                                            FontWeight.bold,
                                                        fontSize: 12,
                                                      ),
                                                    ),
                                                  ),
                                                  const SizedBox(width: 8),
                                                  Expanded(
                                                    child: Text(
                                                      rev.customerName,
                                                      maxLines: 1,
                                                      overflow:
                                                          TextOverflow.ellipsis,
                                                      style: TextStyle(
                                                        fontSize: 13,
                                                        fontWeight:
                                                            FontWeight.bold,
                                                        color: context
                                                            .appPalette
                                                            .textMain,
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                            Row(
                                              mainAxisSize: MainAxisSize.min,
                                              children: [
                                                Text(
                                                  isArabic
                                                      ? rev.timeAgoAr
                                                      : rev.timeAgoEn,
                                                  style: TextStyle(
                                                    fontSize: 11,
                                                    color: context
                                                        .appPalette
                                                        .textMuted,
                                                  ),
                                                ),
                                                if (rev.id.isNotEmpty)
                                                  IconButton(
                                                    visualDensity:
                                                        VisualDensity.compact,
                                                    constraints:
                                                        const BoxConstraints.tightFor(
                                                          width: 28,
                                                          height: 28,
                                                        ),
                                                    padding: EdgeInsets.zero,
                                                    tooltip: isArabic
                                                        ? 'إبلاغ عن تعليق'
                                                        : 'Report review',
                                                    onPressed: () =>
                                                        _showReportReviewDialog(
                                                          context,
                                                          appState,
                                                          cafe.id,
                                                          rev,
                                                          isArabic,
                                                        ),
                                                    icon: Icon(
                                                      Icons.flag_outlined,
                                                      size: 15,
                                                      color: context
                                                          .appPalette
                                                          .textMuted,
                                                    ),
                                                  ),
                                              ],
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 6),
                                        Row(
                                          children: List.generate(5, (sIdx) {
                                            return Icon(
                                              sIdx < rev.rating.round()
                                                  ? Icons.star_rounded
                                                  : Icons.star_border_rounded,
                                              color: const Color(0xFFF59E0B),
                                              size: 16,
                                            );
                                          }),
                                        ),
                                        const SizedBox(height: 6),
                                        Text(
                                          rev.comment,
                                          style: TextStyle(
                                            fontSize: 12.5,
                                            color: context.appPalette.textMain,
                                            height: 1.35,
                                          ),
                                        ),
                                        if (rev.tags.isNotEmpty) ...[
                                          const SizedBox(height: 8),
                                          Wrap(
                                            spacing: 6,
                                            runSpacing: 4,
                                            children: rev.tags.map((tag) {
                                              return Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                      horizontal: 8,
                                                      vertical: 3,
                                                    ),
                                                decoration: BoxDecoration(
                                                  color: cafePalette.surfaceAlt,
                                                  borderRadius:
                                                      BorderRadius.circular(8),
                                                ),
                                                child: Text(
                                                  tag,
                                                  style: TextStyle(
                                                    fontSize: 10.5,
                                                    color: context
                                                        .appPalette
                                                        .textMuted,
                                                    fontWeight: FontWeight.w600,
                                                  ),
                                                ),
                                              );
                                              }).toList(),
                                            ),
                                          ],
                                          if (rev.ownerReply.isNotEmpty) ...[
                                            const SizedBox(height: 8),
                                            Container(
                                              width: double.infinity,
                                              padding: const EdgeInsets.all(10),
                                              decoration: BoxDecoration(
                                                color: cafePalette.surfaceAlt,
                                                borderRadius:
                                                    BorderRadius.circular(10),
                                                border: Border.all(
                                                  color: cafePalette.border,
                                                ),
                                              ),
                                              child: Text(
                                                '${isArabic ? '☕ رد الكافيه:' : '☕ Cafe Reply:'} ${rev.ownerReply}',
                                                style: TextStyle(
                                                  fontSize: 11.5,
                                                  color: context
                                                      .appPalette
                                                      .textMain,
                                                  fontWeight: FontWeight.w600,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ],
                                      ),
                                    ),
                                  );
                              }),
                          ],
                        ),
                      ),
                    ),
                  ),

                  const SliverToBoxAdapter(child: SizedBox(height: 90)),
                ],
              ),
            ),

            // 5. Floating Bottom Cart Bar (Appears when items are in cart)
            if (appState.cart.isNotEmpty)
              Positioned(
                left: 20,
                right: 20,
                bottom: 24,
                child: ResponsiveLayout.centeredBody(
                  maxWidth: 580,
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
                        color: context.appPalette.textMain,
                        borderRadius: BorderRadius.circular(22),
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
                          BouncingBadge(
                            count: appState.cartTotalItems,
                            badgeColor: context.appPalette.accent,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              () {
                                final isOtherCafe =
                                    appState.cartCafeId != null &&
                                    appState.cartCafeId != cafe.id;
                                if (isOtherCafe &&
                                    appState.cartCafeName != null) {
                                  return isArabic
                                      ? 'عرض السلة (${appState.cartCafeName})'
                                      : 'View Cart (${appState.cartCafeName})';
                                }
                                return isArabic
                                    ? 'عرض السلة وإتمام الطلب'
                                    : 'View Cart & Checkout';
                              }(),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 13,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            '${appState.cartSubtotal.toStringAsFixed(0)} ${_currencyLabel(isArabic)}',
                            style: TextStyle(
                              color: context.appPalette.onAccent,
                              fontSize: 14,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          const SizedBox(width: 6),
                          const Icon(
                            Icons.arrow_forward_ios_rounded,
                            size: 12,
                            color: Colors.white70,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
