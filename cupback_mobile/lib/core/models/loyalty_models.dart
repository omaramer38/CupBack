import 'cart_item.dart';

class LoyaltyProgramInfo {
  final String id;
  final String title;
  final String titleEn;
  final String description;
  final String descriptionEn;
  final int requiredOrders;
  final String rewardType; // 'free_item' | 'percent_discount' | 'fixed_discount'
  final double rewardValue;
  final double maxRewardCap;
  final String scope; // 'entireMenu' | 'specificCategory' | 'specificProduct'
  final String targetCategory;
  final String targetProduct;
  final double minSpend;

  const LoyaltyProgramInfo({
    this.id = '',
    this.title = '',
    this.titleEn = '',
    this.description = '',
    this.descriptionEn = '',
    this.requiredOrders = 6,
    this.rewardType = 'free_item',
    this.rewardValue = 0,
    this.maxRewardCap = 0,
    this.scope = 'entireMenu',
    this.targetCategory = '',
    this.targetProduct = '',
    this.minSpend = 0,
  });

  String localizedTitle(bool isArabic) {
    if (!isArabic && titleEn.trim().isNotEmpty) return titleEn.trim();
    if (title.trim().isNotEmpty) return title.trim();
    return isArabic ? 'مشروبك القادم مجاناً' : 'Next Drink Free';
  }

  String localizedDescription(bool isArabic) {
    if (!isArabic && descriptionEn.trim().isNotEmpty) {
      return descriptionEn.trim();
    }
    if (description.trim().isNotEmpty) return description.trim();
    switch (rewardType) {
      case 'percent_discount':
        final pct = rewardValue.toStringAsFixed(rewardValue % 1 == 0 ? 0 : 1);
        return isArabic
            ? 'احصل على خصم $pct% عند إكمال $requiredOrders أختام'
            : 'Get $pct% off after completing $requiredOrders stamps';
      case 'fixed_discount':
        final val = rewardValue.toStringAsFixed(rewardValue % 1 == 0 ? 0 : 1);
        return isArabic
            ? 'احصل على خصم $val ج.م عند إكمال $requiredOrders أختام'
            : 'Get $val EGP off after completing $requiredOrders stamps';
      default:
        return isArabic
            ? 'اكمل $requiredOrders أختام واستمتع بمشروبك القادم مجاناً'
            : 'Complete $requiredOrders stamps for a free drink';
    }
  }

  String rewardBadge(bool isArabic) {
    switch (rewardType) {
      case 'percent_discount':
        final pct = rewardValue.toStringAsFixed(rewardValue % 1 == 0 ? 0 : 1);
        return isArabic ? 'خصم $pct%' : '$pct% OFF';
      case 'fixed_discount':
        final val = rewardValue.toStringAsFixed(rewardValue % 1 == 0 ? 0 : 1);
        return isArabic ? 'خصم $val ج.م' : '$val EGP OFF';
      default:
        return isArabic ? 'كوب مجاني' : 'Free Drink';
    }
  }

  factory LoyaltyProgramInfo.fromJson(Map<String, dynamic> json) {
    final req = (json['requiredOrders'] as num?)?.toInt() ?? 6;
    return LoyaltyProgramInfo(
      id: json['id']?.toString() ?? json['programId']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      titleEn: json['titleEn']?.toString() ?? '',
      description: json['description']?.toString() ?? '',
      descriptionEn: json['descriptionEn']?.toString() ?? '',
      requiredOrders: req.clamp(2, 30),
      rewardType: json['rewardType']?.toString() ?? 'free_item',
      rewardValue: (json['rewardValue'] as num?)?.toDouble() ?? 0.0,
      maxRewardCap: (json['maxRewardCap'] as num?)?.toDouble() ?? 0.0,
      scope: json['scope']?.toString() ?? 'entireMenu',
      targetCategory: json['targetCategory']?.toString() ?? '',
      targetProduct: json['targetProduct']?.toString() ?? '',
      minSpend: (json['minSpend'] as num?)?.toDouble() ?? 0.0,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'title': title,
    'titleEn': titleEn,
    'description': description,
    'descriptionEn': descriptionEn,
    'requiredOrders': requiredOrders,
    'rewardType': rewardType,
    'rewardValue': rewardValue,
    'maxRewardCap': maxRewardCap,
    'scope': scope,
    'targetCategory': targetCategory,
    'targetProduct': targetProduct,
    'minSpend': minSpend,
  };
}

class LoyaltyDiscountPreview {
  final bool eligible;
  final double discount;
  final String? reasonAr;
  final String? reasonEn;

  const LoyaltyDiscountPreview({
    required this.eligible,
    required this.discount,
    this.reasonAr,
    this.reasonEn,
  });

  String? localizedReason(bool isArabic) => isArabic ? reasonAr : reasonEn;
}

class CustomerLoyaltyCard {
  final String cafeId;
  final String cafeName;
  final String cafeNameEn;
  final String location;
  final LoyaltyProgramInfo program;
  final int currentStamps;
  final int requiredOrders;
  final int progressCups;
  final int remainingCups;
  final bool isRewardUnlocked;
  final int ordersCount;
  final int loyaltyPoints;

  const CustomerLoyaltyCard({
    required this.cafeId,
    required this.cafeName,
    required this.cafeNameEn,
    this.location = '',
    required this.program,
    required this.currentStamps,
    required this.requiredOrders,
    required this.progressCups,
    required this.remainingCups,
    required this.isRewardUnlocked,
    this.ordersCount = 0,
    this.loyaltyPoints = 0,
  });

  String localizedCafeName(bool isArabic) =>
      (!isArabic && cafeNameEn.trim().isNotEmpty) ? cafeNameEn.trim() : cafeName;

  CustomerLoyaltyCard copyWith({
    int? currentStamps,
    int? requiredOrders,
    int? progressCups,
    int? remainingCups,
    bool? isRewardUnlocked,
    int? ordersCount,
  }) {
    final safeReq = (requiredOrders ?? this.requiredOrders).clamp(2, 30);
    final safeStamps = (currentStamps ?? this.currentStamps).clamp(0, 10000);
    final unlocked = isRewardUnlocked ?? (safeStamps >= safeReq);
    return CustomerLoyaltyCard(
      cafeId: cafeId,
      cafeName: cafeName,
      cafeNameEn: cafeNameEn,
      location: location,
      program: program,
      currentStamps: safeStamps,
      requiredOrders: safeReq,
      progressCups: progressCups ?? (unlocked ? safeReq : safeStamps),
      remainingCups: remainingCups ?? (unlocked ? 0 : (safeReq - safeStamps)),
      isRewardUnlocked: unlocked,
      ordersCount: ordersCount ?? this.ordersCount,
      loyaltyPoints: loyaltyPoints,
    );
  }

  /// Mirrors server `validateAndPriceLoyaltyReward` exactly for transparent checkout preview.
  LoyaltyDiscountPreview previewDiscount({
    required List<CartItem> items,
    required double subtotal,
  }) {
    if (!isRewardUnlocked) {
      return LoyaltyDiscountPreview(
        eligible: false,
        discount: 0,
        reasonAr: 'تحتاج إلى $remainingCups أختام إضافية لفتح المكافأة',
        reasonEn: 'Need $remainingCups more stamps to unlock reward',
      );
    }
    if (program.minSpend > 0 && subtotal < program.minSpend) {
      final minText = program.minSpend.toStringAsFixed(0);
      return LoyaltyDiscountPreview(
        eligible: false,
        discount: 0,
        reasonAr: 'الحد الأدنى لاستبدال المكافأة $minText ج.م',
        reasonEn: 'Minimum spend is $minText EGP to redeem',
      );
    }
    var eligibleItems = items
        .where((it) => !it.isFreeReward && !it.product.hasActiveProductDiscount)
        .toList();
    if (program.scope == 'specificCategory' && program.targetCategory.isNotEmpty) {
      eligibleItems = eligibleItems
          .where((it) => it.product.category == program.targetCategory)
          .toList();
      if (eligibleItems.isEmpty) {
        return LoyaltyDiscountPreview(
          eligible: false,
          discount: 0,
          reasonAr: 'المكافأة مخصصة لتصنيف "${program.targetCategory}" فقط',
          reasonEn: 'Reward applies only to "${program.targetCategory}" items',
        );
      }
    } else if (program.scope == 'specificProduct' && program.targetProduct.isNotEmpty) {
      eligibleItems = eligibleItems
          .where((it) =>
              it.product.id == program.targetProduct ||
              it.product.name == program.targetProduct)
          .toList();
      if (eligibleItems.isEmpty) {
        return LoyaltyDiscountPreview(
          eligible: false,
          discount: 0,
          reasonAr: 'المكافأة مخصصة لصنف "${program.targetProduct}" فقط',
          reasonEn: 'Reward applies only to "${program.targetProduct}"',
        );
      }
    } else if (eligibleItems.isEmpty) {
      return const LoyaltyDiscountPreview(
        eligible: false,
        discount: 0,
        reasonAr: 'الأصناف في السلة مخفضة بالفعل ولا يمكن دمجها مع المكافأة',
        reasonEn: 'Discounted items cannot be combined with loyalty rewards',
      );
    }

    final eligibleSubtotal = eligibleItems.fold<double>(
      0,
      (sum, it) => sum + it.totalPrice,
    );
    double discount = 0;
    if (program.rewardType == 'percent_discount') {
      final pct = program.rewardValue.clamp(0.0, 100.0);
      discount = (eligibleSubtotal * (pct / 100.0) * 100).roundToDouble() / 100;
    } else if (program.rewardType == 'fixed_discount') {
      discount = program.rewardValue.clamp(0.0, eligibleSubtotal);
    } else {
      final minUnit = eligibleItems
          .map((it) => it.unitPrice)
          .reduce((a, b) => a < b ? a : b);
      discount = minUnit.clamp(0.0, eligibleSubtotal);
    }
    if (program.maxRewardCap > 0) {
      discount = discount.clamp(0.0, program.maxRewardCap);
    }
    final finalDiscount =
        (discount.clamp(0.0, eligibleSubtotal) * 100).roundToDouble() / 100;
    return LoyaltyDiscountPreview(eligible: true, discount: finalDiscount);
  }

  factory CustomerLoyaltyCard.fromJson(Map<String, dynamic> json) {
    final program = LoyaltyProgramInfo.fromJson(json);
    final req = ((json['requiredOrders'] as num?)?.toInt() ?? program.requiredOrders)
        .clamp(2, 30);
    final stamps = ((json['currentStamps'] as num?)?.toInt() ?? 0).clamp(0, 10000);
    final unlocked = json['isRewardUnlocked'] == true || stamps >= req;
    final progress = (json['progressCups'] as num?)?.toInt() ??
        (unlocked ? req : stamps);
    final remaining = (json['remainingCups'] as num?)?.toInt() ??
        (unlocked ? 0 : (req - stamps));
    return CustomerLoyaltyCard(
      cafeId: json['cafeId']?.toString() ?? '',
      cafeName: json['cafeName']?.toString() ?? '',
      cafeNameEn: json['cafeNameEn']?.toString() ?? json['cafeName']?.toString() ?? '',
      location: json['location']?.toString() ?? '',
      program: program,
      currentStamps: stamps,
      requiredOrders: req,
      progressCups: progress.clamp(0, req),
      remainingCups: remaining.clamp(0, req),
      isRewardUnlocked: unlocked,
      ordersCount: (json['ordersCount'] as num?)?.toInt() ?? 0,
      loyaltyPoints: (json['loyaltyPoints'] as num?)?.toInt() ?? 0,
    );
  }
}
