class ProductOption {
  final String name;
  final String nameEn;
  final double extraPrice;

  const ProductOption({
    required this.name,
    required this.nameEn,
    this.extraPrice = 0.0,
  });

  Map<String, dynamic> toJson() => {
    'name': name,
    'nameEn': nameEn,
    'extraPrice': extraPrice,
  };

  factory ProductOption.fromJson(Map<String, dynamic> json) => ProductOption(
    name: json['name']?.toString() ?? '',
    nameEn: json['nameEn']?.toString() ?? json['name']?.toString() ?? '',
    extraPrice: (json['extraPrice'] as num?)?.toDouble() ?? 0.0,
  );
}

class Product {
  final String id;
  final String cafeId;
  final String name;
  final String nameEn;
  final String description;
  final String descriptionEn;
  final double price;
  final bool productDiscountActive;
  final String productDiscountType;
  final double productDiscountValue;
  final String productDiscountStartsAt;
  final String productDiscountEndsAt;
  final String category;
  final String categoryEn;
  final String? image;
  final int stamps;
  final String calories;
  final String prepTime;
  final bool isAvailable;
  final String customColor;
  final String customFont;
  final String customBadge;
  final String customBadgeEn;
  final String customBadgeColor;
  final bool cardBorderHighlight;
  final bool hasSizes;
  final bool hasSugarOptions;
  final bool hasMilkOptions;
  final bool hasExtras;
  final List<ProductOption> sizeOptions;
  final List<ProductOption> milkOptions;
  final List<ProductOption> addOnOptions;
  final List<String> sweetnessOptions;
  final List<String> sweetnessOptionsEn;
  final List<double> sweetnessOptionPrices;

  const Product({
    required this.id,
    required this.cafeId,
    required this.name,
    required this.nameEn,
    required this.description,
    this.descriptionEn = '',
    required this.price,
    this.productDiscountActive = false,
    this.productDiscountType = 'percentage',
    this.productDiscountValue = 0,
    this.productDiscountStartsAt = '',
    this.productDiscountEndsAt = '',
    required this.category,
    this.categoryEn = '',
    this.image,
    this.stamps = 1,
    this.calories = '',
    this.prepTime = '5-8 دقائق',
    this.isAvailable = true,
    this.customColor = '',
    this.customFont = 'default',
    this.customBadge = '',
    this.customBadgeEn = '',
    this.customBadgeColor = '#b96d3c',
    this.cardBorderHighlight = false,
    this.hasSizes = true,
    this.hasSugarOptions = true,
    this.hasMilkOptions = false,
    this.hasExtras = true,
    this.milkOptions = const [],
    this.sizeOptions = const [
      ProductOption(name: 'سنجل (Single)', nameEn: 'Single', extraPrice: 0.0),
      ProductOption(
        name: 'دبل شوت (Double Shot)',
        nameEn: 'Double Shot',
        extraPrice: 15.0,
      ),
      ProductOption(
        name: 'حجم كبير (Large Size)',
        nameEn: 'Large Size',
        extraPrice: 25.0,
      ),
    ],
    this.addOnOptions = const [
      ProductOption(name: 'زيادة ثلج', nameEn: 'Extra Ice', extraPrice: 0.0),
      ProductOption(name: 'ثلج خفيف', nameEn: 'Less Ice', extraPrice: 0.0),
      ProductOption(
        name: 'شوت إسبريسو إضافي',
        nameEn: 'Extra Espresso Shot',
        extraPrice: 15.0,
      ),
      ProductOption(
        name: 'حليب شوفان بديل',
        nameEn: 'Oat Milk Alternative',
        extraPrice: 20.0,
      ),
      ProductOption(
        name: 'صوص كراميل أو شوكولاتة',
        nameEn: 'Caramel/Choco Drizzle',
        extraPrice: 10.0,
      ),
      ProductOption(
        name: 'نكهة فانيليا فرنسية',
        nameEn: 'Vanilla Syrup',
        extraPrice: 10.0,
      ),
    ],
    this.sweetnessOptions = const [
      'سكر مظبوط (Normal)',
      'سكر خفيف (Less Sweet)',
      'بدون سكر (No Sugar)',
      'سكر زيادة (Extra Sweet)',
    ],
    this.sweetnessOptionsEn = const [],
    this.sweetnessOptionPrices = const [],
  });

  String localizedName(bool isArabic) =>
      (!isArabic && nameEn.trim().isNotEmpty) ? nameEn.trim() : name;

  String localizedDescription(bool isArabic) =>
      (!isArabic && descriptionEn.trim().isNotEmpty)
          ? descriptionEn.trim()
          : description;

  String localizedCategory(bool isArabic) =>
      (!isArabic && categoryEn.trim().isNotEmpty)
          ? categoryEn.trim()
          : category;

  String localizedPrepTime(bool isArabic) {
    final clean = prepTime.trim();
    if (clean.isEmpty) return isArabic ? '5-8 دقائق' : '5-8 min';
    if (isArabic) return clean;
    return clean
        .replaceAll(RegExp(r'دقائق|دقيقة'), 'min')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
  }

  static String formatPrice(double value) {
    final rounded = (value * 100).round() / 100;
    if (rounded % 1 == 0) return rounded.toStringAsFixed(0);
    final two = rounded.toStringAsFixed(2);
    return two.endsWith('0') ? two.substring(0, two.length - 1) : two;
  }

  static String cleanOptionLabel(String label, double extraPrice) {
    final trimmed = label.trim();
    if (trimmed.isEmpty || extraPrice <= 0) return trimmed;
    final stripped = trimmed.replaceAll(
      RegExp(
        r'\s*\(\s*\+?\s*\d+(?:\.\d+)?\s*(?:ج\.?م\.?|EGP|جنيه)\s*\)\s*$',
        caseSensitive: false,
      ),
      '',
    ).trim();
    return stripped.isNotEmpty ? stripped : trimmed;
  }

  bool get hasActiveProductDiscount {
    if (!productDiscountActive || productDiscountValue <= 0) return false;
    final nowCairo = DateTime.now().toUtc().add(const Duration(hours: 2));
    final today = '${nowCairo.year.toString().padLeft(4, '0')}-${nowCairo.month.toString().padLeft(2, '0')}-${nowCairo.day.toString().padLeft(2, '0')}';
    return (productDiscountStartsAt.isEmpty || productDiscountStartsAt.compareTo(today) <= 0)
        && (productDiscountEndsAt.isEmpty || productDiscountEndsAt.compareTo(today) >= 0);
  }

  double get discountedPrice {
    if (!hasActiveProductDiscount) return price;
    final discount = productDiscountType == 'percentage'
        ? price * productDiscountValue.clamp(0, 100) / 100
        : productDiscountValue;
    return (price - discount).clamp(0, price);
  }

  double priceForSize(ProductOption size) {
    final listPrice = price + size.extraPrice;
    if (!hasActiveProductDiscount) return listPrice;
    final discount = productDiscountType == 'percentage'
        ? listPrice * productDiscountValue.clamp(0, 100) / 100
        : productDiscountValue;
    return (listPrice - discount).clamp(0, listPrice);
  }

  Product copyWith({
    String? id,
    String? cafeId,
    String? name,
    String? nameEn,
    String? description,
    String? descriptionEn,
    double? price,
    bool? productDiscountActive,
    String? productDiscountType,
    double? productDiscountValue,
    String? productDiscountStartsAt,
    String? productDiscountEndsAt,
    String? category,
    String? categoryEn,
    String? image,
    int? stamps,
    String? calories,
    String? prepTime,
    bool? isAvailable,
    String? customColor,
    String? customFont,
    String? customBadge,
    String? customBadgeEn,
    String? customBadgeColor,
    bool? cardBorderHighlight,
    bool? hasSizes,
    bool? hasSugarOptions,
    bool? hasMilkOptions,
    bool? hasExtras,
    List<ProductOption>? sizeOptions,
    List<ProductOption>? milkOptions,
    List<ProductOption>? addOnOptions,
    List<String>? sweetnessOptions,
    List<String>? sweetnessOptionsEn,
    List<double>? sweetnessOptionPrices,
  }) {
    return Product(
      id: id ?? this.id,
      cafeId: cafeId ?? this.cafeId,
      name: name ?? this.name,
      nameEn: nameEn ?? this.nameEn,
      description: description ?? this.description,
      descriptionEn: descriptionEn ?? this.descriptionEn,
      price: price ?? this.price,
      productDiscountActive: productDiscountActive ?? this.productDiscountActive,
      productDiscountType: productDiscountType ?? this.productDiscountType,
      productDiscountValue: productDiscountValue ?? this.productDiscountValue,
      productDiscountStartsAt: productDiscountStartsAt ?? this.productDiscountStartsAt,
      productDiscountEndsAt: productDiscountEndsAt ?? this.productDiscountEndsAt,
      category: category ?? this.category,
      categoryEn: categoryEn ?? this.categoryEn,
      image: image ?? this.image,
      stamps: stamps ?? this.stamps,
      calories: calories ?? this.calories,
      prepTime: prepTime ?? this.prepTime,
      isAvailable: isAvailable ?? this.isAvailable,
      customColor: customColor ?? this.customColor,
      customFont: customFont ?? this.customFont,
      customBadge: customBadge ?? this.customBadge,
      customBadgeEn: customBadgeEn ?? this.customBadgeEn,
      customBadgeColor: customBadgeColor ?? this.customBadgeColor,
      cardBorderHighlight: cardBorderHighlight ?? this.cardBorderHighlight,
      hasSizes: hasSizes ?? this.hasSizes,
      hasSugarOptions: hasSugarOptions ?? this.hasSugarOptions,
      hasMilkOptions: hasMilkOptions ?? this.hasMilkOptions,
      hasExtras: hasExtras ?? this.hasExtras,
      sizeOptions: sizeOptions ?? this.sizeOptions,
      milkOptions: milkOptions ?? this.milkOptions,
      addOnOptions: addOnOptions ?? this.addOnOptions,
      sweetnessOptions: sweetnessOptions ?? this.sweetnessOptions,
      sweetnessOptionsEn: sweetnessOptionsEn ?? this.sweetnessOptionsEn,
      sweetnessOptionPrices:
          sweetnessOptionPrices ?? this.sweetnessOptionPrices,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'cafeId': cafeId,
    'name': name,
    'nameEn': nameEn,
    'desc': description,
    'descEn': descriptionEn,
    'description': description,
    'price': '${price.toStringAsFixed(0)} ج.م',
    'priceVal': price,
    'productDiscountActive': productDiscountActive,
    'productDiscountType': productDiscountType,
    'productDiscountValue': productDiscountValue,
    'productDiscountStartsAt': productDiscountStartsAt,
    'productDiscountEndsAt': productDiscountEndsAt,
    'category': category,
    'categoryEn': categoryEn,
    'image': image,
    'stamps': stamps,
    'calories': calories,
    'prepTime': prepTime,
    'stock': isAvailable,
    'isAvailable': isAvailable,
    'customColor': customColor,
    'customFont': customFont,
    'customBadge': customBadge,
    'customBadgeEn': customBadgeEn,
    'customBadgeColor': customBadgeColor,
    'cardBorderHighlight': cardBorderHighlight,
    'hasSizes': hasSizes,
    'hasSugarOptions': hasSugarOptions,
    'hasMilkOptions': hasMilkOptions,
    'hasExtras': hasExtras,
    'sizes': sizeOptions
        .map(
          (option) => {
            'name': option.name,
            'nameEn': option.nameEn,
            'price': price + option.extraPrice,
          },
        )
        .toList(),
    'sugarOptions': sweetnessOptions
        .asMap()
        .entries
        .map(
          (entry) => {
            'label': entry.value,
            'labelEn': entry.key < sweetnessOptionsEn.length
                ? sweetnessOptionsEn[entry.key]
                : entry.value,
            'price': entry.key < sweetnessOptionPrices.length
                ? sweetnessOptionPrices[entry.key]
                : 0,
          },
        )
        .toList(),
    'milkOptions': milkOptions
        .map(
          (option) => {
            'label': option.name,
            'labelEn': option.nameEn,
            'price': option.extraPrice,
          },
        )
        .toList(),
    'extras': addOnOptions
        .map(
          (option) => {
            'label': option.name,
            'labelEn': option.nameEn,
            'price': option.extraPrice,
          },
        )
        .toList(),
  };

  factory Product.fromJson(Map<String, dynamic> json) {
    double parsedPrice = 50.0;
    if (json['priceVal'] != null) {
      parsedPrice = (json['priceVal'] as num).toDouble();
    } else if (json['price'] != null) {
      final str = json['price'].toString().replaceAll(RegExp(r'[^0-9.]'), '');
      parsedPrice = double.tryParse(str) ?? 50.0;
    }

    final bool avail =
        json['isAvailable'] == true ||
        (json['isAvailable'] == null &&
            (json['stock'] == null || json['stock'] == true));

    final rawSizes = json['sizes'];
    final rawSizeOptions = rawSizes is List
        ? rawSizes.whereType<Map>().map((raw) => Map<String, dynamic>.from(raw)).toList()
        : <Map<String, dynamic>>[];
    rawSizeOptions.sort((a, b) {
      final aDefault = a['isDefault'] == true ? 1 : 0;
      final bDefault = b['isDefault'] == true ? 1 : 0;
      return bDefault.compareTo(aDefault);
    });
    final parsedSizes = rawSizes is List
        ? rawSizeOptions.map((item) {
            final total = (item['price'] as num?)?.toDouble();
            return ProductOption(
              name: item['name']?.toString() ?? '',
              nameEn:
                  item['nameEn']?.toString() ?? item['name']?.toString() ?? '',
              extraPrice: total == null
                  ? ((item['extraPrice'] as num?)?.toDouble() ?? 0)
                  : total - parsedPrice,
            );
          }).toList()
        : null;
    List<ProductOption>? parseOptions(dynamic raw) {
      if (raw is! List) return null;
      return raw.whereType<Map>().map((entry) {
        final item = Map<String, dynamic>.from(entry);
        return ProductOption(
          name: item['label']?.toString() ?? item['name']?.toString() ?? '',
          nameEn:
              item['labelEn']?.toString() ??
              item['nameEn']?.toString() ??
              item['label']?.toString() ??
              '',
          extraPrice:
              (item['price'] as num?)?.toDouble() ??
              (item['extraPrice'] as num?)?.toDouble() ??
              0,
        );
      }).toList();
    }

    final parsedSugar = json['sugarOptions'] is List
        ? (json['sugarOptions'] as List)
              .whereType<Map>()
              .map((entry) {
                final item = Map<String, dynamic>.from(entry);
                return item['label']?.toString() ??
                    item['name']?.toString() ??
                    '';
              })
              .where((value) => value.isNotEmpty)
              .toList()
        : null;
    final parsedSugarEn = json['sugarOptions'] is List
        ? (json['sugarOptions'] as List)
              .whereType<Map>()
              .map((entry) {
                final item = Map<String, dynamic>.from(entry);
                return item['labelEn']?.toString() ??
                    item['nameEn']?.toString() ??
                    item['label']?.toString() ??
                    '';
              })
              .where((value) => value.isNotEmpty)
              .toList()
        : null;
    final parsedSugarPrices = json['sugarOptions'] is List
        ? (json['sugarOptions'] as List).whereType<Map>().map((entry) {
            final item = Map<String, dynamic>.from(entry);
            return (item['price'] as num?)?.toDouble() ?? 0.0;
          }).toList()
        : null;
    final parsedMilk = parseOptions(json['milkOptions']) ?? <ProductOption>[];
    final parsedExtras = parseOptions(json['extras']);

    return Product(
      id: json['id']?.toString() ?? '',
      cafeId: json['cafeId']?.toString() ?? 'cafe_1',
      name: json['name']?.toString() ?? '',
      nameEn: json['nameEn']?.toString() ?? json['name']?.toString() ?? '',
      description:
          json['desc']?.toString() ?? json['description']?.toString() ?? '',
      descriptionEn:
          json['descEn']?.toString() ?? json['descriptionEn']?.toString() ?? '',
      price: parsedPrice,
      productDiscountActive: json['productDiscountActive'] == true,
      productDiscountType: json['productDiscountType']?.toString() ?? 'percentage',
      productDiscountValue: (json['productDiscountValue'] as num?)?.toDouble() ?? 0,
      productDiscountStartsAt: json['productDiscountStartsAt']?.toString() ?? '',
      productDiscountEndsAt: json['productDiscountEndsAt']?.toString() ?? '',
      category: json['category']?.toString() ?? 'قهوة ساخنة',
      categoryEn: json['categoryEn']?.toString() ?? '',
      image: json['image']?.toString(),
      stamps: json['stamps'] is int ? json['stamps'] : 1,
      calories: (json['calories']?.toString() ?? '').trim(),
      prepTime: json['prepTime']?.toString() ?? '5-8 دقائق',
      isAvailable: avail,
      customColor: json['customColor']?.toString() ?? '',
      customFont: json['customFont']?.toString() ?? 'default',
      customBadge: json['customBadge']?.toString() ?? '',
      customBadgeEn: json['customBadgeEn']?.toString() ?? '',
      customBadgeColor: json['customBadgeColor']?.toString() ?? '#b96d3c',
      cardBorderHighlight: json['cardBorderHighlight'] == true,
      hasSizes: json['hasSizes'] is bool ? json['hasSizes'] as bool : true,
      hasSugarOptions: json['hasSugarOptions'] is bool
          ? json['hasSugarOptions'] as bool
          : true,
      hasMilkOptions: json['hasMilkOptions'] == true,
      hasExtras: json['hasExtras'] is bool ? json['hasExtras'] as bool : true,
      sizeOptions: parsedSizes == null
          ? const [
              ProductOption(name: 'سنجل (Single)', nameEn: 'Single'),
              ProductOption(
                name: 'دبل شوت (Double Shot)',
                nameEn: 'Double Shot',
                extraPrice: 15,
              ),
              ProductOption(
                name: 'حجم كبير (Large Size)',
                nameEn: 'Large Size',
                extraPrice: 25,
              ),
            ]
          : parsedSizes,
      milkOptions: parsedMilk,
      sweetnessOptions: parsedSugar == null
          ? const [
              'سكر مظبوط (Normal)',
              'سكر خفيف (Less Sweet)',
              'بدون سكر (No Sugar)',
              'سكر زيادة (Extra Sweet)',
            ]
          : parsedSugar,
      sweetnessOptionsEn: parsedSugarEn ?? const [],
      sweetnessOptionPrices: parsedSugarPrices ?? const [],
      addOnOptions:
          parsedExtras ??
          parseOptions(json['addOnOptions']) ??
          const [
            ProductOption(name: 'زيادة ثلج', nameEn: 'Extra Ice'),
            ProductOption(
              name: 'شوت إسبريسو إضافي',
              nameEn: 'Extra Espresso Shot',
              extraPrice: 15,
            ),
          ],
    );
  }
}
