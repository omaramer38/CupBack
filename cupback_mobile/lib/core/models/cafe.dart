import 'product.dart';
import 'loyalty_models.dart';
import 'cafe_offer.dart';

class Cafe {
  final String id;
  final String name;
  final String nameEn;
  final String category;
  final String categoryEn;
  final String? mostOrderedProductId;
  final String location;
  double rating;
  int reviewsCount;
  final bool isOpen;
  final String distance;
  final int requiredOrdersForReward;
  final String activeOffer;
  final String activeOfferDetails;
  final String phone;
  final String? image;
  final String? logo;
  final List<String> gallery; // Compressed atmosphere & interior photos
  final List<Product> menu;
  final List<String> menuCategories;
  final String? brandColorHex;
  final String? brandFont;
  final Map<String, dynamic> branding;
  final String? statusNote;
  final LoyaltyProgramInfo? primaryLoyalty;
  final CafeOffer? activePublicOffer;
  final double minOrderValueEgp;
  final double serviceChargePercent;
  final double vatRatePercent;
  final bool vatIncludedInPrice;
  final bool allowCashOnCounter;
  final bool allowDigitalPayments;
  final bool onlinePaymentGatewayLive;

  double serviceChargeFor(double afterDiscountSubtotal) {
    if (serviceChargePercent <= 0 || afterDiscountSubtotal <= 0) return 0.0;
    return (afterDiscountSubtotal * (serviceChargePercent / 100) * 100).round() / 100;
  }

  double vatFor(double afterDiscountSubtotal, double serviceCharge) {
    if (vatIncludedInPrice || vatRatePercent <= 0) return 0.0;
    final taxable = afterDiscountSubtotal + serviceCharge;
    if (taxable <= 0) return 0.0;
    return (taxable * (vatRatePercent / 100) * 100).round() / 100;
  }

  String localizedName(bool isArabic) =>
      (!isArabic && nameEn.trim().isNotEmpty) ? nameEn.trim() : name;

  String localizedCategory(bool isArabic) =>
      (!isArabic && categoryEn.trim().isNotEmpty)
          ? categoryEn.trim()
          : category;

  Cafe({
    required this.id,
    required this.name,
    required this.nameEn,
    required this.category,
    this.categoryEn = '',
    this.mostOrderedProductId,
    required this.location,
    required this.rating,
    required this.reviewsCount,
    required this.isOpen,
    required this.distance,
    this.requiredOrdersForReward = 6,
    required this.activeOffer,
    required this.activeOfferDetails,
    required this.phone,
    this.image,
    this.logo,
    this.gallery = const [],
    required this.menu,
    this.menuCategories = const [],
    this.brandColorHex,
    this.brandFont,
    this.branding = const {},
    this.statusNote,
    this.primaryLoyalty,
    this.activePublicOffer,
    this.minOrderValueEgp = 0.0,
    this.serviceChargePercent = 0.0,
    this.vatRatePercent = 0.0,
    this.vatIncludedInPrice = true,
    this.allowCashOnCounter = true,
    this.allowDigitalPayments = false,
    this.onlinePaymentGatewayLive = false,
  });

  Cafe copyWith({
    String? id,
    String? name,
    String? nameEn,
    String? category,
    String? categoryEn,
    String? mostOrderedProductId,
    String? location,
    double? rating,
    int? reviewsCount,
    bool? isOpen,
    String? distance,
    int? requiredOrdersForReward,
    String? activeOffer,
    String? activeOfferDetails,
    String? phone,
    String? image,
    String? logo,
    List<String>? gallery,
    List<Product>? menu,
    List<String>? menuCategories,
    String? brandColorHex,
    String? brandFont,
    Map<String, dynamic>? branding,
    String? statusNote,
    LoyaltyProgramInfo? primaryLoyalty,
    CafeOffer? activePublicOffer,
    double? minOrderValueEgp,
    double? serviceChargePercent,
    double? vatRatePercent,
    bool? vatIncludedInPrice,
    bool? allowCashOnCounter,
    bool? allowDigitalPayments,
    bool? onlinePaymentGatewayLive,
  }) {
    return Cafe(
      id: id ?? this.id,
      name: name ?? this.name,
      nameEn: nameEn ?? this.nameEn,
      category: category ?? this.category,
      categoryEn: categoryEn ?? this.categoryEn,
      mostOrderedProductId: mostOrderedProductId ?? this.mostOrderedProductId,
      location: location ?? this.location,
      rating: rating ?? this.rating,
      reviewsCount: reviewsCount ?? this.reviewsCount,
      isOpen: isOpen ?? this.isOpen,
      distance: distance ?? this.distance,
      requiredOrdersForReward:
          requiredOrdersForReward ?? this.requiredOrdersForReward,
      activeOffer: activeOffer ?? this.activeOffer,
      activeOfferDetails: activeOfferDetails ?? this.activeOfferDetails,
      phone: phone ?? this.phone,
      image: image ?? this.image,
      logo: logo ?? this.logo,
      gallery: gallery ?? this.gallery,
      menu: menu ?? this.menu,
      menuCategories: menuCategories ?? this.menuCategories,
      brandColorHex: brandColorHex ?? this.brandColorHex,
      brandFont: brandFont ?? this.brandFont,
      branding: branding ?? this.branding,
      statusNote: statusNote ?? this.statusNote,
      primaryLoyalty: primaryLoyalty ?? this.primaryLoyalty,
      activePublicOffer: activePublicOffer ?? this.activePublicOffer,
      minOrderValueEgp: minOrderValueEgp ?? this.minOrderValueEgp,
      serviceChargePercent: serviceChargePercent ?? this.serviceChargePercent,
      vatRatePercent: vatRatePercent ?? this.vatRatePercent,
      vatIncludedInPrice: vatIncludedInPrice ?? this.vatIncludedInPrice,
      allowCashOnCounter: allowCashOnCounter ?? this.allowCashOnCounter,
      allowDigitalPayments: allowDigitalPayments ?? this.allowDigitalPayments,
      onlinePaymentGatewayLive:
          onlinePaymentGatewayLive ?? this.onlinePaymentGatewayLive,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'nameEn': nameEn,
    'category': category,
    'categoryEn': categoryEn,
    'mostOrderedProductId': mostOrderedProductId,
    'location': location,
    'rating': rating,
    'reviewsCount': reviewsCount,
    'isOpen': isOpen,
    'distance': distance,
    'requiredOrdersForReward': requiredOrdersForReward,
    'activeOffer': activeOffer,
    'activeOfferDetails': activeOfferDetails,
    'phone': phone,
    'image': image,
    'logo': logo,
    'gallery': gallery,
    'brandColor': brandColorHex,
    'brandFont': brandFont,
    'branding': branding,
    'statusNote': statusNote,
    if (primaryLoyalty != null) 'primaryLoyalty': primaryLoyalty!.toJson(),
    'menuCategories': menuCategories,
    'menu': menu.map((m) => m.toJson()).toList(),
  };

  factory Cafe.fromJson(Map<String, dynamic> json) {
    final rawMenu = json['menu'];
    List<Product> parsedMenu = [];
    if (rawMenu is List) {
      parsedMenu = rawMenu
          .map((p) => Product.fromJson(p as Map<String, dynamic>))
          .toList();
    }

    // Branding mapping
    String? colorHex = json['brandColor']?.toString();
    String? font = json['brandFont']?.toString();
    Map<String, dynamic> branding = {};
    if (json['branding'] is Map) {
      final b = Map<String, dynamic>.from(json['branding'] as Map);
      branding = b;
      if (b['primaryColor'] != null) colorHex = b['primaryColor'].toString();
      if (b['fontFamily'] != null) font = b['fontFamily'].toString();
    }

    final rawGallery = json['gallery'] ?? branding['gallery'] ?? branding['ambienceGallery'];
    List<String> parsedGallery = [];
    if (rawGallery is List) {
      parsedGallery = rawGallery.map((g) => g.toString()).where((g) => g.isNotEmpty).toList();
    }

    // Status mapping
    bool openStatus = true;
    String? statusMessage;
    if (json['status'] is Map) {
      final s = json['status'] as Map;
      if (s['isOpen'] != null) openStatus = s['isOpen'] == true;
      if (s['note'] != null) statusMessage = s['note'].toString();
    } else if (json['isOpen'] != null) {
      openStatus = json['isOpen'] == true;
      statusMessage = json['statusNote']?.toString();
    }

    LoyaltyProgramInfo? parsedLoyalty;
    if (json['primaryLoyalty'] is Map) {
      parsedLoyalty = LoyaltyProgramInfo.fromJson(
        Map<String, dynamic>.from(json['primaryLoyalty'] as Map),
      );
    }

    CafeOffer? parsedPublicOffer;
    if (json['activePublicOffer'] is Map) {
      parsedPublicOffer = CafeOffer.fromJson(
        Map<String, dynamic>.from(json['activePublicOffer'] as Map),
      );
    }

    final rawOrderSettings = json['orderSettings'] is Map
        ? json['orderSettings'] as Map
        : const <String, dynamic>{};

    final parsedCategories = json['menuCategories'] is List
        ? (json['menuCategories'] as List)
            .map((e) => e.toString().trim())
            .where((e) => e.isNotEmpty)
            .toList(growable: false)
        : const <String>[];

    return Cafe(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      nameEn: json['nameEn']?.toString() ?? json['name']?.toString() ?? '',
      category: json['category']?.toString() ?? 'قهوة مختصة',
      categoryEn: json['categoryEn']?.toString() ?? '',
      mostOrderedProductId: json['mostOrderedProductId']?.toString(),
      location: json['location']?.toString() ?? '',
      rating: (json['rating'] as num?)?.toDouble() ?? 0.0,
      reviewsCount: (json['reviewsCount'] as num?)?.toInt() ?? 0,
      isOpen: openStatus,
      statusNote: statusMessage,
      distance: json['distance']?.toString() ?? '',
      requiredOrdersForReward: parsedLoyalty?.requiredOrders ??
          ((json['requiredOrdersForReward'] as num?)?.toInt() ?? 6),
      activeOffer: json['activeOffer']?.toString() ?? '',
      activeOfferDetails: json['activeOfferDetails']?.toString() ?? '',
      phone: json['phone']?.toString() ?? '',
      image: json['image']?.toString(),
      logo: json['logo']?.toString(),
      gallery: parsedGallery,
      menu: parsedMenu,
      menuCategories: parsedCategories,
      brandColorHex: colorHex,
      brandFont: font,
      branding: branding,
      primaryLoyalty: parsedLoyalty,
      activePublicOffer: parsedPublicOffer,
      minOrderValueEgp:
          (rawOrderSettings['minOrderValueEgp'] as num?)?.toDouble() ?? 0.0,
      serviceChargePercent:
          (rawOrderSettings['serviceChargePercent'] as num?)?.toDouble() ?? 0.0,
      vatRatePercent:
          (rawOrderSettings['vatRatePercent'] as num?)?.toDouble() ?? 0.0,
      vatIncludedInPrice: rawOrderSettings['vatIncludedInPrice'] != false,
      allowCashOnCounter: rawOrderSettings['allowCashOnCounter'] != false,
      allowDigitalPayments: rawOrderSettings['allowDigitalPayments'] == true,
      onlinePaymentGatewayLive:
          rawOrderSettings['onlinePaymentGatewayLive'] == true,
    );
  }
}
