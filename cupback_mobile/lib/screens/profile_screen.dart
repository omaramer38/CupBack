import 'package:flutter/material.dart';

import 'dart:async';

import '../core/models/order_model.dart';
import '../core/theme/app_colors.dart';
import '../core/theme/app_palette.dart';
import '../core/theme/app_theme.dart';
import '../core/state/app_state.dart';
import '../core/utils/phone_normalization.dart';
import '../core/widgets/fade_slide_transition.dart';
import '../core/widgets/pressable_scale.dart';
import '../core/widgets/responsive_layout.dart';
import '../core/widgets/customer_otp_verification_sheet.dart';
import '../core/services/backend_service.dart';
import '../core/services/notification_inbox_service.dart';
import '../core/services/push_notification_service.dart';
import 'cafes_screen.dart';
import 'order_tracking_screen.dart';
import 'order_history_screen.dart';
import 'notification_inbox_screen.dart';
import 'legal_document_screen.dart';
import 'rewards_screen.dart';

class ProfileScreen extends StatefulWidget {
  final int visitToken;
  final VoidCallback? onNavigateToRewards;
  final VoidCallback? onNavigateToFavoriteCafes;

  const ProfileScreen({
    super.key,
    this.visitToken = 0,
    this.onNavigateToRewards,
    this.onNavigateToFavoriteCafes,
  });

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  bool _notificationsEnabled = true;
  bool _savingNotificationSetting = false;
  final BackendService _backend = BackendService();
  bool _marketingConsent = false;
  bool _savingMarketingConsent = false;
  String? _loadedMarketingCustomerId;
  bool _hasLoadedMarketingCustomerId = false;
  int _areasLoadToken = 0;
  int _marketingConsentLoadToken = 0;
  DateTime? _lastAreasRefreshAt;
  List<Map<String, dynamic>> _availableAreas = const [];
  List<String> _selectedAreaIds = const [];
  int _notificationCount = 0;
  StreamSubscription? _notificationInboxSubscription;

  @override
  void initState() {
    super.initState();
    unawaited(_loadNotificationPreference());
    unawaited(_loadNotificationInboxCount());
    _notificationInboxSubscription = NotificationInboxService.updates.listen((
      items,
    ) {
      if (mounted) {
        setState(() => _notificationCount = items.length);
      }
    });
  }

  @override
  void dispose() {
    _notificationInboxSubscription?.cancel();
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant ProfileScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.visitToken != oldWidget.visitToken) {
      unawaited(_loadNotificationPreference());
      unawaited(_loadNotificationInboxCount());
      final now = DateTime.now();
      final shouldRefreshAreas =
          _availableAreas.isEmpty ||
          _lastAreasRefreshAt == null ||
          now.difference(_lastAreasRefreshAt!) >= const Duration(seconds: 45);
      if (shouldRefreshAreas) {
        unawaited(_loadPreferredAreas());
      }
      final appState = AppStateScope.maybeOf(context);
      if (appState != null &&
          appState.isCustomer &&
          !appState.hasLoadedCustomerLoyaltyCards) {
        unawaited(appState.refreshCustomerLoyalty());
      }
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final customerId = AppStateScope.maybeOf(context)?.session?.id;
    if (_hasLoadedMarketingCustomerId &&
        customerId == _loadedMarketingCustomerId) {
      return;
    }
    _hasLoadedMarketingCustomerId = true;
    _loadedMarketingCustomerId = customerId;
    _marketingConsent = false;
    _availableAreas = const [];
    _selectedAreaIds = const [];
    _lastAreasRefreshAt = null;
    unawaited(_loadPreferredAreas());
  }

  Future<void> _loadNotificationInboxCount() async {
    final items = await NotificationInboxService.load();
    if (!mounted) return;
    setState(() => _notificationCount = items.length);
  }

  Future<void> _loadPreferredAreas() async {
    final expectedCustomerId = _loadedMarketingCustomerId;
    final areasToken = ++_areasLoadToken;
    final consentToken = _marketingConsentLoadToken;
    try {
      final data = await _backend.getPreferredAreas();
      if (!mounted ||
          areasToken != _areasLoadToken ||
          _loadedMarketingCustomerId != expectedCustomerId) {
        return;
      }
      final areas = (data?['areas'] as List? ?? const [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
      final selected = (data?['selectedAreaIds'] as List? ?? const [])
          .map((e) => e.toString())
          .toList();
      if (data != null) {
        _lastAreasRefreshAt = DateTime.now();
      }
      setState(() {
        _availableAreas = areas;
        _selectedAreaIds = selected;
        if (consentToken == _marketingConsentLoadToken) {
          _marketingConsent = data?['marketingConsent'] == true;
        }
      });
    } catch (_) {}
  }

  Future<void> _loadNotificationPreference() async {
    final enabled = await PushNotificationService.notificationsEnabled();
    if (!mounted) return;
    setState(() => _notificationsEnabled = enabled);
  }

  Future<void> _setNotificationPreference(bool enabled, bool isArabic) async {
    setState(() => _savingNotificationSetting = true);
    final saved = await PushNotificationService.setNotificationsEnabled(
      enabled,
    );
    if (!mounted) return;
    setState(() {
      _savingNotificationSetting = false;
      if (saved) _notificationsEnabled = enabled;
    });
    if (!saved) {
      final permissionDenied =
          PushNotificationService.lastNotificationPermissionDenied;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            permissionDenied
                ? (isArabic
                      ? 'لم يتم منح إذن الإشعارات من إعدادات الجهاز.'
                      : 'Notifications are not allowed in device settings.')
                : (isArabic
                      ? 'تعذر تحديث إعداد الإشعارات حالياً.'
                      : 'Could not update notification settings right now.'),
          ),
          backgroundColor: AppColors.error,
          behavior: SnackBarBehavior.floating,
        ),
      );
    }
  }

  Future<void> _openAreaPickerSheet(bool isArabic) async {
    if (_availableAreas.isEmpty) {
      await _loadPreferredAreas();
    }
    if (!mounted) return;
    if (_availableAreas.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'تعذر تحميل المناطق المتاحة حالياً.'
                : 'Could not load available areas right now.',
          ),
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }

    final cities = <String>[];
    for (final a in _availableAreas) {
      final city = isArabic
          ? (a['cityNameAr']?.toString().trim() ?? '')
          : ((a['cityNameEn']?.toString().trim().isNotEmpty == true)
                ? a['cityNameEn'].toString().trim()
                : a['cityNameAr']?.toString().trim() ?? '');
      if (city.isNotEmpty && !cities.contains(city)) cities.add(city);
    }

    String selectedCity = cities.isNotEmpty ? cities.first : '';
    final draftSelected = List<String>.from(_selectedAreaIds);
    bool savingSheet = false;
    String? sheetError;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: context.appPalette.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            final filteredAreas = _availableAreas.where((a) {
              if (selectedCity.isEmpty) return true;
              final city = isArabic
                  ? (a['cityNameAr']?.toString().trim() ?? '')
                  : ((a['cityNameEn']?.toString().trim().isNotEmpty == true)
                        ? a['cityNameEn'].toString().trim()
                        : a['cityNameAr']?.toString().trim() ?? '');
              return city == selectedCity;
            }).toList();

            return ConstrainedBox(
              constraints: BoxConstraints(
                maxHeight: MediaQuery.sizeOf(ctx).height * 0.85,
              ),
              child: Padding(
                padding: EdgeInsets.fromLTRB(
                  20,
                  16,
                  20,
                  MediaQuery.of(ctx).viewInsets.bottom + 24,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      isArabic
                          ? 'اختر المحافظة والمناطق المفضلة'
                          : 'Select Governorate & Preferred Areas',
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      isArabic
                          ? 'اختر محافظتك ثم حدد المناطق التي ترغب في استلام إشعارات عروض الكافيهات منها.'
                          : 'Pick your governorate, then choose areas to receive cafe offer notifications from.',
                      style: TextStyle(
                        fontSize: 12,
                        color: context.appPalette.textMuted,
                      ),
                    ),
                    if (cities.isNotEmpty) ...[
                      const SizedBox(height: 12),
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        children: [
                          for (final city in cities)
                            ChoiceChip(
                              label: Text(city),
                              selected: selectedCity == city,
                              onSelected: (_) {
                                setSheetState(() => selectedCity = city);
                              },
                            ),
                        ],
                      ),
                    ],
                    const SizedBox(height: 12),
                    Flexible(
                      child: ListView.builder(
                        shrinkWrap: true,
                        itemCount: filteredAreas.length,
                        itemBuilder: (_, idx) {
                          final area = filteredAreas[idx];
                          final areaId = area['id']?.toString() ?? '';
                          final areaName = isArabic
                              ? (area['nameAr']?.toString() ?? '')
                              : ((area['nameEn']?.toString().isNotEmpty == true)
                                    ? area['nameEn'].toString()
                                    : area['nameAr']?.toString() ?? '');
                          final checked = draftSelected.contains(areaId);
                          return CheckboxListTile(
                            value: checked,
                            dense: true,
                            title: Text(
                              areaName,
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                                fontSize: 14,
                              ),
                            ),
                            onChanged: savingSheet
                                ? null
                                : (val) {
                                    setSheetState(() {
                                      sheetError = null;
                                      if (val == true) {
                                        if (!draftSelected.contains(areaId)) {
                                          draftSelected.add(areaId);
                                        }
                                      } else {
                                        draftSelected.remove(areaId);
                                      }
                                    });
                                  },
                          );
                        },
                      ),
                    ),
                    if (sheetError != null) ...[
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.error.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Text(
                          sheetError!,
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: AppColors.error,
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    ElevatedButton(
                      onPressed: savingSheet
                          ? null
                          : () async {
                              setSheetState(() {
                                savingSheet = true;
                                sheetError = null;
                              });
                              final res = await _backend.updatePreferredAreas(
                                draftSelected,
                              );
                              if (!mounted || !ctx.mounted) return;
                              if (res == null) {
                                setSheetState(() {
                                  savingSheet = false;
                                  sheetError = isArabic
                                      ? 'سجل دخولك برقم الهاتف لحفظ المناطق المفضلة.'
                                      : 'Sign in with your phone number to save preferred areas.';
                                });
                                return;
                              }
                              final synced =
                                  (res['selectedAreaIds'] as List? ??
                                          draftSelected)
                                      .map((e) => e.toString())
                                      .toList();
                              setState(() {
                                _selectedAreaIds = synced;
                                _lastAreasRefreshAt = DateTime.now();
                              });
                              Navigator.of(ctx).pop();
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(
                                    isArabic
                                        ? 'تم حفظ المناطق المفضلة بنجاح.'
                                        : 'Preferred areas saved.',
                                  ),
                                  behavior: SnackBarBehavior.floating,
                                ),
                              );
                            },
                      child: Text(
                        savingSheet
                            ? (isArabic ? 'جارٍ الحفظ...' : 'Saving...')
                            : (isArabic
                                  ? 'حفظ المناطق المفضلة'
                                  : 'Save Preferred Areas'),
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _saveMarketingConsent(
    bool enabled,
    bool isArabic,
    bool isCustomer,
  ) async {
    if (!isCustomer) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'سجل دخولك لحفظ موافقتك على التسويق.'
                : 'Sign in to save your marketing preference.',
          ),
          backgroundColor: AppColors.error,
          behavior: SnackBarBehavior.floating,
        ),
      );
      return;
    }
    final previous = _marketingConsent;
    _marketingConsentLoadToken++;
    setState(() {
      _marketingConsent = enabled;
      _savingMarketingConsent = true;
    });
    final saved = await _backend.setMarketingConsent(enabled);
    if (!mounted) return;
    setState(() {
      _savingMarketingConsent = false;
      if (!saved) _marketingConsent = previous;
    });
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          saved
              ? (isArabic
                    ? (enabled
                          ? 'تم تفعيل موافقة العروض التسويقية.'
                          : 'تم إيقاف العروض التسويقية.')
                    : (enabled
                          ? 'Marketing offers enabled.'
                          : 'Marketing offers disabled.'))
              : (isArabic
                    ? 'سجل دخولك لحفظ موافقتك على التسويق.'
                    : 'Sign in to save your marketing preference.'),
        ),
        backgroundColor: saved ? context.appPalette.textMain : AppColors.error,
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  void _showDeleteAccountDialog(
    BuildContext context,
    AppState appState,
    bool isArabic,
  ) {
    bool deleting = false;
    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          backgroundColor: context.appPalette.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(22),
          ),
          title: Row(
            children: [
              const Icon(
                Icons.delete_forever_rounded,
                color: AppColors.error,
                size: 22,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  isArabic ? 'حذف الحساب نهائياً' : 'Delete Account',
                  style: TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 16,
                    color: context.appPalette.textMain,
                  ),
                ),
              ),
            ],
          ),
          content: Text(
            isArabic
                ? 'سيتم حذف حسابك وبياناتك الشخصية وجلساتك وإلغاء الإشعارات نهائياً ولا يمكن التراجع عن هذا الإجراء. هل تريد المتابعة؟'
                : 'Your account, personal data, sessions, and notification tokens will be permanently deleted. This action cannot be undone. Continue?',
            style: TextStyle(
              fontSize: 13,
              height: 1.5,
              color: context.appPalette.textMain,
            ),
          ),
          actions: [
            TextButton(
              onPressed: deleting ? null : () => Navigator.pop(ctx),
              child: Text(
                isArabic ? 'إلغاء' : 'Cancel',
                style: TextStyle(color: context.appPalette.textMuted),
              ),
            ),
            ElevatedButton(
              onPressed: deleting
                  ? null
                  : () async {
                      setDialogState(() => deleting = true);
                      final ok = await appState.deleteCustomerAccount();
                      if (!ctx.mounted) return;
                      Navigator.pop(ctx);
                      if (!mounted) return;
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(
                            ok
                                ? (isArabic
                                      ? 'تم حذف حسابك نهائياً بنجاح.'
                                      : 'Your account has been permanently deleted.')
                                : (isArabic
                                      ? 'تعذر حذف الحساب حالياً. حاول مرة أخرى.'
                                      : 'Could not delete account right now. Please try again.'),
                          ),
                          backgroundColor: ok
                              ? context.appPalette.primary
                              : AppColors.error,
                          behavior: SnackBarBehavior.floating,
                        ),
                      );
                    },
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.error,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              child: deleting
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: Colors.white,
                      ),
                    )
                  : Text(isArabic ? 'تأكيد الحذف النهائي' : 'Confirm Delete'),
            ),
          ],
        ),
      ),
    );
  }

  void _showInfoBottomSheet(
    BuildContext context, {
    required String title,
    required String body,
    required bool isArabic,
  }) {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: context.appPalette.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w900,
                  color: context.appPalette.textMain,
                ),
              ),
              const SizedBox(height: 10),
              Text(
                body,
                style: TextStyle(
                  fontSize: 13,
                  height: 1.6,
                  color: context.appPalette.textMuted,
                ),
              ),
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  onPressed: () => Navigator.pop(ctx),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: context.appPalette.primary,
                    foregroundColor: context.appPalette.onPrimary,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  child: Text(isArabic ? 'حسناً' : 'Close'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showSupportSheet(BuildContext context, bool isArabic) {
    _showInfoBottomSheet(
      context,
      isArabic: isArabic,
      title: isArabic ? 'المساعدة والدعم الفني' : 'Help & Support',
      body: isArabic
          ? '• لتعديل طلب نشط أو الاستفسار عن استلامه، افتح صفحة تتبع الطلب.\n• أختام الولاء تُضاف تلقائياً بعد تأكيد استلام كل طلب.\n• للتواصل المباشر مع دعم CupBack: support@cupback.app'
          : '• To track an active order, open Order Tracking.\n• Loyalty stamps are credited automatically when an order is completed.\n• Direct support email: support@cupback.app',
    );
  }

  void _showPaymentMethodSheet(BuildContext context, bool isArabic) {
    _showInfoBottomSheet(
      context,
      isArabic: isArabic,
      title: isArabic ? 'طريقة الدفع' : 'Payment Method',
      body: isArabic
          ? '• الطريقة المتاحة حالياً: كاش عند الاستلام من الكافيه.\n• جاري العمل على تفعيل الدفع الإلكتروني (Visa / Mastercard) قريباً.'
          : '• Currently available: Cash on Pickup at the café.\n• Online card payments (Visa / Mastercard) are coming soon.',
    );
  }

  void _showLogoutDialog(
    BuildContext context,
    AppState appState,
    bool isArabic,
  ) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: context.appPalette.surface,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
        title: Row(
          children: [
            const Icon(Icons.logout_rounded, color: AppColors.error, size: 22),
            const SizedBox(width: 8),
            Text(
              isArabic ? 'تسجيل الخروج' : 'Log Out',
              style: TextStyle(
                fontWeight: FontWeight.bold,
                fontSize: 16,
                color: context.appPalette.textMain,
              ),
            ),
          ],
        ),
        content: Text(
          isArabic
              ? 'هل أنت متأكد من رغبتك في تسجيل الخروج من حسابك؟'
              : 'Are you sure you want to log out of your account?',
          style: TextStyle(fontSize: 13, color: context.appPalette.textMain),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(
              isArabic ? 'إلغاء' : 'Cancel',
              style: TextStyle(color: context.appPalette.textMuted),
            ),
          ),
          ElevatedButton(
            onPressed: () {
              Navigator.pop(ctx);
              appState.logout();
            },
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.error,
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            child: Text(isArabic ? 'تأكيد الخروج' : 'Confirm Logout'),
          ),
        ],
      ),
    );
  }

  String _formatCountAr(
    int count, {
    required String singular,
    required String dual,
    required String plural,
  }) {
    if (count == 1) return singular;
    if (count == 2) return dual;
    if (count >= 3 && count <= 10) return '$count $plural';
    return '$count $singular';
  }

  String _formatOrdersStat(AppState appState, bool isArabic) {
    if (appState.activeOrder != null) {
      return isArabic ? '1 نشط' : '1 active';
    }
    final count = appState.orderHistory.length;
    if (!isArabic) {
      return '$count ${count == 1 ? 'order' : 'orders'}';
    }
    if (count == 0) return '0 طلب';
    return _formatCountAr(
      count,
      singular: 'طلب واحد',
      dual: 'طلبان',
      plural: 'طلبات',
    );
  }

  String _formatStampsStat(AppState appState, bool isArabic) {
    final count = appState.hasLoadedCustomerLoyaltyCards
        ? appState.getTotalLoyaltyStamps(appState.customerLoyaltyCards)
        : appState.orderHistory
              .where(
                (order) =>
                    order.status == OrderStatus.completed &&
                    !order.isCancelled &&
                    !order.isRejected,
              )
              .length;
    if (!isArabic) {
      return '$count ${count == 1 ? 'cup' : 'cups'}';
    }
    if (count == 0) return '0 كوب';
    return _formatCountAr(
      count,
      singular: 'كوب واحد',
      dual: 'كوبان',
      plural: 'أكواب',
    );
  }

  String _formatFavoritesStat(AppState appState, bool isArabic) {
    final count = appState.favoriteCafeIds.length;
    if (!isArabic) {
      return '$count ${count == 1 ? 'cafe' : 'cafes'}';
    }
    if (count == 0) return '0 كافيه';
    return _formatCountAr(
      count,
      singular: 'كافيه واحد',
      dual: 'كافيهان',
      plural: 'كافيهات',
    );
  }

  String _formatSelectedAreasText(int count, bool isArabic) {
    if (count == 0) return isArabic ? 'اختر منطقتك' : 'Choose area';
    if (!isArabic) return '$count selected';
    return _formatCountAr(
      count,
      singular: 'منطقة واحدة',
      dual: 'منطقتان',
      plural: 'مناطق',
    );
  }

  Future<void> _showEditProfileModal(
    BuildContext context,
    AppState appState,
    bool isArabic,
    String currentName,
    String currentPhone,
  ) async {
    final modalResult = await showModalBottomSheet<_EditProfileModalResult>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => _EditProfileSheet(
        appState: appState,
        isArabic: isArabic,
        currentName: currentName,
        currentPhone: currentPhone,
      ),
    );

    if (!mounted || !context.mounted || modalResult == null) return;
    if (modalResult.otpRequest != null && modalResult.phone != null) {
      final result = await showCustomerOtpVerificationSheet(
        context: context,
        isArabic: isArabic,
        phone: modalResult.phone!,
        initialRequest: modalResult.otpRequest!,
        onVerify: (challengeId, code) =>
            appState.verifyPhoneChangeOtp(challengeId: challengeId, code: code),
        onResend: () =>
            appState.requestPhoneChangeOtp(phone: modalResult.phone!),
      );
      if (result?.success == true && mounted && context.mounted) {
        final saved = await appState.updateCustomerProfileName(
          name: modalResult.name,
        );
        if (!mounted || !context.mounted) return;
        if (saved) {
          _showProfileUpdatedMessage(context, isArabic);
        } else {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                isArabic
                    ? 'تم تحديث رقم الهاتف، لكن تعذر حفظ الاسم. حاول تعديله مرة أخرى.'
                    : 'Your phone was updated, but the name could not be saved. Please retry the name change.',
              ),
              backgroundColor: AppColors.error,
              behavior: SnackBarBehavior.floating,
            ),
          );
        }
      }
    } else if (modalResult.nameSaved) {
      _showProfileUpdatedMessage(context, isArabic);
    }
  }

  void _showProfileUpdatedMessage(BuildContext context, bool isArabic) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Row(
          children: [
            const Icon(
              Icons.check_circle_rounded,
              color: AppColors.success,
              size: 20,
            ),
            const SizedBox(width: 8),
            Text(
              isArabic
                  ? 'تم تحديث بياناتك بنجاح ✅'
                  : 'Profile updated successfully ✅',
              style: const TextStyle(fontWeight: FontWeight.bold),
            ),
          ],
        ),
        backgroundColor: context.appPalette.primary,
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final strings = appState.strings;
    final session = appState.session;
    final isArabic = strings.isArabic;

    final isGuestUser = !appState.isLoggedIn;
    final userName = session?.name.isNotEmpty == true
        ? session!.name
        : (isArabic ? 'زائر CupBack' : 'CupBack Guest');
    final hasPhone = session?.phone.isNotEmpty == true;
    final userPhone = hasPhone
        ? session!.phone
        : (isArabic ? 'تصفح بدون تسجيل' : 'Browsing as guest');
    final avatarInitial = userName.trim().isNotEmpty
        ? userName.trim().characters.first.toUpperCase()
        : (isArabic ? 'أ' : 'C');

    return Scaffold(
      backgroundColor: context.appPalette.background,
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        elevation: 0,
        title: Text(
          isArabic ? 'الملف الشخصي' : 'Profile',
          style: TextStyle(
            fontWeight: FontWeight.w900,
            fontSize: 20,
            color: context.appPalette.textMain,
          ),
        ),
        actions: [
          IconButton(
            icon: Stack(
              clipBehavior: Clip.none,
              children: [
                Icon(
                  Icons.notifications_none_rounded,
                  color: context.appPalette.textMain,
                  size: 24,
                ),
                if (_notificationCount > 0)
                  PositionedDirectional(
                    top: -2,
                    end: -2,
                    child: Container(
                      width: 9,
                      height: 9,
                      decoration: BoxDecoration(
                        color: context.appPalette.secondary,
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: context.appPalette.background,
                          width: 1.5,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            onPressed: () async {
              await Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => const NotificationInboxScreen(),
                ),
              );
              if (mounted) unawaited(_loadNotificationInboxCount());
            },
          ),
          const SizedBox(width: 8),
        ],
      ),
      body: ResponsiveLayout.centeredBody(
        maxWidth: 680,
        child: SingleChildScrollView(
          physics: const BouncingScrollPhysics(),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
          child: Column(
            children: [
              // 1. User Info Header Row
              FadeSlideTransition(
                delay: const Duration(milliseconds: 50),
                child: Row(
                  children: [
                    Container(
                      padding: const EdgeInsets.all(2.5),
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        gradient: LinearGradient(
                          colors: [
                            context.appPalette.accent,
                            context.appPalette.secondary,
                          ],
                        ),
                        boxShadow: [
                          BoxShadow(
                            color: context.appPalette.secondary.withValues(
                              alpha: 0.25,
                            ),
                            blurRadius: 10,
                            offset: const Offset(0, 3),
                          ),
                        ],
                      ),
                      child: CircleAvatar(
                        radius: 26,
                        backgroundColor: context.appPalette.surfaceAlt,
                        child: Text(
                          avatarInitial,
                          style: TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w900,
                            color: context.appPalette.textMain,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            userName,
                            style: TextStyle(
                              fontSize: 16.5,
                              fontWeight: FontWeight.w900,
                              color: context.appPalette.textMain,
                            ),
                          ),
                          const SizedBox(height: 2),
                          hasPhone
                              ? Directionality(
                                  textDirection: TextDirection.ltr,
                                  child: Text(
                                    userPhone,
                                    style: TextStyle(
                                      fontSize: 12.5,
                                      color: context.appPalette.textMuted,
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                )
                              : Text(
                                  userPhone,
                                  style: TextStyle(
                                    fontSize: 12.5,
                                    color: context.appPalette.textMuted,
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                        ],
                      ),
                    ),
                    if (!isGuestUser)
                      PressableScale(
                        scaleFactor: 0.92,
                        onTap: () => _showEditProfileModal(
                          context,
                          appState,
                          isArabic,
                          userName,
                          userPhone,
                        ),
                        child: Container(
                          height: 32,
                          padding: const EdgeInsets.symmetric(horizontal: 14),
                          decoration: BoxDecoration(
                            color: context.appPalette.surface,
                            borderRadius: BorderRadius.circular(20),
                            border: Border.all(
                              color: context.appPalette.border,
                            ),
                            boxShadow: AppDecorations.softCardShadow,
                          ),
                          child: Center(
                            child: Text(
                              isArabic ? 'تعديل' : 'Edit',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                                color: context.appPalette.textMain,
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 18),

              // 3. Three Quick Stats Cards
              FadeSlideTransition(
                delay: const Duration(milliseconds: 100),
                child: Row(
                  children: [
                    Expanded(
                      child: _buildQuickStatCard(
                        icon: Icons.local_mall_outlined,
                        label: isArabic ? 'الطلبات' : 'Orders',
                        value: _formatOrdersStat(appState, isArabic),
                        color: const Color(0xFF6B4226),
                        onTap: () {
                          if (appState.activeOrder != null) {
                            Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) => OrderTrackingScreen(
                                  order: appState.activeOrder!,
                                ),
                              ),
                            );
                          } else {
                            Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) => const OrderHistoryScreen(),
                              ),
                            );
                          }
                        },
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _buildQuickStatCard(
                        icon: Icons.local_cafe_outlined,
                        label: isArabic ? 'أكوابي' : 'Stamps',
                        value: _formatStampsStat(appState, isArabic),
                        color: context.appPalette.secondary,
                        onTap: () {
                          if (widget.onNavigateToRewards != null) {
                            widget.onNavigateToRewards!();
                          } else {
                            Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) => const RewardsScreen(),
                              ),
                            );
                          }
                        },
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _buildQuickStatCard(
                        icon: Icons.favorite_border_rounded,
                        label: isArabic ? 'المفضلة' : 'Saved',
                        value: _formatFavoritesStat(appState, isArabic),
                        color: const Color(0xFFB54738),
                        onTap: () {
                          if (widget.onNavigateToFavoriteCafes != null) {
                            widget.onNavigateToFavoriteCafes!();
                          } else {
                            Navigator.push(
                              context,
                              MaterialPageRoute(
                                builder: (_) => const CafesScreen(
                                  requestedFilter: 'favorites',
                                ),
                              ),
                            );
                          }
                        },
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              // 4. Grouped Settings Card
              FadeSlideTransition(
                delay: const Duration(milliseconds: 200),
                child: Container(
                  decoration: BoxDecoration(
                    color: context.appPalette.surface,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: context.appPalette.border),
                    boxShadow: AppDecorations.softCardShadow,
                  ),
                  child: Material(
                    type: MaterialType.transparency,
                    borderRadius: BorderRadius.circular(20),
                    clipBehavior: Clip.antiAlias,
                    child: Column(
                      children: [
                      _buildSettingsRow(
                        icon: Icons.receipt_long_outlined,
                        title: isArabic
                            ? 'سجل الطلبات وتتبعها'
                            : 'Order Tracking & History',
                        trailingText: isArabic ? 'عرض' : 'View',
                        showDivider: true,
                        onTap: () {
                          Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => appState.activeOrder != null
                                  ? OrderTrackingScreen(
                                      order: appState.activeOrder!,
                                    )
                                  : const OrderHistoryScreen(),
                            ),
                          );
                        },
                      ),
                      _buildSettingsRow(
                        icon: Icons.location_on_outlined,
                        title: isArabic
                            ? 'المحافظة والمناطق المفضلة'
                            : 'Governorate & Preferred Areas',
                        trailingText: _formatSelectedAreasText(
                          _selectedAreaIds.length,
                          isArabic,
                        ),
                        showDivider: true,
                        onTap: () => _openAreaPickerSheet(isArabic),
                      ),
                      _buildSettingsRow(
                        icon: Icons.payment_rounded,
                        title: isArabic ? 'طريقة الدفع' : 'Payment Method',
                        trailingText: isArabic
                            ? 'كاش عند الاستلام'
                            : 'Cash on Pickup',
                        showDivider: true,
                        onTap: () => _showPaymentMethodSheet(context, isArabic),
                      ),
                      _buildSettingsRow(
                        icon: Icons.notifications_active_outlined,
                        title: isArabic ? 'الإشعارات' : 'Notifications',
                        trailingWidget: Switch.adaptive(
                          value: _notificationsEnabled,
                          onChanged: _savingNotificationSetting
                              ? null
                              : (value) =>
                                    _setNotificationPreference(value, isArabic),
                          activeThumbColor: context.appPalette.secondary,
                        ),
                        showDivider: true,
                      ),
                      _buildSettingsRow(
                        icon: Icons.campaign_outlined,
                        title: isArabic
                            ? 'موافقة العروض التسويقية'
                            : 'Marketing offers consent',
                        subtitle: isArabic
                            ? 'اسمح بإرسال عروض CupBack التسويقية. يمكنك إيقافها من هنا في أي وقت. هذه الموافقة منفصلة عن إذن إشعارات النظام.'
                            : 'Allow CupBack marketing offers. You can opt out here at any time. This consent is separate from OS notification permission.',
                        trailingWidget: Switch.adaptive(
                          value: _marketingConsent,
                          onChanged: _savingMarketingConsent
                              ? null
                              : (value) => _saveMarketingConsent(
                                    value,
                                    isArabic,
                                    appState.isCustomer,
                                  ),
                          activeThumbColor: context.appPalette.secondary,
                        ),
                        showDivider: true,
                      ),
                      _buildSettingsRow(
                        icon: Icons.language_rounded,
                        title: isArabic ? 'لغة التطبيق' : 'Language',
                        trailingText: isArabic ? 'العربية' : 'English',
                        showDivider: true,
                        onTap: () {
                          appState.toggleLanguage();
                        },
                      ),
                      _buildSettingsRow(
                        icon: Icons.help_outline_rounded,
                        title: isArabic ? 'المساعدة والدعم' : 'Help & Support',
                        showDivider: true,
                        onTap: () => _showSupportSheet(context, isArabic),
                      ),
                      _buildSettingsRow(
                        icon: Icons.privacy_tip_outlined,
                        title: isArabic ? 'سياسة الخصوصية' : 'Privacy Policy',
                        showDivider: true,
                        onTap: () {
                          Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => LegalDocumentScreen(
                                type: LegalDocumentType.privacy,
                                isArabic: isArabic,
                              ),
                            ),
                          );
                        },
                      ),
                      _buildSettingsRow(
                        icon: Icons.description_outlined,
                        title: isArabic ? 'شروط الاستخدام' : 'Terms of Service',
                        showDivider: false,
                        onTap: () {
                          Navigator.push(
                            context,
                            MaterialPageRoute(
                              builder: (_) => LegalDocumentScreen(
                                type: LegalDocumentType.terms,
                                isArabic: isArabic,
                              ),
                            ),
                          );
                        },
                      ),
                    ],
                  ),
                  ),
                ),
              ),
              const SizedBox(height: 20),

              if (isGuestUser)
                FadeSlideTransition(
                  delay: const Duration(milliseconds: 250),
                  child: SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: () {
                        appState.exitGuestMode();
                        Navigator.of(context)
                            .popUntil((route) => route.isFirst);
                      },
                      icon: const Icon(Icons.login_rounded, size: 18),
                      label: Text(
                        isArabic
                            ? 'تسجيل الدخول / إنشاء حساب'
                            : 'Sign In / Create Account',
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: context.appPalette.primary,
                        foregroundColor: context.appPalette.onPrimary,
                        padding: const EdgeInsets.symmetric(vertical: 14),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                      ),
                    ),
                  ),
                )
              else ...[
                // 5. Log Out & Delete Account
                FadeSlideTransition(
                  delay: const Duration(milliseconds: 250),
                  child: Column(
                    children: [
                      Center(
                        child: PressableScale(
                          scaleFactor: 0.95,
                          onTap: () =>
                              _showLogoutDialog(context, appState, isArabic),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 16,
                              vertical: 8,
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                const Icon(
                                  Icons.logout_rounded,
                                  size: 18,
                                  color: AppColors.error,
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  isArabic ? 'تسجيل الخروج' : 'Log Out',
                                  style: const TextStyle(
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.bold,
                                    color: AppColors.error,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                      if (appState.isCustomer)
                        Center(
                          child: TextButton.icon(
                            onPressed: () => _showDeleteAccountDialog(
                              context,
                              appState,
                              isArabic,
                            ),
                            icon: const Icon(
                              Icons.delete_forever_rounded,
                              size: 17,
                              color: AppColors.error,
                            ),
                            label: Text(
                              isArabic
                                  ? 'حذف الحساب نهائياً'
                                  : 'Delete Account',
                              style: const TextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w700,
                                color: AppColors.error,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ],

              SizedBox(height: MediaQuery.paddingOf(context).bottom + 116),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildQuickStatCard({
    required IconData icon,
    required String label,
    required String value,
    required Color color,
    required VoidCallback onTap,
  }) {
    return PressableScale(
      scaleFactor: 0.94,
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 8),
        decoration: BoxDecoration(
          color: context.appPalette.surface,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: context.appPalette.border),
          boxShadow: AppDecorations.softCardShadow,
        ),
        child: Column(
          children: [
            Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.1),
                shape: BoxShape.circle,
              ),
              child: Icon(icon, size: 18, color: color),
            ),
            const SizedBox(height: 8),
            Text(
              label,
              style: TextStyle(
                fontSize: 11,
                color: context.appPalette.textMuted,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              value,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w900,
                color: context.appPalette.textMain,
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSettingsRow({
    required IconData icon,
    required String title,
    String? subtitle,
    String? trailingText,
    Widget? trailingWidget,
    bool showChevron = true,
    required bool showDivider,
    VoidCallback? onTap,
  }) {
    return Column(
      children: [
        ListTile(
          contentPadding: EdgeInsets.symmetric(
            horizontal: 16,
            vertical: subtitle != null ? 4 : 0,
          ),
          leading: Container(
            padding: const EdgeInsets.all(7),
            decoration: BoxDecoration(
              color: context.appPalette.surfaceAlt,
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(icon, color: context.appPalette.textMain, size: 19),
          ),
          title: Text(
            title,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.bold,
              color: context.appPalette.textMain,
            ),
          ),
          subtitle: subtitle != null
              ? Padding(
                  padding: const EdgeInsets.only(top: 3),
                  child: Text(
                    subtitle,
                    style: TextStyle(
                      fontSize: 11,
                      height: 1.45,
                      color: context.appPalette.textMuted,
                    ),
                  ),
                )
              : null,
          trailing:
              trailingWidget ??
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (trailingText != null)
                    Text(
                      trailingText,
                      style: TextStyle(
                        fontSize: 12,
                        color: context.appPalette.textMuted,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  if (showChevron) ...[
                    const SizedBox(width: 4),
                    Icon(
                      Icons.chevron_right_rounded,
                      size: 19,
                      color: context.appPalette.textMuted,
                    ),
                  ],
                ],
              ),
          onTap: onTap,
        ),
        if (showDivider)
          Divider(
            height: 1,
            indent: 54,
            endIndent: 16,
            color: context.appPalette.surfaceAlt,
          ),
      ],
    );
  }
}

class _EditProfileModalResult {
  final String name;
  final String? phone;
  final AuthResult? otpRequest;
  final bool nameSaved;

  const _EditProfileModalResult({
    required this.name,
    this.phone,
    this.otpRequest,
    this.nameSaved = false,
  });
}

class _EditProfileSheet extends StatefulWidget {
  final AppState appState;
  final bool isArabic;
  final String currentName;
  final String currentPhone;

  const _EditProfileSheet({
    required this.appState,
    required this.isArabic,
    required this.currentName,
    required this.currentPhone,
  });

  @override
  State<_EditProfileSheet> createState() => _EditProfileSheetState();
}

class _EditProfileSheetState extends State<_EditProfileSheet> {
  late final TextEditingController _nameController = TextEditingController(
    text: widget.currentName,
  );
  late final TextEditingController _phoneController = TextEditingController(
    text: widget.currentPhone,
  );
  late final String? _canonicalCurrentPhone = canonicalizeEgyptianPhone(
    widget.currentPhone,
  );
  bool _isSaving = false;
  String? _modalError;

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final isArabic = widget.isArabic;
    final newName = _nameController.text.trim();
    final newPhone = _phoneController.text.trim();
    if (newName.isEmpty) {
      setState(() {
        _modalError = isArabic ? 'يرجى إدخال اسمك' : 'Please enter your name';
      });
      return;
    }

    final canonicalNewPhone = canonicalizeEgyptianPhone(newPhone);
    final samePhone =
        newPhone == widget.currentPhone.trim() ||
        (_canonicalCurrentPhone != null &&
            canonicalNewPhone == _canonicalCurrentPhone);
    if (samePhone) {
      setState(() {
        _isSaving = true;
        _modalError = null;
      });
      final saved = await widget.appState.updateCustomerProfileName(
        name: newName,
      );
      if (!mounted) return;
      setState(() => _isSaving = false);
      if (!saved) {
        setState(() {
          _modalError = isArabic
              ? 'تعذر حفظ الاسم الآن. حاول مرة أخرى.'
              : 'Could not save your name right now. Please try again.';
        });
        return;
      }
      Navigator.pop(
        context,
        _EditProfileModalResult(name: newName, nameSaved: true),
      );
      return;
    }

    if (canonicalNewPhone == null) {
      setState(() {
        _modalError = isArabic
            ? 'يرجى إدخال رقم هاتف مصري صحيح.'
            : 'Please enter a valid Egyptian phone number.';
      });
      return;
    }

    setState(() {
      _isSaving = true;
      _modalError = null;
    });
    final result = await widget.appState.requestPhoneChangeOtp(
      phone: canonicalNewPhone,
    );
    if (!mounted) return;
    setState(() => _isSaving = false);
    if (!result.success || result.challengeId == null) {
      setState(() {
        _modalError = result.errorMessage?.isNotEmpty == true
            ? result.errorMessage!
            : (isArabic
                  ? 'تعذر إرسال رمز التحقق حالياً.'
                  : 'Could not send verification code right now.');
      });
      return;
    }
    Navigator.pop(
      context,
      _EditProfileModalResult(
        name: newName,
        phone: canonicalNewPhone,
        otpRequest: result,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isArabic = widget.isArabic;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: Container(
        decoration: BoxDecoration(
          color: context.appPalette.surface,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
        ),
        padding: const EdgeInsets.fromLTRB(22, 16, 22, 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: context.appPalette.border,
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ),
            const SizedBox(height: 18),
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: context.appPalette.secondary.withValues(alpha: 0.15),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    Icons.edit_rounded,
                    color: context.appPalette.secondary,
                    size: 20,
                  ),
                ),
                const SizedBox(width: 10),
                Text(
                  isArabic ? 'تعديل الملف الشخصي' : 'Edit Profile',
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w900,
                    color: context.appPalette.textMain,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
            Text(
              isArabic ? 'الاسم الكامل' : 'Full Name',
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.bold,
                color: context.appPalette.textMain,
              ),
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _nameController,
              onChanged: (_) {
                if (_modalError != null) {
                  setState(() => _modalError = null);
                }
              },
              decoration: InputDecoration(
                filled: true,
                fillColor: context.appPalette.surfaceAlt,
                prefixIcon: Icon(
                  Icons.person_outline_rounded,
                  color: context.appPalette.textMain,
                  size: 20,
                ),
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
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: BorderSide(
                    color: context.appPalette.secondary,
                    width: 1.5,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 14),
            Text(
              isArabic ? 'رقم الهاتف المحمول' : 'Phone Number',
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.bold,
                color: context.appPalette.textMain,
              ),
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _phoneController,
              keyboardType: TextInputType.phone,
              textDirection: TextDirection.ltr,
              onChanged: (_) {
                if (_modalError != null) {
                  setState(() => _modalError = null);
                }
              },
              decoration: InputDecoration(
                filled: true,
                fillColor: context.appPalette.surfaceAlt,
                prefixIcon: Icon(
                  Icons.phone_outlined,
                  color: context.appPalette.textMain,
                  size: 20,
                ),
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
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(14),
                  borderSide: BorderSide(
                    color: context.appPalette.secondary,
                    width: 1.5,
                  ),
                ),
              ),
            ),
            if (_modalError != null) ...[
              const SizedBox(height: 12),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: AppColors.error.withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  _modalError!,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: AppColors.error,
                  ),
                ),
              ),
            ],
            const SizedBox(height: 22),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                onPressed: _isSaving ? null : _submit,
                style: ElevatedButton.styleFrom(
                  backgroundColor: context.appPalette.primary,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                ),
                child: _isSaving
                    ? SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: context.appPalette.onPrimary,
                        ),
                      )
                    : Text(
                        isArabic ? 'حفظ التعديلات' : 'Save Changes',
                        style: TextStyle(
                          color: context.appPalette.onPrimary,
                          fontWeight: FontWeight.bold,
                          fontSize: 14,
                        ),
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
