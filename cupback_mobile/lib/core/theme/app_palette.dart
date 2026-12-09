import 'package:flutter/material.dart';

/// Semantic colors used by the customer app's custom-built surfaces.
/// Material widgets should read the matching values from ColorScheme.
@immutable
class AppPalette extends ThemeExtension<AppPalette> {
  final Color primary;
  final Color secondary;
  final Color accent;
  final Color surface;
  final Color surfaceAlt;
  final Color background;
  final Color textMain;
  final Color textMuted;
  final Color border;
  final double borderRadius;

  Color get onPrimary =>
      primary.computeLuminance() > 0.42 ? textMain : Colors.white;
  Color get onSecondary =>
      secondary.computeLuminance() > 0.42 ? textMain : Colors.white;
  Color get onAccent =>
      accent.computeLuminance() > 0.42 ? textMain : Colors.white;
  Color get primaryDeep => Color.lerp(primary, Colors.black, 0.34)!;
  Color get secondaryDeep => Color.lerp(secondary, Colors.black, 0.34)!;
  Color get accentDeep => Color.lerp(accent, Colors.black, 0.34)!;

  const AppPalette({
    required this.primary,
    required this.secondary,
    required this.accent,
    required this.surface,
    required this.surfaceAlt,
    required this.background,
    required this.textMain,
    required this.textMuted,
    required this.border,
    this.borderRadius = 16,
  });

  static const classic = AppPalette(
    primary: Color(0xFF2C180E),
    secondary: Color(0xFFD87D38),
    accent: Color(0xFFECA062),
    surface: Color(0xFFFFFFFF),
    surfaceAlt: Color(0xFFF4EFEA),
    background: Color(0xFFF9F7F4),
    textMain: Color(0xFF190E08),
    textMuted: Color(0xFF8E7767),
    border: Color(0x2424140B),
    borderRadius: 16,
  );

  factory AppPalette.fromTokens({
    required Color primary,
    required Color secondary,
    required Color accent,
    required Color surface,
    required Color background,
    required Color textMain,
    required Color textMuted,
    double borderRadius = 16,
  }) {
    return AppPalette(
      primary: primary,
      secondary: secondary,
      accent: accent,
      surface: surface,
      surfaceAlt: Color.lerp(surface, background, 0.48)!,
      background: background,
      textMain: textMain,
      textMuted: textMuted,
      border: Color.lerp(surface, textMuted, 0.24)!,
      borderRadius: borderRadius,
    );
  }

  @override
  AppPalette copyWith({
    Color? primary,
    Color? secondary,
    Color? accent,
    Color? surface,
    Color? surfaceAlt,
    Color? background,
    Color? textMain,
    Color? textMuted,
    Color? border,
    double? borderRadius,
  }) {
    return AppPalette(
      primary: primary ?? this.primary,
      secondary: secondary ?? this.secondary,
      accent: accent ?? this.accent,
      surface: surface ?? this.surface,
      surfaceAlt: surfaceAlt ?? this.surfaceAlt,
      background: background ?? this.background,
      textMain: textMain ?? this.textMain,
      textMuted: textMuted ?? this.textMuted,
      border: border ?? this.border,
      borderRadius: borderRadius ?? this.borderRadius,
    );
  }

  @override
  AppPalette lerp(ThemeExtension<AppPalette>? other, double t) {
    if (other is! AppPalette) return this;
    return AppPalette(
      primary: Color.lerp(primary, other.primary, t)!,
      secondary: Color.lerp(secondary, other.secondary, t)!,
      accent: Color.lerp(accent, other.accent, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      surfaceAlt: Color.lerp(surfaceAlt, other.surfaceAlt, t)!,
      background: Color.lerp(background, other.background, t)!,
      textMain: Color.lerp(textMain, other.textMain, t)!,
      textMuted: Color.lerp(textMuted, other.textMuted, t)!,
      border: Color.lerp(border, other.border, t)!,
      borderRadius: borderRadius + (other.borderRadius - borderRadius) * t,
    );
  }
}

extension AppPaletteContext on BuildContext {
  AppPalette get appPalette =>
      Theme.of(this).extension<AppPalette>() ?? AppPalette.classic;
}
