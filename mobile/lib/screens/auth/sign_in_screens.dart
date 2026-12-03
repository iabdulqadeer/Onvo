import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../api/live.dart';
import '../../api/session.dart';
import '../../routes.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_text.dart';
import '../../widgets/app_icon.dart';
import '../../widgets/app_scaffold.dart';
import '../../widgets/buttons.dart';
import '../../widgets/fields.dart';
import '../../widgets/surfaces.dart';
import 'auth_common.dart';
import '../../brand.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> with Busy {
  final _email = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _login() async {
    final session = Session.read(context);
    final nav = Navigator.of(context);
    await run(() async {
      final mfa = await session.login(_email.text.trim(), _password.text);
      if (mfa != null) {
        nav.pushNamed(Routes.twoFactor, arguments: mfa);
      } else if (mounted) {
        session.me?.emailVerified == false ? nav.pushNamed(Routes.verifyEmail) : enterApp(context);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      back: false,
      content: [
        Text(brandName, style: AppText.display(21, weight: FontWeight.w700)),
        const AuthHeading(
          title: 'Welcome back',
          size: 32,
          topGap: 48,
          lead: 'Log in to buy, sell and manage your wallet.',
        ),
        const SizedBox(height: 28),
        AutofillGroup(
          child: Column(
            children: [
              LabeledField(
                label: 'Email',
                controller: _email,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.email],
              ),
              const SizedBox(height: 16),
              LabeledField(
                label: 'Password',
                obscure: true,
                controller: _password,
                onSubmitted: (_) => _login(),
                autofillHints: const [AutofillHints.password],
                trailingLabel: LinkText('Forgot password?', size: 13, onTap: () => Navigator.pushNamed(context, Routes.forgot)),
              ),
            ],
          ),
        ),
        if (error != null) ...[const SizedBox(height: 16), ErrorBanner(error)],
        const SizedBox(height: 24),
        AppButton(label: 'Log in', busy: busy, onPressed: _login),
        const SizedBox(height: 24),
      ],
      footer: [
        Center(
          child: Wrap(
            alignment: WrapAlignment.center,
            crossAxisAlignment: WrapCrossAlignment.center,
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

class TwoFactorScreen extends StatefulWidget {
  const TwoFactorScreen({super.key});

  @override
  State<TwoFactorScreen> createState() => _TwoFactorScreenState();
}

class _TwoFactorScreenState extends State<TwoFactorScreen> with Busy {
  String _code = '';
  bool _backup = false;
  final _backupCtl = TextEditingController();

  String? get _mfaToken => ModalRoute.of(context)?.settings.arguments as String?;

  @override
  void dispose() {
    _backupCtl.dispose();
    super.dispose();
  }

  Future<void> _confirm() async {
    final token = _mfaToken;
    if (token == null) {
      Navigator.pushNamedAndRemoveUntil(context, Routes.login, (_) => false);
      return;
    }
    final session = Session.read(context);
    final ok = await run(() async {
      await session.loginTwoFactor(token, code: _backup ? null : _code, backupCode: _backup ? _backupCtl.text.trim() : null);
      return true;
    });
    if (ok == true && mounted) enterApp(context);
  }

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
        AuthHeading(
          title: _backup ? 'Enter a backup code' : 'Enter your 2FA code',
          topGap: 20,
          lead: _backup
              ? 'Use one of the backup codes you saved when you turned on 2FA. Each code works once.'
              : 'Open your authenticator app and enter the 6-digit code for $brandName.',
        ),
        const SizedBox(height: 28),
        if (_backup)
          AppInput(controller: _backupCtl, hint: 'xxxx-xxxx', radius: 12, semanticLabel: 'Backup code', style: AppText.mono(18))
        else
          OtpBoxes(
            onChanged: (c) => setState(() => _code = c),
            onCompleted: (_) => _confirm(),
          ),
        if (error != null) ...[const SizedBox(height: 16), ErrorBanner(error)],
        const SizedBox(height: 16),
        LinkText(_backup ? 'Use the authenticator app' : 'Use a backup code instead', onTap: () => setState(() => _backup = !_backup)),
        LinkText(
          'Lost your device? Get help',
          onTap: () => showDialog<void>(
            context: context,
            builder: (c) => AlertDialog(
              title: const Text('Lost your 2FA device?'),
              content: const Text('Use a backup code, or contact support from the email on your account. We check your identity before removing 2FA.'),
              actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('OK'))],
            ),
          ),
        ),
        const SizedBox(height: 24),
      ],
      footer: [AppButton(label: 'Confirm', busy: busy, onPressed: (_backup || _code.length == 6) ? _confirm : null)],
    );
  }
}

class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> with Busy {
  final _email = TextEditingController();
  bool _sent = false;
  String? _devCode;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final api = Session.read(context).api;
    await run(() async {
      final r = await api.post('/v1/auth/forgot', {'email': _email.text.trim()}, false);
      setState(() {
        _sent = true;
        _devCode = r['devCode'] as String?;
      });
    });
  }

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
        LabeledField(
          label: 'Email',
          controller: _email,
          keyboardType: TextInputType.emailAddress,
          autofillHints: const [AutofillHints.email],
        ),
        if (error != null) ...[const SizedBox(height: 16), ErrorBanner(error)],
        if (_sent) ...[
          const SizedBox(height: 20),
          const SuccessNote('If an account exists for this email, a code is on its way. It expires in 15 minutes.'),
          DevCodeNote(_devCode),
        ],
        const SizedBox(height: 24),
      ],
      footer: [
        _sent
            ? AppButton(
                label: 'Enter code',
                onPressed: () => Navigator.pushNamed(context, Routes.reset, arguments: (email: _email.text.trim(), devCode: _devCode)),
              )
            : AppButton(label: 'Send reset code', busy: busy, onPressed: _send),
        const SizedBox(height: 16),
        Center(
          child: Wrap(
            alignment: WrapAlignment.center,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text('Remembered it? ', style: AppText.body(14, color: AppColors.muted)),
              LinkText('Log in', onTap: () => Navigator.pushNamedAndRemoveUntil(context, Routes.login, (_) => false)),
            ],
          ),
        ),
      ],
    );
  }
}

class ResetPasswordScreen extends StatefulWidget {
  const ResetPasswordScreen({super.key});

  @override
  State<ResetPasswordScreen> createState() => _ResetPasswordScreenState();
}

class _ResetPasswordScreenState extends State<ResetPasswordScreen> with Busy {
  final _code = TextEditingController();
  final _pw = TextEditingController();
  final _pw2 = TextEditingController();

  ({String email, String? devCode})? get _args => ModalRoute.of(context)?.settings.arguments as ({String email, String? devCode})?;

  @override
  void dispose() {
    _code.dispose();
    _pw.dispose();
    _pw2.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_pw.text != _pw2.text) {
      setState(() => error = ApiException(400, 'mismatch', 'The two passwords do not match.'));
      return;
    }
    final api = Session.read(context).api;
    final ok = await run(() async {
      await api.post('/v1/auth/reset', {'email': _args?.email ?? '', 'code': _code.text.replaceAll(' ', ''), 'password': _pw.text}, false);
      return true;
    });
    if (ok == true && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Password changed. Log in with your new password.')));
      Navigator.pushNamedAndRemoveUntil(context, Routes.login, (_) => false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      content: [
        const AuthHeading(title: 'Set a new password', topGap: 20),
        const SizedBox(height: 24),
        LabeledField(
          label: 'Code from your email',
          controller: _code,
          hint: '000 000',
          keyboardType: TextInputType.number,
          autofillHints: const [AutofillHints.oneTimeCode],
          style: AppText.display(18, letterSpacing: 0.15),
        ),
        DevCodeNote(_args?.devCode),
        const SizedBox(height: 16),
        LabeledField(
          label: 'New password',
          obscure: true,
          controller: _pw,
          onChanged: (_) => setState(() {}),
          autofillHints: const [AutofillHints.newPassword],
        ),
        const SizedBox(height: 10),
        PasswordRules(_pw.text),
        const SizedBox(height: 10),
        LabeledField(label: 'Repeat new password', obscure: true, controller: _pw2, autofillHints: const [AutofillHints.newPassword]),
        if (error != null) ...[const SizedBox(height: 16), ErrorBanner(error)],
        const SizedBox(height: 20),
        const NoteText(
          warning: true,
          icon: AppIcons.warning,
          text: 'For your safety, withdrawals pause for 24 hours after a password change. All other devices are signed out.',
        ),
        const SizedBox(height: 24),
      ],
      footer: [AppButton(label: 'Save new password', busy: busy, onPressed: PasswordRules.ok(_pw.text) ? _save : null)],
    );
  }
}
