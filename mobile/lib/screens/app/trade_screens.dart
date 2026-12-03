import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../api/format.dart';
import '../../api/live.dart';
import '../../api/models.dart';
import '../../api/open_url.dart';
import '../../api/session.dart';
import '../../routes.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_text.dart';
import '../../widgets/app_icon.dart';
import '../../widgets/app_scaffold.dart';
import '../../widgets/buttons.dart';
import '../../widgets/choices.dart';
import '../../widgets/fields.dart';
import '../../widgets/surfaces.dart';

enum Network { trc20, erc20, bep20 }

extension NetworkLabel on Network {
  String get label => name.toUpperCase();
}

enum WalletSide { inApp, external }

String _walletLabel(WalletSide w) => w == WalletSide.inApp ? 'In-app wallet' : 'External wallet';

const fiats = ['USD', 'EUR', 'GBP', 'NGN', 'BRL', 'PHP', 'ZAR', 'GHS'];
const coins = ['USDT', 'USDC', 'BTC'];

/// What the user picked on Buy or Sell, carried to Compare offers.
class TradeDraft {
  const TradeDraft({
    required this.isBuy,
    required this.fiat,
    required this.asset,
    required this.amount,
    required this.inApp,
    this.address,
    this.payoutAccountId,
  });
  final bool isBuy;
  final String fiat;
  final Asset asset;

  /// Fiat to pay (buy) or coins to sell (sell).
  final double amount;
  final bool inApp;
  final String? address;
  final String? payoutAccountId;

  Json get quoteBody => {
        'side': isBuy ? 'BUY' : 'SELL',
        'asset': asset.code,
        'fiatCurrency': fiat,
        if (isBuy) 'fiatAmount': amount else 'cryptoAmount': amount,
        'destination': inApp ? 'inapp' : 'external',
      };
}

Future<String?> _pick(BuildContext context, String title, List<String> options, String current) {
  return showModalBottomSheet<String>(
    context: context,
    backgroundColor: AppColors.surface,
    builder: (c) => SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 18, 20, 6), child: Text(title, style: AppText.display(18))),
          for (final o in options)
            ListTile(
              title: Text(o, style: AppText.body(15, weight: o == current ? FontWeight.w600 : FontWeight.w400)),
              trailing: o == current ? const AppIcon(AppIcons.check, color: AppColors.accent) : null,
              onTap: () => Navigator.pop(c, o),
            ),
        ],
      ),
    ),
  );
}

/// Fetches a quote as inputs change (debounced) and again before it expires.
mixin LiveQuote<W extends StatefulWidget> on State<W> {
  Quote? quote;
  Object? quoteError;
  int secondsLeft = 0;
  Timer? _debounce;
  Timer? _tick;
  int _seq = 0;

  /// The request body, or null when the inputs are not complete.
  Json? get quoteRequest;

  void requote({bool now = false}) {
    _debounce?.cancel();
    _debounce = Timer(Duration(milliseconds: now ? 0 : 350), _fetch);
  }

  Future<void> _fetch() async {
    final body = quoteRequest;
    final n = ++_seq;
    if (body == null) {
      setState(() => quote = null);
      return;
    }
    try {
      final q = Quote(await Session.read(context).api.post('/v1/quotes', body));
      if (!mounted || n != _seq) return;
      setState(() {
        quote = q;
        quoteError = null;
        secondsLeft = q.expiresAt.difference(DateTime.now()).inSeconds.clamp(0, 999);
      });
      _tick?.cancel();
      _tick = Timer.periodic(const Duration(seconds: 1), (t) {
        if (!mounted) return;
        setState(() => secondsLeft = quote!.expiresAt.difference(DateTime.now()).inSeconds.clamp(0, 999));
        if (secondsLeft == 0) {
          t.cancel();
          _fetch();
        }
      });
    } catch (e) {
      if (!mounted || n != _seq) return;
      setState(() {
        quote = null;
        quoteError = e;
      });
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _tick?.cancel();
    super.dispose();
  }
}

/// Buy / Sell segmented switch at the top of both trade screens.
class _TradeSwitch extends StatelessWidget {
  const _TradeSwitch({required this.isBuy});

  final bool isBuy;

  @override
  Widget build(BuildContext context) {
    return SegmentedTabs(
      labels: const ['Buy', 'Sell'],
      selected: isBuy ? 0 : 1,
      onSelected: (i) {
        if ((i == 0) != isBuy) Navigator.pushReplacementNamed(context, i == 0 ? Routes.buy : Routes.sell);
      },
    );
  }
}

class _Chip extends StatelessWidget {
  const _Chip(this.label, {required this.onTap, this.light = false});

  final String label;
  final VoidCallback onTap;
  final bool light;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: 'Change $label',
      child: Material(
        color: light ? AppColors.surface : AppColors.fill,
        shape: StadiumBorder(side: light ? const BorderSide(color: AppColors.line) : BorderSide.none),
        child: InkWell(
          onTap: onTap,
          customBorder: const StadiumBorder(),
          child: Container(
            height: 44,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            alignment: Alignment.center,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(label, style: AppText.body(15, weight: FontWeight.w600)),
                const SizedBox(width: 6),
                const AppIcon(AppIcons.chevronDown, size: 14, strokeWidth: 2.5, color: AppColors.muted),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Big amount input with currency chip, then the estimated amount received.
class _AmountCard extends StatelessWidget {
  const _AmountCard({
    required this.label,
    required this.controller,
    required this.onChanged,
    required this.currency,
    required this.onCurrency,
    required this.getValue,
    required this.getUnit,
    required this.onUnit,
    this.trailingLabel,
  });

  final String label;
  final TextEditingController controller;
  final ValueChanged<String> onChanged;
  final String currency;
  final VoidCallback onCurrency;
  final String getValue;
  final String getUnit;
  final VoidCallback onUnit;
  final Widget? trailingLabel;

  @override
  Widget build(BuildContext context) {
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            runSpacing: 2,
            children: [Text(label, style: AppText.label), ?trailingLabel],
          ),
          const SizedBox(height: 4),
          Row(
            children: [
              Expanded(
                child: Semantics(
                  label: label,
                  child: TextField(
                    controller: controller,
                    onChanged: onChanged,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d.]'))],
                    style: AppText.display(40),
                    decoration: const InputDecoration(border: InputBorder.none, isDense: true, contentPadding: EdgeInsets.zero),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              _Chip(currency, onTap: onCurrency),
            ],
          ),
          const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Divider(height: 1, color: AppColors.line)),
          Text('You get about', style: AppText.label),
          const SizedBox(height: 4),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Flexible(child: Semantics(liveRegion: true, child: Text(getValue, style: AppText.display(28)))),
              _Chip(getUnit, onTap: onUnit, light: true),
            ],
          ),
        ],
      ),
    );
  }
}

class _SectionLabel extends StatelessWidget {
  const _SectionLabel(this.text);

  final String text;

  @override
  Widget build(BuildContext context) =>
      Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(text, style: AppText.label));
}

class BuyScreen extends StatefulWidget {
  const BuyScreen({super.key});

  @override
  State<BuyScreen> createState() => _BuyScreenState();
}

class _BuyScreenState extends State<BuyScreen> with LiveQuote {
  final _amount = TextEditingController(text: '500');
  final _address = TextEditingController();
  String _fiat = 'USD';
  String _coin = 'USDT';
  Network _net = Network.trc20;
  WalletSide _dest = WalletSide.inApp;

  Asset get _asset => Asset(_coin, _coin == 'BTC' ? 'BTC' : _net.label);
  double get _value => double.tryParse(_amount.text) ?? 0;

  @override
  Json? get quoteRequest => _value > 0 ? _draft.quoteBody : null;

  TradeDraft get _draft => TradeDraft(
        isBuy: true,
        fiat: _fiat,
        asset: _asset,
        amount: _value,
        inApp: _dest == WalletSide.inApp,
        address: _address.text.trim(),
      );

  @override
  void initState() {
    super.initState();
    requote(now: true);
  }

  @override
  void dispose() {
    _amount.dispose();
    _address.dispose();
    super.dispose();
  }

  void _set(VoidCallback f) {
    setState(f);
    requote();
  }

  bool get _ready => quote?.best != null && (_dest == WalletSide.inApp || _address.text.trim().length > 20);

  @override
  Widget build(BuildContext context) {
    final best = quote?.best;
    return AppScreen(
      header: const AppHeader.brand(),
      tab: AppTab.buy,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        children: [
          const _TradeSwitch(isBuy: true),
          const SizedBox(height: 16),
          _AmountCard(
            label: 'You pay',
            controller: _amount,
            onChanged: (_) => _set(() {}),
            currency: _fiat,
            onCurrency: () async {
              final f = await _pick(context, 'Pay with', fiats, _fiat);
              if (f != null) _set(() => _fiat = f);
            },
            getValue: best == null ? '—' : money(best.receive, _asset.decimals),
            getUnit: _coin,
            onUnit: () async {
              final c = await _pick(context, 'Coin to buy', coins, _coin);
              if (c != null) _set(() => _coin = c);
            },
          ),
          if (_coin != 'BTC') ...[
            const SizedBox(height: 16),
            const _SectionLabel('Network'),
            OptionRow(options: Network.values, value: _net, labelOf: (n) => n.label, onChanged: (n) => _set(() => _net = n)),
          ],
          const SizedBox(height: 16),
          const _SectionLabel('Deliver to'),
          OptionRow(
            options: WalletSide.values,
            value: _dest,
            labelOf: _walletLabel,
            onChanged: (d) => _set(() => _dest = d),
          ),
          if (_dest == WalletSide.external) ...[
            const SizedBox(height: 10),
            Text('Wallet address (${_asset.network})', style: AppText.label),
            const SizedBox(height: 6),
            AppInput(controller: _address, onChanged: (_) => setState(() {}), hint: 'Paste address', semanticLabel: 'Wallet address'),
          ],
          const SizedBox(height: 16),
          if (quoteError != null) ...[ErrorBanner(quoteError), const SizedBox(height: 16)],
          _BestOfferLink(
            title: best == null ? 'Finding the best offer…' : 'Best of ${quote!.offers.length} offers · ${best.name}',
            sub: best == null ? 'Prices include every fee' : 'All fees ${money(best.fees)} $_fiat · price held ${mmss(secondsLeft)}',
            onTap: _ready ? () => Navigator.pushNamed(context, Routes.quotes, arguments: _draft) : null,
          ),
          const SizedBox(height: 16),
          AppButton(label: 'Review offers', onPressed: _ready ? () => Navigator.pushNamed(context, Routes.quotes, arguments: _draft) : null),
        ],
      ),
    );
  }
}

class _BestOfferLink extends StatelessWidget {
  const _BestOfferLink({required this.title, required this.sub, required this.onTap});

  final String title;
  final String sub;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.accentSoft,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: const BorderSide(color: AppColors.accentLine)),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: AppText.body(13, weight: FontWeight.w600, color: AppColors.accent)),
                    const SizedBox(height: 2),
                    Text(sub, style: AppText.body(13, color: AppColors.muted)),
                  ],
                ),
              ),
              const AppIcon(AppIcons.chevronRight, size: 18, strokeWidth: 2.5, color: AppColors.accent),
            ],
          ),
        ),
      ),
    );
  }
}

class SellScreen extends StatefulWidget {
  const SellScreen({super.key});

  @override
  State<SellScreen> createState() => _SellScreenState();
}

class _SellScreenState extends State<SellScreen> with LiveQuote {
  final _amount = TextEditingController(text: '500');
  Asset _asset = const Asset('USDT', 'TRC20');
  WalletSide _from = WalletSide.inApp;
  String? _payoutId;
  List<PayoutAccount>? _payouts;
  List<Balance> _balances = [];
  Object? _loadError;
  StreamSubscription<dynamic>? _sub;

  double get _value => double.tryParse(_amount.text) ?? 0;
  PayoutAccount? get _payout => _payouts?.where((p) => p.id == _payoutId).firstOrNull ?? _payouts?.firstOrNull;
  String get _fiat => _payout?.currency ?? 'USD';
  double get _available => _balances.where((b) => b.asset.code == _asset.code).firstOrNull?.value ?? 0;

  static const _assets = [
    Asset('USDT', 'TRC20'),
    Asset('USDT', 'ERC20'),
    Asset('USDT', 'BEP20'),
    Asset('USDC', 'TRC20'),
    Asset('USDC', 'ERC20'),
    Asset('USDC', 'BEP20'),
    Asset('BTC', 'BTC'),
  ];

  @override
  Json? get quoteRequest => _value > 0 ? _draft.quoteBody : null;

  TradeDraft get _draft => TradeDraft(
        isBuy: false,
        fiat: _fiat,
        asset: _asset,
        amount: _value,
        inApp: _from == WalletSide.inApp,
        payoutAccountId: _payout?.id,
      );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_sub == null) {
      _sub = Session.read(context).realtime.on({'balances.updated', 'payout.updated', 'connected'}).listen((_) => _load());
      _load();
    }
  }

  Future<void> _load() async {
    final api = Session.read(context).api;
    try {
      final r = await Future.wait([api.get('/v1/wallet'), api.get('/v1/me/payout-accounts')]);
      if (!mounted) return;
      setState(() {
        _balances = [for (final b in r[0]['balances'] as List) Balance((b as Map).cast())];
        _payouts = [for (final p in r[1]['accounts'] as List) PayoutAccount((p as Map).cast())];
        _loadError = null;
      });
      requote(now: quote == null);
    } catch (e) {
      if (mounted) setState(() => _loadError = e);
    }
  }

  @override
  void dispose() {
    _sub?.cancel();
    _amount.dispose();
    super.dispose();
  }

  void _set(VoidCallback f) {
    setState(f);
    requote();
  }

  Future<void> _addPayout() async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      builder: (_) => const AddPayoutSheet(),
    );
  }

  bool get _ready =>
      quote?.best != null && _payout != null && (_from == WalletSide.external || _value <= _available);

  @override
  Widget build(BuildContext context) {
    final best = quote?.best;
    return AppScreen(
      header: const AppHeader.brand(),
      tab: AppTab.sell,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        children: [
          const _TradeSwitch(isBuy: false),
          const SizedBox(height: 16),
          _AmountCard(
            label: 'You sell',
            controller: _amount,
            onChanged: (_) => _set(() {}),
            currency: _asset.label,
            onCurrency: () async {
              final c = await _pick(context, 'Coin to sell', [for (final a in _assets) a.label], _asset.label);
              if (c != null) _set(() => _asset = _assets.firstWhere((a) => a.label == c));
            },
            getValue: best == null ? '—' : money(best.receive),
            getUnit: _fiat,
            onUnit: _payouts == null || _payouts!.length < 2
                ? _addPayout
                : () async {
                    final p = await _pick(context, 'Get paid in', [for (final p in _payouts!) '${p.label} · ${p.currency}'], '${_payout!.label} · ${_payout!.currency}');
                    if (p != null) _set(() => _payoutId = _payouts!.firstWhere((x) => '${x.label} · ${x.currency}' == p).id);
                  },
            trailingLabel: _from == WalletSide.inApp
                ? Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text('Available ${money(_available, _asset.decimals)} · ', style: AppText.body(13, color: AppColors.muted)),
                      GestureDetector(
                        onTap: () => _set(() => _amount.text = _available.toStringAsFixed(_asset.decimals)),
                        child: Text('Max', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.accent)),
                      ),
                    ],
                  )
                : null,
          ),
          if (_from == WalletSide.inApp && _value > _available && _payouts != null) ...[
            const SizedBox(height: 8),
            Text('More than your wallet balance.', style: AppText.body(13, color: AppColors.dangerFg)),
          ],
          const SizedBox(height: 16),
          const _SectionLabel('Send from'),
          OptionRow(
            options: WalletSide.values,
            value: _from,
            labelOf: _walletLabel,
            onChanged: (w) => _set(() => _from = w),
          ),
          const SizedBox(height: 8),
          Text(
            _from == WalletSide.inApp
                ? 'We send the coins to the partner for you once you confirm.'
                : 'You will get a deposit address to send the coins to from your own wallet.',
            style: AppText.body(12.5, color: AppColors.muted, height: 1.45),
          ),
          const SizedBox(height: 16),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [const _SectionLabel('Payout to'), LinkText('Add', size: 13, onTap: _addPayout)],
          ),
          if (_payouts != null && _payouts!.isEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text('Add a bank account or card to get paid.', style: AppText.body(14, color: AppColors.muted)),
            ),
          for (final p in _payouts ?? <PayoutAccount>[]) ...[
            RadioCard(title: p.label, subtitle: p.detail, selected: _payout?.id == p.id, onTap: () => _set(() => _payoutId = p.id)),
            const SizedBox(height: 8),
          ],
          if (_loadError != null) ...[ErrorBanner(_loadError), const SizedBox(height: 8)],
          if (quoteError != null) ...[ErrorBanner(quoteError), const SizedBox(height: 8)],
          if (best != null) ...[
            Text(
              'Best of ${quote!.offers.length} offers · ${best.name} · fees ${money(best.fees)} $_fiat · price held ${mmss(secondsLeft)}',
              style: AppText.body(12.5, color: AppColors.muted),
            ),
            const SizedBox(height: 8),
          ],
          const SizedBox(height: 8),
          AppButton(label: 'Review sell offers', onPressed: _ready ? () => Navigator.pushNamed(context, Routes.quotes, arguments: _draft) : null),
        ],
      ),
    );
  }
}

/// Bottom sheet that saves a bank account or card for sell payouts.
class AddPayoutSheet extends StatefulWidget {
  const AddPayoutSheet({super.key});

  @override
  State<AddPayoutSheet> createState() => _AddPayoutSheetState();
}

class _AddPayoutSheetState extends State<AddPayoutSheet> with Busy {
  String _method = 'bank';
  String _currency = 'USD';
  final _label = TextEditingController();
  final _number = TextEditingController();

  @override
  void dispose() {
    _label.dispose();
    _number.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final api = Session.read(context).api;
    final nav = Navigator.of(context);
    final r = await run(() => api.post('/v1/me/payout-accounts', {
          'method': _method,
          'label': _label.text.trim(),
          'number': _number.text.trim(),
          'currency': _currency,
        }));
    if (r != null) nav.pop();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 20, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Add payout account', style: AppText.display(20)),
          const SizedBox(height: 14),
          SegmentedTabs(labels: const ['Bank account', 'Card'], selected: _method == 'bank' ? 0 : 1, onSelected: (i) => setState(() => _method = i == 0 ? 'bank' : 'card')),
          const SizedBox(height: 14),
          LabeledField(label: 'Name', controller: _label, hint: _method == 'bank' ? 'e.g. Main bank account' : 'e.g. Visa debit'),
          const SizedBox(height: 12),
          LabeledField(label: _method == 'bank' ? 'Account number or IBAN' : 'Card number', controller: _number, keyboardType: TextInputType.number),
          const SizedBox(height: 12),
          Text('Currency', style: AppText.label),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final f in fiats) ChoiceChip(label: Text(f), selected: _currency == f, onSelected: (_) => setState(() => _currency = f)),
            ],
          ),
          if (error != null) ...[const SizedBox(height: 12), ErrorBanner(error)],
          const SizedBox(height: 16),
          AppButton(label: 'Save', busy: busy, onPressed: _save),
        ],
      ),
    );
  }
}

class QuotesScreen extends StatefulWidget {
  const QuotesScreen({super.key});

  @override
  State<QuotesScreen> createState() => _QuotesScreenState();
}

class _QuotesScreenState extends State<QuotesScreen> with LiveQuote, Busy {
  TradeDraft? _draft;
  int _picked = 0;

  @override
  Json? get quoteRequest => _draft?.quoteBody;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_draft == null) {
      _draft = ModalRoute.of(context)?.settings.arguments as TradeDraft? ??
          const TradeDraft(isBuy: true, fiat: 'USD', asset: Asset('USDT', 'TRC20'), amount: 500, inApp: true);
      requote(now: true);
    }
  }

  Future<void> _continue() async {
    final d = _draft!;
    final q = quote!;
    final api = Session.read(context).api;
    final nav = Navigator.of(context);
    final r = await run(() => api.post('/v1/orders', {
          'quoteId': q.id,
          'partnerId': q.offers[_picked].partnerId,
          'destination': d.isBuy ? (d.inApp ? 'inapp' : 'external') : (d.inApp ? 'inapp' : 'own'),
          if (d.isBuy && !d.inApp) 'address': d.address,
          if (!d.isBuy) 'payoutAccountId': d.payoutAccountId,
        }));
    if (r != null) {
      final order = (r['order'] as Map).cast<String, dynamic>();
      // Live partners: payment (or the sale) is completed in the partner's own checkout.
      final checkout = order['checkoutUrl'] as String?;
      if (checkout != null && checkout.isNotEmpty) unawaited(openExternal(checkout));
      nav.pushNamedAndRemoveUntil(Routes.order, ModalRoute.withName(d.isBuy ? Routes.buy : Routes.sell), arguments: Order(order).id);
    } else {
      requote(now: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = _draft!;
    final q = quote;
    final unit = d.isBuy ? d.asset.coin : d.fiat;
    final where = d.isBuy ? (d.inApp ? 'delivered to your in-app wallet' : 'sent to your wallet') : 'paid out to your account';
    final summary = d.isBuy
        ? '${money(d.amount)} ${d.fiat} to ${d.asset.coin}${d.asset.coin == 'BTC' ? '' : ' on ${d.asset.network}'}, $where.'
        : '${money(d.amount, d.asset.decimals)} ${d.asset.coin} to ${d.fiat}, $where.';
    if (q != null && _picked >= q.offers.length) _picked = 0;
    return AppScreen(
      header: AppHeader.title('Compare offers', back: true, trailing: q == null ? null : HeaderTag(mmss(secondsLeft), accent: true)),
      showTabBar: false,
      body: Column(
        children: [
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 12),
              children: [
                Text('$summary Every price below already includes all fees.', style: AppText.body(14, color: AppColors.muted, height: 1.5)),
                const SizedBox(height: 16),
                if (quoteError != null) ...[ErrorBanner(quoteError), const SizedBox(height: 12)],
                if (q == null && quoteError == null) const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator())),
                if (q != null && q.offers.isEmpty) Text('No partner can take this order right now. Try another amount.', style: AppText.body(14, color: AppColors.muted)),
                if (q != null)
                  for (var i = 0; i < q.offers.length; i++) ...[
                    _OfferCard(
                      offer: q.offers[i],
                      unit: unit,
                      fiat: d.fiat,
                      dp: d.isBuy ? d.asset.decimals : 2,
                      selected: _picked == i,
                      onTap: () => setState(() => _picked = i),
                    ),
                    const SizedBox(height: 10),
                  ],
                if (error != null) ...[ErrorBanner(error), const SizedBox(height: 10)],
                const SizedBox(height: 4),
                Text(
                  d.isBuy
                      ? 'Next you pay and confirm your identity in the partner\'s secure screen. If you have verified with them before, it is quicker.'
                      : 'The partner pays you once they receive the coins. You can follow each step on the next screen.',
                  style: AppText.body(12.5, color: AppColors.subtle, height: 1.5),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: AppButton(
              label: q == null || q.offers.isEmpty ? 'Continue' : 'Continue with ${q.offers[_picked].name}',
              busy: busy,
              onPressed: q == null || q.offers.isEmpty ? null : _continue,
            ),
          ),
        ],
      ),
    );
  }
}

class _OfferCard extends StatelessWidget {
  const _OfferCard({required this.offer, required this.unit, required this.fiat, required this.dp, required this.selected, required this.onTap});

  final Offer offer;
  final String unit;
  final String fiat;
  final int dp;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      inMutuallyExclusiveGroup: true,
      checked: selected,
      child: Material(
        color: AppColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: selected ? const BorderSide(color: AppColors.accent, width: 2) : const BorderSide(color: AppColors.line),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(14),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  children: [
                    Text(offer.name, style: AppText.display(17)),
                    Text.rich(
                      TextSpan(
                        text: '${money(offer.receive, dp)} ',
                        children: [TextSpan(text: unit, style: AppText.body(13, weight: FontWeight.w600))],
                      ),
                      style: AppText.display(19),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Flexible(child: Text(offer.methods.join(' · '), style: AppText.body(13, color: AppColors.muted))),
                    Text('Fees ${money(offer.fees)} $fiat', style: AppText.body(13, color: AppColors.muted)),
                  ],
                ),
                if (offer.best || offer.verifiedBefore) ...[
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 6,
                    children: [
                      if (offer.best) Pill.success('Most $unit for your money'),
                      if (offer.verifiedBefore) const Pill.info('You are verified here'),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

const _rank = {
  'CREATED': 0,
  'AWAITING_PAYMENT': 1,
  'PAYMENT_CONFIRMED': 2,
  'NEEDS_REVIEW': 2,
  'CRYPTO_SENT': 3,
  'PAYOUT_SENT': 3,
  'COMPLETED': 4,
};

/// One order, updated live. Shows the newest order when opened without one.
class OrderScreen extends StatelessWidget {
  const OrderScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final id = ModalRoute.of(context)?.settings.arguments as String?;
    return LiveQuery<Order?>(
      key: ValueKey(id),
      events: const {'order.updated'},
      load: (api) async {
        if (id != null) return Order(((await api.get('/v1/orders/$id'))['order'] as Map).cast());
        final list = (await api.get('/v1/orders'))['orders'] as List;
        if (list.isEmpty) return null;
        final first = (list.first as Map)['id'];
        return Order(((await api.get('/v1/orders/$first'))['order'] as Map).cast());
      },
      loading: AppScreen(header: AppHeader.title(id == null ? 'Order' : 'Order $id', back: true), tab: AppTab.activity, body: const Center(child: CircularProgressIndicator())),
      builder: (context, o, reload) => o == null
          ? AppScreen(
              header: const AppHeader.title('Order', back: true),
              tab: AppTab.activity,
              body: Center(child: Text('No orders yet.', style: AppText.body(14, color: AppColors.muted))),
            )
          : _OrderView(order: o, onChanged: reload),
    );
  }
}

class _OrderView extends StatefulWidget {
  const _OrderView({required this.order, required this.onChanged});

  final Order order;
  final Future<void> Function() onChanged;

  @override
  State<_OrderView> createState() => _OrderViewState();
}

class _OrderViewState extends State<_OrderView> with Busy {
  /// Live partners: a fresh link to the partner's checkout (some links work only once).
  Future<void> _continueAtPartner() async {
    final api = Session.read(context).api;
    final r = await run(() => api.post('/v1/orders/${widget.order.id}/checkout'));
    final url = r?['url'] as String?;
    if (url != null) await openExternal(url);
  }

  Future<void> _act(String action) async {
    final api = Session.read(context).api;
    await run(() => api.post('/v1/orders/${widget.order.id}/$action'));
    await widget.onChanged();
  }

  List<(String, String)> _steps(Order o) => o.isBuy
      ? [
          ('Order created', 'Price locked at ${o.cryptoAmount} ${o.coin}'),
          ('Pay ${o.partnerName}', '${o.paymentMethod} · ${money(o.fiatAmount)} ${o.fiatCurrency}'),
          ('Payment confirmed', '${o.partnerName} confirmed your payment'),
          ('Crypto sent', 'Waiting for network confirmations'),
          ('Completed', o.destinationType == 'inapp' ? 'Balance updated in your wallet' : 'In your wallet'),
        ]
      : [
          ('Order created', 'Price locked at ${money(o.fiatAmount)} ${o.fiatCurrency}'),
          (o.destinationType == 'inapp' ? 'Coins sent from your wallet' : 'Send ${o.coin} to ${o.partnerName}', '${o.cryptoAmount} ${o.coin} on ${o.network}'),
          ('Coins received', '${o.partnerName} received your coins'),
          ('Payout sent', o.payoutLabel ?? 'To your bank or card'),
          ('Completed', 'Paid ${money(o.fiatAmount)} ${o.fiatCurrency}'),
        ];

  void _copy(String text, String what) {
    Clipboard.setData(ClipboardData(text: text));
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$what copied')));
  }

  @override
  Widget build(BuildContext context) {
    final o = widget.order;
    final rank = _rank[o.status] ?? -1;
    final failed = rank < 0;
    final reached = failed ? o.events.map((e) => _rank[e.to] ?? 0).fold(0, (a, b) => a > b ? a : b) : rank;
    final sentByUser = o.events.any((e) => e.detail.startsWith('User says'));
    final steps = _steps(o);
    final headline = o.isBuy ? '${o.cryptoAmount} ' : '${money(o.fiatAmount)} ';
    final unit = o.isBuy ? o.coin : o.fiatCurrency;

    return AppScreen(
      header: AppHeader.title('Order ${o.id}', back: true),
      tab: AppTab.activity,
      body: RefreshIndicator(
        onRefresh: widget.onChanged,
        child: ListView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
          children: [
            AppCard(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(
                    liveRegion: true,
                    child: Text(o.statusLabel, style: AppText.body(13, weight: FontWeight.w600, color: toneColor(o.tone))),
                  ),
                  const SizedBox(height: 6),
                  Text.rich(
                    TextSpan(text: headline, children: [TextSpan(text: unit, style: AppText.display(18))]),
                    style: AppText.display(34, letterSpacing: -0.01),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    o.isBuy ? 'Paying ${money(o.fiatAmount)} ${o.fiatCurrency} with ${o.partnerName}' : 'Selling ${o.cryptoAmount} ${o.coin} with ${o.partnerName}',
                    style: AppText.body(14, color: AppColors.muted),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            AppCard(
              padding: const EdgeInsets.all(18),
              child: Column(
                children: [
                  for (var i = 0; i < steps.length; i++)
                    _Step(
                      state: failed && i == reached + 1
                          ? _StepState.failed
                          : i < reached || (i == reached && o.status == 'COMPLETED')
                              ? _StepState.done
                              : !failed && i == reached
                                  ? _StepState.current
                                  : _StepState.todo,
                      title: steps[i].$1,
                      sub: failed && i == reached + 1 ? (o.failureReason ?? o.statusLabel) : steps[i].$2,
                      link: i == 3 && o.isBuy && o.txHash != null ? 'Copy transaction ID' : null,
                      onLink: () => _copy(o.txHash!, 'Transaction ID'),
                      last: i == steps.length - 1 || (failed && i == reached + 1),
                    ),
                ].take(failed ? reached + 2 : steps.length).toList(),
              ),
            ),
            if (o.checkoutUrl != null && o.checkoutUrl!.isNotEmpty) ...[
              const SizedBox(height: 14),
              NoteText(icon: AppIcons.info, text: 'Finish this order on ${o.partnerName}\'s secure page. This screen updates by itself when ${o.partnerName} confirms.'),
              const SizedBox(height: 10),
              AppButton(label: 'Continue to ${o.partnerName}', onPressed: busy ? null : _continueAtPartner),
            ],
            if (o.status == 'NEEDS_REVIEW') ...[
              const SizedBox(height: 14),
              const NoteText(icon: AppIcons.info, text: 'Our team is checking this order. Most checks finish within an hour. You do not need to do anything.'),
            ],
            if (!o.isBuy && o.destinationType == 'own' && o.status == 'AWAITING_PAYMENT' && o.depositAddress != null) ...[
              const SizedBox(height: 14),
              AppCard(
                color: AppColors.accentSoft,
                borderColor: AppColors.accentLine,
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Send exactly ${o.cryptoAmount} ${o.coin} on ${o.network} to', style: AppText.body(14, weight: FontWeight.w600)),
                    const SizedBox(height: 6),
                    SelectableText(o.depositAddress!, style: AppText.mono(13, height: 1.5)),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: AppButton(label: 'Copy address', height: 44, fontSize: 14, variant: AppButtonVariant.outline, onPressed: () => _copy(o.depositAddress!, 'Address')),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: AppButton(
                            label: sentByUser ? 'Waiting…' : "I've sent it",
                            height: 44,
                            fontSize: 14,
                            busy: busy,
                            onPressed: sentByUser ? null : () => _act('deposit-sent'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
            if (error != null) ...[const SizedBox(height: 14), ErrorBanner(error)],
            const SizedBox(height: 14),
            AppCard(
              padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 6),
              child: Column(
                children: [
                  if (o.isBuy)
                    _DetailRow('Delivered to', o.destinationType == 'inapp' ? 'In-app wallet · ${o.network}' : shortAddress(o.destinationAddress ?? ''))
                  else
                    _DetailRow('Payout to', o.payoutLabel ?? '—'),
                  const RowDivider(),
                  _DetailRow('Fees', '${money(o.fees)} ${o.fiatCurrency}'),
                  const RowDivider(),
                  _DetailRow('Partner order', o.partnerOrderId.isEmpty ? '—' : o.partnerOrderId),
                ],
              ),
            ),
            const SizedBox(height: 14),
            if (o.isBuy && o.status == 'AWAITING_PAYMENT') ...[
              AppButton(label: 'Cancel order', height: 48, fontSize: 15, variant: AppButtonVariant.dangerOutline, busy: busy, onPressed: () => _act('cancel')),
              const SizedBox(height: 10),
            ],
            AppButton(
              label: 'Get help with this order',
              height: 48,
              fontSize: 15,
              variant: AppButtonVariant.outline,
              onPressed: () => showDialog<void>(
                context: context,
                builder: (c) => AlertDialog(
                  title: const Text('Get help'),
                  content: Text('Contact support and quote order ${o.id}. Our team can see every step of this order.'),
                  actions: [
                    TextButton(onPressed: () => _copy(o.id, 'Order number'), child: const Text('Copy order number')),
                    TextButton(onPressed: () => Navigator.pop(c), child: const Text('Close')),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

enum _StepState { done, current, todo, failed }

class _Step extends StatelessWidget {
  const _Step({required this.state, required this.title, required this.sub, this.link, this.onLink, this.last = false});

  final _StepState state;
  final String title;
  final String sub;
  final String? link;
  final VoidCallback? onLink;
  final bool last;

  @override
  Widget build(BuildContext context) {
    final Widget dot = switch (state) {
      _StepState.done => Container(
          width: 24,
          height: 24,
          alignment: Alignment.center,
          decoration: const BoxDecoration(color: AppColors.successSolid, shape: BoxShape.circle),
          child: const AppIcon(AppIcons.check, size: 14, strokeWidth: 3, color: Colors.white),
        ),
      _StepState.failed => Container(
          width: 24,
          height: 24,
          alignment: Alignment.center,
          decoration: const BoxDecoration(color: AppColors.dangerFg, shape: BoxShape.circle),
          child: Text('!', style: AppText.body(13, weight: FontWeight.w700, color: Colors.white)),
        ),
      _StepState.current => Container(
          width: 24,
          height: 24,
          decoration: BoxDecoration(
            color: AppColors.accentSoft,
            shape: BoxShape.circle,
            border: Border.all(color: AppColors.accent, width: 3),
          ),
        ),
      _StepState.todo => Container(
          width: 24,
          height: 24,
          decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: AppColors.disabledLine, width: 2)),
        ),
    };
    return Semantics(
      label: '${state.name} step',
      child: IntrinsicHeight(
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Column(
              children: [
                dot,
                if (!last)
                  Expanded(
                    child: Container(
                      width: 2,
                      constraints: const BoxConstraints(minHeight: 26),
                      color: state == _StepState.done ? AppColors.successSolid : AppColors.field,
                    ),
                  ),
              ],
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Padding(
                padding: EdgeInsets.only(bottom: last ? 0 : 14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: AppText.body(15, weight: FontWeight.w600, color: state == _StepState.todo ? AppColors.muted : AppColors.ink),
                    ),
                    const SizedBox(height: 2),
                    Text(sub, style: AppText.body(13, color: state == _StepState.failed ? AppColors.dangerFg : state == _StepState.todo ? AppColors.subtle : AppColors.muted)),
                    if (link != null) LinkText(link!, size: 13, onTap: onLink ?? () {}),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow(this.k, this.v);

  final String k;
  final String v;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 10),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(k, style: AppText.body(14, color: AppColors.muted)),
          const SizedBox(width: 12),
          Flexible(child: Text(v, textAlign: TextAlign.right, style: AppText.body(14, weight: FontWeight.w500))),
        ],
      ),
    );
  }
}
