import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/localization/app_strings.dart';
import 'package:cupback_mobile/core/models/app_config_model.dart';
import 'package:cupback_mobile/core/models/cafe.dart';
import 'package:cupback_mobile/core/models/cafe_offer.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/screens/offers_screen.dart';

void main() {
  final testCafes = [
    Cafe(
      id: 'cafe-1',
      name: 'كافيه أروما',
      nameEn: 'Aroma Cafe',
      category: 'قهوة مختصة',
      categoryEn: 'Specialty Coffee',
      location: 'وسط البلد',
      rating: 4.8,
      reviewsCount: 12,
      isOpen: true,
      distance: '1.2 كم',
      activeOffer: 'خصم 25%',
      activeOfferDetails: 'خصم خاص',
      phone: '01000000001',
      menu: const [],
    ),
    Cafe(
      id: 'cafe-2',
      name: 'روسترز هب',
      nameEn: 'Roasters Hub',
      category: 'قهوة',
      categoryEn: 'Coffee',
      location: 'المعادي',
      rating: 4.7,
      reviewsCount: 8,
      isOpen: true,
      distance: '2.1 كم',
      activeOffer: 'خصم 20%',
      activeOfferDetails: 'خصم على القهوة',
      phone: '01000000002',
      menu: const [],
    ),
  ];

  final testOffers = [
    CafeOffer(
      id: 'offer-old',
      cafeId: 'cafe-1',
      title: 'خصم الطلبة المميز',
      titleEn: 'Pinned Student Deal',
      description: 'خصم خاص على الإسبريسو',
      descriptionEn: 'Special espresso deal',
      code: 'AROMA25',
      discountType: OfferDiscountType.percentage,
      discountValue: 25,
      createdAt: DateTime.utc(2026, 12, 1),
    ),
    CafeOffer(
      id: 'offer-new',
      cafeId: 'cafe-2',
      title: 'خصم 20% على القهوة المختصة',
      titleEn: '20% Off Specialty Coffee',
      description: 'خصم أحدث',
      descriptionEn: 'Latest deal',
      code: 'ROAST20',
      discountType: OfferDiscountType.percentage,
      discountValue: 20,
      createdAt: DateTime.utc(2026, 12, 4),
    ),
  ];

  testWidgets(
    'Admin pinned featuredOfferId overrides newest sorting in featured_plus_list mode',
    (tester) async {
      final state = _OffersTestAppState(
        cafes: testCafes,
        offers: testOffers,
        offersConfig: const OffersScreenConfig(
          layoutMode: 'featured_plus_list',
          featuredOfferId: 'offer-old',
          showNearbyCard: true,
          showPreferredAreasCard: false,
          featuredBadgeEn: 'Admin Pick',
        ),
        isArabic: false,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: AppStateScope(notifier: state, child: const OffersScreen()),
        ),
      );
      await tester.pump();

      expect(find.text('Admin Pick'), findsOneWidget);
      expect(find.text('Pinned Student Deal'), findsOneWidget);
      expect(find.text('Find Nearest'), findsOneWidget);
      expect(find.text('Code: AROMA25'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'Admin list_only mode hides large featured card and nearby card when disabled',
    (tester) async {
      final state = _OffersTestAppState(
        cafes: testCafes,
        offers: testOffers,
        offersConfig: const OffersScreenConfig(
          layoutMode: 'list_only',
          showNearbyCard: false,
          showPreferredAreasCard: false,
          pageTitleAr: 'كل العروض',
          featuredBadgeAr: 'عرض مميز',
        ),
        isArabic: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: AppStateScope(notifier: state, child: const OffersScreen()),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('كل العروض'), findsOneWidget);
      expect(find.text('عرض مميز'), findsNothing);
      expect(find.text('عرض قريب منك'), findsNothing);
      expect(find.text('خصم الطلبة المميز'), findsOneWidget);
      expect(find.text('خصم 20% على القهوة المختصة'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'Load more button is hidden once maxOffers limit is reached and shown when below maxOffers',
    (tester) async {
      final cappedState = _OffersTestAppState(
        cafes: testCafes,
        offers: testOffers,
        offersConfig: const OffersScreenConfig(maxOffers: 2),
        hasMore: true,
        isArabic: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: AppStateScope(
              notifier: cappedState,
              child: const OffersScreen(),
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.text('عرض المزيد من العروض'), findsNothing);

      final openState = _OffersTestAppState(
        cafes: testCafes,
        offers: testOffers,
        offersConfig: const OffersScreenConfig(maxOffers: 5),
        hasMore: true,
        isArabic: true,
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Directionality(
            textDirection: TextDirection.rtl,
            child: AppStateScope(
              notifier: openState,
              child: const OffersScreen(),
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.scrollUntilVisible(
        find.text('عرض المزيد من العروض'),
        300,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('عرض المزيد من العروض'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}

class _OffersTestAppState with ChangeNotifier implements AppState {
  _OffersTestAppState({
    required this.cafes,
    required this.offers,
    required this.offersConfig,
    required this.isArabic,
    this.hasMore = false,
  });

  @override
  final List<Cafe> cafes;

  @override
  final List<CafeOffer> offers;

  final OffersScreenConfig offersConfig;
  final bool isArabic;
  final bool hasMore;

  @override
  OffersScreenConfig get offersScreenConfig => offersConfig;

  @override
  AppStrings get strings => AppStrings(isArabic ? 'ar' : 'en');

  @override
  bool get isCustomer => true;

  @override
  bool get isLoadingPublicOffers => false;

  @override
  bool get hasMorePublicOffers => hasMore && offers.length < offersConfig.maxOffers;

  @override
  bool get isLoadingMorePublicOffers => false;

  @override
  bool get publicOffersLoaded => true;

  @override
  Future<void> refreshPublicOffers() async {}

  @override
  Future<void> loadMorePublicOffers() async {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
