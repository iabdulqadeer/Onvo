import 'package:material_ui/material_ui.dart';

import '../theme/app_colors.dart';
import '../theme/app_text.dart';
import 'app_icon.dart';

enum AppButtonVariant { accent, outline, dangerOutline, text }

/// Full-width action button used across the app (54 px primary CTA by default).
class AppButton extends StatelessWidget {
  const AppButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.variant = AppButtonVariant.accent,
    this.height = 54,
    this.icon,
    this.fontSize,
    this.busy = false,
  });

  /// Shows a spinner and ignores taps while an action runs.
  final bool busy;

  final String label;
  final VoidCallback? onPressed;
  final AppButtonVariant variant;
  final double height;
  final AppIcons? icon;
  final double? fontSize;

  @override
  Widget build(BuildContext context) {
    final (bg, fg, border) = switch (variant) {
      AppButtonVariant.accent => (AppColors.accent, Colors.white, null),
      AppButtonVariant.outline => (AppColors.surface, AppColors.ink, AppColors.field),
      AppButtonVariant.dangerOutline => (AppColors.surface, AppColors.dangerFg, AppColors.dangerLine),
      AppButtonVariant.text => (Colors.transparent, AppColors.accent, null),
    };
    final size = fontSize ?? (variant == AppButtonVariant.text ? 15.0 : 16.0);
    return SizedBox(
      width: double.infinity,
      height: height,
      child: TextButton(
        onPressed: busy ? null : onPressed,
        style: TextButton.styleFrom(
          backgroundColor: bg,
          disabledBackgroundColor: onPressed == null && !busy ? bg.withValues(alpha: bg.a * 0.45) : bg,
          disabledForegroundColor: fg.withValues(alpha: 0.8),
          foregroundColor: fg,
          overlayColor: fg,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
            side: border == null ? BorderSide.none : BorderSide(color: border),
          ),
          textStyle: AppText.body(size, weight: FontWeight.w600),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (busy) ...[
              SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: fg)),
              const SizedBox(width: 10),
            ] else if (icon != null) ...[
              AppIcon(icon!, color: fg),
              const SizedBox(width: 10),
            ],
            Text(label),
          ],
        ),
      ),
    );
  }
}

/// Inline text link, e.g. "Forgot password?". Keeps a 44 px tap target.
class LinkText extends StatelessWidget {
  const LinkText(this.label, {super.key, required this.onTap, this.size = 14});

  final String label;
  final VoidCallback onTap;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      child: InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 40),
          child: Align(
            alignment: Alignment.centerLeft,
            widthFactor: 1,
            child: Text(label, style: AppText.body(size, weight: FontWeight.w600, color: AppColors.accent)),
          ),
        ),
      ),
    );
  }
}
