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

Map<String, dynamic> wallet(String id, String asset, String coin, String network, String label, String balance, {String profileId = 'pr1'}) => {
      'id': id,
      'profileId': profileId,
      'asset': asset,
      'coin': coin,
      'network': network,
      'assetLabel': coin == 'BTC' ? 'BTC' : '$coin ($network)',
      'name': coin == 'BTC' ? 'Bitcoin' : 'Tether',
      'label': label,
      'address': coin == 'BTC' ? 'tb1qdemo0000000000000000000000000000' : 'TXdemo${id}address0001',
      'blockchain': coin == 'BTC' ? 'bitcoin' : 'tron',
      'chainNetwork': coin == 'BTC' ? 'testnet' : 'nile',
      'testnet': true,
      'balance': balance,
      'usd': balance,
      'createdAt': _iso(const Duration(days: 30)),
    };

Map<String, dynamic> swapQuote({String status = 'QUOTED'}) => {
      'id': 'sw1',
      'fromAsset': 'USDT_TRC20',
      'toAsset': 'BTC',
      'fromCoin': 'USDT',
      'toCoin': 'BTC',
      'fromLabel': 'USDT (TRC20)',
      'toLabel': 'BTC',
      'fromAmount': '50',
      'toAmount': '0.00050556',
      'rate': '0.0000101112',
      'feePercent': '0.5',
      'feeAmount': '0.25',
      'usdValue': '50.00',
      'status': status,
      'priceSource': 'simulated',
      'expiresAt': _now.add(const Duration(seconds: 20)).toIso8601String(),
      'executedAt': status == 'COMPLETED' ? _iso(Duration.zero) : null,
      'createdAt': _iso(Duration.zero),
    };

/// Answers the customer API from fixtures and records every request.
class FakeApi {
  FakeApi({this.signedIn = true, Map<String, dynamic>? user}) : user = user ?? me();

  bool signedIn;
  Map<String, dynamic> user;
  final requests = <http.Request>[];
  Map<String, dynamic> currentOrder = order();
  bool businessApplied = true;
  final wallets = <Map<String, dynamic>>[
    wallet('w1', 'USDT_TRC20', 'USDT', 'TRC20', 'Everyday USDT', '987.90'),
    wallet('w2', 'BTC', 'BTC', 'BTC', 'Savings', '0.00052'),
  ];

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
            {'asset': 'ETH', 'label': 'ETH (Ethereum)', 'amount': '0.01000', 'usd': '34.50'},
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
        return _json({
          'countries': [{'code': 'GH', 'name': 'Ghana', 'fiat': 'GHS'}, {'code': 'NG', 'name': 'Nigeria', 'fiat': 'NGN'}],
          'crypto': {
            'custody': {'enabled': true, 'provider': 'simulator', 'live': false, 'networkType': 'test'},
            'features': {'wallets': true, 'deposits': true, 'withdrawals': true, 'swap': true, 'businessProfiles': true},
            'assets': [
              for (final c in ['USDT_TRC20', 'USDC_ERC20', 'BTC', 'ETH', 'TRX'])
                {'code': c, 'enabled': true, 'wallets': true, 'deposits': true, 'withdrawals': true, 'swap': true, 'minWithdrawal': '0', 'withdrawalFee': c == 'BTC' ? '0.00002' : '1'},
            ],
          },
        });
      case ('GET', '/v1/profiles'):
        return _json({
          'profiles': [
            {'id': 'pr1', 'type': 'PERSONAL', 'name': 'Amara Mensah', 'status': 'ACTIVE'},
            if (businessApplied) {'id': 'pb1', 'type': 'BUSINESS', 'name': 'Mensah Trading Ltd', 'businessName': 'Mensah Trading Ltd', 'status': 'ACTIVE'},
          ],
        });
      case ('POST', '/v1/profiles/business'):
        businessApplied = true;
        return _json({'profile': {'id': 'pb1', 'type': 'BUSINESS', 'name': body['businessName'], 'businessName': body['businessName'], 'status': 'PENDING_REVIEW'}});
      case ('GET', '/v1/wallets'):
        final have = wallets.map((w) => w['asset']).toSet();
        return _json({
          'profileId': r.headers['x-profile-id'] ?? 'pr1',
          'wallets': r.headers['x-profile-id'] == 'pb1' ? [wallet('w9', 'USDT_TRC20', 'USDT', 'TRC20', 'Supplier payments', '13500.00', profileId: 'pb1')] : wallets,
          'creatable': [
            for (final (a, c, n, l) in [('USDT_ERC20', 'USDT', 'ERC20', 'USDT (ERC20)'), ('ETH', 'ETH', 'ERC20', 'ETH (Ethereum)'), ('TRX', 'TRX', 'TRC20', 'TRX (Tron)')])
              if (!have.contains(a)) {'asset': a, 'coin': c, 'network': n, 'label': l, 'name': c},
          ],
          'totalUsd': '1040.50',
        });
      case ('POST', '/v1/wallets'):
        final w = wallet('w${wallets.length + 1}', '${body['asset']}', '${body['asset']}'.split('_').first, '${body['asset']}'.contains('_') ? '${body['asset']}'.split('_').last : 'ERC20', '${body['label'] ?? body['asset']}', '0.00');
        wallets.add(w);
        return _json({'wallet': w});
      case ('POST', '/v1/withdrawals/estimate'):
        final amount = (body['amount'] as num).toDouble();
        return _json({
          'estimate': {'amount': amount.toStringAsFixed(2), 'fee': '1.00', 'total': (amount + 1).toStringAsFixed(2), 'receive': amount.toStringAsFixed(2), 'available': '987.90', 'enough': amount + 1 <= 987.90, 'internal': false, 'network': null, 'warning': null},
        });
      case ('POST', '/v1/transfers'):
        return _json({'transfer': {'id': 't9', 'status': 'PROCESSING', 'internal': false}});
      case ('GET', '/v1/swap/rates'):
        return _json({
          'feePercent': 0.5,
          'minUsd': 1,
          'maxUsd': 25000,
          'quoteTtlSeconds': 20,
          'source': 'simulated',
          'assets': [
            {'asset': 'USDT_TRC20', 'coin': 'USDT', 'network': 'TRC20', 'label': 'USDT (TRC20)', 'usd': 1},
            {'asset': 'BTC', 'coin': 'BTC', 'network': 'BTC', 'label': 'BTC', 'usd': 98400},
            {'asset': 'ETH', 'coin': 'ETH', 'network': 'ERC20', 'label': 'ETH (Ethereum)', 'usd': 3450},
          ],
        });
      case ('POST', '/v1/swap/quote'):
        return _json({'quote': swapQuote()});
      case ('POST', '/v1/swap/sw1/execute'):
        return _json({'swap': swapQuote(status: 'COMPLETED')});
      case ('POST', '/v1/me/2fa/setup'):
        return _json({'secret': 'JBSWY3DPEHPK3PXP', 'otpauthUrl': 'otpauth://totp/Onvo:amara?secret=JBSWY3DPEHPK3PXP'});
      case ('GET', '/v1/me/sessions'):
        return _json({'sessions': []});
    }
    if (r.method == 'GET' && path.startsWith('/v1/orders/')) return _json({'order': currentOrder});
    if (path.startsWith('/v1/wallets/')) {
      final id = path.split('/').last;
      final w = wallets.where((x) => x['id'] == id).firstOrNull ?? wallets.first;
      if (r.method == 'PATCH') w['label'] = body['label'];
      return _json({
        'wallet': w,
        'transfers': [
          {'id': 't1', 'direction': 'IN', 'asset': w['asset'], 'coin': w['coin'], 'network': w['network'], 'amount': '200.00', 'status': 'COMPLETED', 'createdAt': _iso(const Duration(days: 5)), 'internal': false},
        ],
      });
    }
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
