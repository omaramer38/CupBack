import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/localization/app_strings.dart';
import 'package:cupback_mobile/core/models/cafe.dart';
import 'package:cupback_mobile/core/models/cafe_offer.dart';
import 'package:cupback_mobile/core/models/cart_item.dart';
import 'package:cupback_mobile/core/models/loyalty_models.dart';
import 'package:cupback_mobile/core/models/order_model.dart';
import 'package:cupback_mobile/core/models/product.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/screens/cart_screen.dart';

void main() {
  testWidgets(
    'CartScreen displays unlocked loyalty reward, previews exact capped discount, submits with loyalty source, and resets stamps to 0 immediately',
    (tester) async {
      final program = const LoyaltyProgramInfo(
        id: 'loy-e2e-1',
        title: 'خصم 40%',
        titleEn: '40% Off',
        requiredOrders: 5,
        rewardType: 'percent_discount',
        rewardValue: 40,
        maxRewardCap: 50,
        minSpend: 60,
        scope: 'entireMenu',
      );
      final cafe = Cafe(
        id: 'cafe-e2e-1',
        name: 'مقهى الزيتون',
        nameEn: 'El Zaytoon',
        category: 'قهوة مختصة',
        location: 'وسط البلد',
        rating: 4.9,
        reviewsCount: 25,
        isOpen: true,
        distance: '400 متر',
        requiredOrdersForReward: 5,
        activeOffer: '',
        activeOfferDetails: '',
        phone: '01012345678',
        menu: const [],
        primaryLoyalty: program,
      );

      final cartItems = [
        CartItem(
          product: Product(
            id: 'p1',
            cafeId: 'cafe-e2e-1',
            name: 'سبانش لاتيه',
            nameEn: 'Spanish Latte',
            description: '',
            descriptionEn: '',
            price: 100,
            category: 'مشروبات باردة',
          ),
          quantity: 1,
          unitPrice: 100,
        ),
        CartItem(
          product: Product(
            id: 'p2',
            cafeId: 'cafe-e2e-1',
            name: 'إسبريسو',
            nameEn: 'Espresso',
            description: '',
            descriptionEn: '',
            price: 60,
            category: 'إسبريسو',
          ),
          quantity: 1,
          unitPrice: 60,
        ),
      ];

      final initialCard = CustomerLoyaltyCard(
        cafeId: 'cafe-e2e-1',
        cafeName: cafe.name,
        cafeNameEn: cafe.nameEn,
        location: cafe.location,
        program: program,
        currentStamps: 5,
        requiredOrders: 5,
        progressCups: 5,
        remainingCups: 0,
        isRewardUnlocked: true,
      );

      final state = _CartLoyaltyTestState(
        cafe: cafe,
        items: cartItems,
        initialCard: initialCard,
      );

      await tester.pumpWidget(
        AppStateScope(
          notifier: state,
          child: const MaterialApp(home: CartScreen()),
        ),
      );
      await tester.pumpAndSettle();

      // Verify loyalty reward card appears with exact capped preview (40% of 160 = 64 -> capped at 50)
      expect(find.text('مكافأة ولاء: خصم 40%'), findsOneWidget);
      expect(find.text('استبدال'), findsOneWidget);

      await tester.scrollUntilVisible(
        find.text('استبدال'),
        150,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.tap(find.text('استبدال'));
      await tester.pumpAndSettle();

      expect(
        find.textContaining('تم تطبيق خصم خصم 40% (-50 ج.م)'),
        findsOneWidget,
      );

      // Place order directly via state's submit handler through button tap
      await tester.scrollUntilVisible(
        find.textContaining('إرسال الطلب'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.tap(find.textContaining('إرسال الطلب'));
      await tester.pumpAndSettle();

      expect(state.lastDiscountSource, 'loyalty');
      expect(state.lastLoyaltyProgramId, 'loy-e2e-1');
      expect(state.lastSubmittedDiscount, 50.0);
      // Stamps reset immediately to 0!
      expect(state.getLoyaltyCardForCafe('cafe-e2e-1')!.currentStamps, 0);
      expect(state.getLoyaltyCardForCafe('cafe-e2e-1')!.progressCups, 0);
      expect(state.getLoyaltyCardForCafe('cafe-e2e-1')!.isRewardUnlocked, false);
      expect(state.getRemainingOrdersForReward('cafe-e2e-1'), 5);
    },
  );
}

class _CartLoyaltyTestState extends ChangeNotifier implements AppState {
  _CartLoyaltyTestState({
    required this.cafe,
    required List<CartItem> items,
    required CustomerLoyaltyCard initialCard,
  })  : _items = List.of(items),
        _card = initialCard;

  final Cafe cafe;
  final List<CartItem> _items;
  CustomerLoyaltyCard _card;
  OrderModel? _lastOrder;

  String? lastDiscountSource;
  String? lastLoyaltyProgramId;
  double? lastSubmittedDiscount;

  @override
  bool get isCustomer => true;

  @override
  bool get isGuest => false;

  @override
  AppStrings get strings => const AppStrings('ar');

  @override
  List<CartItem> get cart => _items;

  @override
  String? get cartCafeId => _items.isEmpty ? null : cafe.id;

  @override
  String? get cartCafeName => _items.isEmpty ? null : cafe.name;

  @override
  double get cartSubtotal =>
      _items.fold<double>(0, (sum, item) => sum + item.totalPrice);

  @override
  List<CafeOffer> get offers => const [];

  @override
  List<Cafe> get cafes => [cafe];

  @override
  CustomerLoyaltyCard? getLoyaltyCardForCafe(String cafeId) =>
      cafeId == cafe.id ? _card : null;

  @override
  int getOrdersCountForCafe(String cafeId) =>
      cafeId == cafe.id ? _card.currentStamps : 0;

  @override
  int getRemainingOrdersForReward(String cafeId) =>
      cafeId == cafe.id ? _card.remainingCups : 0;

  @override
  bool isCafeDetailsLoaded(String cafeId) => cafeId == cafe.id;

  @override
  Future<void> loadCafeDetails(String cafeId, {bool refresh = false}) async {}

  @override
  Future<void> refreshOffersForCafe(String cafeId) async {}

  @override
  Future<void> refreshCustomerLoyalty({bool notify = true}) async {}

  @override
  Future<Map<String, dynamic>?> fetchPersonalDiscountForCafe(
    String cafeId,
  ) async =>
      null;

  @override
  Future<OrderModel?> placeOrder({
    required String orderType,
    String? notes,
    String? offerCode,
    String? discountSource,
    String? loyaltyProgramId,
    double? discount,
    String? discountReason,
  }) async {
    lastDiscountSource = discountSource;
    lastLoyaltyProgramId = loyaltyProgramId;
    lastSubmittedDiscount = discount;
    if (discountSource == 'loyalty') {
      _card = _card.copyWith(
        currentStamps: 0,
        progressCups: 0,
        remainingCups: _card.requiredOrders,
        isRewardUnlocked: false,
      );
    }
    final order = OrderModel(
      id: 'ord-e2e-1',
      cafeId: cafe.id,
      cafeName: cafe.name,
      customerName: 'عميل اختبار',
      customerPhone: '01012345678',
      items: List.of(_items),
      subtotal: cartSubtotal,
      discount: discount ?? 0,
      total: cartSubtotal - (discount ?? 0),
      orderType: orderType,
      paymentMethod: 'كاش عند الاستلام',
      status: OrderStatus.received,
      createdAt: DateTime.now(),
    );
    _lastOrder = order;
    _items.clear();
    notifyListeners();
    return order;
  }

  @override
  OrderModel? get activeOrder => _lastOrder;

  @override
  OrderModel? customerOrderById(String orderId) => _lastOrder;

  @override
  Future<void> startOrderTracking(String orderId) async {}

  @override
  void stopOrderTracking(String orderId) {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
