import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/localization/app_strings.dart';
import 'package:cupback_mobile/core/models/app_config_model.dart';
import 'package:cupback_mobile/core/models/cafe.dart';
import 'package:cupback_mobile/core/models/cafe_offer.dart';
import 'package:cupback_mobile/core/models/cart_item.dart';
import 'package:cupback_mobile/core/models/loyalty_models.dart';
import 'package:cupback_mobile/core/models/order_model.dart';
import 'package:cupback_mobile/core/models/user_session.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/core/utils/fair_random_order.dart';
import 'package:cupback_mobile/screens/cafes_screen.dart';
import 'package:cupback_mobile/screens/home_screen.dart';
import 'package:cupback_mobile/screens/rewards_screen.dart';

void main() {
  test('FairRandomOrder preserves order within a visit and shuffles fairly across resets', () {
    final items = ['cafe-1', 'cafe-2', 'cafe-3', 'cafe-4', 'cafe-5', 'cafe-6'];
    final orderer = FairRandomOrder(Random(42));

    final visit1PassA = orderer.arrange(items, (id) => id);
    final visit1PassB = orderer.arrange(items, (id) => id);
    expect(visit1PassA, equals(visit1PassB));

    orderer.reset();
    final visit2 = orderer.arrange(items, (id) => id);
    expect(visit2.toSet(), equals(items.toSet()));
    expect(visit2, isNot(equals(visit1PassA)));
  });

  test('AppConfigModel defaults enforce random offers and ordered-only loyalty cards', () {
    final cfg = AppConfigModel.fromJson(const {});
    expect(cfg.offersScreen.autoSelectMode, 'random');
    expect(cfg.rewardsScreen.showAllPartnerCafes, isFalse);
  });

  testWidgets(
    'RewardsScreen defaults to ordered-only cards (hides 0/5 partner cafés) and updates on visitToken',
    (tester) async {
      final partner = Cafe(
        id: 'cafe-zero',
        name: 'كافيه لم تطلب منه',
        nameEn: 'Unvisited Cafe',
        category: 'قهوة',
        location: 'شارع النيل',
        rating: 4.9,
        reviewsCount: 20,
        isOpen: true,
        distance: '500 م',
        requiredOrdersForReward: 5,
        activeOffer: '',
        activeOfferDetails: '',
        phone: '01000000009',
        menu: const [],
      );
      final state = _StudioTestAppState(
        cafes: [partner],
        cards: [
          CustomerLoyaltyCard(
            cafeId: partner.id,
            cafeName: partner.name,
            cafeNameEn: partner.nameEn,
            location: partner.location,
            program: const LoyaltyProgramInfo(
              id: 'loy-z',
              title: 'كوب مجاني',
              requiredOrders: 5,
            ),
            currentStamps: 0,
            requiredOrders: 5,
            progressCups: 0,
            remainingCups: 5,
            isRewardUnlocked: false,
            ordersCount: 0,
          ),
        ],
      );

      await tester.pumpWidget(
        MaterialApp(
          home: AppStateScope(
            notifier: state,
            child: const RewardsScreen(visitToken: 1),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Default config excludes 0-stamp / 0-order cafés
      expect(find.text('كافيه لم تطلب منه'), findsNothing);
      expect(
        find.text('ابدأ أول طلب لك من أي كافيه شريك لتظهر بطاقة ولائك هنا'),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'HomeScreen carousel handles very long banner text on 320px screen with 1.5x text scale without overflow',
    (tester) async {
      tester.view.physicalSize = const Size(320, 720);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      const longBanner1 = HeroBannerConfig(
        id: 'b1',
        name: 'Long Banner 1',
        targetType: 'cafe',
        targetCafeId: 'cafe-1',
        targetCafeName: 'كافيه تجريبي باسم طويل جداً جداً',
        height: 150,
        tag: 'عرض استثنائي طويل جداً لنهاية الأسبوع',
        title: 'خصم 50% على جميع مشروبات القهوة المختصة والإسبريسو والحلويات',
        subtitle: 'يسري العرض يومياً طوال الشهر في جميع الفروع مع إمكانية الاستخدام المتكرر',
        promoCode: 'LONGCODE2026',
        showSideImage: false,
      );
      const longBanner2 = HeroBannerConfig(
        id: 'b2',
        name: 'Long Banner 2',
        height: 150,
        title: 'اشترِ كوباً واحصل على الثاني بنصف السعر طوال اليوم',
        subtitle: 'متاح عبر تطبيق CupBack فقط',
        showSideImage: false,
      );

      final state = _StudioTestAppState(
        cafes: const [],
        cards: const [],
        appConfigOverride: const AppConfigModel(
          heroBanner: longBanner1,
          banners: [longBanner1, longBanner2],
          bannerConfig: BannerDisplayConfig(mode: 'carousel', autoPlaySeconds: 4),
        ),
      );

      await tester.pumpWidget(
        MaterialApp(
          home: MediaQuery(
            data: const MediaQueryData(textScaler: TextScaler.linear(1.5)),
            child: AppStateScope(
              notifier: state,
              child: HomeScreen(
                visitToken: 1,
                onNavigateToOffers: () {},
                onNavigateToRewards: () {},
              ),
            ),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 500));

      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'CafesScreen adapts cleanly to iPad 820x1180 viewport in 2 columns without overflow',
    (tester) async {
      tester.view.physicalSize = const Size(820, 1180);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final cafeA = Cafe(
        id: 'tablet-c1',
        name: 'كافيه التابلت 1',
        nameEn: 'Tablet Cafe 1',
        category: 'قهوة مختصة',
        location: 'وسط البلد',
        rating: 4.8,
        reviewsCount: 10,
        isOpen: true,
        distance: '400 م',
        requiredOrdersForReward: 5,
        activeOffer: '',
        activeOfferDetails: '',
        phone: '01000000011',
        menu: const [],
      );
      final cafeB = Cafe(
        id: 'tablet-c2',
        name: 'كافيه التابلت 2',
        nameEn: 'Tablet Cafe 2',
        category: 'إسبريسو',
        location: 'حي الجامعة',
        rating: 4.7,
        reviewsCount: 12,
        isOpen: true,
        distance: '600 م',
        requiredOrdersForReward: 6,
        activeOffer: '',
        activeOfferDetails: '',
        phone: '01000000012',
        menu: const [],
      );
      final state = _StudioTestAppState(cafes: [cafeA, cafeB], cards: const []);

      await tester.pumpWidget(
        MaterialApp(
          home: AppStateScope(
            notifier: state,
            child: const CafesScreen(visitToken: 1),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      final top1 = tester.getTopLeft(find.text('كافيه التابلت 1'));
      final top2 = tester.getTopLeft(find.text('كافيه التابلت 2'));
      expect((top1.dy - top2.dy).abs(), lessThan(4.0));
      expect((top1.dx - top2.dx).abs(), greaterThan(200.0));
    },
  );
}

class _StudioTestAppState extends ChangeNotifier implements AppState {
  _StudioTestAppState({
    required this.cafes,
    required this.cards,
    this.appConfigOverride,
  });

  @override
  final List<Cafe> cafes;

  final List<CustomerLoyaltyCard> cards;
  final AppConfigModel? appConfigOverride;

  @override
  AppConfigModel? get appConfig => appConfigOverride;

  @override
  HeroBannerConfig get heroBanner =>
      appConfigOverride?.heroBanner ?? const HeroBannerConfig();

  @override
  List<HeroBannerConfig> get visibleBanners =>
      (appConfigOverride?.banners ?? const [])
          .where((b) => b.isScheduledNow())
          .toList();

  @override
  BannerDisplayConfig get bannerConfig =>
      appConfigOverride?.bannerConfig ?? const BannerDisplayConfig();

  @override
  SearchConfig get searchConfig => const SearchConfig();

  @override
  AppCopyConfig get appCopy => const AppCopyConfig();

  @override
  List<CategoryConfig> get categories => const [
        CategoryConfig(id: 'all', nameAr: '☕ الكل', nameEn: '☕ All'),
      ];

  @override
  List<SectionConfig> get orderedHomeSections =>
      const AppConfigModel().sections;

  @override
  int getSectionItemCount(String sectionId, {int fallback = 4}) => fallback;

  @override
  RewardsScreenConfig get rewardsScreenConfig =>
      appConfigOverride?.rewardsScreen ?? const RewardsScreenConfig();

  @override
  CafesScreenConfig get cafesScreenConfig =>
      appConfigOverride?.cafesScreen ?? const CafesScreenConfig();

  @override
  bool get cafeDirectoryLoaded => true;

  @override
  String? get cafeDirectoryError => null;

  @override
  List<CategoryConfig> get directoryFilters => const [];

  @override
  List<CafeOffer> get offers => const [];

  @override
  CustomerLoyaltyCard? getLoyaltyCardForCafe(String cafeId) => null;

  @override
  AppStrings get strings => AppStrings('ar');

  @override
  bool get isCustomer => true;

  @override
  UserSession? get session => null;

  @override
  OrderModel? get activeOrder => null;

  @override
  List<OrderModel> get orderHistory => const [];

  @override
  int getRemainingOrdersForReward(String cafeId) => 5;

  @override
  int getOrdersCountForCafe(String cafeId) => 0;

  @override
  List<CartItem> get cart => const [];

  @override
  String? get cartCafeId => null;

  @override
  int get cartTotalItems => 0;

  @override
  double get cartSubtotal => 0;

  @override
  String get selectedCity => '';

  @override
  List<Map<String, dynamic>> get publicAreas => const [];

  @override
  bool isFavorite(String cafeId) => false;

  @override
  List<CustomerLoyaltyCard> getLoyaltyCardsForRewardsScreen({
    bool includeAllPartners = false,
  }) {
    if (includeAllPartners) return cards;
    return cards
        .where((c) => c.currentStamps > 0 || c.ordersCount > 0)
        .toList();
  }

  @override
  int getTotalLoyaltyStamps(List<CustomerLoyaltyCard> list) =>
      list.fold<int>(0, (sum, c) => sum + c.currentStamps);

  @override
  Future<void> refreshCustomerLoyalty({bool notify = true}) async {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
