import 'package:material_ui/material_ui.dart';

import '../theme/app_colors.dart';
import '../theme/app_text.dart';

/// Selectable tile (network, wallet, etc.): 2 px accent border when selected.
class OptionTile extends StatelessWidget {
  const OptionTile({super.key, required this.label, required this.selected, required this.onTap, this.height = 46});

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final double height;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      selected: selected,
      child: Material(
        color: selected ? AppColors.accentSoft : AppColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(10),
          side: selected
              ? const BorderSide(color: AppColors.accent, width: 2)
              : const BorderSide(color: AppColors.field),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(10),
          child: SizedBox(
            height: height,
            child: Center(
              child: Text(
                label,
                style: AppText.body(14, weight: FontWeight.w600, color: selected ? AppColors.ink : AppColors.muted),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// A row of equal-width [OptionTile]s.
class OptionRow<T> extends StatelessWidget {
  const OptionRow({
    super.key,
    required this.options,
    required this.value,
    required this.onChanged,
    required this.labelOf,
    this.height = 46,
  });

  final List<T> options;
  final T value;
  final ValueChanged<T> onChanged;
  final String Function(T) labelOf;
  final double height;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        for (var i = 0; i < options.length; i++) ...[
          if (i > 0) const SizedBox(width: 8),
          Expanded(
            child: OptionTile(
              label: labelOf(options[i]),
              selected: options[i] == value,
              onTap: () => onChanged(options[i]),
              height: height,
            ),
          ),
        ],
      ],
    );
  }
}

/// Larger radio card with a title and a sub-line (payout method, saved address).
class RadioCard extends StatelessWidget {
  const RadioCard({
    super.key,
    required this.title,
    required this.subtitle,
    required this.selected,
    required this.onTap,
    this.locked = false,
    this.minHeight = 60,
  });

  final String title;
  final String subtitle;
  final bool selected;
  final VoidCallback onTap;
  final bool locked;
  final double minHeight;

  @override
  Widget build(BuildContext context) {
    final BorderSide side;
    if (locked) {
      side = const BorderSide(color: AppColors.disabledLine);
    } else if (selected) {
      side = const BorderSide(color: AppColors.accent, width: 2);
    } else {
      side = const BorderSide(color: AppColors.line);
    }
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: selected,
      enabled: !locked,
      child: Opacity(
        opacity: locked ? 0.75 : 1,
        child: Material(
          color: locked ? AppColors.bg : AppColors.surface,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: side),
          child: InkWell(
            onTap: locked ? null : onTap,
            borderRadius: BorderRadius.circular(12),
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: minHeight),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: AppText.body(15, weight: FontWeight.w600)),
                      const SizedBox(height: 2),
                      Text(subtitle, style: AppText.caption),
                    ],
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

/// Grey track with a white "thumb" on the selected segment (Buy / Sell).
class SegmentedTabs extends StatelessWidget {
  const SegmentedTabs({super.key, required this.labels, required this.selected, required this.onSelected});

  final List<String> labels;
  final int selected;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: AppColors.fill2, borderRadius: BorderRadius.circular(12)),
      child: Row(
        children: [
          for (var i = 0; i < labels.length; i++) ...[
            if (i > 0) const SizedBox(width: 4),
            Expanded(
              child: Semantics(
                button: true,
                selected: i == selected,
                child: GestureDetector(
                  onTap: () => onSelected(i),
                  child: Container(
                    height: 40,
                    alignment: Alignment.center,
                    decoration: i == selected
                        ? BoxDecoration(
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(9),
                            boxShadow: const [BoxShadow(color: Color(0x1F0E1726), blurRadius: 2, offset: Offset(0, 1))],
                          )
                        : null,
                    child: Text(
                      labels[i],
                      style: AppText.body(15, weight: FontWeight.w600, color: i == selected ? AppColors.ink : AppColors.muted),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Horizontally scrolling filter chips (dark when selected).
class FilterChips extends StatelessWidget {
  const FilterChips({super.key, required this.labels, required this.selected, required this.onSelected});

  final List<String> labels;
  final int selected;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          for (var i = 0; i < labels.length; i++) ...[
            if (i > 0) const SizedBox(width: 8),
            Semantics(
              button: true,
              selected: i == selected,
              child: Material(
                color: i == selected ? AppColors.ink : AppColors.surface,
                shape: StadiumBorder(side: i == selected ? BorderSide.none : const BorderSide(color: AppColors.field)),
                child: InkWell(
                  customBorder: const StadiumBorder(),
                  onTap: () => onSelected(i),
                  child: Container(
                    height: 38,
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    alignment: Alignment.center,
                    child: Text(
                      labels[i],
                      style: AppText.body(14, weight: FontWeight.w600, color: i == selected ? Colors.white : AppColors.ink),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
