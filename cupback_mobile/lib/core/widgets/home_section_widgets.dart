import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../models/cafe.dart';
import '../models/order_model.dart';
import '../models/product.dart';
import '../theme/app_colors.dart';
import '../theme/app_palette.dart';
import '../theme/app_theme.dart';
import 'cached_network_image_view.dart';
import 'pressable_scale.dart';

class QuickReorderCandidate {
  final Cafe cafe;
  final Product product;
  final String? selectedSize;
  final String? selectedSweetness;

  const QuickReorderCandidate({
    required this.cafe,
    required this.product,
    this.selectedSize,
    this.selectedSweetness,
  });

  /// Resolves the customer's most recent available drink purely from already-loaded
  /// local order history & cafe menus (zero extra backend queries or AWS load).
  static QuickReorderCandidate? resolve({
    required List<OrderModel> orderHistory,
    required List<Cafe> cafes,
  }) {
    if (orderHistory.isEmpty || cafes.isEmpty) return null;

    for (final order in orderHistory) {
      if (order.isRejected || order.isCancelled || order.items.isEmpty) {
        continue;
      }
      final cafe = cafes.where((c) => c.id == order.cafeId).firstOrNull ??
          cafes.where((c) => c.name == order.cafeName).firstOrNull;
      if (cafe == null || !cafe.isOpen) continue;

      for (final item in order.items) {
        if (item.isFreeReward) continue;
        final liveProduct = cafe.menu
                .where((p) => p.id == item.product.id && p.isAvailable)
                .firstOrNull ??
            cafe.menu
                .where((p) => p.name == item.product.name && p.isAvailable)
                .firstOrNull;
        if (liveProduct != null) {
          return QuickReorderCandidate(
            cafe: cafe,
            product: liveProduct,
            selectedSize: item.selectedSize,
            selectedSweetness: item.selectedSweetness,
          );
        }
      }
    }
    return null;
  }
}

class QuickAddAnimatedButton extends StatefulWidget {
  final VoidCallback onAdd;
  final double size;

  const QuickAddAnimatedButton({
    super.key,
    required this.onAdd,
    this.size = 36,
  });

  @override
  State<QuickAddAnimatedButton> createState() => _QuickAddAnimatedButtonState();
}

class _QuickAddAnimatedButtonState extends State<QuickAddAnimatedButton> {
  bool _addedRecently = false;
  Timer? _resetTimer;

  void _handleTap() {
    HapticFeedback.lightImpact();
    widget.onAdd();
    _resetTimer?.cancel();
    setState(() => _addedRecently = true);
    _resetTimer = Timer(const Duration(milliseconds: 950), () {
      if (mounted) {
        setState(() => _addedRecently = false);
      }
    });
  }

  @override
  void dispose() {
    _resetTimer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return PressableScale(
      scaleFactor: 0.88,
      enableHaptic: false,
      onTap: _handleTap,
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 220),
        curve: Curves.easeOutCubic,
        width: widget.size,
        height: widget.size,
        decoration: BoxDecoration(
          color: _addedRecently ? AppColors.success : context.appPalette.primary,
          shape: BoxShape.circle,
          boxShadow: [
            BoxShadow(
              color: (_addedRecently
                      ? AppColors.success
                      : context.appPalette.textMain)
                  .withValues(alpha: 0.24),
              blurRadius: 8,
              offset: const Offset(0, 3),
            ),
          ],
        ),
        child: AnimatedSwitcher(
          duration: const Duration(milliseconds: 200),
          transitionBuilder: (child, anim) =>
              ScaleTransition(scale: anim, child: child),
          child: Icon(
            _addedRecently ? Icons.check_rounded : Icons.add_rounded,
            key: ValueKey<bool>(_addedRecently),
            color: Colors.white,
            size: 20,
          ),
        ),
      ),
    );
  }
}

class QuickReorderCard extends StatelessWidget {
  final QuickReorderCandidate candidate;
  final String sectionTitle;
  final bool isArabic;
  final VoidCallback onReorder;
  final VoidCallback onOpenProduct;

  const QuickReorderCard({
    super.key,
    required this.candidate,
    required this.sectionTitle,
    required this.isArabic,
    required this.onReorder,
    required this.onOpenProduct,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.appPalette;
    final product = candidate.product;
    final cafe = candidate.cafe;
    final displayName =
        isArabic ? product.name : (product.nameEn.isNotEmpty ? product.nameEn : product.name);
    final displayCafe =
        isArabic ? cafe.name : (cafe.nameEn.isNotEmpty ? cafe.nameEn : cafe.name);

    return PressableScale(
      onTap: onOpenProduct,
      child: Container(
        padding: const EdgeInsets.all(13),
        decoration: BoxDecoration(
          gradient: LinearGradient(
            colors: [
              palette.surface,
              palette.surfaceAlt.withValues(alpha: 0.65),
            ],
            begin: AlignmentDirectional.topStart,
            end: AlignmentDirectional.bottomEnd,
          ),
          borderRadius: BorderRadius.circular(20),
          border: Border.all(
            color: palette.primary.withValues(alpha: 0.22),
            width: 1.1,
          ),
          boxShadow: AppDecorations.softCardShadow,
        ),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(14),
              child: SizedBox(
                width: 56,
                height: 56,
                child: product.image != null && product.image!.isNotEmpty
                    ? CachedAppImage(
                        imageUrl: product.image!,
                        fit: BoxFit.cover,
                        fallbackBuilder: (_) => Container(
                          color: palette.surfaceAlt,
                          child: Icon(
                            Icons.local_cafe_rounded,
                            color: palette.primary,
                          ),
                        ),
                      )
                    : Container(
                        color: palette.surfaceAlt,
                        child: Icon(
                          Icons.local_cafe_rounded,
                          color: palette.primary,
                        ),
                      ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        Icons.bolt_rounded,
                        size: 13,
                        color: palette.secondary,
                      ),
                      const SizedBox(width: 3),
                      Expanded(
                        child: Text(
                          sectionTitle,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w800,
                            color: palette.secondary,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    displayName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w900,
                      color: palette.textMain,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '$displayCafe • ${product.discountedPrice.toStringAsFixed(0)} ${isArabic ? 'ج.م' : 'EGP'}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: palette.textMuted,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            QuickAddAnimatedButton(onAdd: onReorder, size: 38),
          ],
        ),
      ),
    );
  }
}

class VisualLoyaltyStampCard extends StatelessWidget {
  final Cafe cafe;
  final int orderCount;
  final int remainingOrders;
  final String? sectionTitle;
  final bool isArabic;
  final VoidCallback onTap;

  const VisualLoyaltyStampCard({
    super.key,
    required this.cafe,
    required this.orderCount,
    required this.remainingOrders,
    this.sectionTitle,
    required this.isArabic,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.appPalette;
    final threshold =
        cafe.requiredOrdersForReward > 0 ? cafe.requiredOrdersForReward : 6;
    final progress = (orderCount % threshold).clamp(0, threshold);
    final ratio = (progress / threshold).clamp(0.0, 1.0);
    final stampSlots = threshold.clamp(2, 8);
    final filledStamps = ((progress / threshold) * stampSlots).round().clamp(0, stampSlots);

    final subtitleText = remainingOrders <= 1
        ? (isArabic
            ? 'كوب واحد متبقي لتحصل على مكافأة المقهى المجانية!'
            : 'Just 1 cup left to unlock your free reward!')
        : (isArabic
            ? 'متبقي $remainingOrders أكواب على مكافأتك القادمة'
            : '$remainingOrders cups left until your free reward');

    return PressableScale(
      onTap: onTap,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(15),
        decoration: BoxDecoration(
          color: palette.surface,
          borderRadius: BorderRadius.circular(22),
          border: Border.all(color: palette.border),
          boxShadow: AppDecorations.softCardShadow,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  width: 38,
                  height: 38,
                  decoration: BoxDecoration(
                    color: palette.secondary.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Icon(
                    Icons.card_giftcard_rounded,
                    color: palette.secondary,
                    size: 20,
                  ),
                ),
                const SizedBox(width: 11),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (sectionTitle != null && sectionTitle!.trim().isNotEmpty)
                        Text(
                          sectionTitle!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                            color: palette.secondary,
                          ),
                        ),
                      Text(
                        isArabic
                            ? 'مكافأتك قربت في ${cafe.name}'
                            : 'Close to a reward at ${cafe.nameEn.isNotEmpty ? cafe.nameEn : cafe.name}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w900,
                          color: palette.textMain,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                  decoration: BoxDecoration(
                    color: palette.primary.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(99),
                  ),
                  child: Text(
                    isArabic ? '$progress من $threshold' : '$progress / $threshold',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w900,
                      color: palette.primary,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 11),
            Row(
              children: List.generate(stampSlots, (idx) {
                final filled = idx < filledStamps;
                return Expanded(
                  child: AnimatedContainer(
                    duration: Duration(milliseconds: 220 + (idx * 35)),
                    curve: Curves.easeOutCubic,
                    height: 8,
                    margin: EdgeInsetsDirectional.only(
                      end: idx == stampSlots - 1 ? 0 : 5,
                    ),
                    decoration: BoxDecoration(
                      color: filled
                          ? palette.secondary
                          : palette.surfaceAlt,
                      borderRadius: BorderRadius.circular(99),
                      border: Border.all(
                        color: filled ? palette.secondary : palette.border,
                        width: 0.8,
                      ),
                    ),
                  ),
                );
              }),
            ),
            const SizedBox(height: 8),
            TweenAnimationBuilder<double>(
              tween: Tween<double>(begin: 0, end: ratio),
              duration: const Duration(milliseconds: 450),
              curve: Curves.easeOutCubic,
              builder: (context, _, _) => Text(
                subtitleText,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: palette.textMuted,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
