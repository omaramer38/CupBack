import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:cupback_mobile/core/localization/app_strings.dart';
import 'package:cupback_mobile/core/models/loyalty_models.dart';
import 'package:cupback_mobile/core/models/order_model.dart';
import 'package:cupback_mobile/core/models/user_session.dart';
import 'package:cupback_mobile/core/state/app_state.dart';
import 'package:cupback_mobile/core/theme/app_theme.dart';
import 'package:cupback_mobile/screens/profile_screen.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  testWidgets(
    'ProfileScreen displays total loyalty stamps across cafes, Arabic counts, static payment row, and navigates from quick stat cards',
    (tester) async {
      var rewardsTapped = false;
      var favoritesTapped = false;

      final cards = [
        const CustomerLoyaltyCard(
          cafeId: 'cafe-other-1',
          cafeName: 'مقهى الزيتون',
          cafeNameEn: 'El Zaytoon',
          location: 'الزمالك',
          program: LoyaltyProgramInfo(
            id: 'loy-1',
            title: 'قهوة مجانية',
            titleEn: 'Free Coffee',
            requiredOrders: 5,
            rewardType: 'free_item',
          ),
          currentStamps: 2,
          requiredOrders: 5,
          progressCups: 2,
          remainingCups: 3,
          isRewardUnlocked: false,
        ),
        const CustomerLoyaltyCard(
          cafeId: 'cafe-other-2',
          cafeName: 'أروما',
          cafeNameEn: 'Aroma',
          location: 'المعادي',
          program: LoyaltyProgramInfo(
            id: 'loy-2',
            title: 'خصم',
            titleEn: 'Discount',
            requiredOrders: 4,
            rewardType: 'percent_discount',
          ),
          currentStamps: 3,
          requiredOrders: 4,
          progressCups: 3,
          remainingCups: 1,
          isRewardUnlocked: false,
        ),
      ];

      final state = _ProfileTestAppState(
        session: const UserSession(
          id: 'cust-1',
          name: 'Local Test Customer',
          phone: '201098765432',
          role: UserRole.customer,
          isActivated: true,
        ),
        cards: cards,
        favoriteCafeIds: {'cafe-other-1'},
        orderHistory: const [],
      );

      await tester.pumpWidget(
        AppStateScope(
          notifier: state,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: Directionality(
              textDirection: TextDirection.rtl,
              child: ProfileScreen(
                onNavigateToRewards: () => rewardsTapped = true,
                onNavigateToFavoriteCafes: () => favoritesTapped = true,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Total stamps across all cafes (2 + 3 = 5), not hardcoded cafe_1
      expect(find.text('5 أكواب'), findsOneWidget);
      expect(find.text('كافيه واحد'), findsOneWidget);
      expect(find.text('0 طلب'), findsOneWidget);

      // Edit button visible for logged-in customer
      expect(find.text('تعديل'), findsOneWidget);

      // Tapping Stamps and Favorites cards triggers callbacks
      await tester.tap(find.text('أكوابي'));
      await tester.pump();
      expect(rewardsTapped, isTrue);

      await tester.tap(find.text('المفضلة'));
      await tester.pump();
      expect(favoritesTapped, isTrue);

      // Payment method row opens informative bottom sheet
      await tester.ensureVisible(find.text('طريقة الدفع'));
      await tester.tap(find.text('طريقة الدفع'));
      await tester.pumpAndSettle();
      expect(find.textContaining('الطريقة المتاحة حالياً'), findsOneWidget);
      await tester.tap(find.text('حسناً'));
      await tester.pumpAndSettle();
    },
  );

  testWidgets(
    'ProfileScreen hides Edit button for guests, formats zero counts cleanly, and keeps marketing consent row aligned without nested card',
    (tester) async {
      final state = _ProfileTestAppState(
        session: null,
        cards: const [],
        favoriteCafeIds: const {},
        orderHistory: const [],
      );

      await tester.pumpWidget(
        AppStateScope(
          notifier: state,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const Directionality(
              textDirection: TextDirection.rtl,
              child: ProfileScreen(),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('تعديل'), findsNothing);
      expect(find.text('0 كوب'), findsOneWidget);
      expect(find.text('0 كافيه'), findsOneWidget);
      expect(find.text('0 طلب'), findsOneWidget);
      expect(find.text('تسجيل الدخول / إنشاء حساب'), findsOneWidget);
      expect(find.byType(SwitchListTile), findsNothing);
      expect(find.text('موافقة العروض التسويقية'), findsOneWidget);
    },
  );

  testWidgets(
    'Edit profile modal treats equivalent Egyptian phone formats as unchanged and updates name directly',
    (tester) async {
      final state = _ProfileTestAppState(
        session: const UserSession(
          id: 'cust-1',
          name: 'Local Test Customer',
          phone: '201098765432',
          role: UserRole.customer,
          isActivated: true,
        ),
        cards: const [],
        favoriteCafeIds: const {},
        orderHistory: const [],
      );

      await tester.pumpWidget(
        AppStateScope(
          notifier: state,
          child: MaterialApp(
            theme: AppTheme.lightTheme,
            home: const Directionality(
              textDirection: TextDirection.rtl,
              child: ProfileScreen(),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('تعديل'));
      await tester.pumpAndSettle();

      final textFields = find.byType(TextField);
      await tester.enterText(textFields.at(0), 'عميل جديد');
      await tester.enterText(textFields.at(1), '01098765432');

      await tester.tap(find.text('حفظ التعديلات'));
      await tester.pumpAndSettle();

      expect(state.updatedName, 'عميل جديد');
      expect(state.requestedOtpCount, 0);
    },
  );
}

class _ProfileTestAppState extends ChangeNotifier implements AppState {
  _ProfileTestAppState({
    required this.session,
    required this.cards,
    required this.favoriteCafeIds,
    required this.orderHistory,
  });

  @override
  UserSession? session;

  final List<CustomerLoyaltyCard> cards;

  @override
  final Set<String> favoriteCafeIds;

  @override
  final List<OrderModel> orderHistory;

  String? updatedName;
  int requestedOtpCount = 0;

  @override
  AppStrings get strings => AppStrings('ar');

  @override
  bool get isLoggedIn => session != null;

  @override
  bool get isCustomer => session?.role == UserRole.customer;

  @override
  OrderModel? get activeOrder => null;

  @override
  bool get hasLoadedCustomerLoyaltyCards => true;

  @override
  List<CustomerLoyaltyCard> get customerLoyaltyCards => cards;

  @override
  int getTotalLoyaltyStamps(List<CustomerLoyaltyCard> items) =>
      items.fold<int>(0, (sum, item) => sum + item.currentStamps);

  @override
  Future<void> refreshCustomerLoyalty({bool notify = true}) async {}

  @override
  Future<bool> updateCustomerProfileName({required String name}) async {
    updatedName = name;
    session = session?.copyWith(name: name);
    notifyListeners();
    return true;
  }

  @override
  Future<AuthResult> requestPhoneChangeOtp({required String phone}) async {
    requestedOtpCount++;
    return const AuthResult(success: false, errorMessage: 'should not be called');
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
