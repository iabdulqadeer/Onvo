import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:onvo/api/client.dart';
import 'package:onvo/api/realtime.dart';
import 'package:onvo/api/session.dart';
import 'package:onvo/api/token_store.dart';

final _now = DateTime.now().toUtc();
String _iso(Duration ago) => _now.subtract(ago).toIso8601String();

Map<String, dynamic> me({bool twoFactor = true, String kyc = 'LEVEL2'}) => {
      'id': 'u1',
      'email': 'amara@example.com',
      'name': 'Amara Mensah',
      'country': 'GH',
      'countryName': 'Ghana',
      'emailVerified': true,
      'twoFactorEnabled': twoFactor,
      'kycStatus': kyc,
      'status': 'ACTIVE',
      'limits': {'buyDaily': '20000.00', 'sellDaily': '20000.00', 'withdrawDaily': '10000.00'},
    };

Map<String, dynamic> quote(String side) => {
      'id': 'q1',
      'side': side,
      'fiatCurrency': side == 'BUY' ? 'USD' : 'EUR',
      'fiatAmount': 500,
      'cryptoAmount': side == 'BUY' ? null : 500,
      'price': 1,
      'expiresAt': _now.add(const Duration(seconds: 60)).toIso8601String(),
      'offers': [
        for (final (i, n, r, f) in [(0, 'Transak', 487.90, 12.10), (1, 'MoonPay', 486.40, 13.60), (2, 'Banxa', 485.10, 14.90)])
          {
            'partnerId': n.toLowerCase(),
            'name': n,
            'receive': r,
            'partnerFee': f - 2.5,
            'platformFee': 2.5,
            'fees': f,
            'methods': ['Card', 'Apple Pay'],
            'successRate': 95,
            'verifiedBefore': i == 0,
            'best': i == 0,
          },
      ],
    };

Map<String, dynamic> order({String status = 'CRYPTO_SENT'}) => {
      'id': 'R-20417',
      'side': 'BUY',
      'status': status,
      'coin': 'USDT',
      'network': 'TRC20',
      'fiatCurrency': 'USD',
      'fiatAmount': '500.00',
      'cryptoAmount': '487.90',
      'partnerName': 'Transak',
      'partnerOrderId': 'TR-8f2a91',
      'paymentMethod': 'Card',
      'destinationType': 'inapp',
      'fees': '12.10',
      'txHash': '93c04e328c1d',
      'createdAt': _iso(const Duration(minutes: 5)),
      'events': [
        {'to': 'CREATED', 'detail': 'Quote locked', 'at': _iso(const Duration(minutes: 5))},
        {'to': 'AWAITING_PAYMENT', 'detail': 'User sent to checkout', 'at': _iso(const Duration(minutes: 5))},
      ],
      'customerStatus': {'label': status == 'COMPLETED' ? 'Completed' : 'Coins on the way', 'tone': status == 'COMPLETED' ? 'done' : 'sent'},
    };

final activity = [
  {'id': 'R-20417', 'ref': 'order', 'kind': 'buy', 'direction': 'in', 'title': 'Bought USDT', 'status': 'Coins on the way', 'tone': 'sent', 'coin': 'USDT', 'network': 'TRC20', 'signedAmount': '+487.90', 'fiat': '500.00 USD', 'at': _iso(const Duration(minutes: 5))},
  {'id': 'R-20388', 'ref': 'order', 'kind': 'sell', 'direction': 'out', 'title': 'Sold USDT', 'status': 'Paid to bank', 'tone': 'done', 'coin': 'USDT', 'network': 'TRC20', 'signedAmount': '−500.00', 'fiat': '451.70 EUR', 'at': _iso(const Duration(days: 1))},
  {'id': 't1', 'ref': 'transfer', 'kind': 'transfer', 'direction': 'in', 'title': 'Received USDC', 'status': 'Completed', 'tone': 'done', 'coin': 'USDC', 'network': 'ERC20', 'signedAmount': '+200.00', 'fiat': 'From external wallet', 'at': _iso(const Duration(days: 5))},
  {'id': 'R-20090', 'ref': 'order', 'kind': 'buy', 'direction': 'in', 'title': 'Bought BTC', 'status': 'Completed', 'tone': 'done', 'coin': 'BTC', 'network': 'BTC', 'signedAmount': '+0.00052', 'fiat': '55.00 USD', 'at': _iso(const Duration(days: 8))},
];

/// Answers the customer API from fixtures and records every request.
class FakeApi {
  FakeApi({this.signedIn = true, Map<String, dynamic>? user}) : user = user ?? me();

  bool signedIn;
  Map<String, dynamic> user;
  final requests = <http.Request>[];
  Map<String, dynamic> currentOrder = order();

  http.Response _json(Object body, [int status = 200]) => http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json'});

  Future<http.Response> handle(http.Request r) async {
    requests.add(r);
    final path = r.url.path;
    final body = r.body.isEmpty ? <String, dynamic>{} : jsonDecode(r.body) as Map<String, dynamic>;
    switch ((r.method, path)) {
      case ('POST', '/v1/auth/login'):
        if (body['password'] != 'Onvo-demo-2026!') return _json({'error': {'code': 'invalid_credentials', 'message': 'Email or password is not right.'}}, 401);
        return _json({'mfaRequired': true, 'mfaToken': 'mfa'});
      case ('POST', '/v1/auth/login/2fa'):
        if (body['code'] != '123456') return _json({'error': {'code': 'code_invalid', 'message': 'That code is not right.'}}, 400);
        signedIn = true;
        return _json({'user': user, 'accessToken': 'a', 'refreshToken': 'r'});
      case ('GET', '/v1/me'):
        return _json({'user': user, 'usage': {'buyToday': '500.00', 'sellToday': '0.00', 'withdrawToday': '0.00'}, 'counts': {'sessions': 2, 'addresses': 3}});
      case ('POST', '/v1/quotes'):
        return _json(quote('${body['side']}'));
      case ('POST', '/v1/orders'):
        currentOrder = order(status: 'AWAITING_PAYMENT');
        return _json({'order': currentOrder});
      case ('GET', '/v1/orders'):
        return _json({'orders': [currentOrder]});
      case ('GET', '/v1/wallet'):
        return _json({
          'totalUsd': '1240.50',
          'balances': [
            {'asset': 'USDT_TRC20', 'label': 'USDT (TRC20)', 'amount': '987.90', 'usd': '987.90'},
            {'asset': 'USDC_ERC20', 'label': 'USDC (ERC20)', 'amount': '200.00', 'usd': '200.00'},
            {'asset': 'BTC', 'label': 'BTC', 'amount': '0.00052', 'usd': '52.60'},
          ],
          'recent': activity.take(3).toList(),
        });
      case ('GET', '/v1/activity'):
        final f = r.url.queryParameters['filter'] ?? 'all';
        final kind = {'buys': 'buy', 'sells': 'sell', 'transfers': 'transfer'}[f];
        return _json({'items': activity.where((a) => kind == null || a['kind'] == kind).toList()});
      case ('GET', '/v1/me/payout-accounts'):
        return _json({
          'accounts': [
            {'id': 'p1', 'method': 'bank', 'label': 'Bank transfer', 'detail': 'EUR account ···· 4410', 'currency': 'EUR'},
            {'id': 'p2', 'method': 'card', 'label': 'Visa debit card', 'detail': 'Card ···· 7731', 'currency': 'EUR'},
          ],
        });
      case ('GET', '/v1/address-book'):
        return _json({
          'entries': [
            {'id': 'a1', 'label': 'My Ledger', 'network': 'TRC20', 'address': 'TQ7mXz4k1p9aZq2W8kLp', 'createdAt': _iso(const Duration(days: 90)), 'unlocksAt': _iso(const Duration(days: 89)), 'locked': false},
            {'id': 'a2', 'label': 'Friend', 'network': 'TRC20', 'address': 'TBx2Lm0pQr7sT9uQ9aZ', 'createdAt': _iso(const Duration(hours: 6)), 'unlocksAt': _now.add(const Duration(hours: 18)).toIso8601String(), 'locked': true},
          ],
        });
      case ('GET', '/v1/wallet/deposit-address'):
        return _json({'network': r.url.queryParameters['network'], 'address': 'TXdemo${r.url.queryParameters['network']}address0001'});
      case ('GET', '/v1/meta'):
        return _json({'countries': [{'code': 'GH', 'name': 'Ghana', 'fiat': 'GHS'}, {'code': 'NG', 'name': 'Nigeria', 'fiat': 'NGN'}]});
      case ('POST', '/v1/me/2fa/setup'):
        return _json({'secret': 'JBSWY3DPEHPK3PXP', 'otpauthUrl': 'otpauth://totp/Onvo:amara?secret=JBSWY3DPEHPK3PXP'});
      case ('GET', '/v1/me/sessions'):
        return _json({'sessions': []});
    }
    if (r.method == 'GET' && path.startsWith('/v1/orders/')) return _json({'order': currentOrder});
    return _json({'error': {'code': 'not_found', 'message': 'Not found'}}, 404);
  }

  Session session() {
    final api = ApiClient(
      tokens: MemoryTokenStore(signedIn ? const Tokens('a', 'r') : null),
      httpClient: MockClient(handle),
      baseUrl: 'http://api.test',
    );
    final s = Session(api: api, realtime: Realtime(api, enabled: false));
    return s;
  }
}
