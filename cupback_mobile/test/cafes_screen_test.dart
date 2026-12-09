import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/localization/app_strings.dart';
import 'package:cupback_mobile/core/models/app_config_model.dart';
import 'package:cupback_mobile/core/models/cafe.dart';
import 'package:cupback_mobile/core/models/cafe_offer.dart';
import 'package:cupback_mobile/core/models/loyalty_models.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/screens/cafes_screen.dart';

void main() {
  final cafe1 = Cafe(
    id: 'cafe-1',
    name: 'مقهى الزيتون',
    nameEn: 'El Zaytoon Cafe',
    category: 'قهوة مختصة',
    categoryEn: 'Specialty Coffee',
    location: 'شارع الاستاد',
    distance: '400 متر',
    rating: 4.9,
    reviewsCount: 80,
    isOpen: true,
    requiredOrdersForReward: 5,
    activeOffer: '',
    activeOfferDetails: '',
    phone: '01000000001',
    menu: const [],
    menuCategories: const ['إسبريسو', 'مشروبات باردة', 'Cold Drinks'],
    primaryLoyalty: const LoyaltyProgramInfo(
      id: 'loy-1',
      title: 'خصم 40%',
      titleEn: '40% Off',
      requiredOrders: 5,
      rewardType: 'percent_discount',
      rewardValue: 40,
    ),
    activePublicOffer: CafeOffer(
      id: 'off-1',
      cafeId: 'cafe-1',
      title: 'خصم 20%',
      titleEn: '20% Off',
      description: '',
      descriptionEn: '',
      discountType: OfferDiscountType.percentage,
      discountValue: 20,
      scope: OfferScope.specificCategory,
      targetCategory: 'المشروبات الباردة',
      createdAt: DateTime.utc(2026, 12, 1),
    ),
  );

  final cafe2 = Cafe(
    id: 'cafe-2',
    name: 'كافيه أروما',
    nameEn: 'Aroma Lab',
    category: 'مخبوزات وحلويات',
    categoryEn: 'Bakery & Desserts',
    location: 'حي الجامعة',
    distance: '1.2 كم',
    rating: 4.7,
    reviewsCount: 30,
    isOpen: false,
    requiredOrdersForReward: 14,
    activeOffer: '',
    activeOfferDetails: '',
    phone: '01000000002',
    menu: const [],
    menuCategories: const ['مخبوزات وحلويات'],
    primaryLoyalty: const LoyaltyProgramInfo(
      id: 'loy-2',
      title: 'مشروبك مجاناً',
      titleEn: 'Free Drink',
      requiredOrders: 14,
      rewardType: 'free_item',
    ),
  );

  testWidgets(
    'CafesScreen renders unlocked reward badge without modulo bug, filters via menuCategories in compact mode, handles guest favorite prompt, and avoids overflow on 14 stamps at 320px',
    (tester) async {
      tester.view.physicalSize = const Size(320, 740);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final cards = {
        'cafe-1': CustomerLoyaltyCard(
          cafeId: 'cafe-1',
          cafeName: cafe1.name,
          cafeNameEn: cafe1.nameEn,
          location: cafe1.location,
          program: cafe1.primaryLoyalty!,
          currentStamps: 5,
          requiredOrders: 5,
          progressCups: 5,
          remainingCups: 0,
          isRewardUnlocked: true,
        ),
        'cafe-2': CustomerLoyaltyCard(
          cafeId: 'cafe-2',
          cafeName: cafe2.name,
          cafeNameEn: cafe2.nameEn,
          location: cafe2.location,
          program: cafe2.primaryLoyalty!,
          currentStamps: 3,
          requiredOrders: 14,
          progressCups: 3,
          remainingCups: 11,
          isRewardUnlocked: false,
        ),
      };

      final state = _CafesTestAppState(
        cafes: [cafe1, cafe2],
        cardsByCafe: cards,
        cafesConfig: const CafesScreenConfig(),
        isArabic: true,
        isCustomer: false, // Guest mode check
      );

      await tester.pumpWidget(
        AppStateScope(
          notifier: state,
          child: const MaterialApp(
            home: MediaQuery(
              data: MediaQueryData(textScaler: TextScaler.linear(1.5)),
              child: CafesScreen(),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Zero RenderFlex overflow even on 320px width + 1.5x scale + 14-stamp Wrap!
      expect(tester.takeException(), isNull);

      // Unlocked reward badge reads real program reward instead of modulo 0 / hardcoded free cup
      expect(find.text('خصم 40% جاهز! 🎁'), findsOneWidget);
      expect(find.text('خصم 20% · على المشروبات الباردة'), findsOneWidget);

      // Tapping favorite as Guest triggers sign-in prompt SnackBar (no dead silent button!)
      await tester.tap(find.byIcon(Icons.favorite_border_rounded).first);
      await tester.pumpAndSettle();
      expect(
        find.text('سجّل دخولك لحفظ المقاهي في قائمتك المفضلة.'),
        findsOneWidget,
      );

      // Scroll horizontal filter bar to 'مشروبات باردة' & filter using cafe.menuCategories even in compact mode
      await tester.scrollUntilVisible(
        find.text('مشروبات باردة'),
        150,
        scrollable: find.descendant(
          of: find.byType(ListView),
          matching: find.byType(Scrollable),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('مشروبات باردة'));
      await tester.pumpAndSettle();
      expect(find.text('مقهى الزيتون'), findsOneWidget);
      expect(find.text('كافيه أروما'), findsNothing);

      // Search non-matching text shows Reset Filters button and tapping resets cleanly
      await tester.enterText(find.byType(TextField), 'لا يوجد كافيه بهذا الاسم');
      await tester.pumpAndSettle();
      expect(find.text('إعادة ضبط الفلاتر'), findsOneWidget);

      await tester.tap(find.text('إعادة ضبط الفلاتر'));
      await tester.pumpAndSettle();
      expect(find.text('مقهى الزيتون'), findsOneWidget);
      expect(find.text('كافيه أروما'), findsOneWidget);
    },
  );

  testWidgets(
    'CafesScreen obeys Admin CMS English copy & visibility flags',
    (tester) async {
      final state = _CafesTestAppState(
        cafes: [cafe1, cafe2],
        cardsByCafe: const {},
        cafesConfig: const CafesScreenConfig(
          showLoyaltyProgress: false,
          showActiveOfferBadge: false,
          showRatingBadge: false,
          hideClosedCafesByDefault: true,
          pageTitleEn: 'Partner Roasteries',
          subtitleEn: 'Verified specialty spots',
        ),
        isArabic: false,
        isCustomer: true,
      );

      await tester.pumpWidget(
        AppStateScope(
          notifier: state,
          child: const MaterialApp(home: CafesScreen()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Partner Roasteries'), findsOneWidget);
      expect(find.text('Verified specialty spots'), findsOneWidget);
      expect(find.text('El Zaytoon Cafe'), findsOneWidget);
      // hideClosedCafesByDefault hides closed cafe2 initially
      expect(find.text('Aroma Lab'), findsNothing);
      // showActiveOfferBadge: false hides offer badge
      expect(find.textContaining('20% off'), findsNothing);
    },
  );
}

class _CafesTestAppState extends ChangeNotifier implements AppState {
  _CafesTestAppState({
    required this.cafes,
    required this.cardsByCafe,
    required this.cafesConfig,
    required this.isArabic,
    required this.isCustomer,
  });

  @override
  final List<Cafe> cafes;

  final Map<String, CustomerLoyaltyCard> cardsByCafe;
  final CafesScreenConfig cafesConfig;
  final bool isArabic;

  @override
  final bool isCustomer;

  @override
  CafesScreenConfig get cafesScreenConfig => cafesConfig;

  @override
  AppStrings get strings => AppStrings(isArabic ? 'ar' : 'en');

  @override
  bool get cafeDirectoryLoaded => true;

  @override
  String? get cafeDirectoryError => null;

  @override
  List<CafeOffer> get offers => const [];

  @override
  List<CategoryConfig> get directoryFilters => const [
        CategoryConfig(
          id: 'cold_drinks',
          nameAr: 'مشروبات باردة',
          nameEn: 'Cold Drinks',
        ),
        CategoryConfig(
          id: 'bakery',
          nameAr: 'مخبوزات وحلويات',
          nameEn: 'Bakery & Desserts',
        ),
      ];

  @override
  bool isFavorite(String cafeId) => false;

  @override
  CustomerLoyaltyCard? getLoyaltyCardForCafe(String cafeId) =>
      cardsByCafe[cafeId];

  @override
  Future<String> syncWithBackend() async => 'SUCCESS';

  @override
  Future<void> refreshCustomerLoyalty({bool notify = true}) async {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
