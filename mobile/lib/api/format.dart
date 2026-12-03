import 'package:material_ui/material_ui.dart';

import '../theme/app_colors.dart';

String money(num v, [int dp = 2]) {
  final neg = v < 0;
  final parts = v.abs().toStringAsFixed(dp).split('.');
  final whole = parts[0].replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',');
  return '${neg ? '−' : ''}$whole${parts.length > 1 ? '.${parts[1]}' : ''}';
}

const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

String two(int n) => n.toString().padLeft(2, '0');

/// "Today 14:02", "Yesterday", "28 Nov".
String when(DateTime t, [DateTime? now]) {
  now ??= DateTime.now();
  final day = DateTime(t.year, t.month, t.day);
  final today = DateTime(now.year, now.month, now.day);
  final diff = today.difference(day).inDays;
  if (diff == 0) return 'Today ${two(t.hour)}:${two(t.minute)}';
  if (diff == 1) return 'Yesterday';
  return '${t.day} ${_months[t.month - 1]}';
}

String ago(DateTime t, [DateTime? now]) {
  final d = (now ?? DateTime.now()).difference(t);
  if (d.inSeconds < 60) return 'just now';
  if (d.inMinutes < 60) return '${d.inMinutes} min ago';
  if (d.inHours < 24) return '${d.inHours} h ago';
  if (d.inDays < 30) return '${d.inDays} days ago';
  return when(t, now);
}

String mmss(int s) => '${s ~/ 60}:${two(s % 60)}';

String shortAddress(String a) => a.length > 12 ? '${a.substring(0, 4)}…${a.substring(a.length - 4)}' : a;

Color toneColor(String tone) => switch (tone) {
      'done' => AppColors.successFg,
      'failed' => AppColors.dangerFg,
      'pending' => AppColors.warnFg,
      _ => AppColors.infoFg,
    };
