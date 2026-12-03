import 'package:flutter_svg/flutter_svg.dart';
import 'package:material_ui/material_ui.dart';

/// Stroke icons drawn from the design's own SVG paths (24×24 viewBox),
/// so they match the web app exactly.
enum AppIcons {
  account('M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6'),
  back('m15 6-6 6 6 6'),
  chevronRight('m9 6 6 6-6 6'),
  chevronDown('m6 9 6 6 6-6'),
  tabBuy('M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 8v8M8 12h8'),
  tabSell('M7 17 17 7M9 7h8v8'),
  tabWallet('M5 6h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM16 12.5h2M3 9h18'),
  tabActivity('M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01'),
  plus('M12 5v14M5 12h14'),
  minus('M5 12h14'),
  receive('M12 5v14M6 13l6 6 6-6'),
  send('M12 19V5M6 11l6-6 6 6'),
  lock('M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM8 11V8a4 4 0 0 1 8 0v3'),
  check('M20 6 9 17l-5-5'),
  arrowRight('M5 12h14M13 6l6 6-6 6'),
  eye('M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6'),
  shield('M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z'),
  shieldCheck('M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zm-3 9 2 2 4-4'),
  warning('M12 9v4M12 17h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z'),
  faceId('M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 9v1M15 9v1M12 9v4h-1M9 16c1.7 1.3 4.3 1.3 6 0'),
  idCard('M4 5h16v14H4zM8 10h.01M12 10h4M8 15h8'),
  selfie('M12 8a3 3 0 1 0 0 6 3 3 0 0 0 0-6M3 8V6a2 2 0 0 1 2-2h2M17 4h2a2 2 0 0 1 2 2v2M21 16v2a2 2 0 0 1-2 2h-2M7 20H5a2 2 0 0 1-2-2v-2'),
  home('M3 11 12 4l9 7M5 10v10h14V10M10 20v-5h4v5'),
  info('M12 8h.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18'),
  dot('M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2'),
  copy('M9 9h10v10H9zM5 15V5h10');

  const AppIcons(this.path);
  final String path;
}

class AppIcon extends StatelessWidget {
  const AppIcon(this.icon, {super.key, this.size = 20, this.color, this.strokeWidth = 2});

  final AppIcons icon;
  final double size;

  /// Defaults to the ambient [IconTheme] colour.
  final Color? color;
  final double strokeWidth;

  @override
  Widget build(BuildContext context) {
    final c = color ?? IconTheme.of(context).color ?? Colors.black;
    final hex = '#${(c.toARGB32() & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';
    final svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" '
        'stroke="$hex" stroke-opacity="${c.a}" stroke-width="$strokeWidth" '
        'stroke-linecap="round" stroke-linejoin="round"><path d="${icon.path}"/></svg>';
    return ExcludeSemantics(child: SvgPicture.string(svg, width: size, height: size));
  }
}
