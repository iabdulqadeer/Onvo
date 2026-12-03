import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../api/client.dart';
import '../../api/format.dart';
import '../../api/live.dart';
import '../../api/models.dart';
import '../../api/open_url.dart';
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

class WelcomeScreen extends StatefulWidget {
  const WelcomeScreen({super.key});

  @override
  State<WelcomeScreen> createState() => _WelcomeScreenState();
}

class _WelcomeScreenState extends State<WelcomeScreen> {
  Quote? _quote;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_quote == null) _load();
  }

  // A live public quote, so the preview shows today's real price.
  Future<void> _load() async {
    try {
      final r = await Session.read(context).api.post(
        '/v1/quotes',
        {'side': 'BUY', 'asset': 'USDT_TRC20', 'fiatCurrency': 'USD', 'fiatAmount': 500, 'destination': 'inapp'},
        false,
      );
      if (mounted) setState(() => _quote = Quote(r));
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final best = _quote?.best;
    return AuthScreen(
      back: false,
      content: [
        Text(brandName, style: AppText.display(21, weight: FontWeight.w700)),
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
                  Flexible(child: _Amount(best == null ? '—' : money(best.receive), 'USDT')),
                ],
              ),
              const SizedBox(height: 14),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [Pill.info('Best of ${_quote?.offers.length ?? 4} offers'), const Pill.neutral('All fees shown')],
              ),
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

class _SignUpScreenState extends State<SignUpScreen> with Busy {
  final _email = TextEditingController();
  final _password = TextEditingController();
  Country? _country;
  List<Country>? _countries;
  bool _agreed = false;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _pickCountry() async {
    final api = Session.read(context).api;
    try {
      _countries ??= [for (final c in ((await api.get('/v1/meta', auth: false))['countries'] as List)) Country((c as Map).cast())];
    } catch (e) {
      setState(() => error = e);
      return;
    }
    if (!mounted) return;
    final picked = await showModalBottomSheet<Country>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      builder: (c) => _CountrySheet(_countries!),
    );
    if (picked != null) setState(() => _country = picked);
  }

  Future<void> _create() async {
    if (_country == null) {
      setState(() => error = ApiException(400, 'country', 'Select your country of residence.'));
      return;
    }
    final session = Session.read(context);
    final nav = Navigator.of(context);
    await run(() async {
      final devCode = await session.signUp(email: _email.text.trim(), password: _password.text, country: _country!.code);
      nav.pushNamed(Routes.verifyEmail, arguments: devCode);
    });
  }

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      content: [
        const AuthHeading(step: 'Step 1 of 4', title: 'Create your account'),
        const SizedBox(height: 24),
        LabeledField(
          label: 'Email',
          controller: _email,
          hint: 'you@example.com',
          keyboardType: TextInputType.emailAddress,
          autofillHints: const [AutofillHints.email],
        ),
        const SizedBox(height: 16),
        LabeledField(
          label: 'Password',
          obscure: true,
          controller: _password,
          onChanged: (_) => setState(() {}),
          autofillHints: const [AutofillHints.newPassword],
          helper: _password.text.isEmpty ? 'At least 12 characters, with a number and a symbol.' : null,
        ),
        if (_password.text.isNotEmpty) ...[const SizedBox(height: 10), PasswordRules(_password.text)],
        const SizedBox(height: 16),
        Text('Country of residence', style: AppText.label),
        const SizedBox(height: 6),
        _SelectBox(label: _country?.name ?? 'Select country', selected: _country != null, onTap: _pickCountry),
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
        if (error != null) ...[const SizedBox(height: 16), ErrorBanner(error)],
        const SizedBox(height: 24),
      ],
      footer: [
        AppButton(label: 'Create account', busy: busy, onPressed: _agreed && PasswordRules.ok(_password.text) ? _create : null),
        const SizedBox(height: 16),
        _AltAction(prompt: 'Already have an account? ', action: 'Log in', route: Routes.login),
      ],
    );
  }
}

class _CountrySheet extends StatefulWidget {
  const _CountrySheet(this.countries);

  final List<Country> countries;

  @override
  State<_CountrySheet> createState() => _CountrySheetState();
}

class _CountrySheetState extends State<_CountrySheet> {
  String _q = '';

  @override
  Widget build(BuildContext context) {
    final list = widget.countries.where((c) => c.name.toLowerCase().contains(_q.toLowerCase())).toList();
    return SafeArea(
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.75,
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 20, 20, 8),
              child: AppInput(hint: 'Search countries', semanticLabel: 'Search countries', radius: 12, onChanged: (v) => setState(() => _q = v)),
            ),
            Expanded(
              child: ListView.builder(
                itemCount: list.length,
                itemBuilder: (c, i) => ListTile(
                  title: Text(list[i].name, style: AppText.body(15)),
                  trailing: Text(list[i].fiat, style: AppText.caption),
                  onTap: () => Navigator.pop(c, list[i]),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _SelectBox extends StatelessWidget {
  const _SelectBox({required this.label, required this.onTap, this.selected = false});

  final String label;
  final bool selected;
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
              Expanded(child: Text(label, style: AppText.body(15, color: selected ? AppColors.ink : AppColors.subtle))),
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
      child: Wrap(
        alignment: WrapAlignment.center,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          Text(prompt, style: AppText.body(14, color: AppColors.muted)),
          LinkText(action, onTap: () => Navigator.pushNamed(context, route)),
        ],
      ),
    );
  }
}

class VerifyEmailScreen extends StatefulWidget {
  const VerifyEmailScreen({super.key});

  @override
  State<VerifyEmailScreen> createState() => _VerifyEmailScreenState();
}

class _VerifyEmailScreenState extends State<VerifyEmailScreen> with Busy {
  String _code = '';
  String? _devCode;
  bool _argsRead = false;
  int _cooldown = 45;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _startCooldown();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_argsRead) {
      _argsRead = true;
      _devCode = ModalRoute.of(context)?.settings.arguments as String?;
    }
  }

  void _startCooldown() {
    _timer?.cancel();
    _cooldown = 45;
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (_cooldown <= 1) t.cancel();
      setState(() => _cooldown--);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _verify() async {
    final session = Session.read(context);
    final nav = Navigator.of(context);
    final ok = await run(() async {
      await session.verifyEmail(_code);
      return true;
    });
    if (ok == true) nav.pushNamed(Routes.setup2fa);
  }

  Future<void> _resend() async {
    final api = Session.read(context).api;
    await run(() async {
      final r = await api.post('/v1/auth/verify-email/resend');
      setState(() => _devCode = r['devCode'] as String?);
      _startCooldown();
    });
  }

  static String _mask(String email) {
    final at = email.indexOf('@');
    if (at < 1) return email;
    return '${email[0]}•••••${email.substring(at)}';
  }

  @override
  Widget build(BuildContext context) {
    final email = Session.of(context).me?.email ?? '';
    return AuthScreen(
      content: [
        const AuthHeading(step: 'Step 2 of 4', title: 'Check your email'),
        const SizedBox(height: 10),
        Text.rich(
          TextSpan(
            text: 'Enter the 6-digit code we sent to ',
            children: [
              TextSpan(text: _mask(email), style: AppText.body(15, weight: FontWeight.w600)),
              const TextSpan(text: '.'),
            ],
          ),
          style: AppText.body(15, color: AppColors.muted, height: 1.55),
        ),
        const SizedBox(height: 28),
        OtpBoxes(onChanged: (c) => setState(() => _code = c), onCompleted: (_) => _verify()),
        DevCodeNote(_devCode),
        if (error != null) ...[const SizedBox(height: 16), ErrorBanner(error)],
        const SizedBox(height: 18),
        if (_cooldown > 0)
          Text.rich(
            TextSpan(
              text: "Didn't get it? Check spam, or ",
              children: [TextSpan(text: 'resend in ${mmss(_cooldown)}', style: AppText.body(14, weight: FontWeight.w600, color: AppColors.subtle))],
            ),
            style: AppText.body(14, color: AppColors.muted),
          )
        else
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text("Didn't get it? Check spam, or ", style: AppText.body(14, color: AppColors.muted)),
              LinkText('resend code', onTap: _resend),
            ],
          ),
        const SizedBox(height: 8),
        LinkText('Use a different email', onTap: () async {
          final session = Session.read(context);
          final nav = Navigator.of(context);
          await session.logout();
          nav.pushNamedAndRemoveUntil(Routes.signUp, ModalRoute.withName(Routes.welcome));
        }),
        const SizedBox(height: 24),
      ],
      footer: [AppButton(label: 'Verify email', busy: busy, onPressed: _code.length == 6 ? _verify : null)],
    );
  }
}

/// Turns on 2FA. Opened from sign-up (then continues to identity) or from
/// Account (then goes back).
class Setup2faScreen extends StatefulWidget {
  const Setup2faScreen({super.key});

  @override
  State<Setup2faScreen> createState() => _Setup2faScreenState();
}

class _Setup2faScreenState extends State<Setup2faScreen> with Busy {
  bool _copied = false;
  ({String secret, String url})? _setup;
  final _code = TextEditingController();

  bool get _fromAccount => ModalRoute.of(context)?.settings.arguments == 'account';

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_setup == null && !busy && error == null) _start();
  }

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    final api = Session.read(context).api;
    await run(() async {
      final r = await api.post('/v1/me/2fa/setup');
      setState(() => _setup = (secret: '${r['secret']}', url: '${r['otpauthUrl']}'));
    });
  }

  void _next() => _fromAccount ? Navigator.pop(context) : Navigator.pushNamed(context, Routes.identity);

  Future<void> _enable() async {
    final session = Session.read(context);
    final r = await run(() => session.api.post('/v1/me/2fa/enable', {'code': _code.text.replaceAll(' ', '')}));
    if (r == null || !mounted) return;
    await session.reload();
    if (!mounted) return;
    final codes = [for (final c in (r['backupCodes'] as List? ?? [])) '$c'];
    await showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (c) => AlertDialog(
        title: const Text('Save your backup codes'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Each code works once if you lose your phone. They will not be shown again.', style: AppText.body(14, color: AppColors.muted)),
            const SizedBox(height: 12),
            SelectableText(codes.join('\n'), style: AppText.mono(15, height: 1.6)),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Clipboard.setData(ClipboardData(text: codes.join('\n'))), child: const Text('Copy')),
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('I saved them')),
        ],
      ),
    );
    if (mounted) _next();
  }

  @override
  Widget build(BuildContext context) {
    return AuthScreen(
      content: [
        AuthHeading(
          step: _fromAccount ? null : 'Step 3 of 4',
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
                    child: _setup == null
                        ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2))
                        : Semantics(
                            label: 'QR code for your authenticator app',
                            child: QrImageView(data: _setup!.url, size: 100, padding: EdgeInsets.zero),
                          ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Or enter this key', style: AppText.caption),
                        const SizedBox(height: 4),
                        SelectableText(_setup?.secret ?? '…', style: AppText.mono(13, height: 1.5)),
                        const SizedBox(height: 6),
                        OutlinedButton(
                          onPressed: _setup == null
                              ? null
                              : () {
                                  Clipboard.setData(ClipboardData(text: _setup!.secret));
                                  setState(() => _copied = true);
                                },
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
                controller: _code,
                onChanged: (_) => setState(() {}),
                hint: '000 000',
                radius: 12,
                keyboardType: TextInputType.number,
                semanticLabel: '6-digit code',
                style: AppText.display(22, letterSpacing: 0.2),
              ),
            ],
          ),
        ),
        if (error != null) ...[const SizedBox(height: 16), ErrorBanner(error)],
        const SizedBox(height: 24),
      ],
      footer: [
        AppButton(label: 'Turn on 2FA', busy: busy, onPressed: _setup != null && _code.text.replaceAll(' ', '').length == 6 ? _enable : null),
        const SizedBox(height: 6),
        AppButton(label: 'Set up later', height: 44, variant: AppButtonVariant.text, onPressed: _next),
      ],
    );
  }
}

class IdentityScreen extends StatefulWidget {
  const IdentityScreen({super.key});

  static const _needs = [
    (AppIcons.idCard, 'Photo ID', 'Passport, national ID card or driving licence'),
    (AppIcons.selfie, 'A quick selfie', 'To match your face to your ID'),
    (AppIcons.home, 'Your home address', 'Country, city and street'),
  ];

  @override
  State<IdentityScreen> createState() => _IdentityScreenState();
}

class _IdentityScreenState extends State<IdentityScreen> with Busy {
  Future<void> _start() async {
    final api = Session.read(context).api;
    final r = await run(() => api.post('/v1/me/kyc'));
    // Hosted identity check (Sumsub): continue in the browser; the app updates when the result arrives.
    final url = r?['url'] as String?;
    if (url != null && url.isNotEmpty) await openExternal(url);
  }

  @override
  Widget build(BuildContext context) {
    final me = Session.of(context).me;
    final status = me?.kycStatus ?? 'NOT_STARTED';
    return AuthScreen(
      content: [
        AuthHeading(
          step: ModalRoute.of(context)?.settings.arguments == 'account' ? null : 'Step 4 of 4',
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
              for (final (icon, title, sub) in IdentityScreen._needs) ...[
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
        switch (status) {
          'PENDING' => const NoteText(icon: AppIcons.info, text: 'Checking your documents. This usually takes a minute; this screen updates by itself.'),
          'LEVEL1' || 'LEVEL2' => const SuccessNote('Your identity is verified. The in-app wallet is ready to use.'),
          'REJECTED' => const NoteText(warning: true, icon: AppIcons.warning, text: 'We could not verify your identity. Contact support to try again.'),
          _ => const NoteText(
              icon: AppIcons.shield,
              text: 'Checks are run by our verification partner, [KYC VENDOR]. Your documents are stored with them, not on our servers.',
            ),
        },
        if (error != null) ...[const SizedBox(height: 16), ErrorBanner(error)],
        const SizedBox(height: 24),
      ],
      footer: [
        if (me?.kycVerified == true)
          AppButton(label: 'Continue', onPressed: () => enterApp(context))
        else ...[
          AppButton(
            label: status == 'PENDING' ? 'Checking…' : 'Start verification',
            busy: busy,
            onPressed: status == 'PENDING' || status == 'REJECTED' ? null : _start,
          ),
          const SizedBox(height: 6),
          AppButton(label: 'Do this later', height: 44, variant: AppButtonVariant.text, onPressed: () => enterApp(context)),
          Center(
            child: Text(
              'You can still buy to your own wallet. The partner checks you at payment.',
              textAlign: TextAlign.center,
              style: AppText.body(12.5, color: AppColors.subtle, height: 1.5),
            ),
          ),
        ],
      ],
    );
  }
}
