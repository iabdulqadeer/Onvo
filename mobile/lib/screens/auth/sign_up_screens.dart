import 'package:material_ui/material_ui.dart';

import '../../routes.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_text.dart';
import '../../widgets/app_icon.dart';
import '../../widgets/app_scaffold.dart';
import '../../widgets/buttons.dart';
import '../../widgets/fields.dart';
import '../../widgets/surfaces.dart';

class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      back: false,
      content: [
        Text('[BRAND]', style: AppText.display(21, weight: FontWeight.w700)),
        const SizedBox(height: 44),
        AppCard(
          radius: 20,
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('You pay', style: AppText.body(13, color: AppColors.muted)),
                  Text('You get about', style: AppText.body(13, color: AppColors.muted)),
                ],
              ),
              const SizedBox(height: 4),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Flexible(child: _Amount('500', 'USD')),
                  const Padding(
                    padding: EdgeInsets.symmetric(horizontal: 8),
                    child: AppIcon(AppIcons.arrowRight, size: 22, strokeWidth: 2.2, color: AppColors.accent),
                  ),
                  const Flexible(child: _Amount('487.90', 'USDT')),
                ],
              ),
              const SizedBox(height: 14),
              const Wrap(spacing: 6, runSpacing: 6, children: [Pill.info('Best of 4 offers'), Pill.neutral('All fees shown')]),
            ],
          ),
        ),
        const SizedBox(height: 40),
        Text(
          'Buy and sell crypto at the best price',
          style: AppText.display(38, weight: FontWeight.w700, height: 1.06, letterSpacing: -0.02),
        ),
        const SizedBox(height: 14),
        Text(
          'We compare licensed partners on every order. Pay by card, Apple Pay, Google Pay or bank transfer.',
          style: AppText.body(16, color: AppColors.muted, height: 1.55),
        ),
        const SizedBox(height: 24),
      ],
      footer: [
        AppButton(label: 'Create account', onPressed: () => Navigator.pushNamed(context, Routes.signUp)),
        const SizedBox(height: 12),
        AppButton(
          label: 'Log in',
          variant: AppButtonVariant.outline,
          onPressed: () => Navigator.pushNamed(context, Routes.login),
        ),
        const SizedBox(height: 18),
        Center(
          child: Text.rich(
            TextSpan(
              text: 'By continuing you agree to our ',
              children: [
                TextSpan(text: 'Terms', style: AppText.body(12.5, color: AppColors.accent)),
                const TextSpan(text: ' and '),
                TextSpan(text: 'Privacy Policy', style: AppText.body(12.5, color: AppColors.accent)),
                const TextSpan(text: '.'),
              ],
            ),
            textAlign: TextAlign.center,
            style: AppText.body(12.5, color: AppColors.subtle, height: 1.5),
          ),
        ),
      ],
    );
  }
}

class _Amount extends StatelessWidget {
  const _Amount(this.value, this.unit);

  final String value;
  final String unit;

  @override
  Widget build(BuildContext context) {
    return FittedBox(
      fit: BoxFit.scaleDown,
      child: Text.rich(
        TextSpan(text: '$value ', children: [TextSpan(text: unit, style: AppText.display(15))]),
        style: AppText.display(26),
      ),
    );
  }
}

class SignUpScreen extends StatefulWidget {
  const SignUpScreen({super.key});

  @override
  State<SignUpScreen> createState() => _SignUpScreenState();
}

class _SignUpScreenState extends State<SignUpScreen> {
  bool _agreed = false;

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      content: [
        const AuthHeading(step: 'Step 1 of 4', title: 'Create your account'),
        const SizedBox(height: 24),
        const LabeledField(
          label: 'Email',
          hint: 'you@example.com',
          keyboardType: TextInputType.emailAddress,
          autofillHints: [AutofillHints.email],
        ),
        const SizedBox(height: 16),
        const LabeledField(
          label: 'Password',
          obscure: true,
          autofillHints: [AutofillHints.newPassword],
          helper: 'At least 12 characters, with a number and a symbol.',
        ),
        const SizedBox(height: 16),
        Text('Country of residence', style: AppText.label),
        const SizedBox(height: 6),
        _SelectBox(label: 'Select country', onTap: () {}),
        const SizedBox(height: 6),
        Text('The service is not available in every country.', style: AppText.caption),
        const SizedBox(height: 16),
        MergeSemantics(
          child: InkWell(
            onTap: () => setState(() => _agreed = !_agreed),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(
                  width: 20,
                  height: 20,
                  child: Checkbox(
                    value: _agreed,
                    onChanged: (v) => setState(() => _agreed = v ?? false),
                    activeColor: AppColors.accent,
                    side: const BorderSide(color: AppColors.muted, width: 1.5),
                    materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text.rich(
                    TextSpan(
                      text: 'I agree to the ',
                      children: [
                        TextSpan(text: 'Terms', style: AppText.body(14, color: AppColors.accent)),
                        const TextSpan(text: ' and '),
                        TextSpan(text: 'Privacy Policy', style: AppText.body(14, color: AppColors.accent)),
                        const TextSpan(text: ', and I am 18 or older.'),
                      ],
                    ),
                    style: AppText.body(14, height: 1.45),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 24),
      ],
      footer: [
        AppButton(label: 'Create account', onPressed: () => Navigator.pushNamed(context, Routes.verifyEmail)),
        const SizedBox(height: 16),
        _AltAction(prompt: 'Already have an account? ', action: 'Log in', route: Routes.login),
      ],
    );
  }
}

class _SelectBox extends StatelessWidget {
  const _SelectBox({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: const BorderSide(color: AppColors.field)),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Container(
          height: 50,
          padding: const EdgeInsets.symmetric(horizontal: 14),
          child: Row(
            children: [
              Expanded(child: Text(label, style: AppText.body(15, color: AppColors.subtle))),
              const AppIcon(AppIcons.chevronDown, size: 16, strokeWidth: 2.4, color: AppColors.muted),
            ],
          ),
        ),
      ),
    );
  }
}

class _AltAction extends StatelessWidget {
  const _AltAction({required this.prompt, required this.action, required this.route});

  final String prompt;
  final String action;
  final String route;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(prompt, style: AppText.body(14, color: AppColors.muted)),
          LinkText(action, onTap: () => Navigator.pushNamed(context, route)),
        ],
      ),
    );
  }
}

class VerifyEmailScreen extends StatelessWidget {
  const VerifyEmailScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      content: [
        const AuthHeading(step: 'Step 2 of 4', title: 'Check your email'),
        const SizedBox(height: 10),
        Text.rich(
          TextSpan(
            text: 'Enter the 6-digit code we sent to ',
            children: [
              TextSpan(text: 'a•••••@example.com', style: AppText.body(15, weight: FontWeight.w600)),
              const TextSpan(text: '.'),
            ],
          ),
          style: AppText.body(15, color: AppColors.muted, height: 1.55),
        ),
        const SizedBox(height: 28),
        const OtpBoxes(),
        const SizedBox(height: 18),
        Text.rich(
          TextSpan(
            text: "Didn't get it? Check spam, or ",
            children: [TextSpan(text: 'resend in 0:45', style: AppText.body(14, weight: FontWeight.w600, color: AppColors.subtle))],
          ),
          style: AppText.body(14, color: AppColors.muted),
        ),
        const SizedBox(height: 8),
        LinkText('Change email address', onTap: () => Navigator.maybePop(context)),
        const SizedBox(height: 24),
      ],
      footer: [AppButton(label: 'Verify email', onPressed: () => Navigator.pushNamed(context, Routes.setup2fa))],
    );
  }
}

class Setup2faScreen extends StatefulWidget {
  const Setup2faScreen({super.key});

  @override
  State<Setup2faScreen> createState() => _Setup2faScreenState();
}

class _Setup2faScreenState extends State<Setup2faScreen> {
  bool _copied = false;

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      content: [
        const AuthHeading(
          step: 'Step 3 of 4',
          title: 'Protect your account',
          topGap: 8,
          lead: 'Two-factor authentication (2FA) is needed for every withdrawal and sign-in on a new device.',
        ),
        const SizedBox(height: 20),
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('1. Scan with an authenticator app', style: AppText.body(14, weight: FontWeight.w600)),
              const SizedBox(height: 12),
              Row(
                children: [
                  Container(
                    width: 112,
                    height: 112,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      border: Border.all(color: AppColors.line),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const QrPlaceholder(size: 92, semanticLabel: 'QR code for your authenticator app'),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Or enter this key', style: AppText.caption),
                        const SizedBox(height: 4),
                        Text('[SETUP KEY]', style: AppText.mono(14, height: 1.5)),
                        const SizedBox(height: 6),
                        OutlinedButton(
                          onPressed: () => setState(() => _copied = true),
                          style: OutlinedButton.styleFrom(
                            minimumSize: const Size(0, 40),
                            padding: const EdgeInsets.symmetric(horizontal: 12),
                            foregroundColor: AppColors.ink,
                            side: const BorderSide(color: AppColors.field),
                            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            textStyle: AppText.body(13, weight: FontWeight.w600),
                          ),
                          child: Text(_copied ? 'Copied' : 'Copy key'),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('2. Enter the 6-digit code from the app', style: AppText.body(14, weight: FontWeight.w600)),
              const SizedBox(height: 10),
              AppInput(
                hint: '000 000',
                radius: 12,
                keyboardType: TextInputType.number,
                semanticLabel: '6-digit code',
                style: AppText.display(22, letterSpacing: 0.2),
              ),
            ],
          ),
        ),
        const SizedBox(height: 24),
      ],
      footer: [
        AppButton(label: 'Turn on 2FA', onPressed: () => Navigator.pushNamed(context, Routes.identity)),
        const SizedBox(height: 6),
        AppButton(
          label: 'Set up later',
          height: 44,
          variant: AppButtonVariant.text,
          onPressed: () => Navigator.pushNamed(context, Routes.identity),
        ),
      ],
    );
  }
}

class IdentityScreen extends StatelessWidget {
  const IdentityScreen({super.key});

  static const _needs = [
    (AppIcons.idCard, 'Photo ID', 'Passport, national ID card or driving licence'),
    (AppIcons.selfie, 'A quick selfie', 'To match your face to your ID'),
    (AppIcons.home, 'Your home address', 'Country, city and street'),
  ];

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      content: [
        const AuthHeading(
          step: 'Step 4 of 4',
          title: 'Verify your identity',
          topGap: 8,
          lead: 'Needed to use the in-app wallet and to raise your limits.',
        ),
        const SizedBox(height: 20),
        AppCard(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 6),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('You will need', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.muted)),
              const SizedBox(height: 4),
              for (final (icon, title, sub) in _needs) ...[
                const RowDivider(),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: Row(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(color: AppColors.accentSoft, borderRadius: BorderRadius.circular(12)),
                        child: AppIcon(icon, color: AppColors.accent),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(title, style: AppText.body(15, weight: FontWeight.w600)),
                            const SizedBox(height: 2),
                            Text(sub, style: AppText.body(13, color: AppColors.muted)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 16),
        const NoteText(
          icon: AppIcons.shield,
          text: 'Checks are run by our verification partner, [KYC VENDOR]. Your documents are stored with them, not on our servers.',
        ),
        const SizedBox(height: 24),
      ],
      footer: [
        AppButton(label: 'Start verification', onPressed: () {}),
        const SizedBox(height: 6),
        AppButton(
          label: 'Do this later',
          height: 44,
          variant: AppButtonVariant.text,
          onPressed: () => Navigator.pushNamedAndRemoveUntil(context, Routes.buy, (_) => false),
        ),
        Center(
          child: Text(
            'You can still buy to your own wallet. The partner checks you at payment.',
            textAlign: TextAlign.center,
            style: AppText.body(12.5, color: AppColors.subtle, height: 1.5),
          ),
        ),
      ],
    );
  }
}
