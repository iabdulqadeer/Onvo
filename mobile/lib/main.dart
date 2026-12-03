import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:material_ui/material_ui.dart';

import 'routes.dart';
import 'screens/app/trade_screens.dart';
import 'screens/app/wallet_screens.dart';
import 'screens/auth/sign_in_screens.dart';
import 'screens/auth/sign_up_screens.dart';
import 'theme/app_theme.dart';

void main() {
  registerBundledFonts();
  runApp(const OnvoApp());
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

class OnvoApp extends StatelessWidget {
  const OnvoApp({super.key, this.initialRoute = Routes.welcome});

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
  };

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '[BRAND]',
      debugShowCheckedModeBanner: false,
      theme: buildAppTheme(),
      initialRoute: initialRoute,
      routes: routes,
    );
  }
}
