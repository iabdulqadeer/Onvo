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
class Asset {
  const Asset(this.coin, this.network);
  final String coin;
  final String network;
  String get code => coin == 'BTC' ? 'BTC' : '${coin}_$network';
  String get label => coin == 'BTC' ? 'BTC' : '$coin · $network';
  int get decimals => coin == 'BTC' ? 5 : 2;
  static Asset parse(String code) {
    if (code == 'BTC') return const Asset('BTC', 'BTC');
    final p = code.split('_');
    return Asset(p[0], p[1]);
  }

  /// Network fee charged on a send, per the API's asset table.
  double get networkFee => switch (network) { 'TRC20' => 1, 'ERC20' => 4.5, 'BEP20' => 0.3, _ => 0.00002 };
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
