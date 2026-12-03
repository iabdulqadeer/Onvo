import 'package:google_fonts/google_fonts.dart';
import 'package:material_ui/material_ui.dart';

import 'app_colors.dart';

/// Type scale from the design: Inter for UI text, Space Grotesk for display
/// figures and headings, JetBrains Mono for addresses and keys.
abstract final class AppText {
  static TextStyle body(
    double size, {
    FontWeight weight = FontWeight.w400,
    Color color = AppColors.ink,
    double? height,
  }) =>
      GoogleFonts.inter(fontSize: size, fontWeight: weight, color: color, height: height);

  static TextStyle display(
    double size, {
    FontWeight weight = FontWeight.w600,
    Color color = AppColors.ink,
    double? height,
    double letterSpacing = 0,
  }) =>
      GoogleFonts.spaceGrotesk(
        fontSize: size,
        fontWeight: weight,
        color: color,
        height: height,
        letterSpacing: letterSpacing * size,
      );

  static TextStyle mono(double size, {Color color = AppColors.ink, double? height}) =>
      GoogleFonts.jetBrainsMono(fontSize: size, color: color, height: height);

  /// Field label: 13 px, medium, muted.
  static TextStyle get label => body(13, weight: FontWeight.w500, color: AppColors.muted);

  /// Secondary line under a title: 12.5 px, muted.
  static TextStyle get caption => body(12.5, color: AppColors.muted);
}
