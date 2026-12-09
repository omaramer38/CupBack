import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/theme/app_palette.dart';
import '../core/theme/app_theme.dart';
import '../core/state/app_state.dart';
import '../core/models/app_config_model.dart';
import '../core/models/order_model.dart';
import '../core/widgets/pressable_scale.dart';
import 'home_screen.dart';
import 'offers_screen.dart';
import 'rewards_screen.dart';
import 'cafes_screen.dart';
import 'profile_screen.dart';
import 'order_tracking_screen.dart';
import 'preferred_area_offers_screen.dart';

class MainNavigationScreen extends StatefulWidget {
  const MainNavigationScreen({super.key});

  @override
  State<MainNavigationScreen> createState() => _MainNavigationScreenState();
}

class _MainNavigationScreenState extends State<MainNavigationScreen> {
  int _currentIndex = 0;
  final List<int> _tabVisitTokens = <int>[0, 0, 0, 0, 0];
  String? _cafesRequestedFilter;
  int _cafesFilterRequestToken = 0;
  StreamSubscription<OrderModel>? _notificationOrderSubscription;
  StreamSubscription<Map<String, String>>? _marketingOpenSubscription;
  bool _isOpeningMarketingRoute = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_notificationOrderSubscription != null) return;
    final appState = AppStateScope.of(context);
    _notificationOrderSubscription = appState.notificationOrderRequests.listen(
      _openNotificationOrder,
    );
    _marketingOpenSubscription = appState.marketingNotificationRequests.listen(
      _handleMarketingNotificationOpen,
    );
    final pendingOrder = appState.takePendingNotificationOrder();
    if (pendingOrder != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _openNotificationOrder(pendingOrder);
      });
    }
    final pendingMarketing = appState.takePendingMarketingNotificationOpen();
    if (pendingMarketing != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _handleMarketingNotificationOpen(pendingMarketing);
      });
    }
  }

  void _handleMarketingNotificationOpen(Map<String, String> payload) {
    if (!mounted || _isOpeningMarketingRoute) return;
    final screen = payload['screen'] ?? '';
    final campaignId = payload['campaignId'];
    if (screen == 'preferred_area_offers' ||
        (campaignId != null &&
            campaignId.isNotEmpty &&
            (payload['cafeId'] ?? '').isEmpty)) {
      _isOpeningMarketingRoute = true;
      Navigator.of(context)
          .push(
            MaterialPageRoute(
              builder: (_) => PreferredAreaOffersScreen(campaignId: campaignId),
            ),
          )
          .whenComplete(() {
            _isOpeningMarketingRoute = false;
          });
    }
  }

  void _openNotificationOrder(OrderModel order) {
    if (!mounted) return;
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => OrderTrackingScreen(order: order)),
    );
  }

  @override
  void dispose() {
    _notificationOrderSubscription?.cancel();
    _marketingOpenSubscription?.cancel();
    super.dispose();
  }

  void _navigateToTab(int index) {
    if (_currentIndex != index) {
      HapticFeedback.selectionClick();
      setState(() {
        _currentIndex = index;
        if (index >= 0 && index < _tabVisitTokens.length) {
          _tabVisitTokens[index]++;
        }
      });
    }
  }

  void _navigateToFavoriteCafes() {
    HapticFeedback.selectionClick();
    setState(() {
      _cafesRequestedFilter = 'favorites';
      _cafesFilterRequestToken++;
      _currentIndex = 3;
      _tabVisitTokens[3]++;
    });
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.maybeOf(context);
    final isArabic = appState?.strings.isArabic ?? true;
    final navLabels = appState?.appCopy.navLabels ?? const AppNavLabelsConfig();

    final screens = [
      HomeScreen(
        visitToken: _tabVisitTokens[0],
        onNavigateToOffers: () => _navigateToTab(1),
        onNavigateToRewards: () => _navigateToTab(2),
      ),
      OffersScreen(visitToken: _tabVisitTokens[1]),
      RewardsScreen(visitToken: _tabVisitTokens[2]),
      CafesScreen(
        visitToken: _tabVisitTokens[3],
        requestedFilter: _cafesRequestedFilter,
        filterRequestToken: _cafesFilterRequestToken,
      ),
      ProfileScreen(
        visitToken: _tabVisitTokens[4],
        onNavigateToRewards: () => _navigateToTab(2),
        onNavigateToFavoriteCafes: _navigateToFavoriteCafes,
      ),
    ];

    final navItems = [
      _NavItem(
        icon: Icons.home_outlined,
        activeIcon: Icons.home_rounded,
        label: isArabic ? navLabels.homeAr : navLabels.homeEn,
      ),
      _NavItem(
        icon: Icons.local_offer_outlined,
        activeIcon: Icons.local_offer_rounded,
        label: isArabic ? navLabels.offersAr : navLabels.offersEn,
      ),
      _NavItem(
        icon: Icons.card_giftcard_outlined,
        activeIcon: Icons.card_giftcard_rounded,
        label: isArabic ? navLabels.rewardsAr : navLabels.rewardsEn,
      ),
      _NavItem(
        icon: Icons.coffee_outlined,
        activeIcon: Icons.coffee_rounded,
        label: isArabic ? navLabels.cafesAr : navLabels.cafesEn,
      ),
      _NavItem(
        icon: Icons.person_outline_rounded,
        activeIcon: Icons.person_rounded,
        label: isArabic ? navLabels.profileAr : navLabels.profileEn,
      ),
    ];

    return Scaffold(
      extendBody: true,
      body: IndexedStack(index: _currentIndex, children: screens),
      bottomNavigationBar: SafeArea(
        child: Align(
          alignment: Alignment.bottomCenter,
          heightFactor: 1,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 520),
            child: Container(
              height: 66,
              margin: const EdgeInsets.fromLTRB(18, 0, 18, 14),
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
          decoration: BoxDecoration(
            color: context.appPalette.surface,
            borderRadius: BorderRadius.circular(33),
            border: Border.all(color: context.appPalette.border, width: 1),
            boxShadow: AppDecorations.floatingNavShadow,
          ),
          child: LayoutBuilder(
            builder: (context, constraints) {
              final itemWidth = constraints.maxWidth / navItems.length;
              return Stack(
                children: [
                  AnimatedPositionedDirectional(
                    duration: const Duration(milliseconds: 280),
                    curve: Curves.easeOutCubic,
                    start: _currentIndex * itemWidth,
                    top: 0,
                    bottom: 0,
                    width: itemWidth,
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        color: context.appPalette.primary.withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(25),
                      ),
                    ),
                  ),
                  Row(
                    children: List.generate(navItems.length, (index) {
                      final item = navItems[index];
                      final isSelected = _currentIndex == index;

                      return Expanded(
                        child: PressableScale(
                          scaleFactor: 0.94,
                          enableHaptic: false,
                          onTap: () => _navigateToTab(index),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 5),
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                AnimatedScale(
                                  scale: isSelected ? 1.10 : 1.0,
                                  duration: const Duration(milliseconds: 220),
                                  curve: Curves.easeOutBack,
                                  child: Icon(
                                    isSelected ? item.activeIcon : item.icon,
                                    color: isSelected
                                        ? context.appPalette.primary
                                        : context.appPalette.textMuted,
                                    size: 21,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                AnimatedDefaultTextStyle(
                                  duration: const Duration(milliseconds: 200),
                                  style: TextStyle(
                                    fontSize: 10.5,
                                    fontWeight: isSelected
                                        ? FontWeight.w900
                                        : FontWeight.w600,
                                    color: isSelected
                                        ? context.appPalette.primary
                                        : context.appPalette.textMuted,
                                    height: 1.15,
                                  ),
                                  child: Text(
                                    item.label,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      );
                    }),
                  ),
                ],
              );
            },
          ),
            ),
          ),
        ),
      ),
    );
  }
}

class _NavItem {
  final IconData icon;
  final IconData activeIcon;
  final String label;

  const _NavItem({
    required this.icon,
    required this.activeIcon,
    required this.label,
  });
}
