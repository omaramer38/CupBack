import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

import 'app_colors.dart';
import 'app_palette.dart';
import '../models/app_config_model.dart';

class AppTheme {
  AppTheme._();

  static ThemeData getDynamicTheme(AppThemeConfig? config) {
    if (config == null) return lightTheme;

    String? fontFamily;
    try {
      if (config.fontFamily.isNotEmpty) {
        fontFamily = GoogleFonts.getFont(config.fontFamily).fontFamily;
      }
    } catch (_) {
      fontFamily = GoogleFonts.cairo().fontFamily;
    }

    return _buildTheme(
      AppPalette.fromTokens(
        primary: config.primaryColor,
        secondary: config.secondaryColor,
        accent: config.accentColor,
        surface: config.surfaceColor,
        background: config.backgroundColor,
        textMain: config.textMainColor,
        textMuted: config.textMutedColor,
        borderRadius: config.borderRadius,
      ),
      fontFamily: fontFamily ?? GoogleFonts.cairo().fontFamily!,
      borderRadius: config.borderRadius,
    );
  }

  static ThemeData _buildTheme(
    AppPalette palette, {
    required String fontFamily,
    required double borderRadius,
  }) {
    Color onColor(Color color) =>
        color.computeLuminance() > 0.42 ? palette.textMain : Colors.white;

    final primary = palette.primary;
    final secondary = palette.secondary;
    final accent = palette.accent;
    final surface = palette.surface;
    final background = palette.background;
    final textMain = palette.textMain;
    final textMuted = palette.textMuted;
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(borderRadius),
    );

    return ThemeData(
      useMaterial3: true,
      fontFamily: fontFamily,
      scaffoldBackgroundColor: background,
      primaryColor: primary,
      colorScheme: ColorScheme(
        brightness: Brightness.light,
        primary: primary,
        onPrimary: onColor(primary),
        secondary: secondary,
        onSecondary: onColor(secondary),
        tertiary: accent,
        onTertiary: onColor(accent),
        error: AppColors.error,
        onError: Colors.white,
        surface: surface,
        onSurface: textMain,
        onSurfaceVariant: textMuted,
        outline: palette.border,
        outlineVariant: palette.border.withValues(alpha: 0.65),
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: background,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        iconTheme: IconThemeData(color: textMain),
        titleTextStyle: TextStyle(
          color: textMain,
          fontSize: 19,
          fontWeight: FontWeight.w800,
          fontFamily: fontFamily,
        ),
      ),
      dividerTheme: DividerThemeData(
        color: palette.border.withValues(alpha: 0.55),
        thickness: 0.8,
        space: 20,
      ),
      cardTheme: CardThemeData(
        color: surface,
        elevation: 0,
        shape: shape,
      ),
      textTheme: ThemeData.light().textTheme.apply(
        fontFamily: fontFamily,
        bodyColor: textMain,
        displayColor: textMain,
      ),
      iconTheme: IconThemeData(color: textMain),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: primary,
          foregroundColor: onColor(primary),
          elevation: 0,
          shape: shape,
          padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
          textStyle: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w700,
            fontFamily: fontFamily,
          ),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: primary,
          foregroundColor: onColor(primary),
          shape: shape,
          textStyle: TextStyle(
            fontFamily: fontFamily,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: primary,
          side: BorderSide(color: primary.withValues(alpha: 0.45)),
          shape: shape,
          textStyle: TextStyle(
            fontFamily: fontFamily,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: primary,
          textStyle: TextStyle(
            fontFamily: fontFamily,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: palette.surfaceAlt,
        labelStyle: TextStyle(color: textMuted, fontFamily: fontFamily),
        hintStyle: TextStyle(color: textMuted, fontFamily: fontFamily),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(borderRadius),
          borderSide: BorderSide(color: palette.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(borderRadius),
          borderSide: BorderSide(color: primary, width: 1.5),
        ),
      ),
      bottomNavigationBarTheme: BottomNavigationBarThemeData(
        backgroundColor: surface,
        selectedItemColor: primary,
        unselectedItemColor: textMuted,
        selectedLabelStyle: TextStyle(fontFamily: fontFamily),
        unselectedLabelStyle: TextStyle(fontFamily: fontFamily),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: surface,
        indicatorColor: secondary.withValues(alpha: 0.18),
        iconTheme: WidgetStateProperty.resolveWith(
          (states) => IconThemeData(
            color: states.contains(WidgetState.selected) ? primary : textMuted,
          ),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: palette.surfaceAlt,
        selectedColor: secondary.withValues(alpha: 0.2),
        side: BorderSide(color: palette.border),
        labelStyle: TextStyle(color: textMain, fontFamily: fontFamily),
        secondaryLabelStyle: TextStyle(color: primary, fontFamily: fontFamily),
      ),
      extensions: <ThemeExtension<dynamic>>[palette],
    );
  }

  static ThemeData get lightTheme => _buildTheme(
    AppPalette.classic,
    fontFamily: GoogleFonts.tajawal().fontFamily!,
    borderRadius: 16,
  );
}

class AppDecorations {
  AppDecorations._();

  static final BorderRadius radiusSm = BorderRadius.circular(12);
  static final BorderRadius radiusMd = BorderRadius.circular(18);
  static final BorderRadius radiusLg = BorderRadius.circular(24);
  static final BorderRadius radiusPill = BorderRadius.circular(36);

  static final List<BoxShadow> softCardShadow = [
    BoxShadow(
      color: const Color(0xFF190E08).withValues(alpha: 0.04),
      blurRadius: 16,
      offset: const Offset(0, 4),
    ),
    BoxShadow(
      color: const Color(0xFF190E08).withValues(alpha: 0.02),
      blurRadius: 4,
      offset: const Offset(0, 1),
    ),
  ];

  static final List<BoxShadow> elevatedCardShadow = [
    BoxShadow(
      color: const Color(0xFF190E08).withValues(alpha: 0.08),
      blurRadius: 22,
      offset: const Offset(0, 6),
    ),
  ];

  static final List<BoxShadow> floatingNavShadow = [
    BoxShadow(
      color: Colors.black.withValues(alpha: 0.07),
      blurRadius: 24,
      offset: const Offset(0, 6),
      spreadRadius: 0,
    ),
  ];
}
