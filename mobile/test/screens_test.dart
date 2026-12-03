import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:material_ui/material_ui.dart';
import 'package:onvo/main.dart';
import 'package:onvo/routes.dart';

void main() {
  setUpAll(loadFonts);

  // Every screen in the design, at the design's phone size (390×844).
  for (final route in OnvoApp.routes.keys) {
    testWidgets('$route renders without layout errors', (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(OnvoApp(initialRoute: route));
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('Buy shows the address field only for an external wallet', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(const OnvoApp(initialRoute: Routes.buy));
    await tester.pumpAndSettle();
    expect(find.text('Wallet address (TRC20)'), findsNothing);

    await tester.tap(find.text('External wallet'));
    await tester.pumpAndSettle();
    expect(find.text('Wallet address (TRC20)'), findsOneWidget);

    await tester.tap(find.text('ERC20'));
    await tester.pumpAndSettle();
    expect(find.text('Wallet address (ERC20)'), findsOneWidget);
  });

  testWidgets('Compare offers updates the call to action', (tester) async {
    await tester.pumpWidget(const OnvoApp(initialRoute: Routes.quotes));
    await tester.pumpAndSettle();
    expect(find.text('Continue with Transak'), findsOneWidget);

    await tester.tap(find.text('Banxa'));
    await tester.pumpAndSettle();
    expect(find.text('Continue with Banxa'), findsOneWidget);
  });

  testWidgets('Activity filters rows', (tester) async {
    await tester.pumpWidget(const OnvoApp(initialRoute: Routes.activity));
    await tester.pumpAndSettle();
    expect(find.text('Sold USDT'), findsOneWidget);

    await tester.tap(find.text('Buys'));
    await tester.pumpAndSettle();
    expect(find.text('Sold USDT'), findsNothing);
    expect(find.text('Bought BTC'), findsOneWidget);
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
