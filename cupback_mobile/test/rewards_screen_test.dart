import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:cupback_mobile/core/localization/app_strings.dart';
import 'package:cupback_mobile/core/models/app_config_model.dart';
import 'package:cupback_mobile/core/models/cafe.dart';
import 'package:cupback_mobile/core/models/cart_item.dart';
import 'package:cupback_mobile/core/models/loyalty_models.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/screens/rewards_screen.dart';

void main() {
  final cafe1 = Cafe(
    id: 'cafe-1',
    name: 'مقهى الزيتون',
    nameEn: 'El Zaytoon Cafe',
    category: 'قهوة مختصة',
    location: 'وسط البلد',
    rating: 4.9,
    reviewsCount: 50,
    isOpen: true,
    distance: '400 متر',
    requiredOrdersForReward: 5,
    activeOffer: '',
    activeOfferDetails: '',
    phone: '01000000001',
    menu: const [],
    primaryLoyalty: const LoyaltyProgramInfo(
      id: 'loy-1',
      title: 'خصم 40%',
      titleEn: '40% Off',
      description: 'خصم 40% بعد 5 أختام',
      descriptionEn: '40% off after 5 stamps',
      requiredOrders: 5,
      rewardType: 'percent_discount',
      rewardValue: 40,
    ),
  );

  final cafe2 = Cafe(
    id: 'cafe-2',
    name: 'كافيه أروما',
    nameEn: 'Aroma Cafe',
    category: 'قهوة',
    location: 'حي الجامعة',
    rating: 4.8,
    reviewsCount: 30,
    isOpen: true,
    distance: '900 متر',
    requiredOrdersForReward: 14,
    activeOffer: '',
    activeOfferDetails: '',
    phone: '01000000002',
    menu: const [],
    primaryLoyalty: const LoyaltyProgramInfo(
      id: 'loy-2',
      title: 'مشروبك المجاني',
      titleEn: 'Free Signature Drink',
      requiredOrders: 14,
      rewardType: 'free_item',
    ),
  );

  testWidgets(
    'RewardsScreen renders unlocked 5/5 card without modulo reset, matches total stamps, and avoids overflow on 14 stamps',
    (tester) async {
      final cards = [
        CustomerLoyaltyCard(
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
        CustomerLoyaltyCard(
          cafeId: 'cafe-2',
          cafeName: cafe2.name,
          cafeNameEn: cafe2.nameEn,
          location: cafe2.location,
          program: cafe2.primaryLoyalty!,
          currentStamps: 2,
          requiredOrders: 14,
          progressCups: 2,
          remainingCups: 12,
          isRewardUnlocked: false,
        ),
      ];

      final state = _RewardsTestAppState(
        cafes: [cafe1, cafe2],
        cards: cards,
        rewardsConfig: const RewardsScreenConfig(
          showAllPartnerCafes: true,
          showSummaryCard: true,
          showFilterBar: true,
          showHowItWorks: true,
          enableQuickRedeem: true,
          pageTitleAr: 'بطاقات الولاء والمكافآت',
          redeemButtonAr: 'استبدل مكافأتك الآن 🎁',
        ),
        isArabic: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: AppStateScope(notifier: state, child: const RewardsScreen()),
        ),
      );
      await tester.pumpAndSettle();

      // Zero RenderFlex overflow even with 14 stamps in Wrap!
      expect(tester.takeException(), isNull);

      // Total stamps banner equals exact sum of cards (5 + 2 = 7)
      expect(
        find.byWidgetPredicate(
          (w) => w is Text && w.data == '7' && (w.style?.fontSize ?? 0) >= 20,
        ),
        findsOneWidget,
      );
      // Unlocked card shows 5 / 5 (NOT 0 / 5!) and Redeem button
      expect(find.text('5 / 5 أختام'), findsOneWidget);
      expect(find.text('استبدل مكافأتك الآن 🎁'), findsOneWidget);
      // Shows real LoyaltyProgramInfo title rather than hardcoded strings
      expect(find.text('خصم 40%'), findsAtLeastNWidgets(1));

      // Scroll down to lazily build the 14-stamp card in SliverList.builder and verify no overflow
      await tester.scrollUntilVisible(
        find.text('2 / 14 أختام'),
        250,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('2 / 14 أختام'), findsOneWidget);
    },
  );

  testWidgets(
    'RewardsScreen obeys Admin CMS toggles and English localization cleanly',
    (tester) async {
      final state = _RewardsTestAppState(
        cafes: [cafe1],
        cards: [
          CustomerLoyaltyCard(
            cafeId: 'cafe-1',
            cafeName: cafe1.name,
            cafeNameEn: cafe1.nameEn,
            location: cafe1.location,
            program: cafe1.primaryLoyalty!,
            currentStamps: 0,
            requiredOrders: 5,
            progressCups: 0,
            remainingCups: 5,
            isRewardUnlocked: false,
            ordersCount: 0,
          ),
        ],
        rewardsConfig: const RewardsScreenConfig(
          showAllPartnerCafes: false,
          showSummaryCard: false,
          showFilterBar: false,
          showHowItWorks: false,
          pageTitleEn: 'Custom Studio Loyalty',
        ),
        isArabic: false,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: AppStateScope(notifier: state, child: const RewardsScreen()),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Custom Studio Loyalty'), findsOneWidget);
      expect(find.text('All Cafés'), findsNothing);
      expect(find.text('Total Stamps'), findsNothing);
      // With showAllPartnerCafes: false and 0 stamps/0 orders, empty prompt shows
      expect(
        find.text(
          'Place your first order at a partner café to start collecting stamps',
        ),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'RewardsScreen handles 320px narrow screen with 1.8x font scale cleanly and fetches missing cafe on CTA tap',
    (tester) async {
      tester.view.physicalSize = const Size(320, 640);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      var fetchedMissingCafeId = '';
      final state = _RewardsTestAppState(
        cafes: const [], // intentionally absent from loaded directory
        cards: [
          CustomerLoyaltyCard(
            cafeId: 'cafe-remote-9',
            cafeName: 'مقهى بعيد',
            cafeNameEn: 'Remote Cafe',
            location: '',
            program: cafe1.primaryLoyalty!,
            currentStamps: 5,
            requiredOrders: 5,
            progressCups: 5,
            remainingCups: 0,
            isRewardUnlocked: true,
          ),
        ],
        rewardsConfig: const RewardsScreenConfig(),
        isArabic: true,
        onFetchCafeById: (id) async {
          fetchedMissingCafeId = id;
          return null;
        },
      );

      await tester.pumpWidget(
        MaterialApp(
          home: MediaQuery(
            data: const MediaQueryData(textScaler: TextScaler.linear(1.8)),
            child: AppStateScope(notifier: state, child: const RewardsScreen()),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Zero layout overflow even at 320px width and 1.8x Dynamic Type
      expect(tester.takeException(), isNull);

      // Scroll the button into view on the 320x640 narrow screen, verify no overflow, then tap
      await tester.scrollUntilVisible(
        find.text('استبدل مكافأتك الآن 🎁'),
        150,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      // Tapping Redeem triggers fetchCafeById rather than being a dead silent button
      await tester.tap(find.text('استبدل مكافأتك الآن 🎁'));
      await tester.pumpAndSettle();

      expect(fetchedMissingCafeId, 'cafe-remote-9');
      expect(
        find.text('تعذر فتح المقهى حالياً، حاول مرة أخرى.'),
        findsOneWidget,
      );
    },
  );
}

class _RewardsTestAppState extends ChangeNotifier implements AppState {
  _RewardsTestAppState({
    required this.cafes,
    required this.cards,
    required this.rewardsConfig,
    required this.isArabic,
    this.onFetchCafeById,
  });

  @override
  final List<Cafe> cafes;

  final List<CustomerLoyaltyCard> cards;
  final RewardsScreenConfig rewardsConfig;
  final bool isArabic;
  final Future<Cafe?> Function(String cafeId)? onFetchCafeById;

  @override
  Future<Cafe?> fetchCafeById(String cafeId) async {
    if (onFetchCafeById != null) return onFetchCafeById!(cafeId);
    return null;
  }

  @override
  RewardsScreenConfig get rewardsScreenConfig => rewardsConfig;

  @override
  AppStrings get strings => AppStrings(isArabic ? 'ar' : 'en');

  @override
  List<CartItem> get cart => const [];

  @override
  String? get cartCafeId => null;

  @override
  bool isFavorite(String cafeId) => false;

  @override
  List<CustomerLoyaltyCard> getLoyaltyCardsForRewardsScreen({
    bool includeAllPartners = true,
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
