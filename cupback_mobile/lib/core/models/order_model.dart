import 'cart_item.dart';
import 'product.dart';

enum OrderStatus { received, preparing, ready, completed }

class OrderModel {
  final String id;
  final String cafeId;
  final String cafeName;
  final String customerName;
  final String customerPhone;
  final String? customerNotes;
  final List<CartItem> items;
  final double subtotal;
  final double serviceCharge;
  final double vatAmount;
  final double discount;
  final double total;
  final String? discountReason;
  final String? discountedItemName;
  final String? offerCode;
  final String orderType; // Pickup, Dine-in, Delivery
  final String paymentMethod; // Cash on delivery
  OrderStatus status;
  final DateTime createdAt;
  final String? backendState;
  final String? backendStatus;
  int estimatedMinutesRemaining;
  bool hasBeenRated;

  OrderModel({
    required this.id,
    required this.cafeId,
    required this.cafeName,
    this.customerName = 'عميل CupBack',
    this.customerPhone = '01012345678',
    this.customerNotes,
    required this.items,
    required this.subtotal,
    this.serviceCharge = 0.0,
    this.vatAmount = 0.0,
    this.discount = 0.0,
    required this.total,
    this.discountReason,
    this.discountedItemName,
    this.offerCode,
    required this.orderType,
    this.paymentMethod = 'كاش عند الاستلام',
    this.status = OrderStatus.preparing,
    required this.createdAt,
    this.backendState,
    this.backendStatus,
    this.estimatedMinutesRemaining = 12,
    this.hasBeenRated = false,
  });

  bool get isTerminal {
    final normalizedState = backendState?.trim().toLowerCase();
    final normalizedStatus = backendStatus?.trim();
    return status == OrderStatus.completed ||
        const {
          'done',
          'completed',
          'rejected',
          'cancelled',
        }.contains(normalizedState) ||
        const {'مكتمل', 'مرفوض', 'ملغي'}.contains(normalizedStatus);
  }

  bool get isRejected =>
      backendState?.trim().toLowerCase() == 'rejected' ||
      backendStatus?.trim() == 'مرفوض';

  bool get isCancelled =>
      backendState?.trim().toLowerCase() == 'cancelled' ||
      backendStatus?.trim() == 'ملغي';

  static OrderStatus? statusFromLiveEvent({String? state, String? status}) {
    final normalizedState = state?.trim().toLowerCase();
    switch (normalizedState) {
      case 'new':
      case 'received':
        return OrderStatus.received;
      case 'preparing':
        return OrderStatus.preparing;
      case 'ready':
        return OrderStatus.ready;
      case 'done':
      case 'completed':
        return OrderStatus.completed;
    }

    final normalizedStatus = status?.toLowerCase() ?? '';
    if (normalizedStatus.contains('جديد') ||
        normalizedStatus.contains('استلام') ||
        normalizedStatus.contains('received')) {
      return OrderStatus.received;
    }
    if (normalizedStatus.contains('تحضير') ||
        normalizedStatus.contains('prepar')) {
      return OrderStatus.preparing;
    }
    if (normalizedStatus.contains('جاهز') ||
        normalizedStatus.contains('ready')) {
      return OrderStatus.ready;
    }
    if (normalizedStatus.contains('مكتمل') ||
        normalizedStatus.contains('completed')) {
      return OrderStatus.completed;
    }
    return null;
  }

  OrderModel copyWith({
    String? id,
    String? cafeId,
    String? cafeName,
    String? customerName,
    String? customerPhone,
    String? customerNotes,
    List<CartItem>? items,
    double? subtotal,
    double? serviceCharge,
    double? vatAmount,
    double? discount,
    double? total,
    String? discountReason,
    String? discountedItemName,
    String? offerCode,
    String? orderType,
    String? paymentMethod,
    OrderStatus? status,
    DateTime? createdAt,
    String? backendState,
    String? backendStatus,
    int? estimatedMinutesRemaining,
    bool? hasBeenRated,
  }) {
    return OrderModel(
      id: id ?? this.id,
      cafeId: cafeId ?? this.cafeId,
      cafeName: cafeName ?? this.cafeName,
      customerName: customerName ?? this.customerName,
      customerPhone: customerPhone ?? this.customerPhone,
      customerNotes: customerNotes ?? this.customerNotes,
      items: items ?? this.items,
      subtotal: subtotal ?? this.subtotal,
      serviceCharge: serviceCharge ?? this.serviceCharge,
      vatAmount: vatAmount ?? this.vatAmount,
      discount: discount ?? this.discount,
      total: total ?? this.total,
      discountReason: discountReason ?? this.discountReason,
      discountedItemName: discountedItemName ?? this.discountedItemName,
      offerCode: offerCode ?? this.offerCode,
      orderType: orderType ?? this.orderType,
      paymentMethod: paymentMethod ?? this.paymentMethod,
      status: status ?? this.status,
      createdAt: createdAt ?? this.createdAt,
      backendState: backendState ?? this.backendState,
      backendStatus: backendStatus ?? this.backendStatus,
      estimatedMinutesRemaining:
          estimatedMinutesRemaining ?? this.estimatedMinutesRemaining,
      hasBeenRated: hasBeenRated ?? this.hasBeenRated,
    );
  }

  String get stateString {
    switch (status) {
      case OrderStatus.received:
        return 'new';
      case OrderStatus.preparing:
        return 'preparing';
      case OrderStatus.ready:
        return 'ready';
      case OrderStatus.completed:
        return 'done';
    }
  }

  String get statusTextAr {
    if (isRejected) return 'مرفوض';
    if (isCancelled) return 'ملغي';
    switch (status) {
      case OrderStatus.received:
        return 'تم استلام الطلب';
      case OrderStatus.preparing:
        return 'قيد التحضير في الكافيه';
      case OrderStatus.ready:
        return 'جاهز للاستلام';
      case OrderStatus.completed:
        return 'تم الاستلام بنجاح';
    }
  }

  String get statusTextEn {
    if (isRejected) return 'Rejected';
    if (isCancelled) return 'Cancelled';
    switch (status) {
      case OrderStatus.received:
        return 'Order Received';
      case OrderStatus.preparing:
        return 'Preparing in Café';
      case OrderStatus.ready:
        return 'Ready for Pickup';
      case OrderStatus.completed:
        return 'Completed';
    }
  }

  Map<String, dynamic> toJson() => {
    'id': id.startsWith('#') ? id : '#$id',
    'idempotencyKey': id.replaceFirst(RegExp(r'^#'), ''),
    'cafeId': cafeId,
    'cafeName': cafeName,
    'customer': customerName,
    'customerName': customerName,
    'customerPhone': customerPhone,
    'customerNotes': customerNotes,
    'itemsText': items
        .map((i) {
          final size = i.selectedSize != null ? ' (${i.selectedSize})' : '';
          return '${i.product.name} × ${i.quantity}$size';
        })
        .join('، '),
    'items': items
        .map(
          (i) => {
            'productId': i.product.id,
            'name': i.product.name,
            'nameEn': i.product.nameEn,
            'quantity': i.quantity,
            'unitPrice': i.unitPrice,
            'selectedSize': i.selectedSize,
            'selectedAddOns': i.selectedAddOns,
            'selectedSweetness': i.selectedSweetness,
            if (i.notes != null && i.notes!.trim().isNotEmpty)
              'notes': i.notes!.trim(),
          },
        )
        .toList(),
    'subtotal': subtotal,
    'serviceCharge': serviceCharge,
    'vatAmount': vatAmount,
    'discount': discount,
    'total': total,
    'amount': total,
    'discountReason': discountReason,
    'discountedItemName': discountedItemName,
    if (offerCode != null) 'offerCode': offerCode,
    'orderType': orderType,
    'paymentMethod': paymentMethod,
    'state': stateString,
    'status': statusTextAr,
    'createdAt': createdAt.toIso8601String(),
  };

  factory OrderModel.fromJson(Map<String, dynamic> json) {
    OrderStatus parsedStatus = OrderStatus.received;
    final stateStr = json['state']?.toString().toLowerCase();
    final statusStr = json['status']?.toString().toLowerCase();

    if (stateStr == 'new' ||
        statusStr?.contains('جديد') == true ||
        statusStr?.contains('استلام') == true) {
      parsedStatus = OrderStatus.received;
    } else if (stateStr == 'preparing' ||
        statusStr?.contains('تحضير') == true) {
      parsedStatus = OrderStatus.preparing;
    } else if (stateStr == 'ready' || statusStr?.contains('جاهز') == true) {
      parsedStatus = OrderStatus.ready;
    } else if (stateStr == 'done' ||
        stateStr == 'completed' ||
        statusStr?.contains('مكتمل') == true) {
      parsedStatus = OrderStatus.completed;
    }

    // Parse items if available
    List<CartItem> parsedItems = [];
    if (json['items'] is List) {
      for (final itemJson in json['items']) {
        if (itemJson is Map<String, dynamic>) {
          parsedItems.add(
            CartItem(
              product: Product(
                id:
                    itemJson['productId']?.toString() ??
                    'p_${DateTime.now().millisecondsSinceEpoch}',
                cafeId: json['cafeId']?.toString() ?? 'cafe_1',
                name: itemJson['name']?.toString() ?? 'مشروب',
                nameEn: itemJson['nameEn']?.toString() ?? 'Drink',
                description: '',
                price: (itemJson['unitPrice'] as num?)?.toDouble() ?? 50.0,
                category: 'قهوة',
              ),
              quantity: (itemJson['quantity'] as num?)?.toInt() ?? 1,
              selectedSize: itemJson['selectedSize']?.toString(),
              selectedAddOns: itemJson['selectedAddOns'] is List
                  ? (itemJson['selectedAddOns'] as List)
                        .map((e) => e.toString())
                        .toList()
                  : const [],
              selectedSweetness: itemJson['selectedSweetness']?.toString(),
              notes: itemJson['notes']?.toString(),
            ),
          );
        }
      }
    }

    if (parsedItems.isEmpty) {
      // Fallback single item from itemsText
      parsedItems.add(
        CartItem(
          product: Product(
            id: 'item_fallback',
            cafeId: json['cafeId']?.toString() ?? 'cafe_1',
            name:
                json['itemsText']?.toString() ??
                json['items']?.toString() ??
                'مشروب القهوة',
            nameEn: 'Coffee Drink',
            description: '',
            price:
                (json['amount'] as num?)?.toDouble() ??
                (json['total'] as num?)?.toDouble() ??
                75.0,
            category: 'قهوة',
          ),
          quantity: 1,
        ),
      );
    }

    DateTime created = DateTime.now();
    if (json['createdAt'] != null) {
      created =
          DateTime.tryParse(json['createdAt'].toString()) ?? DateTime.now();
    }

    final rawId =
        json['id']?.toString().replaceAll('#', '') ??
        '${1000 + DateTime.now().millisecond}';

    return OrderModel(
      id: rawId,
      cafeId: json['cafeId']?.toString() ?? 'cafe_1',
      cafeName: json['cafeName']?.toString() ?? 'مقهى الزيتون',
      customerName:
          json['customerName']?.toString() ??
          json['customer']?.toString() ??
          'عميل CupBack',
      customerPhone: json['customerPhone']?.toString() ?? '01012345678',
      customerNotes:
          json['customerNotes']?.toString() ?? json['notes']?.toString(),
      items: parsedItems,
      subtotal:
          (json['subtotal'] as num?)?.toDouble() ??
          (json['amount'] as num?)?.toDouble() ??
          75.0,
      serviceCharge: (json['serviceCharge'] as num?)?.toDouble() ?? 0.0,
      vatAmount: (json['vatAmount'] as num?)?.toDouble() ?? 0.0,
      discount: (json['discount'] as num?)?.toDouble() ?? 0.0,
      total:
          (json['amount'] as num?)?.toDouble() ??
          (json['total'] as num?)?.toDouble() ??
          75.0,
      discountReason: json['discountReason']?.toString(),
      orderType: json['orderType']?.toString() ?? 'استلام من الفرع',
      paymentMethod: json['paymentMethod']?.toString() ?? 'كاش عند الاستلام',
      status: parsedStatus,
      createdAt: created,
      backendState: json['state']?.toString(),
      backendStatus: json['status']?.toString(),
    );
  }
}
