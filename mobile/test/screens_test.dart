import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:material_ui/material_ui.dart';
import 'package:onvo/main.dart';
import 'package:onvo/routes.dart';

import 'fake_api.dart';

Future<FakeApi> pumpApp(WidgetTester tester, String route, {bool signedIn = true}) async {
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final fake = FakeApi(signedIn: signedIn);
  final session = fake.session();
  await tester.runAsync(session.restore);
  await tester.pumpWidget(OnvoApp(session: session, initialRoute: route));
  await settle(tester);
  return fake;
}

/// Lets fake HTTP responses arrive, then settles animations.
Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 5; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
    await tester.pump(const Duration(milliseconds: 400));
  }
  await tester.pumpAndSettle();
}

void main() {
  setUpAll(loadFonts);

  // Every screen in the design, at the design's phone size (390×844).
  for (final route in OnvoApp.routes.keys) {
    testWidgets('$route renders without layout errors', (tester) async {
      await pumpApp(tester, route, signedIn: ![Routes.welcome, Routes.login, Routes.signUp, Routes.forgot].contains(route));
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('Buy shows live offer and the address field only for an external wallet', (tester) async {
    await pumpApp(tester, Routes.buy);
    expect(find.text('487.90'), findsOneWidget);
    expect(find.textContaining('Best of 3 offers · Transak'), findsOneWidget);
    expect(find.text('Wallet address (TRC20)'), findsNothing);

    await tester.tap(find.text('External wallet'));
    await settle(tester);
    expect(find.text('Wallet address (TRC20)'), findsOneWidget);

    await tester.tap(find.text('ERC20'));
    await settle(tester);
    expect(find.text('Wallet address (ERC20)'), findsOneWidget);
  });

  testWidgets('Compare offers places an order and opens it', (tester) async {
    final fake = await pumpApp(tester, Routes.quotes);
    expect(find.text('Continue with Transak'), findsOneWidget);

    await tester.tap(find.text('Banxa'));
    await settle(tester);
    expect(find.text('Continue with Banxa'), findsOneWidget);

    await tester.tap(find.text('Continue with Banxa'));
    await settle(tester);
    final placed = fake.requests.where((r) => r.method == 'POST' && r.url.path == '/v1/orders').single;
    expect(placed.body, contains('"partnerId":"banxa"'));
    expect(find.text('Order R-20417'), findsOneWidget);
    expect(find.text('Cancel order'), findsOneWidget);
  });

  testWidgets('Activity filters rows from the API', (tester) async {
    await pumpApp(tester, Routes.activity);
    expect(find.text('Sold USDT'), findsOneWidget);

    await tester.tap(find.text('Buys'));
    await settle(tester);
    expect(find.text('Sold USDT'), findsNothing);
    expect(find.text('Bought BTC'), findsOneWidget);
  });

  testWidgets('Log in with 2FA enters the app', (tester) async {
    await pumpApp(tester, Routes.login, signedIn: false);
    await tester.enterText(find.byType(TextFormField).at(0), 'amara@example.com');
    await tester.enterText(find.byType(TextFormField).at(1), 'wrong');
    await tester.tap(find.text('Log in'));
    await settle(tester);
    expect(find.text('Email or password is not right.'), findsOneWidget);

    await tester.enterText(find.byType(TextFormField).at(1), 'Onvo-demo-2026!');
    await tester.tap(find.text('Log in'));
    await settle(tester);
    expect(find.text('Enter your 2FA code'), findsOneWidget);

    await tester.enterText(find.byType(TextField).first, '123456');
    await settle(tester);
    expect(find.text('You pay'), findsOneWidget);
  });

  testWidgets('Wallet shows balances from the API', (tester) async {
    await pumpApp(tester, Routes.wallet);
    expect(find.text('1,240.50 '), findsNothing);
    expect(find.textContaining('1,240.50'), findsOneWidget);
    expect(find.text('987.90'), findsOneWidget);
  });

  testWidgets('Wallet lists labelled wallets and switches to the business profile', (tester) async {
    final fake = await pumpApp(tester, Routes.wallet);
    expect(find.text('Everyday USDT'), findsOneWidget);
    expect(find.text('Savings'), findsOneWidget);
    await tester.tap(find.text('Mensah Trading Ltd').first);
    await settle(tester);
    expect(find.text('Supplier payments'), findsOneWidget);
    expect(fake.requests.any((r) => r.headers['x-profile-id'] == 'pb1'), isTrue);
  });

  testWidgets('Creating a wallet posts the coin and label', (tester) async {
    final fake = await pumpApp(tester, Routes.wallet);
    await tester.tap(find.text('New wallet'));
    await settle(tester);
    await tester.enterText(find.byType(TextField).last, 'Gas money');
    await tester.tap(find.text('Create wallet'));
    await settle(tester);
    final post = fake.requests.lastWhere((r) => r.method == 'POST' && r.url.path == '/v1/wallets');
    expect(post.body, contains('Gas money'));
    expect(post.body, contains('USDT_ERC20'));
  });

  testWidgets('Swap gets a rate and executes it', (tester) async {
    final fake = await pumpApp(tester, Routes.swap);
    await tester.enterText(find.byType(TextField).first, '50');
    await settle(tester);
    await tester.tap(find.text('Get rate'));
    await settle(tester);
    expect(find.text('0.00050556 BTC'), findsOneWidget);
    await tester.tap(find.text('Confirm swap'));
    await settle(tester);
    expect(fake.requests.any((r) => r.url.path == '/v1/swap/sw1/execute'), isTrue);
    expect(find.textContaining('Swapped 50 USDT'), findsOneWidget);
  });
}

/// Loads the bundled fonts before any frame, so layout is measured with the
/// real glyphs rather than the wide fallback test font.
Future<void> loadFonts() async {
  registerBundledFonts();
  for (final w in [FontWeight.w400, FontWeight.w500, FontWeight.w600, FontWeight.w700]) {
    GoogleFonts.inter(fontWeight: w);
  }
  for (final w in [FontWeight.w500, FontWeight.w600, FontWeight.w700]) {
    GoogleFonts.spaceGrotesk(fontWeight: w);
  }
  GoogleFonts.jetBrainsMono();
  await GoogleFonts.pendingFonts();
}
