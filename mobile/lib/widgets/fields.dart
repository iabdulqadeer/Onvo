import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/app_colors.dart';
import '../theme/app_text.dart';
import 'app_icon.dart';

InputDecoration _decoration({String? hint, Widget? suffix, double radius = 12}) {
  OutlineInputBorder border(Color c, [double w = 1]) =>
      OutlineInputBorder(borderRadius: BorderRadius.circular(radius), borderSide: BorderSide(color: c, width: w));
  return InputDecoration(
    hintText: hint,
    hintStyle: AppText.body(15, color: AppColors.subtle),
    isDense: true,
    filled: true,
    fillColor: AppColors.surface,
    contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 15),
    enabledBorder: border(AppColors.field),
    focusedBorder: border(AppColors.accent, 2),
    border: border(AppColors.field),
    suffixIcon: suffix,
  );
}

/// Label above a bordered text field, as used on the sign-up and log-in forms.
class LabeledField extends StatelessWidget {
  const LabeledField({
    super.key,
    required this.label,
    this.initialValue,
    this.hint,
    this.helper,
    this.keyboardType,
    this.autofillHints,
    this.obscure = false,
    this.trailingLabel,
    this.style,
    this.radius = 12,
    this.controller,
    this.onChanged,
    this.onSubmitted,
  });

  final String label;
  final TextEditingController? controller;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final String? initialValue;
  final String? hint;
  final String? helper;
  final TextInputType? keyboardType;
  final Iterable<String>? autofillHints;
  final bool obscure;
  final Widget? trailingLabel;
  final TextStyle? style;
  final double radius;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [Text(label, style: AppText.label), ?trailingLabel],
        ),
        SizedBox(height: trailingLabel == null ? 6 : 2),
        obscure
            ? _PasswordField(
                initialValue: initialValue,
                autofillHints: autofillHints,
                label: label,
                controller: controller,
                onChanged: onChanged,
                onSubmitted: onSubmitted,
              )
            : TextFormField(
                controller: controller,
                onChanged: onChanged,
                onFieldSubmitted: onSubmitted,
                initialValue: controller == null ? initialValue : null,
                keyboardType: keyboardType,
                autofillHints: autofillHints,
                style: style ?? AppText.body(15),
                decoration: _decoration(hint: hint, radius: radius).copyWith(labelText: null),
              ),
        if (helper != null) ...[
          const SizedBox(height: 6),
          Text(helper!, style: AppText.caption),
        ],
      ],
    );
  }
}

class _PasswordField extends StatefulWidget {
  const _PasswordField({this.initialValue, this.autofillHints, required this.label, this.controller, this.onChanged, this.onSubmitted});

  final TextEditingController? controller;
  final ValueChanged<String>? onChanged;
  final ValueChanged<String>? onSubmitted;
  final String? initialValue;
  final Iterable<String>? autofillHints;
  final String label;

  @override
  State<_PasswordField> createState() => _PasswordFieldState();
}

class _PasswordFieldState extends State<_PasswordField> {
  bool _show = false;

  @override
  Widget build(BuildContext context) {
    return TextFormField(
      controller: widget.controller,
      onChanged: widget.onChanged,
      onFieldSubmitted: widget.onSubmitted,
      initialValue: widget.controller == null ? widget.initialValue : null,
      obscureText: !_show,
      autofillHints: widget.autofillHints,
      style: AppText.body(15),
      decoration: _decoration(
        suffix: IconButton(
          tooltip: _show ? 'Hide password' : 'Show password',
          onPressed: () => setState(() => _show = !_show),
          icon: const AppIcon(AppIcons.eye, color: AppColors.muted),
        ),
      ),
    );
  }
}

/// Plain bordered input (address, OTP code) with no label row.
class AppInput extends StatelessWidget {
  const AppInput({
    super.key,
    this.hint,
    this.initialValue,
    this.style,
    this.keyboardType,
    this.radius = 10,
    this.semanticLabel,
    this.controller,
    this.onChanged,
  });

  final TextEditingController? controller;
  final ValueChanged<String>? onChanged;
  final String? hint;
  final String? initialValue;
  final TextStyle? style;
  final TextInputType? keyboardType;
  final double radius;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      textField: true,
      label: semanticLabel,
      child: TextFormField(
        controller: controller,
        onChanged: onChanged,
        initialValue: controller == null ? initialValue : null,
        keyboardType: keyboardType,
        style: style ?? AppText.body(14),
        decoration: _decoration(hint: hint, radius: radius).copyWith(hintStyle: (style ?? AppText.body(14)).copyWith(color: AppColors.subtle)),
      ),
    );
  }
}

/// Six single-digit boxes that move focus forward and back as the user types.
class OtpBoxes extends StatefulWidget {
  const OtpBoxes({super.key, this.initial = const [], this.onChanged, this.onCompleted});

  final List<String> initial;

  /// The digits typed so far, as one string.
  final ValueChanged<String>? onChanged;

  /// Called once all six digits are in.
  final ValueChanged<String>? onCompleted;

  @override
  State<OtpBoxes> createState() => _OtpBoxesState();
}

class _OtpBoxesState extends State<OtpBoxes> {
  late final List<TextEditingController> _controllers =
      List.generate(6, (i) => TextEditingController(text: i < widget.initial.length ? widget.initial[i] : ''));
  late final List<FocusNode> _nodes = List.generate(6, (_) => FocusNode());

  String get _code => _controllers.map((c) => c.text).join();

  void _changed() {
    final code = _code;
    widget.onChanged?.call(code);
    if (code.length == 6) widget.onCompleted?.call(code);
  }

  /// Spreads a pasted or autofilled code across the boxes.
  void _fill(int from, String digits) {
    for (var j = 0; j < digits.length && from + j < 6; j++) {
      _controllers[from + j].text = digits[j];
    }
    _nodes[(from + digits.length).clamp(0, 5)].requestFocus();
  }

  @override
  void dispose() {
    for (final c in _controllers) {
      c.dispose();
    }
    for (final n in _nodes) {
      n.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final firstEmpty = widget.initial.where((d) => d.isNotEmpty).length;
    return Row(
      children: [
        for (var i = 0; i < 6; i++) ...[
          if (i > 0) const SizedBox(width: 8),
          Expanded(
            child: SizedBox(
              height: 58,
              child: Semantics(
                label: 'Digit ${i + 1}',
                child: TextField(
                  controller: _controllers[i],
                  focusNode: _nodes[i],
                  autofocus: i == firstEmpty,
                  textAlign: TextAlign.center,
                  textAlignVertical: TextAlignVertical.center,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
                  style: AppText.display(24),
                  expands: true,
                  maxLines: null,
                  decoration: _decoration().copyWith(contentPadding: EdgeInsets.zero),
                  onChanged: (v) {
                    if (v.length > 1) {
                      _fill(i, v);
                    } else if (v.isNotEmpty && i < 5) {
                      _nodes[i + 1].requestFocus();
                    } else if (v.isEmpty && i > 0) {
                      _nodes[i - 1].requestFocus();
                    }
                    _changed();
                  },
                ),
              ),
            ),
          ),
        ],
      ],
    );
  }
}
