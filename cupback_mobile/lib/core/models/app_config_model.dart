import 'package:flutter/material.dart';

Color _parseHexColor(dynamic hex, Color fallback) {
  if (hex == null) return fallback;
  var str = hex.toString().trim().replaceAll('#', '');
  if (str.length == 6) {
    str = 'FF$str';
  }
  final val = int.tryParse(str, radix: 16);
  if (val == null) return fallback;
  return Color(val);
}

class AppThemeConfig {
  final String id;
  final String nameAr;
  final String? nameEn;
  final String fontFamily;
  final bool isDefault;
  final Color primaryColor;
  final Color secondaryColor;
  final Color accentColor;
  final Color surfaceColor;
  final Color backgroundColor;
  final Color textMainColor;
  final Color textMutedColor;
  final double borderRadius;

  const AppThemeConfig({
    required this.id,
    required this.nameAr,
    this.nameEn,
    required this.fontFamily,
    this.isDefault = false,
    required this.primaryColor,
    required this.secondaryColor,
    required this.accentColor,
    required this.surfaceColor,
    required this.backgroundColor,
    required this.textMainColor,
    required this.textMutedColor,
    this.borderRadius = 16.0,
  });

  factory AppThemeConfig.fromJson(Map<String, dynamic> json) {
    final tokens = json['tokens'] is Map ? Map<String, dynamic>.from(json['tokens'] as Map) : <String, dynamic>{};
    final radiusStr = tokens['borderRadius']?.toString() ?? '16px';
    final radiusVal = double.tryParse(radiusStr.replaceAll(RegExp(r'[^0-9.]'), '')) ?? 16.0;

    return AppThemeConfig(
      id: json['id']?.toString() ?? 'theme_classic',
      nameAr: json['nameAr']?.toString() ?? 'ثيم كب باك الكلاسيكي',
      nameEn: json['nameEn']?.toString(),
      fontFamily: json['fontFamily']?.toString() ?? 'Cairo',
      isDefault: json['isDefault'] == true,
      primaryColor: _parseHexColor(tokens['primary'], const Color(0xFFB96D3C)),
      secondaryColor: _parseHexColor(tokens['secondary'], const Color(0xFF352216)),
      accentColor: _parseHexColor(tokens['accent'], const Color(0xFFF3C78D)),
      surfaceColor: _parseHexColor(tokens['surface'], Colors.white),
      backgroundColor: _parseHexColor(tokens['background'], const Color(0xFFFBF9F5)),
      textMainColor: _parseHexColor(tokens['textMain'], const Color(0xFF241710)),
      textMutedColor: _parseHexColor(tokens['textMuted'], const Color(0xFF7C6858)),
      borderRadius: radiusVal,
    );
  }
}

class HeroBannerConfig {
  final String id;
  final String name;
  final bool isVisible;
  final bool isActive;
  final String targetType; // 'general' | 'cafe'
  final String? targetCafeId;
  final String? targetCafeName;
  final double height;
  final String backgroundType; // 'gradient' | 'color' | 'image'
  final Color backgroundColor;
  final Color bgGradientStart;
  final Color bgGradientEnd;
  final String backgroundImageUrl;
  final double bgOverlayOpacity;
  final bool showTag;
  final String tag;
  final String tagEn;
  final Color tagBgColor;
  final Color tagTextColor;
  final bool showTitle;
  final String title;
  final String titleEn;
  final bool showSubtitle;
  final String subtitle;
  final String subtitleEn;
  final bool showPromoCode;
  final String promoCode;
  final Color promoTextColor;
  final Color textColor;
  final bool showSideImage;
  final String sideImageUrl;
  final double sideImageWidth;
  final double sideImageHeight;
  final String imageUrl; // legacy fallback
  final DateTime? startsAt;
  final DateTime? endsAt;

  const HeroBannerConfig({
    this.id = 'banner_default',
    this.name = 'البنر الترويجي الافتراضي',
    this.isVisible = true,
    this.isActive = true,
    this.targetType = 'general',
    this.targetCafeId,
    this.targetCafeName,
    this.height = 170.0,
    this.backgroundType = 'gradient',
    this.backgroundColor = const Color(0xFF2D1B13),
    this.bgGradientStart = const Color(0xFF221208),
    this.bgGradientEnd = const Color(0xFF4A2512),
    this.backgroundImageUrl = '',
    this.bgOverlayOpacity = 0.45,
    this.showTag = true,
    this.tag = 'عرض حصري اليوم',
    this.tagEn = "Today's Exclusive",
    this.tagBgColor = const Color(0xFFECA062),
    this.tagTextColor = const Color(0xFF221208),
    this.showTitle = true,
    this.title = 'خصم 50% على ثاني كوب',
    this.titleEn = '50% Off Your 2nd Cup',
    this.showSubtitle = true,
    this.subtitle = 'على جميع مشروبات اللاتيه والإسبريسو.',
    this.subtitleEn = 'On all latte & espresso handcrafted drinks.',
    this.showPromoCode = true,
    this.promoCode = 'CUP50',
    this.promoTextColor = const Color(0xFFECA062),
    this.textColor = Colors.white,
    this.showSideImage = true,
    this.sideImageUrl = 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?w=600&auto=format&fit=crop&q=80',
    this.sideImageWidth = 85.0,
    this.sideImageHeight = 95.0,
    this.imageUrl = 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?w=600&auto=format&fit=crop&q=80',
    this.startsAt,
    this.endsAt,
  });

  bool isScheduledNow([DateTime? now]) {
    if (!isVisible) return false;
    final current = now ?? DateTime.now().toUtc();
    if (startsAt != null && current.isBefore(startsAt!.toUtc())) return false;
    if (endsAt != null && !current.isBefore(endsAt!.toUtc())) return false;
    return true;
  }

  String localizedTag(bool isArabic) =>
      isArabic ? (tag.isNotEmpty ? tag : tagEn) : (tagEn.isNotEmpty ? tagEn : tag);

  String localizedTitle(bool isArabic) =>
      isArabic ? (title.isNotEmpty ? title : titleEn) : (titleEn.isNotEmpty ? titleEn : title);

  String localizedSubtitle(bool isArabic) =>
      isArabic ? (subtitle.isNotEmpty ? subtitle : subtitleEn) : (subtitleEn.isNotEmpty ? subtitleEn : subtitle);

  factory HeroBannerConfig.fromJson(Map<String, dynamic> json) {
    final sideImg = json['sideImageUrl']?.toString() ?? json['imageUrl']?.toString() ?? '';
    final bgImg = json['backgroundImageUrl']?.toString() ?? '';
    final bgType = json['backgroundType']?.toString() ?? (bgImg.isNotEmpty ? 'image' : 'gradient');

    final rawHeight = double.tryParse(json['height']?.toString() ?? '') ?? 170.0;
    final rawOpacity = double.tryParse(json['bgOverlayOpacity']?.toString() ?? '') ?? 0.45;
    final rawWidth = double.tryParse(json['sideImageWidth']?.toString() ?? '') ?? 85.0;
    final rawSideH = double.tryParse(json['sideImageHeight']?.toString() ?? '') ?? 95.0;
    final rawStartsAt = json['startsAt']?.toString();
    final rawEndsAt = json['endsAt']?.toString();

    return HeroBannerConfig(
      id: json['id']?.toString() ?? 'banner_default',
      name: json['name']?.toString() ?? 'البنر الترويجي',
      isVisible: json['isVisible'] != false,
      isActive: json['isActive'] == true,
      targetType: json['targetType']?.toString() == 'cafe' ? 'cafe' : 'general',
      targetCafeId: json['targetCafeId']?.toString(),
      targetCafeName: json['targetCafeName']?.toString(),
      height: rawHeight > 0 ? rawHeight : 170.0,
      backgroundType: bgType,
      backgroundColor: _parseHexColor(json['backgroundColor'], const Color(0xFF2D1B13)),
      bgGradientStart: _parseHexColor(json['bgGradientStart'], const Color(0xFF221208)),
      bgGradientEnd: _parseHexColor(json['bgGradientEnd'], const Color(0xFF4A2512)),
      backgroundImageUrl: bgImg,
      bgOverlayOpacity: rawOpacity.clamp(0.0, 1.0),
      showTag: json['showTag'] != false,
      tag: json['tag']?.toString() ?? 'عرض حصري اليوم',
      tagEn: json['tagEn']?.toString() ?? '',
      tagBgColor: _parseHexColor(json['tagBgColor'], const Color(0xFFECA062)),
      tagTextColor: _parseHexColor(json['tagTextColor'], const Color(0xFF221208)),
      showTitle: json['showTitle'] != false,
      title: json['title']?.toString() ?? 'خصم 50% على ثاني كوب',
      titleEn: json['titleEn']?.toString() ?? '',
      showSubtitle: json['showSubtitle'] != false,
      subtitle: json['subtitle']?.toString() ?? 'على جميع مشروبات اللاتيه والإسبريسو.',
      subtitleEn: json['subtitleEn']?.toString() ?? '',
      showPromoCode: json['showPromoCode'] != false,
      promoCode: json['promoCode']?.toString() ?? 'CUP50',
      promoTextColor: _parseHexColor(json['promoTextColor'], const Color(0xFFECA062)),
      textColor: _parseHexColor(json['textColor'], Colors.white),
      showSideImage: json['showSideImage'] != false,
      sideImageUrl: sideImg,
      sideImageWidth: rawWidth > 0 ? rawWidth : 85.0,
      sideImageHeight: rawSideH > 0 ? rawSideH : 95.0,
      imageUrl: sideImg.isNotEmpty ? sideImg : (bgImg.isNotEmpty ? bgImg : 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?w=600&auto=format&fit=crop&q=80'),
      startsAt: rawStartsAt != null && rawStartsAt.isNotEmpty ? DateTime.tryParse(rawStartsAt) : null,
      endsAt: rawEndsAt != null && rawEndsAt.isNotEmpty ? DateTime.tryParse(rawEndsAt) : null,
    );
  }
}

class SearchConfig {
  final String placeholderAr;
  final String placeholderEn;
  final bool showFilterButton;

  const SearchConfig({
    this.placeholderAr = 'ابحث عن قهوة، كافيه، أو مشروب...',
    this.placeholderEn = 'Search coffee, cafe, or drink...',
    this.showFilterButton = true,
  });

  factory SearchConfig.fromJson(Map<String, dynamic> json) {
    return SearchConfig(
      placeholderAr: json['placeholderAr']?.toString() ?? 'ابحث عن قهوة، كافيه، أو مشروب...',
      placeholderEn: json['placeholderEn']?.toString() ?? 'Search coffee, cafe, or drink...',
      showFilterButton: json['showFilterButton'] != false,
    );
  }
}

class CategoryConfig {
  final String id;
  final String nameAr;
  final String nameEn;

  const CategoryConfig({
    required this.id,
    required this.nameAr,
    required this.nameEn,
  });

  factory CategoryConfig.fromJson(Map<String, dynamic> json) {
    return CategoryConfig(
      id: json['id']?.toString() ?? '',
      nameAr: json['nameAr']?.toString() ?? '',
      nameEn: json['nameEn']?.toString() ?? json['nameAr']?.toString() ?? '',
    );
  }
}

class SectionConfig {
  final String id;
  final String name;
  final String? title;
  final String? titleEn;
  final String? subtitleAr;
  final String? subtitleEn;
  final bool isVisible;
  final int order;
  final int itemCount;

  const SectionConfig({
    required this.id,
    required this.name,
    this.title,
    this.titleEn,
    this.subtitleAr,
    this.subtitleEn,
    this.isVisible = true,
    this.order = 0,
    this.itemCount = 4,
  });

  String? localizedTitle(bool isArabic, {String? fallback}) {
    final ar = title?.trim() ?? '';
    final en = titleEn?.trim() ?? '';
    if (isArabic) {
      if (ar.isNotEmpty) return ar;
      return fallback ?? (en.isNotEmpty ? en : null);
    }
    if (en.isNotEmpty) return en;
    return fallback ?? (ar.isNotEmpty ? ar : null);
  }

  String? localizedSubtitle(bool isArabic, {String? fallback}) {
    final ar = subtitleAr?.trim() ?? '';
    final en = subtitleEn?.trim() ?? '';
    if (isArabic) {
      if (ar.isNotEmpty) return ar;
      return fallback ?? (en.isNotEmpty ? en : null);
    }
    if (en.isNotEmpty) return en;
    return fallback ?? (ar.isNotEmpty ? ar : null);
  }

  factory SectionConfig.fromJson(Map<String, dynamic> json) {
    return SectionConfig(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      title: json['title']?.toString(),
      titleEn: json['titleEn']?.toString(),
      subtitleAr: json['subtitleAr']?.toString(),
      subtitleEn: json['subtitleEn']?.toString(),
      isVisible: json['isVisible'] != false,
      order: int.tryParse(json['order']?.toString() ?? '') ?? 0,
      itemCount: int.tryParse(json['itemCount']?.toString() ?? '') ?? 4,
    );
  }
}

class AppNavLabelsConfig {
  final String homeAr;
  final String homeEn;
  final String offersAr;
  final String offersEn;
  final String rewardsAr;
  final String rewardsEn;
  final String cafesAr;
  final String cafesEn;
  final String profileAr;
  final String profileEn;

  const AppNavLabelsConfig({
    this.homeAr = 'الرئيسية',
    this.homeEn = 'Home',
    this.offersAr = 'العروض',
    this.offersEn = 'Offers',
    this.rewardsAr = 'المكافآت',
    this.rewardsEn = 'Rewards',
    this.cafesAr = 'المقاهي',
    this.cafesEn = 'Cafés',
    this.profileAr = 'حسابي',
    this.profileEn = 'Profile',
  });

  factory AppNavLabelsConfig.fromJson(Map<String, dynamic> json) {
    String pick(String key, String fallback) {
      final v = json[key]?.toString().trim() ?? '';
      return v.isNotEmpty ? v : fallback;
    }
    return AppNavLabelsConfig(
      homeAr: pick('homeAr', 'الرئيسية'),
      homeEn: pick('homeEn', 'Home'),
      offersAr: pick('offersAr', 'العروض'),
      offersEn: pick('offersEn', 'Offers'),
      rewardsAr: pick('rewardsAr', 'المكافآت'),
      rewardsEn: pick('rewardsEn', 'Rewards'),
      cafesAr: pick('cafesAr', 'المقاهي'),
      cafesEn: pick('cafesEn', 'Cafés'),
      profileAr: pick('profileAr', 'حسابي'),
      profileEn: pick('profileEn', 'Profile'),
    );
  }
}

class AppCopyConfig {
  final String brandNameAr;
  final String brandNameEn;
  final String morningGreetingAr;
  final String morningGreetingEn;
  final String afternoonGreetingAr;
  final String afternoonGreetingEn;
  final String eveningGreetingAr;
  final String eveningGreetingEn;
  final AppNavLabelsConfig navLabels;

  const AppCopyConfig({
    this.brandNameAr = 'CupBack',
    this.brandNameEn = 'CupBack',
    this.morningGreetingAr = 'صباح القهوة',
    this.morningGreetingEn = 'Coffee o’clock',
    this.afternoonGreetingAr = 'طاب يومك',
    this.afternoonGreetingEn = 'Good afternoon',
    this.eveningGreetingAr = 'مساء الروقان',
    this.eveningGreetingEn = 'Cozy evening',
    this.navLabels = const AppNavLabelsConfig(),
  });

  String localizedBrandName(bool isArabic) => isArabic ? brandNameAr : brandNameEn;

  String localizedGreetingPrefix(int hour, bool isArabic) {
    if (hour >= 5 && hour < 12) {
      return isArabic ? morningGreetingAr : morningGreetingEn;
    }
    if (hour >= 12 && hour < 18) {
      return isArabic ? afternoonGreetingAr : afternoonGreetingEn;
    }
    return isArabic ? eveningGreetingAr : eveningGreetingEn;
  }

  factory AppCopyConfig.fromJson(Map<String, dynamic> json) {
    String pick(String key, String fallback) {
      final v = json[key]?.toString().trim() ?? '';
      return v.isNotEmpty ? v : fallback;
    }
    final navMap = json['navLabels'] is Map
        ? Map<String, dynamic>.from(json['navLabels'] as Map)
        : const <String, dynamic>{};
    return AppCopyConfig(
      brandNameAr: pick('brandNameAr', 'CupBack'),
      brandNameEn: pick('brandNameEn', 'CupBack'),
      morningGreetingAr: pick('morningGreetingAr', 'صباح القهوة'),
      morningGreetingEn: pick('morningGreetingEn', 'Coffee o’clock'),
      afternoonGreetingAr: pick('afternoonGreetingAr', 'طاب يومك'),
      afternoonGreetingEn: pick('afternoonGreetingEn', 'Good afternoon'),
      eveningGreetingAr: pick('eveningGreetingAr', 'مساء الروقان'),
      eveningGreetingEn: pick('eveningGreetingEn', 'Cozy evening'),
      navLabels: AppNavLabelsConfig.fromJson(navMap),
    );
  }
}

class BannerDisplayConfig {
  final String mode; // 'single' | 'carousel' | 'fixed_plus_carousel' | 'carousel_plus_fixed'
  final int autoPlaySeconds;
  final String? fixedBannerId;

  const BannerDisplayConfig({
    this.mode = 'single',
    this.autoPlaySeconds = 4,
    this.fixedBannerId,
  });

  factory BannerDisplayConfig.fromJson(Map<String, dynamic> json) {
    final rawMode = json['mode']?.toString() ?? 'single';
    final mode = const {'single', 'carousel', 'fixed_plus_carousel', 'carousel_plus_fixed'}.contains(rawMode) ? rawMode : 'single';
    final secs = int.tryParse(json['autoPlaySeconds']?.toString() ?? '') ?? 4;
    final fixedId = json['fixedBannerId']?.toString().trim();
    return BannerDisplayConfig(
      mode: mode,
      autoPlaySeconds: secs.clamp(2, 15),
      fixedBannerId: (fixedId != null && fixedId.isNotEmpty) ? fixedId : null,
    );
  }
}

String _parseOrderMode(dynamic raw) {
  return raw?.toString() == 'pinned_then_random'
      ? 'pinned_then_random'
      : 'random';
}

int _parsePinnedCount(dynamic raw, {int fallback = 10}) {
  final parsed = int.tryParse(raw?.toString() ?? '') ?? fallback;
  return parsed.clamp(0, 50);
}

List<String> _parsePinnedIds(dynamic raw) {
  if (raw is! List) return const <String>[];
  final seen = <String>{};
  final out = <String>[];
  for (final item in raw) {
    final s = item?.toString().trim() ?? '';
    if (s.isNotEmpty && seen.add(s)) {
      out.add(s);
      if (out.length >= 50) break;
    }
  }
  return List<String>.unmodifiable(out);
}

class OffersScreenConfig {
  final String layoutMode; // 'featured_plus_list' | 'list_only'
  final String? featuredOfferId;
  final String autoSelectMode; // 'random' | 'latest' | 'highest_discount'
  final String orderMode; // 'random' | 'pinned_then_random'
  final int pinnedCount;
  final List<String> pinnedOfferIds;
  final bool showNearbyCard;
  final bool showPreferredAreasCard;
  final bool showPromoCode;
  final int maxOffers;
  final String pageTitleAr;
  final String pageTitleEn;
  final String featuredBadgeAr;
  final String featuredBadgeEn;
  final String moreOffersTitleAr;
  final String moreOffersTitleEn;
  final String openCafeButtonAr;
  final String openCafeButtonEn;
  final String nearbyTitleAr;
  final String nearbyTitleEn;
  final String nearbySubtitleAr;
  final String nearbySubtitleEn;
  final String nearbyButtonAr;
  final String nearbyButtonEn;
  final String preferredAreasTitleAr;
  final String preferredAreasTitleEn;
  final String preferredAreasSubtitleAr;
  final String preferredAreasSubtitleEn;

  const OffersScreenConfig({
    this.layoutMode = 'featured_plus_list',
    this.featuredOfferId,
    this.autoSelectMode = 'random',
    this.orderMode = 'random',
    this.pinnedCount = 10,
    this.pinnedOfferIds = const <String>[],
    this.showNearbyCard = true,
    this.showPreferredAreasCard = true,
    this.showPromoCode = true,
    this.maxOffers = 60,
    this.pageTitleAr = 'العروض',
    this.pageTitleEn = 'Offers',
    this.featuredBadgeAr = 'عرض مميز',
    this.featuredBadgeEn = 'Featured Offer',
    this.moreOffersTitleAr = 'عروض أخرى متاحة',
    this.moreOffersTitleEn = 'More offers',
    this.openCafeButtonAr = 'افتح المقهى وشوف المنيو',
    this.openCafeButtonEn = 'Open café & menu',
    this.nearbyTitleAr = 'عرض قريب منك',
    this.nearbyTitleEn = 'Nearby Offer',
    this.nearbySubtitleAr = 'عند الضغط فقط، ويُحسب القرب على هاتفك.',
    this.nearbySubtitleEn = 'Only on tap, calculated on your device.',
    this.nearbyButtonAr = 'اعثر على الأقرب',
    this.nearbyButtonEn = 'Find Nearest',
    this.preferredAreasTitleAr = 'عروض مناطقي المفضلة',
    this.preferredAreasTitleEn = 'Preferred Area Offers',
    this.preferredAreasSubtitleAr = 'تصفح أحدث عروض الكافيهات في المناطق التي اخترتها',
    this.preferredAreasSubtitleEn = 'Browse the latest café offers in your favorite areas',
  });

  bool get isFeaturedMode => layoutMode != 'list_only';

  List<String> get activePinnedOfferIds =>
      orderMode == 'pinned_then_random' && pinnedCount > 0
          ? pinnedOfferIds.take(pinnedCount).toList(growable: false)
          : const <String>[];

  String pageTitle(bool isArabic) => isArabic ? pageTitleAr : pageTitleEn;
  String featuredBadge(bool isArabic) => isArabic ? featuredBadgeAr : featuredBadgeEn;
  String moreOffersTitle(bool isArabic) => isArabic ? moreOffersTitleAr : moreOffersTitleEn;
  String openCafeButton(bool isArabic) => isArabic ? openCafeButtonAr : openCafeButtonEn;
  String nearbyTitle(bool isArabic) => isArabic ? nearbyTitleAr : nearbyTitleEn;
  String nearbySubtitle(bool isArabic) => isArabic ? nearbySubtitleAr : nearbySubtitleEn;
  String nearbyButton(bool isArabic) => isArabic ? nearbyButtonAr : nearbyButtonEn;
  String preferredAreasTitle(bool isArabic) => isArabic ? preferredAreasTitleAr : preferredAreasTitleEn;
  String preferredAreasSubtitle(bool isArabic) => isArabic ? preferredAreasSubtitleAr : preferredAreasSubtitleEn;

  factory OffersScreenConfig.fromJson(Map<String, dynamic> json) {
    String pick(String key, String fallback) {
      final raw = json[key]?.toString().trim() ?? '';
      return raw.isEmpty ? fallback : raw;
    }

    final rawFeatured = json['featuredOfferId']?.toString().trim() ?? '';
    final parsedMax = int.tryParse(json['maxOffers']?.toString() ?? '') ?? 60;
    return OffersScreenConfig(
      layoutMode: json['layoutMode']?.toString() == 'list_only'
          ? 'list_only'
          : 'featured_plus_list',
      featuredOfferId: rawFeatured.isEmpty ? null : rawFeatured,
      autoSelectMode: const {'random', 'latest', 'highest_discount'}
              .contains(json['autoSelectMode']?.toString())
          ? json['autoSelectMode'].toString()
          : 'random',
      orderMode: _parseOrderMode(json['orderMode']),
      pinnedCount: _parsePinnedCount(json['pinnedCount']),
      pinnedOfferIds: _parsePinnedIds(json['pinnedOfferIds']),
      showNearbyCard: json['showNearbyCard'] != false,
      showPreferredAreasCard: json['showPreferredAreasCard'] != false,
      showPromoCode: json['showPromoCode'] != false,
      maxOffers: parsedMax.clamp(1, 100),
      pageTitleAr: pick('pageTitleAr', 'العروض'),
      pageTitleEn: pick('pageTitleEn', 'Offers'),
      featuredBadgeAr: pick('featuredBadgeAr', 'عرض مميز'),
      featuredBadgeEn: pick('featuredBadgeEn', 'Featured Offer'),
      moreOffersTitleAr: pick('moreOffersTitleAr', 'عروض أخرى متاحة'),
      moreOffersTitleEn: pick('moreOffersTitleEn', 'More offers'),
      openCafeButtonAr: pick('openCafeButtonAr', 'افتح المقهى وشوف المنيو'),
      openCafeButtonEn: pick('openCafeButtonEn', 'Open café & menu'),
      nearbyTitleAr: pick('nearbyTitleAr', 'عرض قريب منك'),
      nearbyTitleEn: pick('nearbyTitleEn', 'Nearby Offer'),
      nearbySubtitleAr: pick('nearbySubtitleAr', 'عند الضغط فقط، ويُحسب القرب على هاتفك.'),
      nearbySubtitleEn: pick('nearbySubtitleEn', 'Only on tap, calculated on your device.'),
      nearbyButtonAr: pick('nearbyButtonAr', 'اعثر على الأقرب'),
      nearbyButtonEn: pick('nearbyButtonEn', 'Find Nearest'),
      preferredAreasTitleAr: pick('preferredAreasTitleAr', 'عروض مناطقي المفضلة'),
      preferredAreasTitleEn: pick('preferredAreasTitleEn', 'Preferred Area Offers'),
      preferredAreasSubtitleAr: pick('preferredAreasSubtitleAr', 'تصفح أحدث عروض الكافيهات في المناطق التي اخترتها'),
      preferredAreasSubtitleEn: pick('preferredAreasSubtitleEn', 'Browse the latest café offers in your favorite areas'),
    );
  }
}

class RewardsScreenConfig {
  final bool showAllPartnerCafes;
  final bool showSummaryCard;
  final bool showFilterBar;
  final bool showHowItWorks;
  final bool enableQuickRedeem;
  final String orderMode; // 'random' | 'pinned_then_random'
  final int pinnedCount;
  final List<String> pinnedCafeIds;
  final String pageTitleAr;
  final String pageTitleEn;
  final String bannerBadgeAr;
  final String bannerBadgeEn;
  final String bannerTitleAr;
  final String bannerTitleEn;
  final String bannerSubtitleAr;
  final String bannerSubtitleEn;
  final String redeemButtonAr;
  final String redeemButtonEn;
  final String orderNowButtonAr;
  final String orderNowButtonEn;
  final String howItWorksTitleAr;
  final String howItWorksTitleEn;
  final String rule1Ar;
  final String rule1En;
  final String rule2Ar;
  final String rule2En;
  final String rule3Ar;
  final String rule3En;

  const RewardsScreenConfig({
    this.showAllPartnerCafes = false,
    this.showSummaryCard = true,
    this.showFilterBar = true,
    this.showHowItWorks = true,
    this.enableQuickRedeem = true,
    this.orderMode = 'random',
    this.pinnedCount = 10,
    this.pinnedCafeIds = const <String>[],
    this.pageTitleAr = 'بطاقات الولاء والمكافآت',
    this.pageTitleEn = 'Loyalty & Rewards',
    this.bannerBadgeAr = 'برنامج ولاء CupBack',
    this.bannerBadgeEn = 'CupBack Rewards',
    this.bannerTitleAr = 'اجمع الأكواب، واستمتع بمكافأتك',
    this.bannerTitleEn = 'Collect Cups, Enjoy Your Reward',
    this.bannerSubtitleAr = 'لكل كافيه بطاقة أختام ومكافأة خاصة تتجدد فور استخدامها.',
    this.bannerSubtitleEn = 'Each partner café has its own stamp card & reward that resets upon redemption.',
    this.redeemButtonAr = 'استبدل مكافأتك الآن 🎁',
    this.redeemButtonEn = 'Redeem Reward Now 🎁',
    this.orderNowButtonAr = 'اطلب الآن',
    this.orderNowButtonEn = 'Order Now',
    this.howItWorksTitleAr = 'كيف يعمل برنامج ولاء CupBack؟ ☕',
    this.howItWorksTitleEn = 'How CupBack Loyalty Works ☕',
    this.rule1Ar = 'اطلب قهوتك من أي كافيه شريك أو اختمها على الكاونتر، ويُسجَّل الكوب تلقائياً في بطاقتك.',
    this.rule1En = 'Order from any partner café or scan at the counter, and your stamp is recorded automatically.',
    this.rule2Ar = 'لكل كافيه بطاقة أختام مستقلة وعدد أكواب ومكافأة خاصة يحددها المقهى.',
    this.rule2En = 'Each café defines its own stamp card target and custom reward.',
    this.rule3Ar = 'عند اكتمال بطاقتك، استبدل مكافأتك مباشرة من السلة وتبدأ فوراً دورة جديدة.',
    this.rule3En = 'Once complete, redeem your reward right from your cart and start a fresh cycle.',
  });

  factory RewardsScreenConfig.fromJson(Map<String, dynamic> json) {
    String pick(String key, String fallback) {
      final v = json[key]?.toString().trim() ?? '';
      return v.isNotEmpty ? v : fallback;
    }

    return RewardsScreenConfig(
      showAllPartnerCafes: json['showAllPartnerCafes'] == true,
      showSummaryCard: json['showSummaryCard'] != false,
      showFilterBar: json['showFilterBar'] != false,
      showHowItWorks: json['showHowItWorks'] != false,
      enableQuickRedeem: json['enableQuickRedeem'] != false,
      orderMode: _parseOrderMode(json['orderMode']),
      pinnedCount: _parsePinnedCount(json['pinnedCount']),
      pinnedCafeIds: _parsePinnedIds(json['pinnedCafeIds']),
      pageTitleAr: pick('pageTitleAr', 'بطاقات الولاء والمكافآت'),
      pageTitleEn: pick('pageTitleEn', 'Loyalty & Rewards'),
      bannerBadgeAr: pick('bannerBadgeAr', 'برنامج ولاء CupBack'),
      bannerBadgeEn: pick('bannerBadgeEn', 'CupBack Rewards'),
      bannerTitleAr: pick('bannerTitleAr', 'اجمع الأكواب، واستمتع بمكافأتك'),
      bannerTitleEn: pick('bannerTitleEn', 'Collect Cups, Enjoy Your Reward'),
      bannerSubtitleAr: pick(
        'bannerSubtitleAr',
        'لكل كافيه بطاقة أختام ومكافأة خاصة تتجدد فور استخدامها.',
      ),
      bannerSubtitleEn: pick(
        'bannerSubtitleEn',
        'Each partner café has its own stamp card & reward that resets upon redemption.',
      ),
      redeemButtonAr: pick('redeemButtonAr', 'استبدل مكافأتك الآن 🎁'),
      redeemButtonEn: pick('redeemButtonEn', 'Redeem Reward Now 🎁'),
      orderNowButtonAr: pick('orderNowButtonAr', 'اطلب الآن'),
      orderNowButtonEn: pick('orderNowButtonEn', 'Order Now'),
      howItWorksTitleAr: pick('howItWorksTitleAr', 'كيف يعمل برنامج ولاء CupBack؟ ☕'),
      howItWorksTitleEn: pick('howItWorksTitleEn', 'How CupBack Loyalty Works ☕'),
      rule1Ar: pick(
        'rule1Ar',
        'اطلب قهوتك من أي كافيه شريك أو اختمها على الكاونتر، ويُسجَّل الكوب تلقائياً في بطاقتك.',
      ),
      rule1En: pick(
        'rule1En',
        'Order from any partner café or scan at the counter, and your stamp is recorded automatically.',
      ),
      rule2Ar: pick(
        'rule2Ar',
        'لكل كافيه بطاقة أختام مستقلة وعدد أكواب ومكافأة خاصة يحددها المقهى.',
      ),
      rule2En: pick(
        'rule2En',
        'Each café defines its own stamp card target and custom reward.',
      ),
      rule3Ar: pick(
        'rule3Ar',
        'عند اكتمال بطاقتك، استبدل مكافأتك مباشرة من السلة وتبدأ فوراً دورة جديدة.',
      ),
      rule3En: pick(
        'rule3En',
        'Once complete, redeem your reward right from your cart and start a fresh cycle.',
      ),
    );
  }
}

class CafesScreenConfig {
  final bool showSearchBar;
  final bool showFilterBar;
  final bool showOpenNowFilter;
  final bool showFavoritesFilter;
  final bool showLoyaltyProgress;
  final bool showActiveOfferBadge;
  final bool showRatingBadge;
  final bool hideClosedCafesByDefault;
  final String orderMode; // 'random' | 'pinned_then_random'
  final int pinnedCount;
  final List<String> pinnedCafeIds;
  final String pageTitleAr;
  final String pageTitleEn;
  final String subtitleAr;
  final String subtitleEn;
  final String searchPlaceholderAr;
  final String searchPlaceholderEn;

  const CafesScreenConfig({
    this.showSearchBar = true,
    this.showFilterBar = true,
    this.showOpenNowFilter = true,
    this.showFavoritesFilter = true,
    this.showLoyaltyProgress = true,
    this.showActiveOfferBadge = true,
    this.showRatingBadge = true,
    this.hideClosedCafesByDefault = false,
    this.orderMode = 'random',
    this.pinnedCount = 10,
    this.pinnedCafeIds = const <String>[],
    this.pageTitleAr = 'الكافيهات',
    this.pageTitleEn = 'Cafés',
    this.subtitleAr = 'اعرف الكافيهات المفتوحة والعروض المتاحة',
    this.subtitleEn = 'Find open cafés and current offers',
    this.searchPlaceholderAr = 'ابحث باسم الكافيه أو الموقع...',
    this.searchPlaceholderEn = 'Search by café name or location...',
  });

  factory CafesScreenConfig.fromJson(Map<String, dynamic> json) {
    String pick(String key, String fallback) {
      final v = json[key]?.toString().trim() ?? '';
      return v.isNotEmpty ? v : fallback;
    }

    return CafesScreenConfig(
      showSearchBar: json['showSearchBar'] != false,
      showFilterBar: json['showFilterBar'] != false,
      showOpenNowFilter: json['showOpenNowFilter'] != false,
      showFavoritesFilter: json['showFavoritesFilter'] != false,
      showLoyaltyProgress: json['showLoyaltyProgress'] != false,
      showActiveOfferBadge: json['showActiveOfferBadge'] != false,
      showRatingBadge: json['showRatingBadge'] != false,
      hideClosedCafesByDefault: json['hideClosedCafesByDefault'] == true,
      orderMode: _parseOrderMode(json['orderMode']),
      pinnedCount: _parsePinnedCount(json['pinnedCount']),
      pinnedCafeIds: _parsePinnedIds(json['pinnedCafeIds']),
      pageTitleAr: pick('pageTitleAr', 'الكافيهات'),
      pageTitleEn: pick('pageTitleEn', 'Cafés'),
      subtitleAr: pick('subtitleAr', 'اعرف الكافيهات المفتوحة والعروض المتاحة'),
      subtitleEn: pick('subtitleEn', 'Find open cafés and current offers'),
      searchPlaceholderAr: pick(
        'searchPlaceholderAr',
        'ابحث باسم الكافيه أو الموقع...',
      ),
      searchPlaceholderEn: pick(
        'searchPlaceholderEn',
        'Search by café name or location...',
      ),
    );
  }
}

class AppConfigModel {
  final AppThemeConfig? theme;
  final HeroBannerConfig heroBanner;
  final List<HeroBannerConfig> banners;
  final BannerDisplayConfig bannerConfig;
  final SearchConfig search;
  final AppCopyConfig appCopy;
  final OffersScreenConfig offersScreen;
  final RewardsScreenConfig rewardsScreen;
  final CafesScreenConfig cafesScreen;
  final List<CategoryConfig> categories;
  final List<CategoryConfig> directoryFilters;
  final List<SectionConfig> sections;

  const AppConfigModel({
    this.theme,
    this.heroBanner = const HeroBannerConfig(),
    this.banners = const [],
    this.bannerConfig = const BannerDisplayConfig(),
    this.search = const SearchConfig(),
    this.appCopy = const AppCopyConfig(),
    this.offersScreen = const OffersScreenConfig(),
    this.rewardsScreen = const RewardsScreenConfig(),
    this.cafesScreen = const CafesScreenConfig(),
    this.categories = const [
      CategoryConfig(id: 'all', nameAr: '☕ الكل', nameEn: '☕ All'),
      CategoryConfig(id: 'v60', nameAr: '✨ قهوة مختصة', nameEn: '✨ Specialty V60'),
      CategoryConfig(id: 'cold_brew', nameAr: '❄️ مثلجات وكولد برو', nameEn: '❄️ Iced & Cold Brew'),
      CategoryConfig(id: 'espresso', nameAr: '⚡ إسبريسو', nameEn: '⚡ Espresso'),
      CategoryConfig(id: 'bakery', nameAr: '🥐 مخبوزات', nameEn: '🥐 Bakery'),
    ],
    this.directoryFilters = const [
      CategoryConfig(id: 'specialty', nameAr: 'قهوة مختصة', nameEn: 'Specialty Coffee'),
      CategoryConfig(id: 'cold_drinks', nameAr: 'مشروبات باردة', nameEn: 'Cold Drinks'),
      CategoryConfig(id: 'espresso', nameAr: 'إسبريسو', nameEn: 'Espresso'),
      CategoryConfig(id: 'bakery', nameAr: 'مخبوزات وحلويات', nameEn: 'Bakery & Desserts'),
    ],
    this.sections = const [
      SectionConfig(id: 'hero_banner', name: 'البنر الترويجي الرئيسي', isVisible: true, order: 1),
      SectionConfig(id: 'active_order', name: 'شريط تتبع الطلب النشط', isVisible: true, order: 2),
      SectionConfig(id: 'quick_reorder', name: 'مشروبك المعتاد (إعادة الطلب السريع)', title: 'مشروبك المعتاد بلمسة', titleEn: 'Your Usual in One Tap', isVisible: true, order: 3),
      SectionConfig(id: 'categories', name: 'تصنيفات المشروبات', isVisible: true, order: 4),
      SectionConfig(id: 'loyalty_program', name: 'برنامج الولاء والختم المجاني', title: 'كوبك السادس مجاناً دائماً', titleEn: 'Your 6th Cup Is Always Free', isVisible: true, order: 5),
      SectionConfig(id: 'cafes_list', name: 'قائمة الكافيهات الشريكة', title: 'اختر المقهى الأقرب إليك', titleEn: 'Featured Cafés Near You', subtitleAr: 'شركاء معتمدون', subtitleEn: 'Verified Partners', isVisible: true, order: 6, itemCount: 8),
      SectionConfig(id: 'top_products', name: 'المشروبات الأكثر طلباً', title: 'الأكثر شعبية في منطقتك', titleEn: 'Trending Drinks Near You', subtitleAr: 'منتج من كل كافيه', subtitleEn: 'One per café', isVisible: true, order: 7, itemCount: 4),
    ],
  });

  factory AppConfigModel.fromJson(Map<String, dynamic> json) {
    AppThemeConfig? parsedTheme;
    if (json['theme'] is Map) {
      parsedTheme = AppThemeConfig.fromJson(Map<String, dynamic>.from(json['theme'] as Map));
    }

    HeroBannerConfig parsedHero = const HeroBannerConfig();
    if (json['heroBanner'] is Map) {
      parsedHero = HeroBannerConfig.fromJson(Map<String, dynamic>.from(json['heroBanner'] as Map));
    }

    List<HeroBannerConfig> parsedBanners = [];
    if (json['banners'] is List) {
      for (final item in json['banners'] as List) {
        if (item is Map) {
          parsedBanners.add(HeroBannerConfig.fromJson(Map<String, dynamic>.from(item)));
        }
      }
    }

    SearchConfig parsedSearch = const SearchConfig();
    if (json['search'] is Map) {
      parsedSearch = SearchConfig.fromJson(Map<String, dynamic>.from(json['search'] as Map));
    }

    AppCopyConfig parsedAppCopy = const AppCopyConfig();
    if (json['appCopy'] is Map) {
      parsedAppCopy = AppCopyConfig.fromJson(Map<String, dynamic>.from(json['appCopy'] as Map));
    }

    List<CategoryConfig> parsedCategories = [];
    if (json['categories'] is List) {
      for (final item in json['categories'] as List) {
        if (item is Map) {
          parsedCategories.add(CategoryConfig.fromJson(Map<String, dynamic>.from(item)));
        }
      }
    }
    if (json['categories'] is! List) {
      parsedCategories = const [
        CategoryConfig(id: 'all', nameAr: '☕ الكل', nameEn: '☕ All'),
        CategoryConfig(id: 'v60', nameAr: '✨ قهوة مختصة', nameEn: '✨ Specialty V60'),
        CategoryConfig(id: 'cold_brew', nameAr: '❄️ مثلجات وكولد برو', nameEn: '❄️ Iced & Cold Brew'),
        CategoryConfig(id: 'espresso', nameAr: '⚡ إسبريسو', nameEn: '⚡ Espresso'),
        CategoryConfig(id: 'bakery', nameAr: '🥐 مخبوزات', nameEn: '🥐 Bakery'),
      ];
    }

    final directoryFilters = <CategoryConfig>[];
    if (json['directoryFilters'] is List) {
      for (final item in json['directoryFilters'] as List) {
        if (item is Map) {
          directoryFilters.add(CategoryConfig.fromJson(Map<String, dynamic>.from(item)));
        }
      }
    } else {
      directoryFilters.addAll(const [
        CategoryConfig(id: 'specialty', nameAr: 'قهوة مختصة', nameEn: 'Specialty Coffee'),
        CategoryConfig(id: 'cold_drinks', nameAr: 'مشروبات باردة', nameEn: 'Cold Drinks'),
        CategoryConfig(id: 'espresso', nameAr: 'إسبريسو', nameEn: 'Espresso'),
        CategoryConfig(id: 'bakery', nameAr: 'مخبوزات وحلويات', nameEn: 'Bakery & Desserts'),
      ]);
    }

    List<SectionConfig> parsedSections = [];
    if (json['sections'] is List) {
      for (final item in json['sections'] as List) {
        if (item is Map) {
          parsedSections.add(SectionConfig.fromJson(Map<String, dynamic>.from(item)));
        }
      }
    }

    BannerDisplayConfig parsedBannerConfig = const BannerDisplayConfig();
    if (json['bannerConfig'] is Map) {
      parsedBannerConfig = BannerDisplayConfig.fromJson(Map<String, dynamic>.from(json['bannerConfig'] as Map));
    }

    OffersScreenConfig parsedOffersScreen = const OffersScreenConfig();
    if (json['offersScreen'] is Map) {
      parsedOffersScreen = OffersScreenConfig.fromJson(Map<String, dynamic>.from(json['offersScreen'] as Map));
    }

    RewardsScreenConfig parsedRewardsScreen = const RewardsScreenConfig();
    if (json['rewardsScreen'] is Map) {
      parsedRewardsScreen = RewardsScreenConfig.fromJson(Map<String, dynamic>.from(json['rewardsScreen'] as Map));
    }

    CafesScreenConfig parsedCafesScreen = const CafesScreenConfig();
    if (json['cafesScreen'] is Map) {
      parsedCafesScreen = CafesScreenConfig.fromJson(Map<String, dynamic>.from(json['cafesScreen'] as Map));
    }

    return AppConfigModel(
      theme: parsedTheme,
      heroBanner: parsedHero,
      banners: parsedBanners,
      bannerConfig: parsedBannerConfig,
      search: parsedSearch,
      appCopy: parsedAppCopy,
      offersScreen: parsedOffersScreen,
      rewardsScreen: parsedRewardsScreen,
      cafesScreen: parsedCafesScreen,
      categories: parsedCategories,
      directoryFilters: directoryFilters,
      sections: parsedSections,
    );
  }
}
