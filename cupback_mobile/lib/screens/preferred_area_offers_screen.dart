import 'dart:async';

import 'package:flutter/material.dart';

import '../core/services/backend_service.dart';
import '../core/state/app_state.dart';
import '../core/theme/app_palette.dart';
import 'cafe_details_screen.dart';

class PreferredAreaOffersScreen extends StatefulWidget {
  const PreferredAreaOffersScreen({super.key, this.campaignId});

  final String? campaignId;

  @override
  State<PreferredAreaOffersScreen> createState() =>
      _PreferredAreaOffersScreenState();
}

class _PreferredAreaOffersScreenState extends State<PreferredAreaOffersScreen> {
  final BackendService _backend = BackendService();
  bool _loading = true;
  String? _openingOfferId;
  String? _error;
  List<Map<String, dynamic>> _groups = const [];

  @override
  void initState() {
    super.initState();
    unawaited(_loadOffers());
  }

  Future<void> _loadOffers() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final groups = await _backend.getPreferredAreaOffers(
        campaignId: widget.campaignId,
      );
      if (!mounted) return;
      setState(() {
        _groups = groups;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'تعذر تحميل عروض المناطق المفضلة.';
      });
    }
  }

  Future<void> _openOffer(Map<String, dynamic> offer) async {
    final campaignId = widget.campaignId?.trim() ?? '';
    final offerId = offer['offerId']?.toString() ?? '';
    if (campaignId.isNotEmpty && offerId.isNotEmpty) {
      unawaited(
        _backend.reportMarketingOfferViewed(
          campaignId: campaignId,
          offerId: offerId,
        ),
      );
    }

    final cafeId = offer['cafeId']?.toString() ?? '';
    final appState = AppStateScope.of(context);
    var matchedCafe = appState.cafes.where((c) => c.id == cafeId).firstOrNull;
    if (matchedCafe == null && cafeId.isNotEmpty) {
      if (_openingOfferId != null) return;
      setState(() => _openingOfferId = offerId.isNotEmpty ? offerId : cafeId);
      try {
        matchedCafe = await _backend.fetchCafe(cafeId);
      } catch (_) {
        matchedCafe = null;
      } finally {
        if (mounted) {
          setState(() => _openingOfferId = null);
        }
      }
      if (!mounted) return;
    }

    if (matchedCafe != null) {
      Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => CafeDetailsScreen(cafe: matchedCafe!)),
      );
      return;
    }

    final isArabic = appState.locale.languageCode == 'ar';
    final localizedOfferTitle = isArabic
        ? (offer['title']?.toString() ?? '')
        : ((offer['titleEn']?.toString().trim().isNotEmpty == true)
              ? offer['titleEn'].toString()
              : (offer['title']?.toString() ?? ''));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          isArabic
              ? 'كود العرض: ${offer['code'] ?? ''} — $localizedOfferTitle'
              : 'Offer code: ${offer['code'] ?? ''} — $localizedOfferTitle',
        ),
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  String _discountBadge(Map<String, dynamic> offer, bool isArabic) {
    final type = offer['discountType']?.toString() ?? '';
    final val = offer['discountValue'];
    if (type == 'percentage' && val != null) {
      return isArabic ? 'خصم $val%' : '$val% OFF';
    }
    if (type == 'fixed' && val != null) {
      return isArabic ? 'خصم $val ج.م' : '$val EGP OFF';
    }
    if (type == 'free_cup' || type == 'freeItem' || type == 'free') {
      return isArabic ? 'كوب مجاني' : 'Free Cup';
    }
    return isArabic ? 'عرض خاص' : 'Special Offer';
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final isArabic = appState.locale.languageCode == 'ar';
    final palette = context.appPalette;

    return Scaffold(
      appBar: AppBar(
        title: Text(
          isArabic ? 'عروض مناطقي المفضلة' : 'Preferred Area Offers',
        ),
      ),
      body: RefreshIndicator(
        color: palette.primary,
        onRefresh: _loadOffers,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? ListView(
                    padding: const EdgeInsets.all(24),
                    children: [
                      const SizedBox(height: 60),
                      Center(
                        child: Text(
                          isArabic
                              ? _error!
                              : 'Could not load preferred area offers.',
                          textAlign: TextAlign.center,
                        ),
                      ),
                    ],
                  )
                : _groups.isEmpty
                    ? ListView(
                        padding: const EdgeInsets.all(24),
                        children: [
                          const SizedBox(height: 60),
                          Icon(
                            Icons.location_on_outlined,
                            size: 56,
                            color: palette.textMuted,
                          ),
                          const SizedBox(height: 16),
                          Text(
                            isArabic
                                ? 'لا توجد عروض نشطة لمناطقك المفضلة حالياً.\nتأكد من اختيار مناطقك المفضلة من صفحة حسابي.'
                                : 'No active offers found for your preferred areas right now.\nSelect your preferred areas from your Profile.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: palette.textMuted,
                              fontSize: 14,
                              height: 1.6,
                            ),
                          ),
                        ],
                      )
                    : ListView.builder(
                        padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
                        itemCount: _groups.length,
                        itemBuilder: (context, index) {
                          final group = _groups[index];
                          final areaName = isArabic
                              ? (group['areaNameAr']?.toString() ?? '')
                              : (group['areaNameEn']?.toString().isNotEmpty == true
                                    ? group['areaNameEn'].toString()
                                    : group['areaNameAr']?.toString() ?? '');
                          final cityName = isArabic
                              ? (group['cityNameAr']?.toString() ?? '')
                              : (group['cityNameEn']?.toString() ?? '');
                          final offers = (group['offers'] as List? ?? const [])
                              .whereType<Map>()
                              .map((e) => Map<String, dynamic>.from(e))
                              .toList();

                          return Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Padding(
                                padding: const EdgeInsets.only(
                                  top: 10,
                                  bottom: 8,
                                ),
                                child: Row(
                                  children: [
                                    Icon(
                                      Icons.place_rounded,
                                      color: palette.primary,
                                      size: 20,
                                    ),
                                    const SizedBox(width: 6),
                                    Expanded(
                                      child: Text(
                                        cityName.isNotEmpty
                                            ? '$areaName — $cityName'
                                            : areaName,
                                        style: TextStyle(
                                          fontWeight: FontWeight.w900,
                                          fontSize: 16,
                                          color: palette.textMain,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              for (final offer in offers)
                                Card(
                                  margin: const EdgeInsets.only(bottom: 10),
                                  color: palette.surface,
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(14),
                                    side: BorderSide(
                                      color: palette.border.withOpacity(.7),
                                    ),
                                  ),
                                  child: InkWell(
                                    borderRadius: BorderRadius.circular(14),
                                    onTap: () => _openOffer(offer),
                                    child: Padding(
                                      padding: const EdgeInsets.all(14),
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Row(
                                            mainAxisAlignment:
                                                MainAxisAlignment.spaceBetween,
                                            children: [
                                              Expanded(
                                                child: Text(
                                                  isArabic
                                                      ? (offer['cafeName']
                                                                ?.toString() ??
                                                            '')
                                                      : ((offer['cafeNameEn']
                                                                    ?.toString()
                                                                    .trim()
                                                                    .isNotEmpty ==
                                                                true)
                                                            ? offer['cafeNameEn']
                                                                  .toString()
                                                            : (offer['cafeName']
                                                                      ?.toString() ??
                                                                  '')),
                                                  style: TextStyle(
                                                    color: palette.secondary,
                                                    fontWeight: FontWeight.w800,
                                                    fontSize: 12.5,
                                                  ),
                                                ),
                                              ),
                                              Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                      horizontal: 8,
                                                      vertical: 3,
                                                    ),
                                                decoration: BoxDecoration(
                                                  color: palette.primary
                                                      .withOpacity(.12),
                                                  borderRadius:
                                                      BorderRadius.circular(8),
                                                ),
                                                child: Text(
                                                  _discountBadge(
                                                    offer,
                                                    isArabic,
                                                  ),
                                                  style: TextStyle(
                                                    color: palette.primary,
                                                    fontWeight: FontWeight.w800,
                                                    fontSize: 11,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          ),
                                          const SizedBox(height: 6),
                                          Text(
                                            isArabic
                                                ? (offer['title']?.toString() ??
                                                      '')
                                                : ((offer['titleEn']
                                                              ?.toString()
                                                              .trim()
                                                              .isNotEmpty ==
                                                          true)
                                                      ? offer['titleEn']
                                                            .toString()
                                                      : (offer['title']
                                                                ?.toString() ??
                                                            '')),
                                            style: TextStyle(
                                              color: palette.textMain,
                                              fontWeight: FontWeight.w800,
                                              fontSize: 14.5,
                                            ),
                                          ),
                                          if ((offer['description']?.toString() ??
                                                  '')
                                              .isNotEmpty) ...[
                                            const SizedBox(height: 4),
                                            Text(
                                              isArabic
                                                  ? offer['description']
                                                        .toString()
                                                  : ((offer['descriptionEn']
                                                                ?.toString()
                                                                .trim()
                                                                .isNotEmpty ==
                                                            true)
                                                        ? offer['descriptionEn']
                                                              .toString()
                                                        : offer['description']
                                                              .toString()),
                                              style: TextStyle(
                                                color: palette.textMuted,
                                                fontSize: 12,
                                                height: 1.4,
                                              ),
                                            ),
                                          ],
                                          if ((offer['code']?.toString() ?? '')
                                              .isNotEmpty) ...[
                                            const SizedBox(height: 8),
                                            Text(
                                              isArabic
                                                  ? 'كود العرض: ${offer['code']}'
                                                  : 'Code: ${offer['code']}',
                                              style: TextStyle(
                                                color: palette.primary,
                                                fontWeight: FontWeight.w700,
                                                fontSize: 12,
                                              ),
                                            ),
                                          ],
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          );
                        },
                      ),
      ),
    );
  }
}
