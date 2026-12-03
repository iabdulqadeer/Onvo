import 'package:material_ui/material_ui.dart';

import '../../routes.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_text.dart';
import '../../widgets/app_icon.dart';

void enterApp(BuildContext context) => Navigator.pushNamedAndRemoveUntil(context, Routes.buy, (_) => false);

/// Simulator mode only: the API returns email codes instead of sending them.
class DevCodeNote extends StatelessWidget {
  const DevCodeNote(this.code, {super.key});

  final String? code;

  @override
  Widget build(BuildContext context) {
    if (code == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 14),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(color: AppColors.noticeBg, borderRadius: BorderRadius.circular(12)),
        child: Row(
          children: [
            const AppIcon(AppIcons.info, size: 18, color: AppColors.noticeIcon),
            const SizedBox(width: 10),
            Expanded(
              child: Text.rich(
                TextSpan(text: 'Demo mode, no email is sent. Your code is ', children: [TextSpan(text: code, style: AppText.mono(14, color: AppColors.noticeFg))]),
                style: AppText.body(13, color: AppColors.noticeFg, height: 1.4),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Green confirmation box.
class SuccessNote extends StatelessWidget {
  const SuccessNote(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        decoration: BoxDecoration(color: AppColors.successBg, borderRadius: BorderRadius.circular(14)),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const AppIcon(AppIcons.check, strokeWidth: 2.4, color: AppColors.successFg),
            const SizedBox(width: 12),
            Expanded(child: Text(text, style: AppText.body(14, height: 1.5, color: const Color(0xFF0B4A30)))),
          ],
        ),
      ),
    );
  }
}

/// Password rules, ticked live as the user types.
class PasswordRules extends StatelessWidget {
  const PasswordRules(this.value, {super.key});

  final String value;

  static List<(String, bool)> check(String v) => [
        ('At least 12 characters', v.length >= 12),
        ('Includes a number', RegExp(r'\d').hasMatch(v)),
        ('Includes a symbol', RegExp(r'[^A-Za-z0-9]').hasMatch(v)),
      ];

  static bool ok(String v) => check(v).every((r) => r.$2);

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Password rules',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final (rule, met) in check(value))
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: [
                  AppIcon(met ? AppIcons.check : AppIcons.dot, size: 16, strokeWidth: 2.6, color: met ? AppColors.successFg : AppColors.subtle),
                  const SizedBox(width: 8),
                  Text(rule, style: AppText.body(13, color: met ? AppColors.successFg : AppColors.muted)),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
