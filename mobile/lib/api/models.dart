import 'client.dart';

double _d(Object? v) => v == null ? 0 : (v is num ? v.toDouble() : double.tryParse('$v') ?? 0);
String _s(Object? v) => v == null ? '' : '$v';
DateTime _t(Object? v) => DateTime.tryParse('$v')?.toLocal() ?? DateTime.now();

class Me {
  Me(this.json);
  final Json json;
  String get id => _s(json['id']);
  String get email => _s(json['email']);
  String get name => _s(json['name']);
  String get displayName => name.isEmpty ? email : name;
  String get countryName => _s(json['countryName']);
  bool get emailVerified => json['emailVerified'] == true;
  bool get twoFactorEnabled => json['twoFactorEnabled'] == true;
  String get kycStatus => _s(json['kycStatus']);
  bool get kycVerified => kycStatus == 'LEVEL1' || kycStatus == 'LEVEL2';
  bool get frozen => json['status'] == 'FROZEN';
  DateTime? get withdrawalsPausedUntil => json['withdrawalsPausedUntil'] == null ? null : _t(json['withdrawalsPausedUntil']);
  Json get limits => (json['limits'] as Map? ?? {}).cast<String, dynamic>();

  String get kycLabel => switch (kycStatus) {
        'LEVEL1' => 'Verified · Level 1',
        'LEVEL2' => 'Verified',
        'PENDING' => 'Checking',
        'REJECTED' => 'Not approved',
        _ => 'Not verified',
      };
}

/// Supported coin + network pairs, matching the API's asset codes.
/// Native coins (BTC, ETH, TRX, BNB) use the coin alone as their code.
class Asset {
  const Asset(this.coin, this.network);
  final String coin;
  final String network;

  static const _native = {'BTC': 'BTC', 'ETH': 'ERC20', 'TRX': 'TRC20', 'BNB': 'BEP20'};

  bool get native => _native[coin] == network;
  String get code => native ? coin : '${coin}_$network';
  String get label => coin == 'BTC' ? 'BTC' : native ? '$coin · ${_chainName[network]}' : '$coin · $network';
  int get decimals => switch (coin) { 'BTC' || 'ETH' => 5, 'BNB' => 4, _ => 2 };
  static Asset parse(String code) {
    if (_native.containsKey(code)) return Asset(code, _native[code]!);
    final p = code.split('_');
    return Asset(p[0], p.length > 1 ? p[1] : p[0]);
  }

  static const _chainName = {'ERC20': 'Ethereum', 'TRC20': 'Tron', 'BEP20': 'BNB Chain', 'BTC': 'Bitcoin'};

  /// Network fee charged on a send, per the API's asset table (the estimate endpoint has the live figure).
  double get networkFee => switch (code) {
        'ETH' => 0.0008,
        'TRX' => 1.1,
        'BNB' => 0.0005,
        _ => switch (network) { 'TRC20' => 1, 'ERC20' => 4.5, 'BEP20' => 0.3, _ => 0.00002 },
      };
}

class Offer {
  Offer(Json j)
      : partnerId = _s(j['partnerId']),
        name = _s(j['name']),
        receive = _d(j['receive']),
        partnerFee = _d(j['partnerFee']),
        platformFee = _d(j['platformFee']),
        fees = _d(j['fees']),
        methods = [for (final m in (j['methods'] as List? ?? [])) '$m'],
        successRate = _d(j['successRate']),
        verifiedBefore = j['verifiedBefore'] == true,
        best = j['best'] == true;
  final String partnerId;
  final String name;
  final double receive;
  final double partnerFee;
  final double platformFee;
  final double fees;
  final List<String> methods;
  final double successRate;
  final bool verifiedBefore;
  final bool best;
}

class Quote {
  Quote(Json j)
      : id = _s(j['id']),
        side = _s(j['side']),
        fiatCurrency = _s(j['fiatCurrency']),
        fiatAmount = _d(j['fiatAmount']),
        cryptoAmount = _d(j['cryptoAmount']),
        price = _d(j['price']),
        expiresAt = _t(j['expiresAt']),
        offers = [for (final o in (j['offers'] as List? ?? [])) Offer((o as Map).cast())];
  final String id;
  final String side;
  final String fiatCurrency;
  final double fiatAmount;
  final double cryptoAmount;
  final double price;
  final DateTime expiresAt;
  final List<Offer> offers;
  Offer? get best => offers.isEmpty ? null : offers.first;
}

class OrderEvent {
  OrderEvent(Json j)
      : to = j['to'] as String?,
        detail = _s(j['detail']),
        at = _t(j['at']);
  final String? to;
  final String detail;
  final DateTime at;
}

class Order {
  Order(this.json);
  final Json json;
  String get id => _s(json['id']);
  bool get isBuy => json['side'] == 'BUY';
  String get status => _s(json['status']);
  String get coin => _s(json['coin']);
  String get network => _s(json['network']);
  String get fiatCurrency => _s(json['fiatCurrency']);
  double get fiatAmount => _d(json['fiatAmount']);
  String get cryptoAmount => _s(json['cryptoAmount']);
  String get partnerName => _s(json['partnerName']);
  String get partnerOrderId => _s(json['partnerOrderId']);
  String get paymentMethod => _s(json['paymentMethod']);
  String get destinationType => _s(json['destinationType']);
  String? get destinationAddress => json['destinationAddress'] as String?;
  String? get payoutLabel => json['payoutLabel'] as String?;
  double get fees => _d(json['fees']);
  String? get txHash => json['txHash'] as String?;
  String? get explorerUrl => json['explorerUrl'] as String?;
  String? get depositAddress => json['depositAddress'] as String?;
  String? get checkoutUrl => json['checkoutUrl'] as String?;
  String? get failureReason => json['failureReason'] as String?;
  DateTime get createdAt => _t(json['createdAt']);
  List<OrderEvent> get events => [for (final e in (json['events'] as List? ?? [])) OrderEvent((e as Map).cast())];
  String get statusLabel => _s((json['customerStatus'] as Map?)?['label']);
  String get tone => _s((json['customerStatus'] as Map?)?['tone']);
}

class ActivityItem {
  ActivityItem(Json j)
      : id = _s(j['id']),
        ref = _s(j['ref']),
        kind = _s(j['kind']),
        direction = _s(j['direction']),
        title = _s(j['title']),
        status = _s(j['status']),
        tone = _s(j['tone']),
        coin = _s(j['coin']),
        network = _s(j['network']),
        signedAmount = _s(j['signedAmount']),
        fiat = _s(j['fiat']),
        at = _t(j['at']);
  final String id, ref, kind, direction, title, status, tone, coin, network, signedAmount, fiat;
  final DateTime at;
}

class Balance {
  Balance(Json j)
      : asset = Asset.parse(_s(j['asset'])),
        label = _s(j['label']),
        amount = _s(j['amount']),
        usd = _d(j['usd']);
  final Asset asset;
  final String label;
  final String amount;
  final double usd;
  double get value => _d(amount);
}

class AddressEntry {
  AddressEntry(Json j)
      : id = _s(j['id']),
        label = _s(j['label']),
        network = _s(j['network']),
        address = _s(j['address']),
        createdAt = _t(j['createdAt']),
        unlocksAt = _t(j['unlocksAt']),
        locked = j['locked'] == true;
  final String id, label, network, address;
  final DateTime createdAt, unlocksAt;
  final bool locked;
}

class PayoutAccount {
  PayoutAccount(Json j)
      : id = _s(j['id']),
        method = _s(j['method']),
        label = _s(j['label']),
        detail = _s(j['detail']),
        currency = _s(j['currency']);
  final String id, method, label, detail, currency;
}

class Country {
  Country(Json j)
      : code = _s(j['code']),
        name = _s(j['name']),
        fiat = _s(j['fiat']);
  final String code, name, fiat;
}

class Profile {
  Profile(this.json);
  final Json json;
  String get id => _s(json['id']);
  bool get isBusiness => json['type'] == 'BUSINESS';
  String get name => _s(json['name']);
  String get businessName => _s(json['businessName']);
  String get status => _s(json['status']);
  bool get active => status == 'ACTIVE';
  bool get inReview => status == 'PENDING_REVIEW';
  String get reviewNote => _s(json['reviewNote']);
  String get label => isBusiness ? (businessName.isEmpty ? name : businessName) : 'Personal';
}

class WalletInfo {
  WalletInfo(this.json);
  final Json json;
  String get id => _s(json['id']);
  String get asset => _s(json['asset']);
  String get coin => _s(json['coin']);
  String get network => _s(json['network']);
  String get assetLabel => _s(json['assetLabel']);
  String get name => _s(json['name']);
  String get label => _s(json['label']);
  String get address => _s(json['address']);
  String get chainNetwork => _s(json['chainNetwork']);
  bool get testnet => json['testnet'] == true;
  String get balance => _s(json['balance']);
  double get usd => _d(json['usd']);
  double get value => _d(json['balance']);
}

class CreatableAsset {
  CreatableAsset(Json j)
      : asset = _s(j['asset']),
        coin = _s(j['coin']),
        network = _s(j['network']),
        label = _s(j['label']),
        name = _s(j['name']);
  final String asset, coin, network, label, name;
}

class SwapQuote {
  SwapQuote(this.json);
  final Json json;
  String get id => _s(json['id']);
  String get fromAsset => _s(json['fromAsset']);
  String get toAsset => _s(json['toAsset']);
  String get fromCoin => _s(json['fromCoin']);
  String get toCoin => _s(json['toCoin']);
  String get fromAmount => _s(json['fromAmount']);
  String get toAmount => _s(json['toAmount']);
  String get feeAmount => _s(json['feeAmount']);
  String get feePercent => _s(json['feePercent']);
  double get usdValue => _d(json['usdValue']);
  DateTime get expiresAt => _t(json['expiresAt']);
  DateTime get at => _t(json['executedAt'] ?? json['createdAt']);
}

/// What the admin has switched on (from /v1/meta).
class CryptoFeatures {
  CryptoFeatures(Json? j) : json = j ?? const {};
  final Json json;
  Json get _f => (json['features'] as Map? ?? {}).cast<String, dynamic>();
  bool _on(String k) => json.isEmpty || _f[k] != false;
  bool get wallets => _on('wallets');
  bool get deposits => _on('deposits');
  bool get withdrawals => _on('withdrawals');
  bool get swap => _on('swap');
  bool get businessProfiles => _on('businessProfiles');
  Json? asset(String code) => [for (final a in (json['assets'] as List? ?? [])) (a as Map).cast<String, dynamic>()].where((a) => a['code'] == code).firstOrNull;
  bool assetOn(String code, String what) => asset(code)?[what] != false;
}
