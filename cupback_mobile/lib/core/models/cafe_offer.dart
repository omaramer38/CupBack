import 'cart_item.dart';

enum OfferDiscountType {
  freeItem, // طلب مجاني بالكامل
  percentage, // نسبة مئوية (مثلاً 20% أو 30%)
  fixedAmount, // قيمة نقدية مخصومة (مثلاً 25 ج.م)
}

enum OfferScope {
  entireMenu, // على كل المنيو
  specificCategory, // على فئة معينة (مثل المشروبات الباردة)
  specificProduct, // على صنف محدد (مثل سبانش لاتيه)
  unspecified,
}

enum OfferTargetAudience {
  allCustomers, // لكل الزبائن
  loyalOnly, // للزبائن الدائمين فقط
  newCustomersOnly, // للزبائن الجدد فقط (عرض ترحيبي)
  unspecified,
}

class OfferDiscountPreview {
  final bool eligible;
  final double discount;
  final String? reasonAr;
  final String? reasonEn;

  const OfferDiscountPreview({
    required this.eligible,
    required this.discount,
    this.reasonAr,
    this.reasonEn,
  });

  String? localizedReason(bool isArabic) => isArabic ? reasonAr : reasonEn;
}

class CafeOffer {
  final String id;
  final String cafeId;
  final String title;
  final String? titleEn;
  final String description;
  final String? descriptionEn;
  final String? code;
  final int requiredCups; // عدد الأكواب المطلوبة (0 = خصم فوري مباشر)
  final OfferDiscountType discountType;
  final double discountValue; // مثلاً 20.0 للنسبة أو 30.0 للقيمة
  final OfferScope scope;
  final String? targetCategory;
  final String? targetProductId;
  final String? targetProductName;
  final OfferTargetAudience targetAudience;
  final double minOrder;
  final double maxCap;
  final String validFrom;
  final String validUntil;
  final int maxPerUser;
  final bool isActive;
  final DateTime createdAt;

  const CafeOffer({
    required this.id,
    required this.cafeId,
    required this.title,
    this.titleEn,
    required this.description,
    this.descriptionEn,
    this.code,
    this.requiredCups = 5,
    this.discountType = OfferDiscountType.percentage,
    this.discountValue = 20.0,
    this.scope = OfferScope.entireMenu,
    this.targetCategory,
    this.targetProductId,
    this.targetProductName,
    this.targetAudience = OfferTargetAudience.allCustomers,
    this.minOrder = 0.0,
    this.maxCap = 0.0,
    this.validFrom = '',
    this.validUntil = '',
    this.maxPerUser = 1,
    this.isActive = true,
    required this.createdAt,
  });

  String localizedTitle(bool isArabic) {
    if (!isArabic && titleEn != null && titleEn!.trim().isNotEmpty) {
      return titleEn!.trim();
    }
    return title;
  }

  String localizedDescription(bool isArabic) {
    if (!isArabic && descriptionEn != null && descriptionEn!.trim().isNotEmpty) {
      return descriptionEn!.trim();
    }
    return description;
  }

  String get audienceLabelAr {
    switch (targetAudience) {
      case OfferTargetAudience.allCustomers:
        return 'لكل الزبائن';
      case OfferTargetAudience.loyalOnly:
        return 'لزبائن الكافيه الدائمين ⭐';
      case OfferTargetAudience.newCustomersOnly:
        return 'عرض ترحيبي للزبائن الجدد 🎁';
      case OfferTargetAudience.unspecified:
        return '';
    }
  }

  String get discountTypeLabelAr {
    switch (discountType) {
      case OfferDiscountType.freeItem:
        return 'مشروب مجاني بالكامل ☕';
      case OfferDiscountType.percentage:
        return 'خصم ${discountValue.toInt()}%';
      case OfferDiscountType.fixedAmount:
        return 'خصم ${discountValue.toInt()} ج.م';
    }
  }

  String get scopeLabelAr {
    switch (scope) {
      case OfferScope.entireMenu:
        return 'على جميع أصناف المنيو';
      case OfferScope.specificCategory:
        return 'خاص بقسم: ${targetCategory ?? "المشروبات"}';
      case OfferScope.specificProduct:
        return 'خاص بمشروب: ${targetProductName ?? "صنف محدد"}';
      case OfferScope.unspecified:
        return '';
    }
  }

  OfferDiscountPreview previewDiscount({
    required List<CartItem> items,
    required double subtotal,
    int customerStampsCount = 0,
  }) {
    if (!isActive) {
      return const OfferDiscountPreview(
        eligible: false,
        discount: 0,
        reasonAr: 'هذا العرض غير نشط حالياً.',
        reasonEn: 'This offer is currently inactive.',
      );
    }
    final nowCairo = DateTime.now().toUtc().add(const Duration(hours: 2));
    final today =
        '${nowCairo.year.toString().padLeft(4, '0')}-${nowCairo.month.toString().padLeft(2, '0')}-${nowCairo.day.toString().padLeft(2, '0')}';
    if (validFrom.isNotEmpty && validFrom.compareTo(today) > 0) {
      return const OfferDiscountPreview(
        eligible: false,
        discount: 0,
        reasonAr: 'هذا العرض لم يبدأ بعد.',
        reasonEn: 'This offer has not started yet.',
      );
    }
    if (validUntil.isNotEmpty && validUntil.compareTo(today) < 0) {
      return const OfferDiscountPreview(
        eligible: false,
        discount: 0,
        reasonAr: 'انتهت صلاحية هذا العرض.',
        reasonEn: 'This offer has expired.',
      );
    }
    if (requiredCups > 0 && customerStampsCount < requiredCups) {
      return OfferDiscountPreview(
        eligible: false,
        discount: 0,
        reasonAr:
            'يتطلب هذا العرض $requiredCups أختام ولاء (رصيدك الحالي $customerStampsCount).',
        reasonEn:
            'Requires $requiredCups loyalty stamps (you have $customerStampsCount).',
      );
    }
    if (minOrder > 0 && subtotal < minOrder) {
      final minStr = minOrder.toStringAsFixed(0);
      return OfferDiscountPreview(
        eligible: false,
        discount: 0,
        reasonAr: 'الحد الأدنى للطلب للاستفادة من هذا العرض هو $minStr ج.م.',
        reasonEn: 'Minimum order for this offer is $minStr EGP.',
      );
    }

    var scopeItems = items
        .where((it) => !it.isFreeReward && !it.product.hasActiveProductDiscount)
        .toList();
    if (scope == OfferScope.specificCategory &&
        targetCategory != null &&
        targetCategory!.isNotEmpty) {
      scopeItems = scopeItems
          .where((it) => it.product.category == targetCategory)
          .toList();
      if (scopeItems.isEmpty) {
        return OfferDiscountPreview(
          eligible: false,
          discount: 0,
          reasonAr:
              'هذا العرض مخصص لتصنيف "$targetCategory" (الأصناف غير المخفضة) فقط.',
          reasonEn: 'This offer applies only to "$targetCategory" items.',
        );
      }
    } else if (scope == OfferScope.specificProduct &&
        ((targetProductId != null && targetProductId!.isNotEmpty) ||
            (targetProductName != null && targetProductName!.isNotEmpty))) {
      scopeItems = scopeItems
          .where(
            (it) =>
                (targetProductId != null &&
                    targetProductId!.isNotEmpty &&
                    it.product.id == targetProductId) ||
                (targetProductName != null &&
                    targetProductName!.isNotEmpty &&
                    it.product.name == targetProductName),
          )
          .toList();
      if (scopeItems.isEmpty) {
        return OfferDiscountPreview(
          eligible: false,
          discount: 0,
          reasonAr:
              'هذا العرض مخصص لصنف "${targetProductName ?? 'محدد'}" فقط.',
          reasonEn:
              'This offer applies only to "${targetProductName ?? 'selected item'}".',
        );
      }
    } else if (scopeItems.isEmpty) {
      return const OfferDiscountPreview(
        eligible: false,
        discount: 0,
        reasonAr:
            'الأصناف في السلة عليها خصم بالفعل ولا يمكن جمع خصمين على نفس الصنف.',
        reasonEn:
            'Items in cart are already discounted and cannot stack another discount.',
      );
    }

    final eligibleSubtotal = scopeItems.fold<double>(
      0.0,
      (sum, it) => sum + it.totalPrice,
    );
    double calculated = 0.0;
    if (discountType == OfferDiscountType.percentage) {
      final pct = discountValue.clamp(0.0, 100.0);
      calculated = (eligibleSubtotal * (pct / 100.0) * 100).roundToDouble() / 100;
    } else if (discountType == OfferDiscountType.fixedAmount) {
      calculated = discountValue.clamp(0.0, eligibleSubtotal);
    } else if (discountType == OfferDiscountType.freeItem) {
      double minPrice = scopeItems.first.unitPrice;
      for (final it in scopeItems) {
        if (it.unitPrice < minPrice) minPrice = it.unitPrice;
      }
      calculated = minPrice.clamp(0.0, eligibleSubtotal);
    }
    if (maxCap > 0 && calculated > maxCap) {
      calculated = maxCap;
    }
    calculated =
        (calculated.clamp(0.0, eligibleSubtotal).clamp(0.0, subtotal) * 100)
            .roundToDouble() /
        100;
    return OfferDiscountPreview(eligible: true, discount: calculated);
  }

  factory CafeOffer.fromJson(Map<String, dynamic> json) {
    OfferDiscountType parseDiscountType(String? val) {
      if (val == 'freeItem' || val == 'free') return OfferDiscountType.freeItem;
      if (val == 'fixed' || val == 'fixedAmount') return OfferDiscountType.fixedAmount;
      return OfferDiscountType.percentage;
    }

    OfferScope parseScope(String? value) => switch (value) {
      'entireMenu' || 'entire_menu' || 'wholeMenu' => OfferScope.entireMenu,
      'specificCategory' || 'specific_category' => OfferScope.specificCategory,
      'specificProduct' || 'specific_product' => OfferScope.specificProduct,
      _ => OfferScope.unspecified,
    };

    OfferTargetAudience parseAudience(String? value) => switch (value) {
      'allCustomers' || 'all_customers' || 'all' => OfferTargetAudience.allCustomers,
      'loyalOnly' || 'loyal_only' => OfferTargetAudience.loyalOnly,
      'newCustomersOnly' || 'new_customers_only' => OfferTargetAudience.newCustomersOnly,
      _ => OfferTargetAudience.unspecified,
    };

    return CafeOffer(
      id: json['id']?.toString() ?? '',
      cafeId: json['cafeId']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      titleEn: json['titleEn']?.toString(),
      description: json['description']?.toString() ?? json['desc']?.toString() ?? '',
      descriptionEn: json['descriptionEn']?.toString() ?? json['detailEn']?.toString(),
      code: json['code']?.toString(),
      requiredCups: int.tryParse(json['requiredCups']?.toString() ?? '') ?? 0,
      discountType: parseDiscountType(json['discountType']?.toString()),
      discountValue: double.tryParse(json['discountValue']?.toString() ?? '') ?? 0.0,
      scope: parseScope(json['scope']?.toString()),
      targetCategory: json['targetCategory']?.toString(),
      targetProductId: json['targetProductId']?.toString(),
      targetProductName: json['targetProductName']?.toString(),
      targetAudience: parseAudience(json['targetAudience']?.toString()),
      minOrder: (json['minOrder'] as num?)?.toDouble() ?? 0.0,
      maxCap: (json['maxCap'] as num?)?.toDouble() ?? 0.0,
      validFrom: json['validFrom']?.toString() ?? '',
      validUntil: json['validUntil']?.toString() ?? '',
      maxPerUser: (json['maxPerUser'] as num?)?.toInt() ?? 1,
      isActive: json['isActive'] == null ? true : (json['isActive'] == true || json['isActive'] == 1 || json['isActive'] == 'true'),
      createdAt: json['createdAt'] != null ? DateTime.tryParse(json['createdAt'].toString()) ?? DateTime.now() : DateTime.now(),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'cafeId': cafeId,
    'title': title,
    if (titleEn != null) 'titleEn': titleEn,
    'description': description,
    if (descriptionEn != null) 'descriptionEn': descriptionEn,
    'code': code,
    'requiredCups': requiredCups,
    'discountType': discountType.name,
    'discountValue': discountValue,
    'scope': scope.name,
    'targetCategory': targetCategory,
    'targetProductId': targetProductId,
    'targetProductName': targetProductName,
    'targetAudience': targetAudience.name,
    'minOrder': minOrder,
    'maxCap': maxCap,
    'validFrom': validFrom,
    'validUntil': validUntil,
    'maxPerUser': maxPerUser,
    'isActive': isActive,
    'createdAt': createdAt.toIso8601String(),
  };

  CafeOffer copyWith({
    String? id,
    String? cafeId,
    String? title,
    String? titleEn,
    String? description,
    String? descriptionEn,
    int? requiredCups,
    OfferDiscountType? discountType,
    double? discountValue,
    OfferScope? scope,
    String? targetCategory,
    String? targetProductId,
    String? targetProductName,
    OfferTargetAudience? targetAudience,
    bool? isActive,
    DateTime? createdAt,
  }) {
    return CafeOffer(
      id: id ?? this.id,
      cafeId: cafeId ?? this.cafeId,
      title: title ?? this.title,
      titleEn: titleEn ?? this.titleEn,
      description: description ?? this.description,
      descriptionEn: descriptionEn ?? this.descriptionEn,
      code: code,
      requiredCups: requiredCups ?? this.requiredCups,
      discountType: discountType ?? this.discountType,
      discountValue: discountValue ?? this.discountValue,
      scope: scope ?? this.scope,
      targetCategory: targetCategory ?? this.targetCategory,
      targetProductId: targetProductId ?? this.targetProductId,
      targetProductName: targetProductName ?? this.targetProductName,
      targetAudience: targetAudience ?? this.targetAudience,
      isActive: isActive ?? this.isActive,
      createdAt: createdAt ?? this.createdAt,
    );
  }
}
