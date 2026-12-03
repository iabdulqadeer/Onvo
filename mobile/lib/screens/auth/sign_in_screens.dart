import 'package:material_ui/material_ui.dart';

import '../../routes.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_text.dart';
import '../../widgets/app_icon.dart';
import '../../widgets/app_scaffold.dart';
import '../../widgets/buttons.dart';
import '../../widgets/fields.dart';
import '../../widgets/surfaces.dart';

void _enterApp(BuildContext context) => Navigator.pushNamedAndRemoveUntil(context, Routes.buy, (_) => false);

class LoginScreen extends StatelessWidget {
  const LoginScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      back: false,
      content: [
        Text('[BRAND]', style: AppText.display(21, weight: FontWeight.w700)),
        const AuthHeading(
          title: 'Welcome back',
          size: 32,
          topGap: 48,
          lead: 'Log in to buy, sell and manage your wallet.',
        ),
        const SizedBox(height: 28),
        const LabeledField(
          label: 'Email',
          initialValue: 'amara@example.com',
          keyboardType: TextInputType.emailAddress,
          autofillHints: [AutofillHints.email],
        ),
        const SizedBox(height: 16),
        LabeledField(
          label: 'Password',
          obscure: true,
          autofillHints: const [AutofillHints.password],
          trailingLabel: LinkText('Forgot password?', size: 13, onTap: () => Navigator.pushNamed(context, Routes.forgot)),
        ),
        const SizedBox(height: 24),
        AppButton(label: 'Log in', onPressed: () => Navigator.pushNamed(context, Routes.twoFactor)),
        const SizedBox(height: 20),
        Row(
          children: [
            const Expanded(child: Divider(color: AppColors.line, height: 1)),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Text('or', style: AppText.body(13, color: AppColors.subtle)),
            ),
            const Expanded(child: Divider(color: AppColors.line, height: 1)),
          ],
        ),
        const SizedBox(height: 20),
        AppButton(
          label: 'Log in with Face ID',
          icon: AppIcons.faceId,
          variant: AppButtonVariant.outline,
          onPressed: () => _enterApp(context),
        ),
        const SizedBox(height: 8),
        Center(child: Text('Only on devices you have signed in on before.', style: AppText.body(12.5, color: AppColors.subtle))),
        const SizedBox(height: 24),
      ],
      footer: [
        Center(
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('New here? ', style: AppText.body(14, color: AppColors.muted)),
              LinkText('Create an account', onTap: () => Navigator.pushNamed(context, Routes.signUp)),
            ],
          ),
        ),
      ],
    );
  }
}

class TwoFactorScreen extends StatelessWidget {
  const TwoFactorScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      content: [
        const SizedBox(height: 20),
        Container(
          width: 56,
          height: 56,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: AppColors.accentSoft, borderRadius: BorderRadius.circular(16)),
          child: const AppIcon(AppIcons.shieldCheck, size: 28, color: AppColors.accent),
        ),
        const AuthHeading(
          title: 'Enter your 2FA code',
          topGap: 20,
          lead: 'Open your authenticator app and enter the 6-digit code for [BRAND].',
        ),
        const SizedBox(height: 28),
        const OtpBoxes(),
        const SizedBox(height: 16),
        LinkText('Use a backup code instead', onTap: () {}),
        LinkText('Lost your device? Get help', onTap: () {}),
        const SizedBox(height: 24),
      ],
      footer: [AppButton(label: 'Confirm', onPressed: () => _enterApp(context))],
    );
  }
}

class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  bool _sent = false;

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      content: [
        const AuthHeading(
          title: 'Reset your password',
          topGap: 20,
          lead: 'Enter your account email. We will send you a code to set a new password.',
        ),
        const SizedBox(height: 28),
        const LabeledField(
          label: 'Email',
          initialValue: 'amara@example.com',
          keyboardType: TextInputType.emailAddress,
          autofillHints: [AutofillHints.email],
        ),
        if (_sent) ...[
          const SizedBox(height: 20),
          Semantics(
            liveRegion: true,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              decoration: BoxDecoration(color: AppColors.successBg, borderRadius: BorderRadius.circular(14)),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const AppIcon(AppIcons.check, strokeWidth: 2.4, color: AppColors.successFg),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      'If an account exists for this email, a code is on its way. It expires in 15 minutes.',
                      style: AppText.body(14, height: 1.5, color: const Color(0xFF0B4A30)),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
        const SizedBox(height: 24),
      ],
      footer: [
        _sent
            ? AppButton(label: 'Enter code', onPressed: () => Navigator.pushNamed(context, Routes.reset))
            : AppButton(label: 'Send reset code', onPressed: () => setState(() => _sent = true)),
        const SizedBox(height: 16),
        Center(
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('Remembered it? ', style: AppText.body(14, color: AppColors.muted)),
              LinkText('Log in', onTap: () => Navigator.popUntil(context, ModalRoute.withName(Routes.login))),
            ],
          ),
        ),
      ],
    );
  }
}

class ResetPasswordScreen extends StatelessWidget {
  const ResetPasswordScreen({super.key});

  static const _rules = ['At least 12 characters', 'Includes a number', 'Includes a symbol'];

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      content: [
        const AuthHeading(title: 'Set a new password', topGap: 20),
        const SizedBox(height: 24),
        LabeledField(
          label: 'Code from your email',
          initialValue: '584 302',
          keyboardType: TextInputType.number,
          autofillHints: const [AutofillHints.oneTimeCode],
          style: AppText.display(18, letterSpacing: 0.15),
        ),
        const SizedBox(height: 16),
        const LabeledField(label: 'New password', obscure: true, autofillHints: [AutofillHints.newPassword]),
        const SizedBox(height: 10),
        Semantics(
          label: 'Password rules',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (final r in _rules)
                Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: Row(
                    children: [
                      const AppIcon(AppIcons.check, size: 16, strokeWidth: 2.6, color: AppColors.successFg),
                      const SizedBox(width: 8),
                      Text(r, style: AppText.body(13, color: AppColors.successFg)),
                    ],
                  ),
                ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        const LabeledField(label: 'Repeat new password', obscure: true, autofillHints: [AutofillHints.newPassword]),
        const SizedBox(height: 20),
        const NoteText(
          warning: true,
          icon: AppIcons.warning,
          text: 'For your safety, withdrawals pause for 24 hours after a password change. All other devices are signed out.',
        ),
        const SizedBox(height: 24),
      ],
      footer: [
        AppButton(
          label: 'Save new password',
          onPressed: () => Navigator.popUntil(context, ModalRoute.withName(Routes.login)),
        ),
      ],
    );
  }
}
