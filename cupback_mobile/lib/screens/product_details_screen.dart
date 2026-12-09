import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/theme/app_colors.dart';
import '../core/theme/app_palette.dart';
import '../core/state/app_state.dart';
import '../core/models/product.dart';
import '../core/models/cafe.dart';
import '../core/widgets/fade_slide_transition.dart';
import '../core/widgets/pressable_scale.dart';
import '../core/widgets/bouncing_cart_badge.dart';
import '../core/widgets/cached_network_image_view.dart';
import '../core/widgets/responsive_layout.dart';
import 'cafe_details_screen.dart';
import 'cart_screen.dart';

class ProductDetailsScreen extends StatefulWidget {
  final Product product;
  final Cafe cafe;

  const ProductDetailsScreen({
    super.key,
    required this.product,
    required this.cafe,
  });

  @override
  State<ProductDetailsScreen> createState() => _ProductDetailsScreenState();
}

class _ProductDetailsScreenState extends State<ProductDetailsScreen> {
  static const int _maxItemQuantity = 20;
  static const int _maxNotesLength = 300;

  int _quantity = 1;
  ProductOption _selectedSize = const ProductOption(name: '', nameEn: '');
  ProductOption? _selectedMilk;
  final Set<ProductOption> _selectedAddOns = {};
  String _selectedSweetness = '';
  final _notesController = TextEditingController();
  bool _requestedCafeDetails = false;
  String _syncedProductSignature = '';

  @override
  void initState() {
    super.initState();
    _syncSelectionsFromProduct(widget.product);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_requestedCafeDetails) {
      _requestedCafeDetails = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        final appState = AppStateScope.of(context);
        if (!appState.isCafeDetailsLoaded(widget.cafe.id)) {
          appState.loadCafeDetails(widget.cafe.id);
        }
      });
    }
  }

  @override
  void dispose() {
    _notesController.dispose();
    super.dispose();
  }

  String _optionsDigest(List<ProductOption> options) => options
      .map((o) => '${o.name}|${o.nameEn}|${o.extraPrice}')
      .join('~');

  String _productOptionsSignature(Product product) =>
      '${product.id}|${product.price}|${product.productDiscountActive}|${product.productDiscountValue}|'
      '${product.hasSizes}|${_optionsDigest(product.sizeOptions)}|'
      '${product.hasMilkOptions}|${_optionsDigest(product.milkOptions)}|'
      '${product.hasSugarOptions}|${product.sweetnessOptions.join('~')}|${product.sweetnessOptionPrices.join('~')}|'
      '${product.hasExtras}|${_optionsDigest(product.addOnOptions)}';

  void _syncSelectionsFromProduct(Product product) {
    final signature = _productOptionsSignature(product);
    if (_syncedProductSignature == signature) return;
    _syncedProductSignature = signature;

    if (product.sizeOptions.isNotEmpty) {
      final matched = product.sizeOptions.where(
        (s) => s.name == _selectedSize.name,
      );
      _selectedSize = matched.isNotEmpty
          ? matched.first
          : product.sizeOptions.first;
    } else {
      _selectedSize = const ProductOption(name: '', nameEn: '');
    }

    if (product.sweetnessOptions.isNotEmpty) {
      if (!product.sweetnessOptions.contains(_selectedSweetness)) {
        _selectedSweetness = product.sweetnessOptions.first;
      }
    } else {
      _selectedSweetness = '';
    }

    if (product.milkOptions.isNotEmpty) {
      final matched = _selectedMilk != null
          ? product.milkOptions.where((m) => m.name == _selectedMilk!.name)
          : const Iterable<ProductOption>.empty();
      _selectedMilk = matched.isNotEmpty
          ? matched.first
          : product.milkOptions.first;
    } else {
      _selectedMilk = null;
    }

    final refreshedAddOns = <ProductOption>{};
    for (final picked in _selectedAddOns) {
      final matched = product.addOnOptions.where((a) => a.name == picked.name);
      if (matched.isNotEmpty) {
        refreshedAddOns.add(matched.first);
      }
    }
    _selectedAddOns
      ..clear()
      ..addAll(refreshedAddOns);
  }

  double _extrasSum(Product product) {
    double extra = 0.0;
    if (_selectedMilk != null) extra += _selectedMilk!.extraPrice;
    final sweetnessIndex = product.sweetnessOptions.indexOf(_selectedSweetness);
    if (sweetnessIndex >= 0 &&
        sweetnessIndex < product.sweetnessOptionPrices.length) {
      extra += product.sweetnessOptionPrices[sweetnessIndex];
    }
    for (final addOn in _selectedAddOns) {
      extra += addOn.extraPrice;
    }
    return extra;
  }

  double _unitPriceFor(Product product) =>
      product.priceForSize(_selectedSize) + _extrasSum(product);

  double _listPriceBeforeDiscountFor(Product product) =>
      product.price + _selectedSize.extraPrice + _extrasSum(product);

  Future<void> _handleAddToCart(
    AppState appState,
    Product product,
    Cafe cafe,
  ) async {
    final isArabic = appState.strings.isArabic;

    if (appState.isCafeDetailsLoading(cafe.id) &&
        !appState.isCafeDetailsLoaded(cafe.id)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'جاري تحميل خيارات وأسعار الصنف الفعلية...'
                : 'Loading item options & live pricing...',
          ),
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }

    if (!cafe.isOpen) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'المقهى مغلق حالياً لاستقبال الطلبات'
                : 'Café is currently closed for orders',
          ),
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }

    if (!product.isAvailable) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'نعتذر، هذا الصنف نفد مؤقتاً من الكافيه.'
                : 'Sorry, this item is currently sold out.',
          ),
          backgroundColor: AppColors.error,
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }

    if (appState.wouldReplaceCartCafe(product.cafeId)) {
      final oldCafeName =
          appState.cartCafeName ?? (isArabic ? 'مقهى آخر' : 'another café');
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(
            isArabic ? 'استبدال السلة الحالية؟' : 'Replace Current Basket?',
          ),
          content: Text(
            isArabic
                ? 'تحتوي سلتك على أصناف من "$oldCafeName". هل تريد تفريغها وإضافة هذا الصنف من "${cafe.localizedName(true)}"؟'
                : 'Your basket has items from "$oldCafeName". Clear it and add this item from "${cafe.localizedName(false)}"?',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: Text(isArabic ? 'إلغاء' : 'Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: Text(isArabic ? 'نعم، استبدل السلة' : 'Yes, Replace'),
            ),
          ],
        ),
      );
      if (confirmed != true || !mounted) return;
    }

    final unitPrice = _unitPriceFor(product);
    appState.addToCart(
      product,
      cafe.localizedName(isArabic),
      quantity: _quantity.clamp(1, _maxItemQuantity),
      selectedSize: _selectedSize.name,
      selectedAddOns: [
        if (_selectedMilk != null) _selectedMilk!.name,
        ..._selectedAddOns.map((e) => e.name),
      ],
      selectedSweetness: _selectedSweetness,
      unitPrice: unitPrice,
      notes: _notesController.text.trim().isNotEmpty
          ? _notesController.text.trim()
          : null,
    );

    if (!mounted) return;
    HapticFeedback.selectionClick();
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final isArabic = appState.strings.isArabic;

    final liveCafe = appState.cafes.firstWhere(
      (c) => c.id == widget.cafe.id,
      orElse: () => widget.cafe,
    );
    final liveProduct = liveCafe.menu.firstWhere(
      (p) => p.id == widget.product.id,
      orElse: () => widget.product,
    );
    _syncSelectionsFromProduct(liveProduct);

    final unitPrice = _unitPriceFor(liveProduct);
    final listUnitPrice = _listPriceBeforeDiscountFor(liveProduct);
    final totalPrice = unitPrice * _quantity;
    final currency = isArabic ? 'ج.م' : 'EGP';
    final isLoadingDetails =
        appState.isCafeDetailsLoading(liveCafe.id) &&
        !appState.isCafeDetailsLoaded(liveCafe.id);
    final showCalories = liveCafe.branding['showCalories'] != false;
    final showRating = liveCafe.branding['showRating'] != false;
    final canOrder =
        liveCafe.isOpen && liveProduct.isAvailable && !isLoadingDetails;

    return Scaffold(
      backgroundColor: context.appPalette.surface,
      appBar: AppBar(
        backgroundColor: context.appPalette.surface,
        elevation: 0,
        leading: IconButton(
          icon: Icon(
            Icons.arrow_back_ios_new_rounded,
            color: context.appPalette.textMain,
            size: 19,
          ),
          onPressed: () => Navigator.pop(context),
        ),
        title: Text(
          liveProduct.localizedName(isArabic),
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 17,
            fontWeight: FontWeight.w900,
            color: context.appPalette.textMain,
          ),
        ),
        centerTitle: true,
        actions: [
          Stack(
            clipBehavior: Clip.none,
            children: [
              IconButton(
                tooltip: isArabic ? 'السلة' : 'Cart',
                icon: Icon(
                  Icons.shopping_bag_outlined,
                  color: context.appPalette.textMain,
                ),
                onPressed: () {
                  Navigator.push(
                    context,
                    MaterialPageRoute(builder: (_) => const CartScreen()),
                  );
                },
              ),
              if (appState.cartTotalItems > 0)
                Positioned(
                  top: 4,
                  right: 4,
                  child: BouncingBadge(count: appState.cartTotalItems),
                ),
            ],
          ),
          const SizedBox(width: 4),
        ],
      ),
      body: Align(
        alignment: Alignment.topCenter,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 760),
          child: SingleChildScrollView(
            physics: const BouncingScrollPhysics(),
            padding: const EdgeInsets.only(bottom: 24),
            child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // 1. Hero Product Photo with Category Badge
              Hero(
                tag: 'product-img-${liveProduct.id}',
                child: Container(
                  height: ResponsiveLayout.isTablet(context) ? 280 : 220,
                  width: double.infinity,
                  color: context.appPalette.surfaceAlt,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      if (liveProduct.image != null &&
                          liveProduct.image!.isNotEmpty)
                        CachedAppImage(
                          imageUrl: liveProduct.image!,
                          fit: BoxFit.cover,
                          cacheWidth: 1000,
                          fallbackBuilder: (_) => Center(
                            child: Icon(
                              Icons.coffee_rounded,
                              size: 64,
                              color: context.appPalette.textMain,
                            ),
                          ),
                        )
                      else
                        Center(
                          child: Icon(
                            Icons.coffee_rounded,
                            size: 64,
                            color: context.appPalette.textMain,
                          ),
                        ),
                      if (!liveProduct.isAvailable)
                        ColoredBox(
                          color: Colors.black.withValues(alpha: 0.45),
                          child: Center(
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 14,
                                vertical: 6,
                              ),
                              decoration: BoxDecoration(
                                color: AppColors.error,
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Text(
                                isArabic ? 'نفد مؤقتاً (غير متاح)' : 'Sold Out',
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w800,
                                  fontSize: 13,
                                ),
                              ),
                            ),
                          ),
                        ),
                      Container(
                        decoration: BoxDecoration(
                          gradient: LinearGradient(
                            colors: [
                              Colors.transparent,
                              Colors.black.withValues(alpha: 0.5),
                            ],
                            begin: Alignment.topCenter,
                            end: Alignment.bottomCenter,
                          ),
                        ),
                      ),
                      Positioned(
                        bottom: 12,
                        left: 16,
                        right: 16,
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 4,
                              ),
                              decoration: BoxDecoration(
                                color: Colors.black.withValues(alpha: 0.65),
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Text(
                                liveProduct.localizedCategory(isArabic),
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                            if (liveProduct.hasActiveProductDiscount)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 9,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: AppColors.success,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Text(
                                  liveProduct.productDiscountType == 'percentage'
                                      ? '${isArabic ? 'خصم' : 'OFF'} ${Product.formatPrice(liveProduct.productDiscountValue)}%'
                                      : '${isArabic ? 'خصم' : 'Save'} ${Product.formatPrice(liveProduct.productDiscountValue)} $currency',
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 11,
                                    fontWeight: FontWeight.w900,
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

              // 2. Product Title, Live Price & Info Badges
              FadeSlideTransition(
                delay: const Duration(milliseconds: 100),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // Interactive Cafe Pill + Cafe Rating (when enabled & reviews exist)
                      InkWell(
                        borderRadius: BorderRadius.circular(10),
                        onTap: () {
                          Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => CafeDetailsScreen(cafe: liveCafe),
                            ),
                          );
                        },
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 2),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(6),
                                child: Container(
                                  width: 22,
                                  height: 22,
                                  color: context.appPalette.surfaceAlt,
                                  child: liveCafe.logo != null &&
                                          liveCafe.logo!.isNotEmpty
                                      ? CachedAppImage(
                                          imageUrl: liveCafe.logo!,
                                          fit: BoxFit.cover,
                                          cacheWidth: 120,
                                          fallbackBuilder: (_) => const Icon(
                                            Icons.storefront,
                                            size: 13,
                                          ),
                                        )
                                      : const Icon(Icons.storefront, size: 13),
                                ),
                              ),
                              const SizedBox(width: 7),
                              Flexible(
                                child: Text(
                                  liveCafe.localizedName(isArabic),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w700,
                                    color: context.appPalette.secondary,
                                  ),
                                ),
                              ),
                              if (showRating && liveCafe.reviewsCount > 0) ...[
                                const SizedBox(width: 6),
                                const Icon(
                                  Icons.star_rounded,
                                  size: 14,
                                  color: Color(0xFFF59E0B),
                                ),
                                const SizedBox(width: 2),
                                Text(
                                  liveCafe.rating.toStringAsFixed(1),
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w700,
                                    color: context.appPalette.textMuted,
                                  ),
                                ),
                              ],
                              const SizedBox(width: 4),
                              Icon(
                                Icons.arrow_forward_ios_rounded,
                                size: 11,
                                color: context.appPalette.secondary,
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 8),

                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Text(
                              liveProduct.localizedName(isArabic),
                              style: TextStyle(
                                fontSize: 21,
                                fontWeight: FontWeight.w900,
                                color: context.appPalette.textMain,
                                height: 1.2,
                              ),
                            ),
                          ),
                          const SizedBox(width: 8),
                          if (liveProduct.hasActiveProductDiscount &&
                              listUnitPrice > unitPrice)
                            Padding(
                              padding: const EdgeInsetsDirectional.only(
                                end: 8,
                                top: 5,
                              ),
                              child: Text(
                                '${Product.formatPrice(listUnitPrice)} $currency',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: context.appPalette.textMain.withValues(
                                    alpha: 0.55,
                                  ),
                                  decoration: TextDecoration.lineThrough,
                                ),
                              ),
                            ),
                          AnimatedSwitcher(
                            duration: const Duration(milliseconds: 200),
                            transitionBuilder: (child, anim) =>
                                FadeTransition(opacity: anim, child: child),
                            child: Text(
                              '${Product.formatPrice(unitPrice)} $currency',
                              key: ValueKey<double>(unitPrice),
                              style: TextStyle(
                                fontSize: 21,
                                fontWeight: FontWeight.w900,
                                color: context.appPalette.secondary,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),

                      // Ingredients & Description
                      if (liveProduct.localizedDescription(isArabic).isNotEmpty)
                        Text(
                          liveProduct.localizedDescription(isArabic),
                          style: TextStyle(
                            fontSize: 13,
                            color: context.appPalette.textMain.withValues(
                              alpha: 0.72,
                            ),
                            height: 1.4,
                          ),
                        ),
                      const SizedBox(height: 12),

                      // Info Badges Wrap (prevents 320px overflow cleanly)
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          _buildInfoBadge(
                            Icons.timer_outlined,
                            liveProduct.localizedPrepTime(isArabic),
                          ),
                          if (showCalories &&
                              liveProduct.calories.trim().isNotEmpty)
                            _buildInfoBadge(
                              Icons.local_fire_department_outlined,
                              RegExp(r'[a-zA-Z\u0600-\u06FF]')
                                      .hasMatch(liveProduct.calories)
                                  ? liveProduct.calories
                                  : '${liveProduct.calories} kcal',
                            ),
                          if (liveProduct.stamps > 0)
                            _buildInfoBadge(
                              Icons.card_giftcard_rounded,
                              isArabic
                                  ? (liveProduct.stamps == 1
                                        ? 'كوب ولاء'
                                        : '${liveProduct.stamps} أختام ولاء')
                                  : '+${liveProduct.stamps} ${liveProduct.stamps == 1 ? 'Stamp' : 'Stamps'}',
                            ),
                        ],
                      ),
                      if (isLoadingDetails) ...[
                        const SizedBox(height: 12),
                        LinearProgressIndicator(
                          minHeight: 2,
                          color: context.appPalette.secondary,
                          backgroundColor: context.appPalette.surfaceAlt,
                        ),
                      ],
                    ],
                  ),
                ),
              ),

              Divider(thickness: 4, color: context.appPalette.surfaceAlt),

              // 3. Section: Size / Shot
              if (liveProduct.hasSizes && liveProduct.sizeOptions.isNotEmpty) ...[
                FadeSlideTransition(
                  delay: const Duration(milliseconds: 150),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _buildSectionHeader(
                        title: isArabic
                            ? 'الحجم والشوت (Size)'
                            : 'Size & Shots',
                        subtitle: isArabic
                            ? 'إجباري • اختر 1'
                            : 'Required • Pick 1',
                      ),
                      ...liveProduct.sizeOptions.map((opt) {
                        final isSelected = _selectedSize.name == opt.name;
                        final label = Product.cleanOptionLabel(
                          isArabic ? opt.name : opt.nameEn,
                          opt.extraPrice,
                        );
                        return _buildSingleChoiceCard(
                          label: label,
                          extraPrice: opt.extraPrice,
                          currency: currency,
                          isSelected: isSelected,
                          onTap: () => setState(() => _selectedSize = opt),
                        );
                      }),
                    ],
                  ),
                ),
                Divider(thickness: 4, color: context.appPalette.surfaceAlt),
              ],

              // 4. Section: Milk selection (unified card design, clean price)
              if (liveProduct.hasMilkOptions &&
                  liveProduct.milkOptions.isNotEmpty) ...[
                FadeSlideTransition(
                  delay: const Duration(milliseconds: 190),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _buildSectionHeader(
                        title: isArabic ? 'نوع الحليب' : 'Milk Choice',
                        subtitle: isArabic ? 'إجباري • اختر 1' : 'Required • Pick 1',
                      ),
                      ...liveProduct.milkOptions.map((option) {
                        final isSelected = _selectedMilk?.name == option.name;
                        final label = Product.cleanOptionLabel(
                          isArabic ? option.name : option.nameEn,
                          option.extraPrice,
                        );
                        return _buildSingleChoiceCard(
                          label: label,
                          extraPrice: option.extraPrice,
                          currency: currency,
                          isSelected: isSelected,
                          onTap: () => setState(() => _selectedMilk = option),
                        );
                      }),
                    ],
                  ),
                ),
                Divider(thickness: 4, color: context.appPalette.surfaceAlt),
              ],

              // 5. Section: Customization & Add-ons
              if (liveProduct.hasExtras &&
                  liveProduct.addOnOptions.isNotEmpty) ...[
                FadeSlideTransition(
                  delay: const Duration(milliseconds: 200),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _buildSectionHeader(
                        title: isArabic
                            ? 'الإضافات والتخصيص (Add-ons)'
                            : 'Custom Add-ons',
                        subtitle: isArabic
                            ? 'اختياري • تحكم في مكونات مشروبك'
                            : 'Optional • Customize recipe',
                      ),
                      ...liveProduct.addOnOptions.map((addOn) {
                        final isChecked = _selectedAddOns.any(
                          (item) => item.name == addOn.name,
                        );
                        final label = Product.cleanOptionLabel(
                          isArabic ? addOn.name : addOn.nameEn,
                          addOn.extraPrice,
                        );
                        return PressableScale(
                          scaleFactor: 0.98,
                          onTap: () {
                            setState(() {
                              if (isChecked) {
                                _selectedAddOns.removeWhere(
                                  (item) => item.name == addOn.name,
                                );
                              } else {
                                _selectedAddOns.add(addOn);
                              }
                            });
                          },
                          child: Container(
                            margin: const EdgeInsets.symmetric(
                              horizontal: 20,
                              vertical: 4,
                            ),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 10,
                            ),
                            decoration: BoxDecoration(
                              color: isChecked
                                  ? context.appPalette.surfaceAlt
                                  : context.appPalette.surface,
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(
                                color: isChecked
                                    ? context.appPalette.secondary
                                    : context.appPalette.border,
                                width: isChecked ? 1.5 : 1.0,
                              ),
                            ),
                            child: Row(
                              children: [
                                Icon(
                                  isChecked
                                      ? Icons.check_box_rounded
                                      : Icons.check_box_outline_blank_rounded,
                                  color: isChecked
                                      ? context.appPalette.secondary
                                      : context.appPalette.textMuted,
                                  size: 20,
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    label,
                                    style: TextStyle(
                                      fontSize: 13.5,
                                      fontWeight: isChecked
                                          ? FontWeight.w800
                                          : FontWeight.w600,
                                      color: context.appPalette.textMain,
                                    ),
                                  ),
                                ),
                                if (addOn.extraPrice > 0)
                                  Text(
                                    '+${Product.formatPrice(addOn.extraPrice)} $currency',
                                    style: TextStyle(
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.bold,
                                      color: context.appPalette.secondary,
                                    ),
                                  )
                                else
                                  Text(
                                    isArabic ? 'مجاناً' : 'Free',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w700,
                                      color: AppColors.success,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        );
                      }),
                    ],
                  ),
                ),
                Divider(thickness: 4, color: context.appPalette.surfaceAlt),
              ],

              // 6. Section: Sweetness Level (shows extra price when > 0!)
              if (liveProduct.hasSugarOptions &&
                  liveProduct.sweetnessOptions.isNotEmpty) ...[
                FadeSlideTransition(
                  delay: const Duration(milliseconds: 250),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _buildSectionHeader(
                        title: isArabic
                            ? 'درجة الحلاوة (Sweetness)'
                            : 'Sweetness Level',
                        subtitle: isArabic
                            ? 'اختر مستوى السكر'
                            : 'Select sweetness',
                      ),
                      Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 20,
                          vertical: 4,
                        ),
                        child: Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: liveProduct.sweetnessOptions
                              .asMap()
                              .entries
                              .map((entry) {
                                final optionIndex = entry.key;
                                final opt = entry.value;
                                final isSelected = _selectedSweetness == opt;
                                final englishLabel =
                                    optionIndex <
                                        liveProduct.sweetnessOptionsEn.length
                                    ? liveProduct
                                          .sweetnessOptionsEn[optionIndex]
                                    : opt;
                                final extraPrice =
                                    optionIndex <
                                        liveProduct.sweetnessOptionPrices.length
                                    ? liveProduct
                                          .sweetnessOptionPrices[optionIndex]
                                    : 0.0;
                                final cleanLabel = Product.cleanOptionLabel(
                                  isArabic ? opt : englishLabel,
                                  extraPrice,
                                );
                                final chipText = extraPrice > 0
                                    ? '$cleanLabel (+${Product.formatPrice(extraPrice)} $currency)'
                                    : cleanLabel;
                                return PressableScale(
                                  scaleFactor: 0.94,
                                  onTap: () =>
                                      setState(() => _selectedSweetness = opt),
                                  child: AnimatedContainer(
                                    duration: const Duration(milliseconds: 180),
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 14,
                                      vertical: 8,
                                    ),
                                    decoration: BoxDecoration(
                                      color: isSelected
                                          ? context.appPalette.textMain
                                          : context.appPalette.surface,
                                      borderRadius: BorderRadius.circular(16),
                                      border: Border.all(
                                        color: isSelected
                                            ? context.appPalette.textMain
                                            : context.appPalette.border,
                                      ),
                                    ),
                                    child: Text(
                                      chipText,
                                      style: TextStyle(
                                        fontSize: 12,
                                        fontWeight: isSelected
                                            ? FontWeight.w800
                                            : FontWeight.w600,
                                        color: isSelected
                                            ? Colors.white
                                            : context.appPalette.textMain,
                                      ),
                                    ),
                                  ),
                                );
                              })
                              .toList(growable: false),
                        ),
                      ),
                    ],
                  ),
                ),
                Divider(thickness: 4, color: context.appPalette.surfaceAlt),
              ],

              // 7. Section: Special Instructions (bounded to 300 chars matching server)
              FadeSlideTransition(
                delay: const Duration(milliseconds: 300),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _buildSectionHeader(
                        title: isArabic
                            ? 'ملاحظات خاصة للكافيه'
                            : 'Special Instructions',
                        subtitle: isArabic ? 'اختياري' : 'Optional',
                      ),
                      TextField(
                        controller: _notesController,
                        maxLines: 2,
                        maxLength: _maxNotesLength,
                        style: TextStyle(
                          fontSize: 13,
                          color: context.appPalette.textMain,
                        ),
                        decoration: InputDecoration(
                          hintText: isArabic
                              ? 'مثال: رجاءً وضع حليب اللوز منفصل، الكوب ساخن جداً...'
                              : 'e.g. Extra hot, separate sleeve, no sugar...',
                          hintStyle: TextStyle(
                            fontSize: 12,
                            color: context.appPalette.textMuted,
                          ),
                          filled: true,
                          fillColor: context.appPalette.surfaceAlt,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(14),
                            borderSide: BorderSide(
                              color: context.appPalette.border,
                            ),
                          ),
                          enabledBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(14),
                            borderSide: BorderSide(
                              color: context.appPalette.border,
                            ),
                          ),
                          focusedBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(14),
                            borderSide: BorderSide(
                              color: context.appPalette.secondary,
                              width: 1.5,
                            ),
                          ),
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
      ),

      // 8. Sticky Bottom Add to Cart Bar inside bottomNavigationBar + SafeArea (never overlaps options!)
      bottomNavigationBar: SafeArea(
        top: false,
        child: Container(
          decoration: BoxDecoration(
            color: context.appPalette.surface,
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.06),
                blurRadius: 16,
                offset: const Offset(0, -4),
              ),
            ],
            border: Border(top: BorderSide(color: context.appPalette.border)),
          ),
          child: ResponsiveLayout.centeredBody(
            maxWidth: 760,
            heightFactor: 1.0,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 12),
              child: Row(
                children: [
                  // Quantity Stepper: [ - 1 + ] (capped at _maxItemQuantity)
                  Container(
                    height: 48,
                    decoration: BoxDecoration(
                      color: context.appPalette.surfaceAlt,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: context.appPalette.border),
                    ),
                    child: Row(
                      children: [
                        PressableScale(
                          scaleFactor: 0.85,
                          onTap: () {
                            if (_quantity > 1) {
                              setState(() => _quantity--);
                            }
                          },
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 8,
                            ),
                            child: Icon(
                              Icons.remove,
                              size: 18,
                              color: _quantity > 1
                                  ? context.appPalette.textMain
                                  : context.appPalette.textMuted,
                            ),
                          ),
                        ),
                        AnimatedSwitcher(
                          duration: const Duration(milliseconds: 150),
                          child: Text(
                            '$_quantity',
                            key: ValueKey<int>(_quantity),
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w900,
                              color: context.appPalette.textMain,
                            ),
                          ),
                        ),
                        PressableScale(
                          scaleFactor: 0.85,
                          onTap: () {
                            if (_quantity < _maxItemQuantity) {
                              setState(() => _quantity++);
                            }
                          },
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 8,
                            ),
                            child: Icon(
                              Icons.add,
                              size: 18,
                              color: _quantity < _maxItemQuantity
                                  ? context.appPalette.textMain
                                  : context.appPalette.textMuted,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(width: 12),

                  // Big CTA Button
                  Expanded(
                    child: SizedBox(
                      height: 48,
                      child: PressableScale(
                        scaleFactor: canOrder ? 0.96 : 1.0,
                        onTap: () =>
                            _handleAddToCart(appState, liveProduct, liveCafe),
                        child: Container(
                          decoration: BoxDecoration(
                            color: canOrder
                                ? context.appPalette.primary
                                : context.appPalette.textMuted,
                            borderRadius: BorderRadius.circular(16),
                            boxShadow: canOrder
                                ? [
                                    BoxShadow(
                                      color: context.appPalette.textMain
                                          .withValues(alpha: 0.28),
                                      blurRadius: 12,
                                      offset: const Offset(0, 4),
                                    ),
                                  ]
                                : null,
                          ),
                          alignment: Alignment.center,
                          child: canOrder
                              ? Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Flexible(
                                      child: Text(
                                        isArabic
                                            ? 'إضافة إلى السلة'
                                            : 'Add to Basket',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          color: context.appPalette.onPrimary,
                                          fontSize: 14.5,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 8),
                                    AnimatedSwitcher(
                                      duration: const Duration(
                                        milliseconds: 180,
                                      ),
                                      child: Text(
                                        '• ${Product.formatPrice(totalPrice)} $currency',
                                        key: ValueKey<double>(totalPrice),
                                        style: TextStyle(
                                          fontSize: 14.5,
                                          fontWeight: FontWeight.w900,
                                          color: context.appPalette.accent,
                                        ),
                                      ),
                                    ),
                                  ],
                                )
                              : Text(
                                  isLoadingDetails
                                      ? (isArabic
                                            ? 'جاري تحميل الخيارات...'
                                            : 'Loading options...')
                                      : !liveCafe.isOpen
                                      ? (isArabic
                                            ? 'المقهى مغلق حالياً'
                                            : 'Café Closed')
                                      : (isArabic
                                            ? 'غير متاح حالياً'
                                            : 'Sold Out'),
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 14,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildSingleChoiceCard({
    required String label,
    required double extraPrice,
    required String currency,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    return PressableScale(
      scaleFactor: 0.98,
      onTap: onTap,
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 20, vertical: 4),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: isSelected
              ? context.appPalette.surfaceAlt
              : context.appPalette.surface,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: isSelected
                ? context.appPalette.secondary
                : context.appPalette.border,
            width: isSelected ? 1.5 : 1.0,
          ),
        ),
        child: Row(
          children: [
            Icon(
              isSelected
                  ? Icons.radio_button_checked
                  : Icons.radio_button_unchecked,
              color: isSelected
                  ? context.appPalette.secondary
                  : context.appPalette.textMuted,
              size: 20,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                label,
                style: TextStyle(
                  fontSize: 13.5,
                  fontWeight: isSelected ? FontWeight.w800 : FontWeight.w600,
                  color: context.appPalette.textMain,
                ),
              ),
            ),
            if (extraPrice > 0)
              Text(
                '+${Product.formatPrice(extraPrice)} $currency',
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.bold,
                  color: context.appPalette.secondary,
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildInfoBadge(IconData icon, String text) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: context.appPalette.surfaceAlt,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: context.appPalette.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: context.appPalette.secondary),
          const SizedBox(width: 5),
          Text(
            text,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w700,
              color: context.appPalette.textMain,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSectionHeader({
    required String title,
    required String subtitle,
  }) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 8),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Flexible(
            flex: 3,
            child: Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 14.5,
                fontWeight: FontWeight.w800,
                color: context.appPalette.textMain,
              ),
            ),
          ),
          const SizedBox(width: 8),
          Flexible(
            flex: 2,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2.5),
              decoration: BoxDecoration(
                color: context.appPalette.surfaceAlt,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                subtitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  color: context.appPalette.textMain.withValues(alpha: 0.65),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
