import 'package:material_ui/material_ui.dart';

import '../theme/app_colors.dart';
import '../theme/app_text.dart';
import 'app_icon.dart';

/// White rounded card with a hairline border.
class AppCard extends StatelessWidget {
  const AppCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.radius = 18,
    this.color = AppColors.surface,
    this.borderColor = AppColors.line,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final Color color;
  final Color? borderColor;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: padding,
      decoration: BoxDecoration(
        color: color,
        borderRadius: BorderRadius.circular(radius),
        border: borderColor == null ? null : Border.all(color: borderColor!),
      ),
      child: child,
    );
  }
}

/// Small tag such as "Verified" or "Best of 4 offers".
class Pill extends StatelessWidget {
  const Pill(this.label, {super.key, required this.bg, required this.fg});

  const Pill.success(this.label, {super.key})
      : bg = AppColors.successBg,
        fg = AppColors.successFg;
  const Pill.info(this.label, {super.key})
      : bg = AppColors.infoBg,
        fg = AppColors.infoFg;
  const Pill.neutral(this.label, {super.key})
      : bg = AppColors.neutralBg,
        fg = AppColors.neutralFg;

  final String label;
  final Color bg;
  final Color fg;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(6)),
      child: Text(label, style: AppText.body(12, weight: FontWeight.w600, color: fg)),
    );
  }
}

/// Icon + text note. [warning] uses the amber notice style from the design.
class NoteText extends StatelessWidget {
  const NoteText({super.key, required this.icon, required this.text, this.warning = false, this.fontSize = 13});

  final AppIcons icon;
  final String text;
  final bool warning;
  final double fontSize;

  @override
  Widget build(BuildContext context) {
    final row = Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 1),
          child: AppIcon(icon, size: warning ? 18 : 16, color: warning ? AppColors.noticeIcon : AppColors.muted),
        ),
        SizedBox(width: warning ? 10 : 8),
        Expanded(
          child: Text(
            text,
            style: AppText.body(fontSize, height: 1.5, color: warning ? AppColors.noticeFg : AppColors.muted),
          ),
        ),
      ],
    );
    if (!warning) return row;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(color: AppColors.noticeBg, borderRadius: BorderRadius.circular(12)),
      child: row,
    );
  }
}

/// Round coin / initials badge.
class MarkCircle extends StatelessWidget {
  const MarkCircle(this.text, {super.key, this.size = 36, this.dark = false, this.fontSize = 13});

  final String text;
  final double size;
  final bool dark;
  final double fontSize;

  @override
  Widget build(BuildContext context) {
    return ExcludeSemantics(
      child: Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: dark ? AppColors.ink : AppColors.fill, shape: BoxShape.circle),
        child: Text(
          text,
          style: AppText.display(fontSize, weight: dark ? FontWeight.w600 : FontWeight.w700, color: dark ? Colors.white : AppColors.ink),
        ),
      ),
    );
  }
}

/// Hairline divider used between rows inside cards.
class RowDivider extends StatelessWidget {
  const RowDivider({super.key});

  @override
  Widget build(BuildContext context) => const Divider(height: 1, thickness: 1, color: AppColors.lineSoft);
}
