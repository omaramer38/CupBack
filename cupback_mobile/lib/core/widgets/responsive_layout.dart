import 'dart:math' as math;

import 'package:flutter/material.dart';

/// Shared responsive layout helpers for phone and tablet/iPad screens.
/// Keeps phone spacing unchanged while centering content cleanly and rendering
/// dense card lists in 2 columns on tablet viewports (>= 720px).
class ResponsiveLayout {
  ResponsiveLayout._();

  static bool isTablet(BuildContext context) =>
      MediaQuery.sizeOf(context).width >= 720;

  static double horizontalInset(
    BuildContext context, {
    double minPadding = 20,
    double maxContentWidth = 920,
  }) {
    final width = MediaQuery.sizeOf(context).width;
    if (width <= maxContentWidth + minPadding * 2) return minPadding;
    return math.max(minPadding, (width - maxContentWidth) / 2);
  }

  static Widget centeredBody({
    required Widget child,
    double maxWidth = 680,
    double? heightFactor,
  }) {
    return Center(
      heightFactor: heightFactor,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxWidth: maxWidth),
        child: child,
      ),
    );
  }

  static SliverPadding adaptiveSliverList<T>({
    required BuildContext context,
    required List<T> items,
    required Widget Function(BuildContext context, T item) itemBuilder,
    double bottomPadding = 0,
    double tabletMaxWidth = 980,
    double columnGap = 14,
  }) {
    final isTwoCol = isTablet(context);

    return SliverPadding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, bottomPadding),
      sliver: SliverList.builder(
        itemCount: isTwoCol ? (items.length / 2).ceil() : items.length,
        itemBuilder: (ctx, rowIdx) {
          if (!isTwoCol) return itemBuilder(ctx, items[rowIdx]);
          final leftIdx = rowIdx * 2;
          final rightIdx = leftIdx + 1;
          return Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: itemBuilder(ctx, items[leftIdx])),
              SizedBox(width: columnGap),
              Expanded(
                child: rightIdx < items.length
                    ? itemBuilder(ctx, items[rightIdx])
                    : const SizedBox.shrink(),
              ),
            ],
          );
        },
      ),
    );
  }
}
