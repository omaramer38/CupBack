import 'package:flutter/material.dart';

import '../core/models/cafe.dart';
import '../core/models/cafe_offer.dart';
import '../core/models/cart_item.dart';
import '../core/models/loyalty_models.dart';
import '../core/models/product.dart';
import '../core/state/app_state.dart';
import '../core/theme/app_colors.dart';
import '../core/theme/app_palette.dart';
import '../core/theme/app_theme.dart';
import '../core/widgets/cached_network_image_view.dart';
import '../core/widgets/responsive_layout.dart';
import 'order_tracking_screen.dart';

class _ResolvedDiscount {
  final String? source; // 'offer' | 'loyalty' | 'personal'
  final double amount;
  final String? offerCode;
  final String? title;
  final String? loyaltyProgramId;
  final String? ineligibilityReason;

  const _ResolvedDiscount({
    this.source,
    this.amount = 0.0,
    this.offerCode,
    this.title,
    this.loyaltyProgramId,
    this.ineligibilityReason,
  });

  static const empty = _ResolvedDiscount();
}

class CartScreen extends StatefulWidget {
  const CartScreen({super.key});

  @override
  State<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends State<CartScreen> {
  static const String _pickupOrderType = 'استلام من الكافيه (Pickup)';

  String _paymentMethod = 'cash'; // 'cash' | 'visa'
  bool _isSubmitting = false;
  bool _isValidatingCode = false;
  bool _isHandlingAuthPrompt = false;

  final _notesController = TextEditingController();
  final _promoCodeController = TextEditingController();

  String? _discountSource; // 'personal' | 'offer' | 'loyalty'
  Map<String, dynamic>? _personalDiscount;
  CafeOffer? _selectedOffer;
  String? _loyaltyProgramId;
  String? _promoError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final appState = AppStateScope.of(context);
      final cafeId = appState.cartCafeId;
      if (cafeId != null) {
        if (!appState.isCafeDetailsLoaded(cafeId)) {
          appState.loadCafeDetails(cafeId);
        }
        // Single consolidated checkout-context request (20s client TTL + Redis backed)
        appState
            .loadCheckoutContext(cafeId)
            .then((pd) {
              if (mounted) {
                setState(() {
                  _personalDiscount = pd;
                });
              }
            })
            .catchError((_) {});
      }
    });
  }

  @override
  void dispose() {
    _notesController.dispose();
    _promoCodeController.dispose();
    super.dispose();
  }

  _ResolvedDiscount _resolveDiscount(AppState appState, bool isArabic) {
    final cart = appState.cart;
    final subtotal = appState.cartSubtotal;
    final cafeId = appState.cartCafeId;
    if (cart.isEmpty || _discountSource == null || cafeId == null) {
      return _ResolvedDiscount.empty;
    }

    if (_discountSource == 'offer' && _selectedOffer != null) {
      final loyaltyCard = appState.getLoyaltyCardForCafe(cafeId);
      final stamps = loyaltyCard?.currentStamps ?? 0;
      final preview = _selectedOffer!.previewDiscount(
        items: cart,
        subtotal: subtotal,
        customerStampsCount: stamps,
      );
      if (!preview.eligible) {
        return _ResolvedDiscount(
          source: 'offer',
          amount: 0.0,
          offerCode: (_selectedOffer!.code?.isNotEmpty == true)
              ? _selectedOffer!.code
              : _selectedOffer!.title,
          title: _selectedOffer!.localizedTitle(isArabic),
          ineligibilityReason: preview.localizedReason(isArabic),
        );
      }
      return _ResolvedDiscount(
        source: 'offer',
        amount: preview.discount,
        offerCode: (_selectedOffer!.code?.isNotEmpty == true)
            ? _selectedOffer!.code
            : _selectedOffer!.title,
        title: _selectedOffer!.localizedTitle(isArabic),
      );
    }

    if (_discountSource == 'loyalty') {
      final loyaltyCard = appState.getLoyaltyCardForCafe(cafeId);
      if (loyaltyCard == null || !loyaltyCard.isRewardUnlocked) {
        return _ResolvedDiscount(
          source: 'loyalty',
          amount: 0.0,
          ineligibilityReason: isArabic
              ? 'مكافأة الولاء لم تعد متاحة.'
              : 'Loyalty reward is no longer unlocked.',
        );
      }
      final preview = loyaltyCard.previewDiscount(
        items: cart,
        subtotal: subtotal,
      );
      if (!preview.eligible) {
        return _ResolvedDiscount(
          source: 'loyalty',
          amount: 0.0,
          loyaltyProgramId: loyaltyCard.program.id,
          title: loyaltyCard.program.localizedTitle(isArabic),
          ineligibilityReason: preview.localizedReason(isArabic),
        );
      }
      return _ResolvedDiscount(
        source: 'loyalty',
        amount: preview.discount,
        loyaltyProgramId: loyaltyCard.program.id,
        title: loyaltyCard.program.localizedTitle(isArabic),
      );
    }

    if (_discountSource == 'personal' && _personalDiscount != null) {
      final pd = _personalDiscount!;
      final minOrder = (pd['minOrder'] as num?)?.toDouble() ?? 0.0;
      if (minOrder > 0 && subtotal < minOrder) {
        return _ResolvedDiscount(
          source: 'personal',
          amount: 0.0,
          title: pd['discountTitle']?.toString(),
          ineligibilityReason: isArabic
              ? 'الحد الأدنى للاستفادة من خصمك الخاص هو ${minOrder.toStringAsFixed(0)} ج.م.'
              : 'Minimum order for your personal perk is ${minOrder.toStringAsFixed(0)} EGP.',
        );
      }
      final eligibleItems = cart
          .where((it) => !it.isFreeReward && !it.product.hasActiveProductDiscount)
          .toList();
      if (eligibleItems.isEmpty) {
        return _ResolvedDiscount(
          source: 'personal',
          amount: 0.0,
          title: pd['discountTitle']?.toString(),
          ineligibilityReason: isArabic
              ? 'الأصناف في السلة عليها خصم بالفعل ولا يمكن جمع خصمين على نفس الصنف.'
              : 'Cart items are already discounted and cannot stack discounts.',
        );
      }
      final eligibleSubtotal = eligibleItems.fold<double>(
        0.0,
        (sum, it) => sum + it.totalPrice,
      );
      final dType = pd['discountType']?.toString() ?? 'percentage';
      final dVal = (pd['discountValue'] as num?)?.toDouble() ?? 0.0;
      final maxCap = (pd['maxCap'] as num?)?.toDouble() ?? 0.0;
      double calculated = 0.0;
      if (dType == 'percentage') {
        calculated = eligibleSubtotal * (dVal.clamp(0.0, 100.0) / 100.0);
      } else if (dType == 'fixed') {
        calculated = dVal;
      } else if (dType == 'free') {
        double minPrice = eligibleItems.first.unitPrice;
        for (final it in eligibleItems) {
          if (it.unitPrice < minPrice) minPrice = it.unitPrice;
        }
        calculated = minPrice;
      }
      if (maxCap > 0 && calculated > maxCap) calculated = maxCap;
      calculated =
          (calculated.clamp(0.0, eligibleSubtotal).clamp(0.0, subtotal) * 100)
              .roundToDouble() /
          100;
      final title = pd['discountTitle']?.toString().isNotEmpty == true
          ? pd['discountTitle'].toString()
          : (pd['discount']?.toString() ??
                (isArabic ? 'خصمك الخاص' : 'Personal Perk'));
      return _ResolvedDiscount(
        source: 'personal',
        amount: calculated,
        title: title,
      );
    }

    return _ResolvedDiscount.empty;
  }

  void _applyOffer(CafeOffer offer, AppState appState, bool isArabic) {
    final cafeId = appState.cartCafeId;
    final loyaltyCard = cafeId != null
        ? appState.getLoyaltyCardForCafe(cafeId)
        : null;
    final preview = offer.previewDiscount(
      items: appState.cart,
      subtotal: appState.cartSubtotal,
      customerStampsCount: loyaltyCard?.currentStamps ?? 0,
    );
    if (!preview.eligible) {
      setState(() {
        _promoError = preview.localizedReason(isArabic);
      });
      return;
    }
    setState(() {
      _discountSource = 'offer';
      _selectedOffer = offer;
      _loyaltyProgramId = null;
      _promoError = null;
    });
  }

  void _applyLoyaltyReward(
    CustomerLoyaltyCard card,
    AppState appState,
    bool isArabic,
  ) {
    final preview = card.previewDiscount(
      items: appState.cart,
      subtotal: appState.cartSubtotal,
    );
    if (!preview.eligible) {
      setState(() {
        _promoError = preview.localizedReason(isArabic);
      });
      return;
    }
    setState(() {
      _discountSource = 'loyalty';
      _loyaltyProgramId = card.program.id;
      _selectedOffer = null;
      _promoError = null;
      _promoCodeController.clear();
    });
  }

  void _applyPersonalDiscount(AppState appState, bool isArabic) {
    final pd = _personalDiscount;
    if (pd == null) return;
    setState(() {
      _discountSource = 'personal';
      _loyaltyProgramId = null;
      _selectedOffer = null;
      _promoError = null;
      _promoCodeController.clear();
    });
    final resolved = _resolveDiscount(appState, isArabic);
    if (resolved.ineligibilityReason != null) {
      setState(() {
        _discountSource = null;
        _promoError = resolved.ineligibilityReason;
      });
    }
  }

  void _removeAppliedOffer() {
    setState(() {
      _discountSource = null;
      _loyaltyProgramId = null;
      _selectedOffer = null;
      _promoError = null;
      _promoCodeController.clear();
    });
  }

  Future<void> _handleApplyCode(AppState appState, bool isArabic) async {
    if (_isValidatingCode) return;
    final code = _promoCodeController.text.trim().toUpperCase();
    if (code.isEmpty) return;
    final cafeId = appState.cartCafeId;
    if (cafeId == null) return;

    final genericInvalidError = isArabic
        ? 'كود الخصم غير صالح أو غير قابل للتطبيق على هذا الطلب.'
        : 'Promo code is invalid or not applicable to this order.';

    final offers = appState.offers
        .where((o) => o.isActive && o.cafeId == cafeId)
        .toList();
    final localMatch = offers
        .where(
          (o) =>
              (o.code != null && o.code!.trim().toUpperCase() == code) ||
              ((o.code == null || o.code!.trim().isEmpty) &&
                  o.title.trim().toUpperCase() == code),
        )
        .firstOrNull;

    if (localMatch != null) {
      final loyaltyCard = appState.getLoyaltyCardForCafe(cafeId);
      final preview = localMatch.previewDiscount(
        items: appState.cart,
        subtotal: appState.cartSubtotal,
        customerStampsCount: loyaltyCard?.currentStamps ?? 0,
      );
      if (!preview.eligible) {
        // Never leak offer-specific rules or code existence from manual promo input
        setState(() {
          _promoError = genericInvalidError;
        });
        return;
      }
      _applyOffer(localMatch, appState, isArabic);
      return;
    }

    // Fallback to server-side constant-time validation for targeted promo codes
    if (appState.isCustomer) {
      setState(() {
        _isValidatingCode = true;
        _promoError = null;
      });
      try {
        final validated = await appState.validateOfferCode(
          cafeId: cafeId,
          code: code,
        );
        if (!mounted) return;
        if (validated != null && validated['offer'] is Map) {
          final offer = CafeOffer.fromJson(
            Map<String, dynamic>.from(validated['offer'] as Map),
          );
          _applyOffer(offer, appState, isArabic);
          return;
        }
        setState(() {
          _promoError = genericInvalidError;
        });
      } finally {
        if (mounted) {
          setState(() => _isValidatingCode = false);
        }
      }
      return;
    }

    setState(() {
      _promoError = genericInvalidError;
    });
  }

  Future<void> _confirmClearCart(AppState appState, bool isArabic) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(isArabic ? 'مسح السلة؟' : 'Clear Cart?'),
        content: Text(
          isArabic
              ? 'هل تريد حذف جميع المشروبات من سلة الطلبات؟'
              : 'Remove all items from your cart?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(isArabic ? 'تراجع' : 'Cancel'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: AppColors.error),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(
              isArabic ? 'مسح' : 'Clear',
              style: const TextStyle(color: Colors.white),
            ),
          ),
        ],
      ),
    );
    if (confirmed == true && mounted) {
      appState.clearCart();
    }
  }

  void _handleSelectPaymentMethod(
    String method,
    Cafe? activeCafe,
    bool isArabic,
  ) {
    if (method == 'cash') {
      if (activeCafe != null && !activeCafe.allowCashOnCounter) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              isArabic
                  ? 'هذا الكافيه لا يدعم الدفع كاش حالياً.'
                  : 'Cash payment is currently disabled for this café.',
            ),
          ),
        );
        return;
      }
      setState(() => _paymentMethod = 'cash');
      return;
    }

    // Online Visa / Card Payment
    final isGatewayEnabled =
        (activeCafe?.onlinePaymentGatewayLive ?? false) &&
        (activeCafe?.allowDigitalPayments ?? false);
    if (!isGatewayEnabled) {
      showModalBottomSheet<void>(
        context: context,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
        ),
        builder: (ctx) => Padding(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: context.appPalette.primary.withValues(alpha: 0.12),
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      Icons.credit_card_rounded,
                      color: context.appPalette.primary,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      isArabic
                          ? 'الدفع أونلاين بالفيزا قيد التفعيل'
                          : 'Online Card Payment Coming Soon',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: context.appPalette.textMain,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Text(
                isArabic
                    ? 'جاري إنهاء الربط التقني مع بوابة الدفع الإلكتروني (Visa / Mastercard) لتفعيل الدفع الفوري الآمن خلال الأيام القادمة. يمكنك حالياً إتمام طلبك عبر الدفع كاش عند الاستلام.'
                    : 'We are finalizing integration with our payment gateway (Visa / Mastercard). Please use Cash on Pickup in the meantime.',
                style: TextStyle(
                  fontSize: 12.5,
                  height: 1.5,
                  color: context.appPalette.textMuted,
                ),
              ),
              const SizedBox(height: 18),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  onPressed: () => Navigator.pop(ctx),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: context.appPalette.primary,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                  ),
                  child: Text(
                    isArabic ? 'حسناً، متابعة بالكاش' : 'Got it, continue with Cash',
                    style: TextStyle(
                      color: context.appPalette.onPrimary,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      );
      return;
    }

    setState(() => _paymentMethod = 'visa');
  }

  Future<void> _handleConfirmOrder(AppState appState) async {
    if (appState.cart.isEmpty ||
        _isSubmitting ||
        appState.isPlacingOrder ||
        _isHandlingAuthPrompt) {
      return;
    }
    final isArabic = appState.strings.isArabic;

    if (!appState.isCustomer) {
      _isHandlingAuthPrompt = true;
      try {
        final goSignIn = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text(isArabic ? 'تسجيل الدخول مطلوب' : 'Sign in required'),
            content: Text(
              isArabic
                  ? 'سجّل دخولك برقم الهاتف لإرسال طلبك ومتابعته.'
                  : 'Sign in with your phone number to submit and track your order.',
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx, false),
                child: Text(isArabic ? 'إلغاء' : 'Cancel'),
              ),
              ElevatedButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: Text(isArabic ? 'تسجيل الدخول' : 'Sign In'),
              ),
            ],
          ),
        );
        if (goSignIn == true && mounted) {
          appState.exitGuestMode();
          Navigator.of(context).popUntil((route) => route.isFirst);
        }
      } finally {
        _isHandlingAuthPrompt = false;
      }
      return;
    }

    // Prevent submitting when customer already has an active order locally
    if (appState.activeOrder != null) {
      final active = appState.activeOrder!;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'لديك طلب نشط حالياً. استلمه أولاً قبل إنشاء طلب جديد.'
                : 'You already have an active order. Complete pickup first.',
          ),
          action: SnackBarAction(
            label: isArabic ? 'متابعة الطلب' : 'Track Order',
            onPressed: () {
              if (!mounted) return;
              Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => OrderTrackingScreen(order: active),
                ),
              );
            },
          ),
        ),
      );
      return;
    }

    final currentCafe = appState.cartCafeId != null
        ? appState.cafes
              .where((c) => c.id == appState.cartCafeId)
              .firstOrNull
        : null;

    if (currentCafe != null && !currentCafe.isOpen) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'هذا الكافيه مغلق حالياً ولا يستقبل طلبات جديدة.'
                : 'This café is currently closed and not accepting orders.',
          ),
        ),
      );
      return;
    }

    final resolvedDiscount = _resolveDiscount(appState, isArabic);
    if (resolvedDiscount.ineligibilityReason != null) {
      setState(() {
        _promoError = resolvedDiscount.ineligibilityReason;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(resolvedDiscount.ineligibilityReason!)),
      );
      return;
    }

    final afterDiscount = (appState.cartSubtotal - resolvedDiscount.amount) > 0
        ? (appState.cartSubtotal - resolvedDiscount.amount)
        : 0.0;
    if (currentCafe != null &&
        currentCafe.minOrderValueEgp > 0 &&
        afterDiscount < currentCafe.minOrderValueEgp) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'الحد الأدنى للطلب في هذا الكافيه هو ${Product.formatPrice(currentCafe.minOrderValueEgp)} ج.م.'
                : 'Minimum order for this café is ${Product.formatPrice(currentCafe.minOrderValueEgp)} EGP.',
          ),
        ),
      );
      return;
    }

    if (_paymentMethod == 'visa' &&
        !((currentCafe?.onlinePaymentGatewayLive ?? false) &&
            (currentCafe?.allowDigitalPayments ?? false))) {
      _handleSelectPaymentMethod('visa', currentCafe, isArabic);
      return;
    }

    setState(() => _isSubmitting = true);

    try {
      final order = await appState.placeOrder(
        orderType: _pickupOrderType,
        paymentMethod: _paymentMethod == 'visa'
            ? 'دفع أونلاين (Visa / Mastercard)'
            : 'كاش عند الاستلام (Cash on Pickup)',
        notes: _notesController.text.trim().isNotEmpty
            ? _notesController.text.trim()
            : null,
        offerCode: resolvedDiscount.source == 'offer'
            ? resolvedDiscount.offerCode
            : null,
        discountSource: resolvedDiscount.source,
        loyaltyProgramId: resolvedDiscount.source == 'loyalty'
            ? resolvedDiscount.loyaltyProgramId
            : null,
        discount: resolvedDiscount.amount,
        discountReason: resolvedDiscount.title,
      );
      if (!mounted) return;
      if (order == null) {
        final serverMsg = appState.lastBackendError;
        final is409 = appState.lastBackendStatusCode == 409;
        if (is409) {
          await appState.syncCustomerActiveOrder();
          if (!mounted) return;
        }
        final syncedActive = appState.activeOrder;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              (serverMsg != null && serverMsg.trim().isNotEmpty)
                  ? serverMsg
                  : (isArabic
                        ? 'تعذر إرسال الطلب. السلة محفوظة، حاول مرة أخرى.'
                        : 'Order was not sent. Your cart is still saved; try again.'),
            ),
            action: syncedActive != null
                ? SnackBarAction(
                    label: isArabic ? 'متابعة الطلب' : 'Track Order',
                    onPressed: () {
                      if (!mounted) return;
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) =>
                              OrderTrackingScreen(order: syncedActive),
                        ),
                      );
                    },
                  )
                : null,
          ),
        );
        return;
      }

      Navigator.pushReplacement(
        context,
        MaterialPageRoute(builder: (_) => OrderTrackingScreen(order: order)),
      );
    } finally {
      if (mounted) {
        setState(() => _isSubmitting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final strings = appState.strings;
    final isArabic = strings.isArabic;
    final cart = appState.cart;

    if (cart.isEmpty) {
      return Scaffold(
        backgroundColor: context.appPalette.background,
        appBar: AppBar(
          title: Text(isArabic ? 'سلة الطلبات' : 'Cart'),
          backgroundColor: context.appPalette.surface,
          elevation: 0,
        ),
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.shopping_bag_outlined,
                size: 70,
                color: context.appPalette.textMuted.withValues(alpha: 0.5),
              ),
              const SizedBox(height: 16),
              Text(
                isArabic ? 'سلتك فارغة حالياً' : 'Your cart is empty',
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.bold,
                  color: context.appPalette.textMain,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                isArabic
                    ? 'تصفح قائمة المقاهي واختر مشروباتك المفضلة'
                    : 'Explore cafés and add your favorite drinks',
                style: TextStyle(
                  fontSize: 12,
                  color: context.appPalette.textMuted,
                ),
              ),
              const SizedBox(height: 20),
              ElevatedButton(
                onPressed: () => Navigator.pop(context),
                style: ElevatedButton.styleFrom(
                  backgroundColor: context.appPalette.primary,
                ),
                child: Text(isArabic ? 'تصفح المقاهي' : 'Explore Cafés'),
              ),
            ],
          ),
        ),
      );
    }

    final cafeId = appState.cartCafeId;
    final Cafe? activeCafe = cafeId != null
        ? appState.cafes.where((c) => c.id == cafeId).firstOrNull
        : null;
    final resolvedDiscount = _resolveDiscount(appState, isArabic);
    final currency = isArabic ? 'ج.م' : 'EGP';
    final isVisaReady =
        (activeCafe?.onlinePaymentGatewayLive ?? false) &&
        (activeCafe?.allowDigitalPayments ?? false);
    final busy = _isSubmitting || appState.isPlacingOrder;

    return Scaffold(
      backgroundColor: context.appPalette.background,
      appBar: AppBar(
        backgroundColor: context.appPalette.surface,
        elevation: 0,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              isArabic ? 'سلة الطلبات' : 'Cart',
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.bold,
                color: context.appPalette.textMain,
              ),
            ),
            Text(
              appState.cartCafeName ?? '',
              style: TextStyle(
                fontSize: 12,
                color: context.appPalette.textMuted,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: isArabic ? 'مسح السلة' : 'Clear Cart',
            icon: const Icon(
              Icons.delete_outline_rounded,
              color: AppColors.error,
            ),
            onPressed: busy ? null : () => _confirmClearCart(appState, isArabic),
          ),
        ],
      ),
      body: ResponsiveLayout.centeredBody(
        maxWidth: 720,
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // 1. Items List
              Text(
                isArabic ? 'المشروبات والطلبات المختارة' : 'Selected Items',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                  color: context.appPalette.textMain,
                ),
              ),
              const SizedBox(height: 12),
              ...cart.map((item) {
                return Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(14),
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
                      ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: Container(
                          width: 52,
                          height: 52,
                          color: context.appPalette.surfaceAlt,
                          child:
                              item.product.image != null &&
                                  item.product.image!.isNotEmpty
                              ? CachedAppImage(
                                  imageUrl: item.product.image!,
                                  fit: BoxFit.cover,
                                  cacheWidth: 160,
                                  fallbackBuilder: (_) => Center(
                                    child: Icon(
                                      Icons.coffee_rounded,
                                      color: context.appPalette.textMain,
                                      size: 22,
                                    ),
                                  ),
                                )
                              : Center(
                                  child: Icon(
                                    Icons.coffee_rounded,
                                    color: context.appPalette.textMain,
                                    size: 22,
                                  ),
                                ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              item.product.localizedName(isArabic),
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                                color: context.appPalette.textMain,
                              ),
                            ),
                            if (item.selectedSize != null ||
                                item.selectedAddOns.isNotEmpty ||
                                item.selectedSweetness != null)
                              Padding(
                                padding: const EdgeInsets.only(
                                  top: 2,
                                  bottom: 2,
                                ),
                                child: Text(
                                  [
                                    if (item.selectedSize != null)
                                      item.selectedSize!,
                                    if (item.selectedSweetness != null)
                                      item.selectedSweetness!,
                                    ...item.selectedAddOns,
                                  ].join(' • '),
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: context.appPalette.secondary,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            if (item.notes != null && item.notes!.isNotEmpty)
                              Text(
                                '${isArabic ? 'ملاحظة:' : 'Note:'} ${item.notes}',
                                style: TextStyle(
                                  fontSize: 10.5,
                                  color: context.appPalette.textMain.withValues(
                                    alpha: 0.6,
                                  ),
                                ),
                              ),
                            Text(
                              '${Product.formatPrice(item.unitPrice)} $currency',
                              style: TextStyle(
                                fontSize: 12,
                                color: context.appPalette.textMuted,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                      // Quantity Stepper
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: context.appPalette.surfaceAlt,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            InkWell(
                              onTap: busy
                                  ? null
                                  : () => appState.updateCartQuantity(
                                        item.product.id,
                                        -1,
                                        lineKey: item.lineKey,
                                      ),
                              child: Padding(
                                padding: const EdgeInsets.all(4),
                                child: Icon(
                                  Icons.remove,
                                  size: 14,
                                  color: context.appPalette.textMain,
                                ),
                              ),
                            ),
                            Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                              ),
                              child: Text(
                                '${item.quantity}',
                                style: TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 13,
                                  color: context.appPalette.textMain,
                                ),
                              ),
                            ),
                            InkWell(
                              onTap: busy
                                  ? null
                                  : () => appState.updateCartQuantity(
                                        item.product.id,
                                        1,
                                        lineKey: item.lineKey,
                                      ),
                              child: Padding(
                                padding: const EdgeInsets.all(4),
                                child: Icon(
                                  Icons.add,
                                  size: 14,
                                  color: context.appPalette.textMain,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                );
              }),
              const SizedBox(height: 20),

              // 2. Fulfillment Type (Pickup Only)
              Text(
                isArabic ? 'طريقة الاستلام' : 'Fulfillment Type',
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w800,
                  color: context.appPalette.textMain,
                ),
              ),
              const SizedBox(height: 10),
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: context.appPalette.surfaceAlt,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: context.appPalette.primary,
                    width: 1.5,
                  ),
                ),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: context.appPalette.primary.withValues(
                          alpha: 0.12,
                        ),
                        shape: BoxShape.circle,
                      ),
                      child: Icon(
                        Icons.shopping_bag_outlined,
                        color: context.appPalette.primary,
                        size: 20,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            isArabic ? 'استلام من الكافيه' : 'Pickup at Café',
                            style: TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.bold,
                              color: context.appPalette.textMain,
                            ),
                          ),
                          Text(
                            isArabic
                                ? 'استلم طلبك بنفسك من الفرع بدون انتظار'
                                : 'Collect your order fresh at the branch counter',
                            style: TextStyle(
                              fontSize: 11,
                              color: context.appPalette.textMuted,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Icon(
                      Icons.check_circle_rounded,
                      color: context.appPalette.primary,
                      size: 22,
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),

              // 3. Payment Method (Cash on Pickup + Online Visa Gateway Ready)
              Text(
                isArabic ? 'طريقة الدفع' : 'Payment Method',
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w800,
                  color: context.appPalette.textMain,
                ),
              ),
              const SizedBox(height: 10),
              _buildPaymentOptionCard(
                context: context,
                isArabic: isArabic,
                isSelected: _paymentMethod == 'cash',
                icon: Icons.payments_rounded,
                iconColor: AppColors.success,
                title: isArabic ? 'كاش عند الاستلام' : 'Cash on Pickup',
                subtitle: isArabic
                    ? 'ادفع نقداً عند استلام طلبك من الفرع'
                    : 'Pay in cash when picking up your order',
                onTap: () => _handleSelectPaymentMethod(
                  'cash',
                  activeCafe,
                  isArabic,
                ),
              ),
              const SizedBox(height: 10),
              _buildPaymentOptionCard(
                context: context,
                isArabic: isArabic,
                isSelected: _paymentMethod == 'visa',
                icon: Icons.credit_card_rounded,
                iconColor: const Color(0xFF1A56DB),
                title: isArabic
                    ? 'الدفع أونلاين (فيزا / ماستركارد)'
                    : 'Online Payment (Visa / Mastercard)',
                subtitle: isArabic
                    ? 'دفع إلكتروني آمن ومشفر بالبطاقة البنكية'
                    : 'Fast & encrypted online card checkout',
                badgeText: isVisaReady
                    ? null
                    : (isArabic ? 'قيد التفعيل خلال أيام' : 'Coming Soon'),
                trailingWidget: _buildCardBrandsBadge(),
                onTap: () => _handleSelectPaymentMethod(
                  'visa',
                  activeCafe,
                  isArabic,
                ),
              ),
              const SizedBox(height: 20),

              // 4. Notes to Barista
              Text(
                isArabic
                    ? 'ملاحظات إضافية للكافيه (اختياري)'
                    : 'Notes for Barista (Optional)',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: context.appPalette.textMain,
                ),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _notesController,
                maxLength: 300,
                maxLines: 2,
                minLines: 1,
                decoration: InputDecoration(
                  counterText: '',
                  hintText: isArabic
                      ? 'مثال: سكر خفيف، حليب شوفان، ثلج زيادة...'
                      : 'e.g. Extra ice, less sugar...',
                  hintStyle: TextStyle(
                    fontSize: 12,
                    color: context.appPalette.textMuted,
                  ),
                  filled: true,
                  fillColor: context.appPalette.surface,
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 12,
                  ),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(14),
                    borderSide: BorderSide(color: context.appPalette.border),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(14),
                    borderSide: BorderSide(color: context.appPalette.border),
                  ),
                ),
              ),
              const SizedBox(height: 20),

              // 4.5 Promo Code & Cafe Offers Section
              Text(
                isArabic
                    ? 'عروض وكوبونات الكافيه 🏷️'
                    : 'Cafe Offers & Promo Codes 🏷️',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                  color: context.appPalette.textMain,
                ),
              ),
              const SizedBox(height: 8),
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: context.appPalette.surface,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: context.appPalette.border,
                    width: 1,
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    // Active offers chips for this cafe
                    Builder(
                      builder: (context) {
                        if (cafeId == null) return const SizedBox.shrink();
                        final loyaltyCard = appState.getLoyaltyCardForCafe(
                          cafeId,
                        );
                        final stamps = loyaltyCard?.currentStamps ?? 0;
                        final nowCairo = DateTime.now().toUtc().add(
                          const Duration(hours: 2),
                        );
                        final todayCairo =
                            '${nowCairo.year.toString().padLeft(4, '0')}-${nowCairo.month.toString().padLeft(2, '0')}-${nowCairo.day.toString().padLeft(2, '0')}';
                        final cafeOffers = appState.offers
                            .where(
                              (o) =>
                                  o.isActive &&
                                  o.cafeId == cafeId &&
                                  (o.validFrom.isEmpty ||
                                      o.validFrom.compareTo(todayCairo) <= 0) &&
                                  (o.validUntil.isEmpty ||
                                      o.validUntil.compareTo(todayCairo) >= 0) &&
                                  // Do not show stamp-gated offers if customer hasn't reached requiredCups
                                  (o.requiredCups <= 0 ||
                                      stamps >= o.requiredCups),
                            )
                            .toList();
                        if (cafeOffers.isEmpty) return const SizedBox.shrink();
                        return Padding(
                          padding: const EdgeInsets.only(bottom: 12),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                isArabic
                                    ? 'العروض السارية من الكافيه:'
                                    : 'Active Cafe Offers:',
                                style: TextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.bold,
                                  color: context.appPalette.textMuted,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Wrap(
                                spacing: 8,
                                runSpacing: 6,
                                children: cafeOffers.map((offer) {
                                  final isSelected =
                                      _discountSource == 'offer' &&
                                      _selectedOffer?.id == offer.id;
                                  final preview = offer.previewDiscount(
                                    items: cart,
                                    subtotal: appState.cartSubtotal,
                                    customerStampsCount: stamps,
                                  );
                                  return ActionChip(
                                    label: Text(
                                      '🏷️ ${offer.localizedTitle(isArabic)} (${offer.discountTypeLabelAr})',
                                      style: TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.bold,
                                        color: isSelected
                                            ? context.appPalette.onPrimary
                                            : (preview.eligible
                                                  ? context.appPalette.textMain
                                                  : context
                                                        .appPalette
                                                        .textMuted),
                                      ),
                                    ),
                                    backgroundColor: isSelected
                                        ? context.appPalette.secondary
                                        : context.appPalette.surfaceAlt,
                                    onPressed: () {
                                      if (isSelected) {
                                        _removeAppliedOffer();
                                      } else {
                                        _applyOffer(offer, appState, isArabic);
                                      }
                                    },
                                  );
                                }).toList(),
                              ),
                            ],
                          ),
                        );
                      },
                    ),

                    Builder(
                      builder: (context) {
                        if (cafeId == null) return const SizedBox.shrink();
                        final loyaltyCard = appState.getLoyaltyCardForCafe(
                          cafeId,
                        );
                        if (loyaltyCard == null ||
                            !loyaltyCard.isRewardUnlocked) {
                          return const SizedBox.shrink();
                        }
                        final preview = loyaltyCard.previewDiscount(
                          items: cart,
                          subtotal: appState.cartSubtotal,
                        );
                        final isSelected = _discountSource == 'loyalty';
                        return Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: isSelected
                                ? const Color(0xFFE8F5E9)
                                : context.appPalette.surfaceAlt,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(
                              color: isSelected
                                  ? const Color(0xFF2E7D32)
                                  : context.appPalette.border,
                            ),
                          ),
                          child: Row(
                            children: [
                              const Text('🏆', style: TextStyle(fontSize: 18)),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      isArabic
                                          ? 'مكافأة ولاء: ${loyaltyCard.program.localizedTitle(true)}'
                                          : 'Loyalty Reward: ${loyaltyCard.program.localizedTitle(false)}',
                                      style: TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.bold,
                                        color: context.appPalette.textMain,
                                      ),
                                    ),
                                    Text(
                                      preview.eligible
                                          ? (isArabic
                                                ? 'خصم ${preview.discount.toStringAsFixed(1)} ج.م — تُصفَّر أختامك فور الاستخدام (${loyaltyCard.currentStamps} أختام)'
                                                : '${preview.discount.toStringAsFixed(1)} EGP off — resets your ${loyaltyCard.currentStamps} stamps upon order')
                                          : (preview.localizedReason(
                                                  isArabic,
                                                ) ??
                                                ''),
                                      style: TextStyle(
                                        fontSize: 10.5,
                                        color: preview.eligible
                                            ? context.appPalette.textMuted
                                            : AppColors.error,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              TextButton(
                                onPressed: preview.eligible || isSelected
                                    ? () {
                                        if (isSelected) {
                                          _removeAppliedOffer();
                                        } else {
                                          _applyLoyaltyReward(
                                            loyaltyCard,
                                            appState,
                                            isArabic,
                                          );
                                        }
                                      }
                                    : null,
                                child: Text(
                                  isSelected
                                      ? (isArabic ? 'إلغاء' : 'Remove')
                                      : (isArabic ? 'استبدال' : 'Redeem'),
                                  style: const TextStyle(
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),

                    if (_personalDiscount != null) ...[
                      Container(
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: _discountSource == 'personal'
                              ? const Color(0xFFE8F5E9)
                              : context.appPalette.surfaceAlt,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: _discountSource == 'personal'
                                ? const Color(0xFF2E7D32)
                                : context.appPalette.border,
                          ),
                        ),
                        child: Row(
                          children: [
                            const Text('🎁', style: TextStyle(fontSize: 18)),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    isArabic
                                        ? 'خصمك الخاص: ${_personalDiscount!['discount']}'
                                        : 'Your Personal Perk: ${_personalDiscount!['discountEn'] ?? _personalDiscount!['discount']}',
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.bold,
                                      color: context.appPalette.textMain,
                                    ),
                                  ),
                                  if ((_personalDiscount!['validUntil'] ?? '')
                                      .toString()
                                      .isNotEmpty)
                                    Text(
                                      isArabic
                                          ? 'ساري حتى ${_personalDiscount!['validUntil']} (خصم واحد فقط للطلب)'
                                          : 'Valid until ${_personalDiscount!['validUntil']} (1 discount per order)',
                                      style: TextStyle(
                                        fontSize: 10.5,
                                        color: context.appPalette.textMuted,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                            TextButton(
                              onPressed: () {
                                if (_discountSource == 'personal') {
                                  _removeAppliedOffer();
                                } else {
                                  _applyPersonalDiscount(appState, isArabic);
                                }
                              },
                              child: Text(
                                _discountSource == 'personal'
                                    ? (isArabic ? 'إلغاء' : 'Remove')
                                    : (isArabic ? 'اختيار' : 'Select'),
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],

                    // Code input row
                    Row(
                      children: [
                        Expanded(
                          child: TextField(
                            controller: _promoCodeController,
                            maxLength: 32,
                            textCapitalization: TextCapitalization.characters,
                            decoration: InputDecoration(
                              counterText: '',
                              hintText: isArabic
                                  ? 'أدخل كود الخصم'
                                  : 'Enter promo code',
                              hintStyle: TextStyle(
                                fontSize: 11.5,
                                color: context.appPalette.textMuted,
                              ),
                              filled: true,
                              fillColor: context.appPalette.background,
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 10,
                              ),
                              isDense: true,
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(10),
                                borderSide: BorderSide(
                                  color: context.appPalette.border,
                                ),
                              ),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(10),
                                borderSide: BorderSide(
                                  color: context.appPalette.border,
                                ),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        ElevatedButton(
                          onPressed: _isValidatingCode
                              ? null
                              : () => _handleApplyCode(appState, isArabic),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: context.appPalette.primary,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 16,
                              vertical: 11,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(10),
                            ),
                            elevation: 0,
                          ),
                          child: _isValidatingCode
                              ? SizedBox(
                                  width: 14,
                                  height: 14,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: context.appPalette.onPrimary,
                                  ),
                                )
                              : Text(
                                  isArabic ? 'تطبيق' : 'Apply',
                                  style: TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.bold,
                                    color: context.appPalette.onPrimary,
                                  ),
                                ),
                        ),
                      ],
                    ),

                    if (_promoError != null ||
                        resolvedDiscount.ineligibilityReason != null) ...[
                      const SizedBox(height: 6),
                      Text(
                        resolvedDiscount.ineligibilityReason ?? _promoError!,
                        style: const TextStyle(
                          fontSize: 11,
                          color: Colors.red,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],

                    if (resolvedDiscount.source != null &&
                        resolvedDiscount.amount > 0) ...[
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 8,
                        ),
                        decoration: BoxDecoration(
                          color: const Color(0xFFE8F5E9),
                          borderRadius: BorderRadius.circular(8),
                          border: Border.all(color: const Color(0xFFA5D6A7)),
                        ),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.check_circle_rounded,
                              color: Color(0xFF2E7D32),
                              size: 18,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                '${isArabic ? 'تم تطبيق خصم' : 'Discount Applied:'} ${resolvedDiscount.title ?? resolvedDiscount.offerCode ?? ''} (-${Product.formatPrice(resolvedDiscount.amount)} $currency)',
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.bold,
                                  color: Color(0xFF1B5E20),
                                ),
                              ),
                            ),
                            GestureDetector(
                              onTap: _removeAppliedOffer,
                              child: const Icon(
                                Icons.cancel_outlined,
                                color: Color(0xFF2E7D32),
                                size: 18,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: 24),

              // 5. Price Breakdown (mirrors backend subtotal, discount, service charge, and VAT)
              Builder(
                builder: (context) {
                  final afterDiscount =
                      (appState.cartSubtotal - resolvedDiscount.amount) > 0
                      ? (appState.cartSubtotal - resolvedDiscount.amount)
                      : 0.0;
                  final serviceCharge =
                      activeCafe?.serviceChargeFor(afterDiscount) ?? 0.0;
                  final vatAmount =
                      activeCafe?.vatFor(afterDiscount, serviceCharge) ?? 0.0;
                  final grandTotal = afterDiscount + serviceCharge + vatAmount;
                  final discountCodeSuffix =
                      (resolvedDiscount.offerCode != null &&
                          resolvedDiscount.offerCode!.isNotEmpty)
                      ? ' (${resolvedDiscount.offerCode})'
                      : '';
                  return Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: context.appPalette.surface,
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(
                        color: context.appPalette.border,
                        width: 1,
                      ),
                    ),
                    child: Column(
                      children: [
                        _buildPriceRow(
                          isArabic ? 'المجموع الفرعي' : 'Subtotal',
                          '${Product.formatPrice(appState.cartSubtotal)} $currency',
                        ),
                        if (resolvedDiscount.amount > 0) ...[
                          const SizedBox(height: 8),
                          _buildPriceRow(
                            isArabic
                                ? 'الخصم المطبق$discountCodeSuffix'
                                : 'Discount$discountCodeSuffix',
                            '-${Product.formatPrice(resolvedDiscount.amount)} $currency',
                            color: const Color(0xFF2E7D32),
                          ),
                        ],
                        const SizedBox(height: 8),
                        _buildPriceRow(
                          isArabic ? 'رسوم الخدمة' : 'Service Fee',
                          serviceCharge > 0
                              ? '${Product.formatPrice(serviceCharge)} $currency'
                              : (isArabic ? 'مجاناً 🎁' : 'Free 🎁'),
                        ),
                        if (vatAmount > 0) ...[
                          const SizedBox(height: 8),
                          _buildPriceRow(
                            isArabic
                                ? 'ضريبة القيمة المضافة (${Product.formatPrice(activeCafe!.vatRatePercent)}%)'
                                : 'VAT (${Product.formatPrice(activeCafe!.vatRatePercent)}%)',
                            '${Product.formatPrice(vatAmount)} $currency',
                          ),
                        ],
                        Divider(
                          height: 20,
                          color: context.appPalette.surfaceAlt,
                        ),
                        _buildPriceRow(
                          _paymentMethod == 'visa'
                              ? (isArabic
                                    ? 'الإجمالي للدفع بالفيزا'
                                    : 'Total Due (Card)')
                              : (isArabic
                                    ? 'الإجمالي المطلوب كاش'
                                    : 'Total Cash Due'),
                          '${Product.formatPrice(grandTotal)} $currency',
                          isTotal: true,
                        ),
                      ],
                    ),
                  );
                },
              ),
              const SizedBox(height: 24),

              // Confirm Button
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  onPressed: busy ? null : () => _handleConfirmOrder(appState),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: context.appPalette.primary,
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(18),
                    ),
                    elevation: 2,
                  ),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      if (busy)
                        SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: context.appPalette.onPrimary,
                          ),
                        )
                      else
                        Text(
                          _paymentMethod == 'visa'
                              ? (isArabic
                                    ? 'متابعة للدفع بالفيزا'
                                    : 'Proceed to Card Payment')
                              : (isArabic
                                    ? 'تأكيد وإرسال الطلب (كاش)'
                                    : 'Confirm Order (Cash)'),
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w800,
                            color: context.appPalette.onPrimary,
                          ),
                        ),
                      const SizedBox(width: 8),
                      Icon(
                        Icons.arrow_forward_rounded,
                        size: 18,
                        color: context.appPalette.onPrimary,
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 30),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildPaymentOptionCard({
    required BuildContext context,
    required bool isArabic,
    required bool isSelected,
    required IconData icon,
    required Color iconColor,
    required String title,
    required String subtitle,
    String? badgeText,
    Widget? trailingWidget,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: isSelected
              ? context.appPalette.surfaceAlt
              : context.appPalette.surface,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(
            color: isSelected
                ? context.appPalette.primary
                : context.appPalette.border,
            width: isSelected ? 1.6 : 1,
          ),
          boxShadow: AppDecorations.softCardShadow,
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: iconColor.withValues(alpha: 0.12),
                shape: BoxShape.circle,
              ),
              child: Icon(icon, color: iconColor, size: 22),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 6,
                    runSpacing: 4,
                    children: [
                      Text(
                        title,
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 13.5,
                          color: context.appPalette.textMain,
                        ),
                      ),
                      if (badgeText != null)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 2,
                          ),
                          decoration: BoxDecoration(
                            color: context.appPalette.primary.withValues(
                              alpha: 0.12,
                            ),
                            borderRadius: BorderRadius.circular(20),
                          ),
                          child: Text(
                            badgeText,
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w700,
                              color: context.appPalette.primary,
                            ),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    style: TextStyle(
                      fontSize: 11,
                      color: context.appPalette.textMuted,
                    ),
                  ),
                  if (trailingWidget != null) ...[
                    const SizedBox(height: 6),
                    trailingWidget,
                  ],
                ],
              ),
            ),
            const SizedBox(width: 8),
            Icon(
              isSelected
                  ? Icons.check_circle_rounded
                  : Icons.radio_button_unchecked_rounded,
              color: isSelected
                  ? context.appPalette.secondary
                  : context.appPalette.textMuted.withValues(alpha: 0.5),
              size: 22,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildCardBrandsBadge() {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
          decoration: BoxDecoration(
            color: const Color(0xFF1A1F71),
            borderRadius: BorderRadius.circular(5),
          ),
          child: const Text(
            'VISA',
            style: TextStyle(
              color: Colors.white,
              fontSize: 9.5,
              fontWeight: FontWeight.w900,
              letterSpacing: 0.6,
            ),
          ),
        ),
        const SizedBox(width: 6),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
          decoration: BoxDecoration(
            color: const Color(0xFFEB001B).withValues(alpha: 0.12),
            borderRadius: BorderRadius.circular(5),
            border: Border.all(
              color: const Color(0xFFEB001B).withValues(alpha: 0.35),
            ),
          ),
          child: const Text(
            'Mastercard',
            style: TextStyle(
              color: Color(0xFFB71C1C),
              fontSize: 9.5,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildPriceRow(
    String label,
    String value, {
    bool isTotal = false,
    Color? color,
  }) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: TextStyle(
            fontSize: isTotal ? 14.5 : 12.5,
            fontWeight: isTotal ? FontWeight.w900 : FontWeight.w600,
            color:
                color ??
                (isTotal
                    ? context.appPalette.textMain
                    : context.appPalette.textMuted),
          ),
        ),
        Text(
          value,
          style: TextStyle(
            fontSize: isTotal ? 16 : 13,
            fontWeight: isTotal ? FontWeight.w900 : FontWeight.bold,
            color:
                color ??
                (isTotal
                    ? context.appPalette.secondary
                    : context.appPalette.textMain),
          ),
        ),
      ],
    );
  }
}
