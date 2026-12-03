import 'package:material_ui/material_ui.dart';

import '../routes.dart';
import '../theme/app_colors.dart';
import '../theme/app_text.dart';
import 'app_icon.dart';
import '../brand.dart';

/// Widest a column of app content gets on tablets and in landscape.
const kContentMaxWidth = 640.0;

/// Widest the sign-up and sign-in forms get.
const kAuthMaxWidth = 480.0;

/// Centres [child] and caps its width, so phone layouts read well on tablets.
class ContentWidth extends StatelessWidget {
  const ContentWidth({
    super.key,
    required this.child,
    this.maxWidth = kContentMaxWidth,
  });

  final Widget child;
  final double maxWidth;

  @override
  Widget build(BuildContext context) {
    // Side padding rather than Align, so the child keeps tight constraints
    // (a scrolling body still fills the height).
    return LayoutBuilder(
      builder: (context, box) {
        final side = box.maxWidth.isFinite && box.maxWidth > maxWidth
            ? (box.maxWidth - maxWidth) / 2
            : 0.0;
        return Padding(
          padding: EdgeInsets.symmetric(horizontal: side),
          child: child,
        );
      },
    );
  }
}

enum AppTab {
  buy('Buy', AppIcons.tabBuy, Routes.buy),
  sell('Sell', AppIcons.tabSell, Routes.sell),
  wallet('Wallet', AppIcons.tabWallet, Routes.wallet),
  activity('Activity', AppIcons.tabActivity, Routes.activity);

  const AppTab(this.label, this.icon, this.route);
  final String label;
  final AppIcons icon;
  final String route;
}

/// Screen shell for the signed-in app: white 60 px header, grey body,
/// optional bottom tab bar.
class AppScreen extends StatelessWidget {
  const AppScreen({
    super.key,
    required this.header,
    required this.body,
    this.tab,
    this.showTabBar = true,
  });

  final PreferredSizeWidget header;
  final Widget body;

  /// Highlighted tab; null highlights nothing.
  final AppTab? tab;
  final bool showTabBar;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.bg,
      appBar: header,
      body: SafeArea(
        top: false,
        bottom: !showTabBar,
        child: ContentWidth(child: body),
      ),
      bottomNavigationBar: showTabBar ? _TabBar(current: tab) : null,
    );
  }
}

/// 60 px white header with a bottom hairline. Use [AppHeader.brand] for the
/// top-level Buy/Sell screens, [AppHeader.title] for others.
class AppHeader extends StatelessWidget implements PreferredSizeWidget {
  const AppHeader.title(
    this.title, {
    super.key,
    this.back = false,
    this.trailing,
  }) : brand = false;

  const AppHeader.brand({super.key})
    : title = brandName,
      brand = true,
      back = false,
      trailing = null;

  final String title;
  final bool brand;
  final bool back;
  final Widget? trailing;

  @override
  Size get preferredSize => const Size.fromHeight(60);

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      child: SafeArea(
        bottom: false,
        child: Container(
          height: 60,
          padding: EdgeInsets.only(left: back ? 6 : 20, right: brand ? 12 : 20),
          decoration: const BoxDecoration(
            border: Border(bottom: BorderSide(color: AppColors.line)),
          ),
          child: Row(
            children: [
              if (back) ...[
                IconButton(
                  tooltip: 'Back',
                  onPressed: () => Navigator.of(context).maybePop(),
                  icon: const AppIcon(
                    AppIcons.back,
                    size: 22,
                    strokeWidth: 2.2,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(width: 4),
              ],
              Expanded(
                child: brand
                    ? Text(
                        title,
                        style: AppText.display(19, weight: FontWeight.w700),
                      )
                    : Semantics(
                        header: true,
                        child: Text(
                          title,
                          style: AppText.body(17, weight: FontWeight.w600),
                        ),
                      ),
              ),
              if (brand)
                Tooltip(
                  message: 'Account',
                  child: Material(
                    color: AppColors.fill,
                    shape: const CircleBorder(),
                    child: InkWell(
                      customBorder: const CircleBorder(),
                      onTap: () =>
                          Navigator.of(context).pushNamed(Routes.account),
                      child: const SizedBox(
                        width: 44,
                        height: 44,
                        child: Center(
                          child: AppIcon(
                            AppIcons.account,
                            color: AppColors.ink,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ?trailing,
            ],
          ),
        ),
      ),
    );
  }
}

/// Small rounded tag shown at the right of a header (timer, network).
class HeaderTag extends StatelessWidget {
  const HeaderTag(this.label, {super.key, this.accent = false});

  final String label;
  final bool accent;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: accent ? AppColors.accentSoft : AppColors.fill,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        label,
        style: AppText.body(
          13,
          weight: FontWeight.w600,
          color: accent ? AppColors.accent : AppColors.ink2,
        ),
      ),
    );
  }
}

class _TabBar extends StatelessWidget {
  const _TabBar({required this.current});

  final AppTab? current;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(top: BorderSide(color: AppColors.line)),
      ),
      child: SafeArea(
        top: false,
        child: ContentWidth(
          child: SizedBox(
            height: 72,
            child: Row(
              children: [
                for (final t in AppTab.values)
                  Expanded(
                    child: Semantics(
                      button: true,
                      selected: t == current,
                      child: InkWell(
                        onTap: t == current
                            ? null
                            : () =>
                                  Navigator.of(context)
                                      .pushReplacementNamed(t.route),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            AppIcon(
                              t.icon,
                              size: 22,
                              color: t == current
                                  ? AppColors.accent
                                  : AppColors.subtle,
                            ),
                            const SizedBox(height: 4),
                            Text(
                              t.label,
                              style: AppText.body(
                                12,
                                weight: t == current
                                    ? FontWeight.w600
                                    : FontWeight.w500,
                                color: t == current
                                    ? AppColors.accent
                                    : AppColors.subtle,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Shell for the sign-up / sign-in flow: grey page with 24 px side padding,
/// optional back button, content on top and actions pinned at the bottom.
class AuthScreen extends StatelessWidget {
  const AuthScreen({
    super.key,
    required this.content,
    required this.footer,
    this.back = true,
    this.topPadding,
  });

  final List<Widget> content;
  final List<Widget> footer;
  final bool back;
  final double? topPadding;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.bg,
      body: SafeArea(
        child: ContentWidth(
          maxWidth: kAuthMaxWidth,
          child: LayoutBuilder(
            builder: (context, constraints) => SingleChildScrollView(
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: constraints.maxHeight),
                child: IntrinsicHeight(
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(
                      24,
                      topPadding ?? (back ? 8 : 28),
                      24,
                      32,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (back)
                          Transform.translate(
                            offset: const Offset(-12, 0),
                            child: IconButton(
                              tooltip: 'Back',
                              onPressed: () => Navigator.of(context).maybePop(),
                              icon: const AppIcon(
                                AppIcons.back,
                                size: 22,
                                strokeWidth: 2.2,
                                color: AppColors.ink,
                              ),
                            ),
                          ),
                        ...content,
                        const Spacer(),
                        ...footer,
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// "Step 1 of 4" eyebrow + big Space Grotesk heading.
class AuthHeading extends StatelessWidget {
  const AuthHeading({
    super.key,
    required this.title,
    this.step,
    this.lead,
    this.size = 30,
    this.topGap = 12,
  });

  final String title;
  final String? step;
  final String? lead;
  final double size;
  final double topGap;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(height: topGap),
        if (step != null) ...[
          Text(
            step!,
            style: AppText.body(
              13,
              weight: FontWeight.w600,
              color: AppColors.accent,
            ),
          ),
          const SizedBox(height: 6),
        ],
        Semantics(
          header: true,
          child: Text(
            title,
            style: AppText.display(
              size,
              weight: FontWeight.w700,
              letterSpacing: -0.01,
            ),
          ),
        ),
        if (lead != null) ...[
          const SizedBox(height: 8),
          Text(
            lead!,
            style: AppText.body(15, color: AppColors.muted, height: 1.5),
          ),
        ],
      ],
    );
  }
}
