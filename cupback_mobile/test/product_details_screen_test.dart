import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/localization/app_strings.dart';
import 'package:cupback_mobile/core/models/cafe.dart';
import 'package:cupback_mobile/core/models/order_model.dart';
import 'package:cupback_mobile/core/models/product.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/screens/product_details_screen.dart';

void main() {
  test('Product helpers normalize option prices, fractional totals, and prepTime', () {
    expect(Product.cleanOptionLabel('حليب شوفان نباتي (+15 ج.م)', 15), 'حليب شوفان نباتي');
    expect(Product.cleanOptionLabel('Oat Milk (+15 EGP)', 15), 'Oat Milk');
    expect(Product.formatPrice(50), '50');
    expect(Product.formatPrice(52.5), '52.5');
    const p = Product(
      id: 'p1',
      cafeId: 'c1',
      name: 'فلات وايت',
      nameEn: 'Flat White',
      description: '',
      price: 50,
      category: 'قهوة ساخنة',
      prepTime: '4-6 دقائق',
    );
    expect(p.localizedPrepTime(false), '4-6 min');
  });

  testWidgets('AppState.addToCart keeps distinct notes separate and clamps quantity to 20', (tester) async {
    final appState = AppState();
    const product = Product(
      id: 'p1',
      cafeId: 'c1',
      name: 'فلات وايت',
      nameEn: 'Flat White',
      description: '',
      price: 50,
      category: 'قهوة ساخنة',
    );
    appState.addToCart(product, 'مقهى الزيتون', quantity: 15, notes: 'بدون سكر');
    appState.addToCart(product, 'مقهى الزيتون', quantity: 10, notes: 'حار جداً');
    expect(appState.cart.length, 2);

    appState.addToCart(product, 'مقهى الزيتون', quantity: 12, notes: 'بدون سكر');
    expect(appState.cart.first.quantity, 20);
    expect(appState.cart[1].quantity, 10);

    // Updating quantity with lineKey mutates only the targeted customization line
    appState.updateCartQuantity(product.id, -3, lineKey: appState.cart[1].lineKey);
    expect(appState.cart.first.quantity, 20);
    expect(appState.cart[1].quantity, 7);

    // OrderModel serializes item notes, serviceCharge, and vatAmount
    final cafe = Cafe.fromJson({
      'id': 'c1',
      'name': 'مقهى الزيتون',
      'location': 'كفر الشيخ',
      'orderSettings': {
        'minOrderValueEgp': 40,
        'serviceChargePercent': 10,
        'vatRatePercent': 14,
        'vatIncludedInPrice': false,
      },
    });
    expect(cafe.minOrderValueEgp, 40.0);
    final svc = cafe.serviceChargeFor(100);
    final vat = cafe.vatFor(100, svc);
    expect(svc, 10.0);
    expect(vat, 15.4);

    final order = OrderModel(
      id: 'ord_1',
      cafeId: 'c1',
      cafeName: 'مقهى الزيتون',
      items: List.from(appState.cart),
      subtotal: 100,
      serviceCharge: svc,
      vatAmount: vat,
      total: 100 + svc + vat,
      orderType: 'pickup',
      createdAt: DateTime.now(),
    );
    final payload = order.toJson();
    expect(payload['serviceCharge'], 10.0);
    expect(payload['vatAmount'], 15.4);
    expect((payload['items'] as List).first['notes'], 'بدون سكر');
    expect((payload['items'] as List)[1]['notes'], 'حار جداً');
    await tester.pump();
  });

  final sampleCafe = Cafe(
    id: 'cafe_1',
    name: 'مقهى الزيتون',
    nameEn: 'Al-Zaytoun Cafe',
    category: 'قهوة مختصة',
    location: 'كفر الشيخ',
    distance: '',
    rating: 4.7,
    reviewsCount: 12,
    isOpen: true,
    activeOffer: '',
    activeOfferDetails: '',
    phone: '',
    branding: {'showCalories': true, 'showRating': true},
    menu: [],
  );

  const sampleProduct = Product(
    id: 'prod_1',
    cafeId: 'cafe_1',
    name: 'فلات وايت أرتيزان',
    nameEn: 'Artisan Flat White',
    description: 'دبل ريستريتو مع ميكروفوم كريمي',
    descriptionEn: 'Double ristretto with creamy microfoam',
    price: 78,
    productDiscountActive: true,
    productDiscountType: 'fixed',
    productDiscountValue: 28,
    category: 'قهوة ساخنة',
    categoryEn: 'Hot Coffee',
    calories: '140 kcal',
    prepTime: '4-6 دقائق',
    hasSizes: true,
    hasMilkOptions: true,
    hasSugarOptions: true,
    hasExtras: true,
    sizeOptions: [
      ProductOption(name: 'سنجل (Single)', nameEn: 'Single', extraPrice: 0),
      ProductOption(name: 'دابل (Double)', nameEn: 'Double', extraPrice: 15),
    ],
    milkOptions: [
      ProductOption(name: 'حليب كامل الدسم', nameEn: 'Full Cream', extraPrice: 0),
      ProductOption(name: 'حليب شوفان نباتي (+15 ج.م)', nameEn: 'Oat Milk (+15 EGP)', extraPrice: 15),
    ],
    sweetnessOptions: ['سكر مظبوط', 'سكر دايت ستيفيا'],
    sweetnessOptionsEn: ['Medium Sweet', 'Stevia Diet'],
    sweetnessOptionPrices: [0, 5],
    addOnOptions: [
      ProductOption(name: 'سيرب فانيليا', nameEn: 'Vanilla Syrup', extraPrice: 10),
    ],
  );

  testWidgets(
    'ProductDetailsScreen cleans duplicate milk price, shows sugar fee, keeps crossed-out total consistent, confirms cart swap, and fits 320px + iPad',
    (tester) async {
      tester.view.devicePixelRatio = 1.0;
      tester.view.physicalSize = const Size(320, 760);
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final appState = AppState();
      await tester.pumpWidget(
        AppStateScope(
          notifier: appState,
          child: MaterialApp(
            home: Directionality(
              textDirection: TextDirection.rtl,
              child: ProductDetailsScreen(
                product: sampleProduct,
                cafe: sampleCafe,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Duplicate milk price is cleaned
      expect(find.text('حليب شوفان نباتي'), findsOneWidget);
      expect(find.text('حليب شوفان نباتي (+15 ج.م)'), findsNothing);
      // Sweetness extra fee is visible on chip
      expect(find.text('سكر دايت ستيفيا (+5 ج.م)'), findsOneWidget);
      // Product discount prices: 78 crossed out -> 50
      expect(find.text('78 ج.م'), findsOneWidget);
      expect(find.text('50 ج.م'), findsOneWidget);
      expect(tester.takeException(), isNull);

      // Select oat milk (+15): both original and discounted prices shift by +15 -> 93 crossed out, 65 discounted!
      await tester.ensureVisible(find.text('حليب شوفان نباتي'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('حليب شوفان نباتي'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('65 ج.م'));
      await tester.pumpAndSettle();
      expect(find.text('93 ج.م'), findsOneWidget);
      expect(find.text('65 ج.م'), findsOneWidget);

      // Confirm cross-cafe cart replacement prompt appears when another cafe item exists
      appState.addToCart(
        const Product(
          id: 'other_p',
          cafeId: 'cafe_other',
          name: 'لاتيه',
          nameEn: 'Latte',
          description: '',
          price: 40,
          category: 'قهوة ساخنة',
        ),
        'كافيه آخر',
      );
      await tester.pump();
      await tester.tap(find.text('إضافة إلى السلة'));
      await tester.pump(const Duration(milliseconds: 250));
      expect(find.text('استبدال السلة الحالية؟'), findsOneWidget);
      await tester.tap(find.text('إلغاء'));
      await tester.pump();
      expect(appState.cartCafeId, 'cafe_other');

      // English mode on iPad viewport
      appState.setLocale(const Locale('en', 'US'));
      tester.view.physicalSize = const Size(1024, 1366);
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpWidget(
        AppStateScope(
          notifier: appState,
          child: MaterialApp(
            home: ProductDetailsScreen(
              product: sampleProduct,
              cafe: sampleCafe,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Artisan Flat White'), findsNWidgets(2));
      expect(find.text('Hot Coffee'), findsOneWidget);
      expect(find.text('4-6 min'), findsOneWidget);
      expect(find.text('Stevia Diet (+5 EGP)'), findsOneWidget);
      expect(find.text('50 EGP'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'ProductDetailsScreen locks Add to Cart while loading details and re-syncs same-length options when names or prices change',
    (tester) async {
      final state = _FakeProductDetailsAppState(
        cafe: sampleCafe.copyWith(menu: [sampleProduct]),
        loadingDetails: true,
        loadedDetails: false,
      );

      await tester.pumpWidget(
        AppStateScope(
          notifier: state,
          child: MaterialApp(
            home: Directionality(
              textDirection: TextDirection.rtl,
              child: ProductDetailsScreen(
                product: sampleProduct,
                cafe: sampleCafe,
              ),
            ),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 500));

      expect(find.text('جاري تحميل الخيارات...'), findsOneWidget);
      await tester.tap(find.text('جاري تحميل الخيارات...'));
      await tester.pump();
      expect(state.addedToCartCount, 0);

      // Update live product with SAME option counts (2 sizes, 2 milk) but new labels & new prices
      final refreshedProduct = sampleProduct.copyWith(
        sizeOptions: const [
          ProductOption(name: 'صغير (Small)', nameEn: 'Small', extraPrice: 0),
          ProductOption(name: 'وسط (Medium)', nameEn: 'Medium', extraPrice: 20),
        ],
        milkOptions: const [
          ProductOption(name: 'حليب كامل الدسم', nameEn: 'Full Cream', extraPrice: 0),
          ProductOption(name: 'حليب شوفان نباتي', nameEn: 'Oat Milk', extraPrice: 25),
        ],
      );
      state.completeLoad(sampleCafe.copyWith(menu: [refreshedProduct]));
      await tester.pumpAndSettle();

      expect(find.text('إضافة إلى السلة'), findsOneWidget);
      expect(find.text('صغير (Small)'), findsOneWidget);

      await tester.ensureVisible(find.text('حليب شوفان نباتي'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('حليب شوفان نباتي'));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text('75 ج.م'));
      await tester.pumpAndSettle();
      expect(find.text('75 ج.م'), findsOneWidget);

      await tester.tap(find.text('إضافة إلى السلة'));
      await tester.pumpAndSettle();
      expect(state.addedToCartCount, 1);
      expect(state.lastAddedSize, 'صغير (Small)');
      expect(find.text('عرض السلة'), findsNothing);
    },
  );
}

class _FakeProductDetailsAppState extends ChangeNotifier implements AppState {
  _FakeProductDetailsAppState({
    required Cafe cafe,
    required bool loadingDetails,
    required bool loadedDetails,
  }) : _cafes = [cafe],
       _loading = loadingDetails,
       _loaded = loadedDetails;

  List<Cafe> _cafes;
  bool _loading;
  bool _loaded;
  int addedToCartCount = 0;
  String? lastAddedSize;

  @override
  AppStrings get strings => const AppStrings('ar');

  @override
  List<Cafe> get cafes => _cafes;

  @override
  int get cartTotalItems => 0;

  @override
  bool isCafeDetailsLoading(String cafeId) => _loading;

  @override
  bool isCafeDetailsLoaded(String cafeId) => _loaded;

  @override
  Future<void> loadCafeDetails(String cafeId, {bool refresh = false}) async {}

  @override
  bool wouldReplaceCartCafe(String cafeId) => false;

  @override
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
    addedToCartCount++;
    lastAddedSize = selectedSize;
  }

  void completeLoad(Cafe updatedCafe) {
    _cafes = [updatedCafe];
    _loading = false;
    _loaded = true;
    notifyListeners();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
