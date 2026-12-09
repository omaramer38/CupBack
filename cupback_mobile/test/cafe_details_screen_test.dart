import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/models/cafe.dart';
import 'package:cupback_mobile/core/models/loyalty_models.dart';
import 'package:cupback_mobile/core/models/product.dart';
import 'package:cupback_mobile/core/services/backend_service.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/screens/cafe_details_screen.dart';

void main() {
  test('BackendService.resolveMediaUrl rewrites local upload URLs cleanly', () {
    final backend = BackendService();
    // Without _workingBaseUrl, _candidateBases.first resolves localhost or configured base
    final resolved = backend.resolveMediaUrl(
      'http://localhost:3000/uploads/brand_cafe_1.webp',
    );
    expect(resolved, isNotNull);
    expect(resolved, contains('/uploads/brand_cafe_1.webp'));

    final httpsExternal = backend.resolveMediaUrl(
      'https://cdn.example.com/cafes/c1/cover.webp',
    );
    expect(httpsExternal, 'https://cdn.example.com/cafes/c1/cover.webp');
  });

  test('Cafe.fromJson defaults distance and review stats honestly without fake numbers', () {
    final cafe = Cafe.fromJson({
      'id': 'c1',
      'name': 'كافيه الاختبار',
      'nameEn': 'Test Cafe',
    });
    expect(cafe.distance, isEmpty);
    expect(cafe.rating, 0.0);
    expect(cafe.reviewsCount, 0);
  });

  testWidgets(
    'CafeDetailsScreen renders honest No reviews yet state when reviewsCount is 0',
    (tester) async {
      final zeroReviewCafe = Cafe(
        id: 'c_zero',
        name: 'كافيه جديد',
        nameEn: 'Fresh Cafe',
        category: 'قهوة مختصة',
        location: 'كفر الشيخ',
        distance: '',
        rating: 0.0,
        reviewsCount: 0,
        isOpen: true,
        activeOffer: '',
        activeOfferDetails: '',
        phone: '',
        menu: const [],
      );
      final appState = AppState();
      await tester.pumpWidget(
        AppStateScope(
          notifier: appState,
          child: MaterialApp(
            home: Directionality(
              textDirection: TextDirection.rtl,
              child: CafeDetailsScreen(cafe: zeroReviewCafe),
            ),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 300));
      await tester.scrollUntilVisible(
        find.text('بدون تقييمات بعد'),
        220,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('بدون تقييمات بعد'), findsOneWidget);
      expect(find.textContaining('(100 تقييم)'), findsNothing);
    },
  );

  Widget buildTestableScreen({
    required AppState appState,
    required Cafe cafe,
    bool isArabic = true,
  }) {
    if (isArabic != appState.strings.isArabic) {
      appState.setLocale(
        isArabic ? const Locale('ar', 'EG') : const Locale('en', 'US'),
      );
    }
    return AppStateScope(
      notifier: appState,
      child: MaterialApp(
        home: Directionality(
          textDirection: isArabic ? TextDirection.rtl : TextDirection.ltr,
          child: CafeDetailsScreen(cafe: cafe),
        ),
      ),
    );
  }

  final testCafe = Cafe(
    id: 'cafe_1',
    name: 'مقهى الزيتون',
    nameEn: 'Al-Zaytoun Cafe',
    category: 'قهوة مختصة',
    categoryEn: 'Specialty Coffee',
    location: 'شارع الاستاد، كفر الشيخ',
    distance: '',
    rating: 4.8,
    reviewsCount: 4,
    isOpen: true,
    requiredOrdersForReward: 5,
    activeOffer: 'خصم 20% على المشروبات الباردة',
    activeOfferDetails: 'سارٍ على السبانش لاتيه والكولد برو',
    phone: '01098765432',
    gallery: const ['https://cdn.example.com/gallery1.webp'],
    branding: const {
      'menuLayout': 'grid',
      'showBadges': true,
      'showCalories': true,
      'showQuickAdd': true,
      'showRating': true,
      'tagline': 'قهوة مختصة ومخبوزات طازة',
      'taglineEn': 'Specialty coffee & fresh pastries',
      'workingHours': {'ar': 'يومياً 7 ص - 12 م', 'en': 'Daily 7 AM - 12 AM'},
      'announcement': {
        'enabled': true,
        'text': '☕ عرض الصباح: كرواسون بنصف السعر!',
        'textEn': '☕ Morning deal: 50% off croissants!',
      },
      'badges': [
        {
          'id': 'b1',
          'icon': '☕',
          'text': 'قهوة مختصة 100%',
          'textEn': '100% Specialty Coffee',
          'enabled': true,
        },
      ],
    },
    primaryLoyalty: const LoyaltyProgramInfo(
      id: 'loy_1',
      title: 'خصم 40%',
      titleEn: '40% off',
      description: 'اطلب 5 اوردرات ولك خصم 40% على السادس',
      descriptionEn: 'Order 5 drinks and get 40% off your 6th',
      requiredOrders: 5,
      rewardType: 'percent_discount',
      rewardValue: 40,
    ),
    menu: const [
      Product(
        id: 'p1',
        cafeId: 'cafe_1',
        name: 'فلات وايت',
        nameEn: 'Flat White',
        description: 'قهوة إثيوبية ناعمة',
        descriptionEn: 'Smooth Ethiopian espresso',
        price: 75,
        category: 'قهوة ساخنة',
        categoryEn: 'Hot Coffee',
        calories: '120 kcal',
      ),
    ],
  );

  testWidgets(
    'CafeDetailsScreen hides debug badges, deduplicates loyalty reward label, renders owner announcement, and fits 320px + iPad',
    (tester) async {
      tester.view.devicePixelRatio = 1.0;
      tester.view.physicalSize = const Size(320, 720);
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final appState = AppState();
      await tester.pumpWidget(
        buildTestableScreen(
          appState: appState,
          cafe: testCafe,
          isArabic: true,
        ),
      );
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('مضغوطة وسريعة'), findsNothing);
      expect(find.text('Compressed & Fast'), findsNothing);
      expect(find.text('خصم 40% • خصم 40%'), findsNothing);
      expect(find.text('☕ عرض الصباح: كرواسون بنصف السعر!'), findsOneWidget);
      expect(find.text('يومياً 7 ص - 12 م'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.textContaining('فلات وايت'),
        220,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.textContaining('فلات وايت'), findsOneWidget);
      expect(tester.takeException(), isNull);

      // English mode checks on clean iPad viewport (All chip, EGP currency, nameEn, categoryEn)
      tester.view.physicalSize = const Size(1024, 1366);
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpWidget(
        buildTestableScreen(
          appState: appState,
          cafe: testCafe,
          isArabic: false,
        ),
      );
      await tester.pump(const Duration(milliseconds: 300));

      expect(find.text('Al-Zaytoun Cafe'), findsOneWidget);
      expect(find.text('☕ Morning deal: 50% off croissants!'), findsOneWidget);
      expect(find.text('All'), findsOneWidget);
      expect(find.text('Hot Coffee'), findsOneWidget);
      expect(find.text('Flat White'), findsOneWidget);
      expect(find.text('75 EGP'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
