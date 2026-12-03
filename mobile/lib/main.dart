import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:material_ui/material_ui.dart';

import 'api/session.dart';
import 'routes.dart';
import 'screens/app/crypto_screens.dart';
import 'screens/app/trade_screens.dart';
import 'screens/app/wallet_screens.dart';
import 'screens/auth/sign_in_screens.dart';
import 'screens/auth/sign_up_screens.dart';
import 'theme/app_theme.dart';
import 'brand.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  registerBundledFonts();
  final session = Session.secure();
  final signedIn = await session.restore();
  final me = session.me;
  runApp(OnvoApp(
    session: session,
    initialRoute: !signedIn ? Routes.welcome : (me != null && !me.emailVerified ? Routes.verifyEmail : Routes.buy),
  ));
}

/// Fonts ship in `assets/google_fonts/`; never fetch them over the network.
void registerBundledFonts() {
  GoogleFonts.config.allowRuntimeFetching = false;
  for (final name in ['inter', 'spacegrotesk', 'jetbrainsmono']) {
    LicenseRegistry.addLicense(() async* {
      final text = await rootBundle.loadString('assets/google_fonts/OFL-$name.txt');
      yield LicenseEntryWithLineBreaks(['google_fonts'], text);
    });
  }
}

class OnvoApp extends StatefulWidget {
  const OnvoApp({super.key, required this.session, this.initialRoute = Routes.welcome});

  final Session session;
  final String initialRoute;

  static final Map<String, WidgetBuilder> routes = {
    Routes.welcome: (_) => const WelcomeScreen(),
    Routes.signUp: (_) => const SignUpScreen(),
    Routes.verifyEmail: (_) => const VerifyEmailScreen(),
    Routes.setup2fa: (_) => const Setup2faScreen(),
    Routes.identity: (_) => const IdentityScreen(),
    Routes.login: (_) => const LoginScreen(),
    Routes.twoFactor: (_) => const TwoFactorScreen(),
    Routes.forgot: (_) => const ForgotPasswordScreen(),
    Routes.reset: (_) => const ResetPasswordScreen(),
    Routes.buy: (_) => const BuyScreen(),
    Routes.sell: (_) => const SellScreen(),
    Routes.quotes: (_) => const QuotesScreen(),
    Routes.order: (_) => const OrderScreen(),
    Routes.wallet: (_) => const WalletScreen(),
    Routes.activity: (_) => const ActivityScreen(),
    Routes.receive: (_) => const ReceiveScreen(),
    Routes.send: (_) => const SendScreen(),
    Routes.account: (_) => const AccountScreen(),
    Routes.walletDetail: (_) => const WalletDetailScreen(),
    Routes.swap: (_) => const SwapScreen(),
    Routes.business: (_) => const BusinessScreen(),
  };

  @override
  State<OnvoApp> createState() => _OnvoAppState();
}

class _OnvoAppState extends State<OnvoApp> {
  final _nav = GlobalKey<NavigatorState>();
  late bool _wasSignedIn = widget.session.signedIn;

  @override
  void initState() {
    super.initState();
    widget.session.addListener(_onSession);
  }

  @override
  void dispose() {
    widget.session.removeListener(_onSession);
    super.dispose();
  }

  // When the session ends (signed out elsewhere, password reset, expired),
  // go back to log-in.
  void _onSession() {
    final now = widget.session.signedIn;
    if (_wasSignedIn && !now) _nav.currentState?.pushNamedAndRemoveUntil(Routes.login, (_) => false);
    _wasSignedIn = now;
  }

  @override
  Widget build(BuildContext context) {
    return SessionScope(
      session: widget.session,
      child: MaterialApp(
        title: brandName,
        navigatorKey: _nav,
        debugShowCheckedModeBanner: false,
        theme: buildAppTheme(),
        initialRoute: widget.initialRoute,
        routes: OnvoApp.routes,
      ),
    );
  }
}
