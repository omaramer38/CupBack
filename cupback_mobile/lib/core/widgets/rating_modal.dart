import 'package:flutter/material.dart';

import '../theme/app_palette.dart';
import '../state/app_state.dart';
import '../models/order_model.dart';
import 'pressable_scale.dart';

class RatingModal extends StatefulWidget {
  final OrderModel? order;
  final String? cafeId;
  final String? cafeName;
  final VoidCallback? onReviewSubmitted;

  const RatingModal({
    super.key,
    this.order,
    this.cafeId,
    this.cafeName,
    this.onReviewSubmitted,
  });

  static Future<void> show(
    BuildContext context,
    OrderModel order, {
    VoidCallback? onSubmitted,
  }) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) =>
          RatingModal(order: order, onReviewSubmitted: onSubmitted),
    );
  }

  static Future<void> showForCafe(
    BuildContext context, {
    required String cafeId,
    required String cafeName,
    VoidCallback? onSubmitted,
  }) {
    return showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => RatingModal(
        cafeId: cafeId,
        cafeName: cafeName,
        onReviewSubmitted: onSubmitted,
      ),
    );
  }

  @override
  State<RatingModal> createState() => _RatingModalState();
}

class _RatingModalState extends State<RatingModal> {
  double _selectedRating = 5.0;
  final Set<String> _selectedTags = {'☕ قهوة مظبوطة', '⚡ سرعة استلام'};
  final _commentController = TextEditingController();
  bool _isSubmitting = false;

  final List<String> _quickTagsAr = [
    '☕ قهوة مظبوطة',
    '⚡ سرعة استلام',
    '👨‍🍳 باريستا محترف',
    '📦 تغليف ممتاز',
    '🥐 طازج ولذيذ',
    '🤍 تعامل راقي',
  ];

  @override
  void dispose() {
    _commentController.dispose();
    super.dispose();
  }

  String _getRatingFeedbackText(double rating, bool isArabic) {
    if (rating >= 5.0)
      return isArabic
          ? 'تجربة استثنائية وممتازة! 🌟'
          : 'Exceptional experience! 🌟';
    if (rating >= 4.0)
      return isArabic ? 'تجربة رائعة جداً! 😊' : 'Very good experience! 😊';
    if (rating >= 3.0)
      return isArabic
          ? 'جيد، ولديهم مساحة للتحسين 🙂'
          : 'Good, some room to improve 🙂';
    if (rating >= 2.0)
      return isArabic ? 'أقل من المتوقع 😐' : 'Below expectations 😐';
    return isArabic ? 'تجربة غير مرضية 😞' : 'Unsatisfactory 😞';
  }

  Future<void> _submitReview(AppState appState) async {
    if (_isSubmitting) return;
    final isArabic = appState.strings.isArabic;

    if (!appState.isCustomer) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            isArabic
                ? 'سجّل الدخول بحسابك لتتمكن من إضافة تقييم موثق.'
                : 'Sign in with your account to submit a verified review.',
          ),
        ),
      );
      return;
    }

    final commentText = _commentController.text.trim();
    final targetCafeId = widget.order?.cafeId ?? widget.cafeId ?? '';
    final targetCafeName = widget.order?.cafeName ??
        widget.cafeName ??
        (isArabic ? 'الكافيه' : 'Café');
    final resolvedOrder =
        widget.order ?? appState.latestReviewableOrderForCafe(targetCafeId);
    final targetOrderId = resolvedOrder?.id.trim() ?? '';

    if (targetOrderId.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            appState.hasCompletedOrderForCafe(targetCafeId)
                ? (isArabic
                      ? 'تم تقييم جميع طلباتك المكتملة من هذا الكافيه مسبقاً ✓'
                      : 'All completed orders at this café have already been reviewed ✓')
                : (isArabic
                      ? 'يمكنك التقييم بعد استلام طلب مكتمل واحد على الأقل.'
                      : 'Complete at least one order first to submit a verified review.'),
          ),
        ),
      );
      return;
    }

    setState(() => _isSubmitting = true);

    final submitted = await appState.addCafeReview(
      cafeId: targetCafeId,
      orderId: targetOrderId,
      rating: _selectedRating,
      comment: commentText,
      orderCustomerPhone: resolvedOrder?.customerPhone,
      tags: _selectedTags.toList(),
    );
    if (!mounted) return;
    setState(() => _isSubmitting = false);
    if (!submitted) {
      final serverMsg = appState.lastBackendError;
      final fallback = isArabic
          ? 'تعذر حفظ التقييم الآن. يمكنك التقييم بعد إتمام طلب واحد على الأقل.'
          : 'Could not save review right now. Complete at least one order first.';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            (serverMsg != null && serverMsg.trim().isNotEmpty)
                ? serverMsg
                : fallback,
          ),
        ),
      );
      return;
    }

    if (resolvedOrder != null) {
      resolvedOrder.hasBeenRated = true;
    }

    Navigator.pop(context);

    if (widget.onReviewSubmitted != null) {
      widget.onReviewSubmitted!();
    }

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Row(
          children: [
            const Icon(Icons.stars_rounded, color: Color(0xFFF59E0B), size: 22),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                isArabic
                    ? 'شكراً لمشاركتك! تم إضافة تقييمك لكافيه $targetCafeName بنجاح ⭐'
                    : 'Thank you! Your review for $targetCafeName was submitted ⭐',
                style: const TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: 13,
                ),
              ),
            ),
          ],
        ),
        backgroundColor: context.appPalette.primary,
        duration: const Duration(seconds: 3),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final isArabic = appState.strings.isArabic;

    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: Container(
        decoration: BoxDecoration(
          color: context.appPalette.surface,
          borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
        ),
        padding: const EdgeInsets.fromLTRB(22, 16, 22, 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Handle bar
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

            // Cafe Logo & Title
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: context.appPalette.surfaceAlt,
                    shape: BoxShape.circle,
                    border: Border.all(color: context.appPalette.border),
                  ),
                  child: Icon(
                    Icons.coffee_rounded,
                    color: context.appPalette.secondary,
                    size: 22,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isArabic
                            ? 'كيف كانت تجربتك؟ ☕'
                            : 'How was your order? ☕',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w900,
                          color: context.appPalette.textMain,
                        ),
                      ),
                      Text(
                        '${widget.order?.cafeName ?? widget.cafeName ?? 'الكافيه'}${widget.order != null ? ' • طلب #${widget.order!.id}' : ''}',
                        style: TextStyle(
                          fontSize: 12,
                          color: context.appPalette.textMuted,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),

            const SizedBox(height: 20),

            // 5 Animated Interactive Stars
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: List.generate(5, (index) {
                final starScore = index + 1.0;
                final isSelected = starScore <= _selectedRating;

                return PressableScale(
                  scaleFactor: 0.82,
                  onTap: () {
                    setState(() {
                      _selectedRating = starScore;
                    });
                  },
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 5),
                    child: Icon(
                      isSelected
                          ? Icons.star_rounded
                          : Icons.star_outline_rounded,
                      size: 38,
                      color: isSelected
                          ? const Color(0xFFF59E0B)
                          : context.appPalette.border,
                    ),
                  ),
                );
              }),
            ),

            const SizedBox(height: 8),

            // Rating description
            Text(
              _getRatingFeedbackText(_selectedRating, isArabic),
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.bold,
                color: context.appPalette.secondary,
              ),
            ),

            const SizedBox(height: 18),

            // Quick Tags Selector
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: Text(
                isArabic ? 'ما أكثر ما نال إعجابك؟' : 'What did you like most?',
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.bold,
                  color: context.appPalette.textMain,
                ),
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: _quickTagsAr.map((tag) {
                final isChecked = _selectedTags.contains(tag);
                return PressableScale(
                  scaleFactor: 0.94,
                  onTap: () {
                    setState(() {
                      if (isChecked) {
                        _selectedTags.remove(tag);
                      } else {
                        _selectedTags.add(tag);
                      }
                    });
                  },
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: isChecked
                          ? context.appPalette.textMain
                          : context.appPalette.surfaceAlt,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(
                        color: isChecked
                            ? context.appPalette.textMain
                            : context.appPalette.border,
                      ),
                    ),
                    child: Text(
                      tag,
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: isChecked
                            ? FontWeight.w800
                            : FontWeight.w600,
                        color: isChecked
                            ? Colors.white
                            : context.appPalette.textMain,
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),

            const SizedBox(height: 16),

            // Comment text field
            TextField(
              controller: _commentController,
              maxLines: 2,
              style: TextStyle(
                fontSize: 13,
                color: context.appPalette.textMain,
              ),
              decoration: InputDecoration(
                hintText: isArabic
                    ? 'التعليق اختياري — اكتب رأيك للكافيه...'
                    : 'Comment (optional)...',
                hintStyle: TextStyle(
                  fontSize: 12,
                  color: context.appPalette.textMuted,
                ),
                filled: true,
                fillColor: context.appPalette.surfaceAlt,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide(color: context.appPalette.border),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide(color: context.appPalette.border),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide(
                    color: context.appPalette.secondary,
                    width: 1.5,
                  ),
                ),
              ),
            ),

            const SizedBox(height: 20),

            // Submit Button
            SizedBox(
              width: double.infinity,
              height: 48,
              child: PressableScale(
                scaleFactor: 0.96,
                onTap: () => _submitReview(appState),
                child: Container(
                  decoration: BoxDecoration(
                    color: context.appPalette.primary,
                    borderRadius: BorderRadius.circular(16),
                    boxShadow: [
                      BoxShadow(
                        color: context.appPalette.textMain.withValues(
                          alpha: 0.25,
                        ),
                        blurRadius: 10,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  alignment: Alignment.center,
                  child: Text(
                    isArabic ? 'إرسال التقييم ⭐' : 'Submit Review ⭐',
                    style: TextStyle(
                      color: context.appPalette.onPrimary,
                      fontSize: 14.5,
                      fontWeight: FontWeight.w900,
                    ),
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
