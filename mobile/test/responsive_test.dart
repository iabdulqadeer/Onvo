import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:onvo/main.dart';
import 'package:onvo/routes.dart';

import 'screens_test.dart' show loadFonts, settle;
import 'fake_api.dart';

/// Phone, small phone, landscape and tablet sizes (logical pixels).
const sizes = {
  'small phone 320x568': Size(320, 568),
  'phone 360x640': Size(360, 640),
  'large phone 430x932': Size(430, 932),
  'phone landscape 844x390': Size(844, 390),
  'tablet 768x1024': Size(768, 1024),
  'tablet landscape 1366x1024': Size(1366, 1024),
};

const _signedOut = [Routes.welcome, Routes.login, Routes.signUp, Routes.forgot];

void main() {
  setUpAll(loadFonts);

  for (final MapEntry(key: name, value: size) in sizes.entries) {
    for (final scale in [1.0, 1.3]) {
      group('$name text ×$scale', () {
        for (final route in OnvoApp.routes.keys) {
          testWidgets(route, (tester) async {
            tester.view.physicalSize = size;
            tester.view.devicePixelRatio = 1;
            tester.platformDispatcher.textScaleFactorTestValue = scale;
            addTearDown(tester.view.reset);
            addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
            final fake = FakeApi(signedIn: !_signedOut.contains(route));
            final session = fake.session();
            await tester.runAsync(session.restore);
            await tester.pumpWidget(OnvoApp(session: session, initialRoute: route));
            await settle(tester);
            expect(tester.takeException(), isNull);
            // Nothing collapsed to zero size (a body squeezed to 0 px throws no error).
            for (final e in find.byType(Scrollable).evaluate()) {
              final box = e.renderObject! as RenderBox;
              expect(box.size.height, greaterThan(0), reason: 'a scrollable on $route has no height');
              expect(box.size.width, greaterThan(0), reason: 'a scrollable on $route has no width');
            }
          });
        }
      });
    }
  }
}
