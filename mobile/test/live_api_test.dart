// End-to-end check of the app's API layer against a running server:
//   cd server && npm start      (simulator mode, seeded database)
//   cd mobile && LIVE_API=http://localhost:4000 flutter test test/live_api_test.dart
@Tags(['live'])
library;

import 'dart:async';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:onvo/api/models.dart';
import 'package:onvo/api/client.dart';
import 'package:onvo/api/realtime.dart';
import 'package:onvo/api/session.dart';
import 'package:onvo/api/token_store.dart';

void main() {
  final base = Platform.environment['LIVE_API'];

  setUpAll(() => HttpOverrides.global = null);

  test('sign in with 2FA, buy, and follow the order live to completion', () async {
    final api = ApiClient(tokens: MemoryTokenStore(), baseUrl: base!);
    final session = Session(api: api, realtime: Realtime(api));
    addTearDown(session.dispose);

    final mfa = await session.login('a.mensah@example.com', 'Onvo-demo-2026!');
    expect(mfa, isNotNull);
    final totp = await Process.run('npm', ['run', '-s', 'totp', '--', 'a.mensah@example.com'], workingDirectory: '../server');
    final code = '${totp.stdout}'.trim().split('\n').last.trim();
    await session.loginTwoFactor(mfa!, code: code);
    expect(session.me?.email, 'a.mensah@example.com');

    final connected = session.realtime.on({'connected'}).first.timeout(const Duration(seconds: 10));
    await connected;

    final q = Quote(await api.post('/v1/quotes', {'side': 'BUY', 'asset': 'USDT_TRC20', 'fiatCurrency': 'USD', 'fiatAmount': 120, 'destination': 'inapp'}));
    expect(q.offers, isNotEmpty);

    final seen = <String>[];
    final done = Completer<void>();
    final sub = session.realtime.on({'order.updated'}).listen((e) {
      final s = '${(e.data as Map)['status']}';
      seen.add(s);
      if (s == 'COMPLETED' && !done.isCompleted) done.complete();
    });
    addTearDown(sub.cancel);

    final o = Order(((await api.post('/v1/orders', {'quoteId': q.id, 'partnerId': q.best!.partnerId, 'destination': 'inapp'}))['order'] as Map).cast());
    expect(o.status, 'AWAITING_PAYMENT');
    await done.future.timeout(const Duration(seconds: 60));
    expect(seen, containsAllInOrder(['PAYMENT_CONFIRMED', 'CRYPTO_SENT', 'COMPLETED']));

    final after = Order(((await api.get('/v1/orders/${o.id}'))['order'] as Map).cast());
    expect(after.statusLabel, 'Completed');
  }, skip: base == null ? 'Set LIVE_API to run against a server' : false, timeout: const Timeout(Duration(minutes: 2)));
}
