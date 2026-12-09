import 'package:flutter/material.dart';

import '../core/models/cafe_offer.dart';
import '../core/services/backend_service.dart';
import '../core/services/nearby_discovery_service.dart';
import '../core/state/app_state.dart';
import '../core/theme/app_palette.dart';
import 'cafe_details_screen.dart';

class NearbyOfferCard extends StatefulWidget {
  const NearbyOfferCard({super.key});

  @override
  State<NearbyOfferCard> createState() => _NearbyOfferCardState();
}

class _NearbyOfferCardState extends State<NearbyOfferCard> {
  final BackendService _backend = BackendService();
  final ForegroundLocationService _location = ForegroundLocationService();
  bool _loading = false;
  NearbyCafeMatch? _match;
  Map<String, dynamic>? _offer;
  String? _message;

  Future<void> _findNearbyOffer() async {
    final appState = AppStateScope.of(context);
    final isArabic = appState.strings.isArabic;

    final acceptedDisclosure = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(isArabic ? 'عروض أقرب فرع' : 'Nearby Branch Offers'),
        content: Text(
          isArabic
              ? 'بعد موافقتك، يستخدم CupBack موقعك أثناء هذه الشاشة لاختيار أقرب فرع فقط. لا نرسل موقعك إلى الخادم. يمكنك رفض الإذن ومتابعة تصفح الكافيهات يدويًا.'
              : 'With your permission, CupBack uses your device location only while on this screen to find the nearest branch on your phone without sending coordinates to our servers.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: Text(isArabic ? 'ليس الآن' : 'Not now'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: Text(isArabic ? 'متابعة' : 'Continue'),
          ),
        ],
      ),
    );
    if (acceptedDisclosure != true || !mounted) return;

    setState(() {
      _loading = true;
      _message = null;
      _offer = null;
      _match = null;
    });

    GeoPoint? position;
    try {
      position = await _location.requestWhenInUsePosition();
    } on NearbyLocationTimeoutException catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _message = isArabic
            ? error.toString()
            : 'Location request timed out. Please try again.';
      });
      return;
    }
    if (!mounted) return;
    if (position == null) {
      setState(() {
        _loading = false;
        _message = isArabic
            ? 'لم يتم منح إذن الموقع أو لم يتوفر موقع حالي. يمكنك متابعة تصفح الكافيهات يدويًا.'
            : 'Location permission was not granted or unavailable. You can still browse cafés manually.';
      });
      return;
    }

    final rows = await _backend.fetchNearbyCafeCoordinates();
    final cafes = <NearbyCafeLocation>[];
    for (final row in rows) {
      try {
        cafes.add(NearbyCafeLocation.fromJson(row));
      } on FormatException {
        /* skip cafes without public coordinates */
      }
    }
    final match = NearbyDiscoveryService.nearestWithinRadius(position, cafes);
    if (match == null) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _message = isArabic
            ? 'لا يوجد فرع بإحداثيات مضافة ضمن النطاق القريب. يمكنك اختيار كافيه من قائمة الفروع.'
            : 'No branch with saved coordinates was found nearby. You can browse all cafés below.';
      });
      return;
    }

    // Match the nearest cafe's active public offer on-device first so Guests and users
    // who opted out of marketing push still get full functional discovery (Apple 5.1.1(v)).
    Map<String, dynamic>? offer;
    final localPublicOffer = appState.offers
        .where((o) => o.isActive && o.cafeId == match.cafe.cafeId)
        .cast<CafeOffer?>()
        .firstOrNull;
    if (localPublicOffer != null) {
      offer = {
        'offerId': localPublicOffer.id,
        'title': localPublicOffer.title,
        'titleEn': localPublicOffer.titleEn,
        'description': localPublicOffer.description,
        'descriptionEn': localPublicOffer.descriptionEn,
        'code': localPublicOffer.code,
      };
    }

    // Only notify /offers/nearby (for BullMQ in-app exposure tracking or targeted offer)
    // when customer is logged in. The API receives only cafe_id; coordinates stay on-device.
    if (appState.isCustomer) {
      final serverOffer = await _backend.fetchNearbyOffer(match.cafe.cafeId);
      if (serverOffer != null) {
        offer = serverOffer;
      }
    }

    if (!mounted) return;
    setState(() {
      _loading = false;
      _match = match;
      _offer = offer;
      _message = offer == null
          ? (isArabic
                ? 'أقرب فرع لك هو ${match.cafe.localizedName(true)} ولكن لا يوجد عرض متاح له حاليًا.'
                : 'Nearest branch is ${match.cafe.localizedName(false)}, with no active offer right now.')
          : null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final isArabic = appState.strings.isArabic;
    final offersConfig = appState.offersScreenConfig;
    final offer = _offer;
    final palette = context.appPalette;

    final nearbyTitle = offersConfig.nearbyTitle(isArabic);
    final nearbySubtitle = offersConfig.nearbySubtitle(isArabic);
    final nearbyButtonLabel = _loading
        ? (isArabic ? 'جارٍ البحث…' : 'Searching…')
        : offersConfig.nearbyButton(isArabic);

    final matchedCafe = _match == null
        ? null
        : appState.cafes
              .where((c) => c.id == _match!.cafe.cafeId)
              .firstOrNull;

    final offerTitle = offer == null
        ? ''
        : (isArabic
              ? (offer['title']?.toString() ?? 'عرض قريب')
              : ((offer['titleEn']?.toString().trim().isNotEmpty == true)
                    ? offer['titleEn'].toString()
                    : (offer['title']?.toString() ?? 'Nearby Offer')));

    final offerDescription = offer == null
        ? ''
        : (isArabic
              ? (offer['description']?.toString() ?? '')
              : ((offer['descriptionEn']?.toString().trim().isNotEmpty == true)
                    ? offer['descriptionEn'].toString()
                    : (offer['description']?.toString() ?? '')));

    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 18),
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(20),
        gradient: LinearGradient(
          colors: [palette.primaryDeep, palette.primary],
        ),
        boxShadow: [
          BoxShadow(
            color: palette.primary.withValues(alpha: .14),
            blurRadius: 18,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(Icons.near_me_rounded, color: palette.onPrimary),
              const SizedBox(width: 9),
              Expanded(
                child: Text(
                  nearbyTitle,
                  style: TextStyle(
                    color: palette.onPrimary,
                    fontWeight: FontWeight.w800,
                    fontSize: 16,
                  ),
                ),
              ),
              FilledButton(
                onPressed: _loading ? null : _findNearbyOffer,
                style: FilledButton.styleFrom(
                  backgroundColor: palette.onPrimary,
                  foregroundColor: palette.primaryDeep,
                  disabledBackgroundColor: palette.onPrimary.withValues(alpha: .72),
                  disabledForegroundColor: palette.primaryDeep,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 9,
                  ),
                  minimumSize: const Size(0, 36),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(999),
                  ),
                  elevation: 0,
                ),
                child: Text(
                  nearbyButtonLabel,
                  style: const TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 12.5,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            nearbySubtitle,
            style: TextStyle(
              color: palette.onPrimary.withValues(alpha: .82),
              fontSize: 12,
            ),
          ),
          if (_message != null) ...[
            const SizedBox(height: 12),
            Text(
              _message!,
              style: TextStyle(
                color: palette.onPrimary,
                height: 1.6,
                fontSize: 12,
              ),
            ),
          ],
          if (offer != null && _match != null) ...[
            const SizedBox(height: 14),
            InkWell(
              borderRadius: BorderRadius.circular(14),
              onTap: matchedCafe == null
                  ? null
                  : () {
                      Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => CafeDetailsScreen(cafe: matchedCafe),
                        ),
                      );
                    },
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: palette.onPrimary.withValues(alpha: .14),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: palette.onPrimary.withValues(alpha: .28),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            _match!.cafe.localizedName(isArabic),
                            style: TextStyle(
                              color: palette.onPrimary,
                              fontSize: 12.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        if (matchedCafe != null)
                          Icon(
                            Icons.arrow_forward_ios_rounded,
                            size: 13,
                            color: palette.onPrimary,
                          ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      offerTitle,
                      style: TextStyle(
                        color: palette.onPrimary,
                        fontSize: 17,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    if (offerDescription.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        offerDescription,
                        style: TextStyle(
                          color: palette.onPrimary.withValues(alpha: .82),
                          height: 1.5,
                        ),
                      ),
                    ],
                    const SizedBox(height: 8),
                    Text(
                      isArabic
                          ? 'على بُعد ${_match!.distanceMeters.round()} متر'
                          : '${_match!.distanceMeters.round()}m away',
                      style: TextStyle(
                        color: palette.onPrimary.withValues(alpha: .72),
                        fontSize: 11,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
