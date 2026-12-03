import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../api/client.dart';
import '../../api/format.dart';
import '../../api/live.dart';
import '../../api/models.dart';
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
import 'crypto_screens.dart';

const _walletEvents = {'balances.updated', 'order.updated', 'transfer.updated', 'swap.completed'};

String _markOf(String coin) => coinMark(coin);
String _coinName(String coin) => switch (coin) { 'BTC' => 'Bitcoin', 'ETH' => 'Ether', 'TRX' => 'Tron', 'BNB' => 'BNB', _ => coin };

class WalletScreen extends StatelessWidget {
  const WalletScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return AppScreen(
      header: AppHeader.title(
        'Wallet',
        trailing: IconButton(
          tooltip: 'Account',
          onPressed: () => Navigator.pushNamed(context, Routes.account),
          icon: const AppIcon(AppIcons.account, color: AppColors.ink),
        ),
      ),
      tab: AppTab.wallet,
      body: LiveQuery<Json>(
        events: _walletEvents,
        load: (api) => api.get('/v1/wallet'),
        builder: (context, w, reload) {
          final session = Session.of(context);
          final f = session.features;
          final active = session.profile?.active ?? true;
          final balances = [for (final b in w['balances'] as List) Balance((b as Map).cast())];
          final held = balances.where((b) => b.value > 0).toList();
          final shown = held.isEmpty ? balances.where((b) => b.asset.code == 'USDT_TRC20' || b.asset.code == 'USDC_ERC20' || b.asset.code == 'BTC').toList() : held;
          final recent = [for (final r in w['recent'] as List) ActivityItem((r as Map).cast())];
          return RefreshIndicator(
            onRefresh: reload,
            child: ListView(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
              children: [
                const ProfileSwitcher(),
                const ProfileNotice(),
                const SizedBox(height: 12),
                AppCard(
                  color: AppColors.ink,
                  borderColor: null,
                  padding: const EdgeInsets.all(18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(session.profile?.isBusiness == true ? '${session.profile!.label} · total balance' : 'Total balance', style: AppText.body(13, color: AppColors.onDarkMuted)),
                      const SizedBox(height: 6),
                      Semantics(
                        liveRegion: true,
                        child: Text.rich(
                          TextSpan(
                            text: '${money(double.tryParse('${w['totalUsd']}') ?? 0)} ',
                            children: [TextSpan(text: 'USD', style: AppText.display(18, color: Colors.white))],
                          ),
                          style: AppText.display(36, color: Colors.white, letterSpacing: -0.01),
                        ),
                      ),
                      const SizedBox(height: 16),
                      Row(
                        children: [
                          _QuickAction(AppIcons.plus, 'Buy', () => Navigator.pushReplacementNamed(context, Routes.buy)),
                          const SizedBox(width: 8),
                          _QuickAction(AppIcons.minus, 'Sell', () => Navigator.pushReplacementNamed(context, Routes.sell)),
                          const SizedBox(width: 8),
                          if (f.swap) ...[
                            const SizedBox(width: 8),
                            _QuickAction(AppIcons.arrowRight, 'Swap', () => Navigator.pushNamed(context, Routes.swap)),
                          ],
                          if (f.deposits && active) ...[
                            const SizedBox(width: 8),
                            _QuickAction(AppIcons.receive, 'Receive', () => Navigator.pushNamed(context, Routes.receive)),
                          ],
                          if (f.withdrawals && active) ...[
                            const SizedBox(width: 8),
                            _QuickAction(AppIcons.send, 'Send', () => Navigator.pushNamed(context, Routes.send)),
                          ],
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                const WalletsCard(),
                if (f.wallets) const SizedBox(height: 12),
                AppCard(
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Semantics(header: true, child: Text('Balances', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.muted))),
                      const SizedBox(height: 2),
                      for (final a in shown) ...[
                        const RowDivider(),
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 9),
                          child: Row(
                            children: [
                              MarkCircle(_markOf(a.asset.coin)),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(_coinName(a.asset.coin), style: AppText.body(15, weight: FontWeight.w600)),
                                    const SizedBox(height: 2),
                                    Text(a.asset.network, style: AppText.caption),
                                  ],
                                ),
                              ),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.end,
                                children: [
                                  Text(a.amount, style: AppText.body(15, weight: FontWeight.w600)),
                                  const SizedBox(height: 2),
                                  Text('${money(a.usd)} USD', style: AppText.caption),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                AppCard(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 6),
                  child: Column(
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Semantics(header: true, child: Text('Recent', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.muted))),
                          LinkText('See all', size: 13, onTap: () => Navigator.pushReplacementNamed(context, Routes.activity)),
                        ],
                      ),
                      if (recent.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          child: Text('Your orders and transfers show up here.', style: AppText.caption),
                        ),
                      for (final r in recent) ...[
                        const RowDivider(),
                        InkWell(
                          onTap: r.ref == 'order' ? () => Navigator.pushNamed(context, Routes.order, arguments: r.id) : null,
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Text(r.title, style: AppText.body(14, weight: FontWeight.w500)),
                                      const SizedBox(height: 2),
                                      Text(r.status, style: AppText.body(12.5, color: toneColor(r.tone))),
                                    ],
                                  ),
                                ),
                                Text(r.signedAmount, style: AppText.body(14, weight: FontWeight.w600)),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                const NoteText(icon: AppIcons.lock, fontSize: 12.5, text: 'Sending to a new address unlocks 24 hours after you add it.'),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _QuickAction extends StatelessWidget {
  const _QuickAction(this.icon, this.label, this.onTap);

  final AppIcons icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Semantics(
        button: true,
        child: Material(
          color: AppColors.navActive,
          borderRadius: BorderRadius.circular(12),
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(12),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 56),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const SizedBox(height: 8),
                  AppIcon(icon, size: 18, strokeWidth: 2.2, color: Colors.white),
                  const SizedBox(height: 4),
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(label, maxLines: 1, style: AppText.body(12.5, weight: FontWeight.w600, color: Colors.white)),
                  ),
                  const SizedBox(height: 8),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class ActivityScreen extends StatefulWidget {
  const ActivityScreen({super.key});

  @override
  State<ActivityScreen> createState() => _ActivityScreenState();
}

class _ActivityScreenState extends State<ActivityScreen> {
  int _filter = 0;

  @override
  Widget build(BuildContext context) {
    final filters = ['All', 'Buys', 'Sells', 'Transfers', if (Session.of(context).features.swap) 'Swaps'];
    if (_filter >= filters.length) _filter = 0;
    final f = filters[_filter].toLowerCase();
    return AppScreen(
      header: const AppHeader.title('Activity'),
      tab: AppTab.activity,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
        children: [
          const ProfileSwitcher(),
          const SizedBox(height: 10),
          FilterChips(labels: filters, selected: _filter, onSelected: (i) => setState(() => _filter = i)),
          const SizedBox(height: 12),
          LiveQuery<List<ActivityItem>>(
            key: ValueKey(f),
            events: _walletEvents,
            load: (api) async => [for (final r in (await api.get('/v1/activity?filter=$f'))['items'] as List) ActivityItem((r as Map).cast())],
            builder: (context, rows, _) => rows.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(24),
                    child: Center(child: Text('Nothing here yet.', style: AppText.body(14, color: AppColors.muted))),
                  )
                : AppCard(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                    child: Column(
                      children: [
                        for (var i = 0; i < rows.length; i++) ...[
                          if (i > 0) const RowDivider(),
                          _ActivityRow(rows[i]),
                        ],
                      ],
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

class _ActivityRow extends StatelessWidget {
  const _ActivityRow(this.r);

  final ActivityItem r;

  @override
  Widget build(BuildContext context) {
    final icon = switch (r.kind) {
      'buy' => AppIcons.plus,
      'sell' => AppIcons.minus,
      'swap' => AppIcons.arrowRight,
      _ => r.direction == 'in' ? AppIcons.receive : AppIcons.send,
    };
    return InkWell(
      onTap: r.ref == 'order' ? () => Navigator.pushNamed(context, Routes.order, arguments: r.id) : null,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(
          children: [
            Container(
              width: 38,
              height: 38,
              alignment: Alignment.center,
              decoration: const BoxDecoration(color: AppColors.fill, shape: BoxShape.circle),
              child: AppIcon(icon, size: 18, color: AppColors.ink),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(r.title, style: AppText.body(15, weight: FontWeight.w600)),
                  const SizedBox(height: 3),
                  Text.rich(
                    TextSpan(
                      text: '${when(r.at)} · ',
                      children: [TextSpan(text: r.status, style: AppText.body(12.5, weight: FontWeight.w600, color: toneColor(r.tone)))],
                    ),
                    style: AppText.caption,
                  ),
                ],
              ),
            ),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text('${r.signedAmount} ${r.coin}', style: AppText.body(15, weight: FontWeight.w600)),
                const SizedBox(height: 3),
                Text(r.fiat, style: AppText.caption),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class ReceiveScreen extends StatefulWidget {
  const ReceiveScreen({super.key});

  @override
  State<ReceiveScreen> createState() => _ReceiveScreenState();
}

class _ReceiveScreenState extends State<ReceiveScreen> {
  String? _id;

  @override
  Widget build(BuildContext context) {
    final s = Session.of(context);
    final me = s.me;
    return AppScreen(
      header: const AppHeader.title('Receive', back: true),
      showTabBar: false,
      body: me != null && !me.kycVerified
          ? ListView(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
              children: [
                AppCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Verify your identity to receive coins in the wallet.', style: AppText.body(15, height: 1.5)),
                      const SizedBox(height: 12),
                      AppButton(label: 'Verify identity', height: 46, fontSize: 15, onPressed: () => Navigator.pushNamed(context, Routes.identity, arguments: 'account')),
                    ],
                  ),
                ),
              ],
            )
          : LiveQuery<Json>(
              events: walletListEvents,
              load: (api) => api.get('/v1/wallets'),
              builder: (context, data, reload) {
                final wallets = [for (final w in data['wallets'] as List) WalletInfo((w as Map).cast())].where((w) => s.features.assetOn(w.asset, 'deposits')).toList();
                final creatable = [for (final c in data['creatable'] as List) CreatableAsset((c as Map).cast())];
                final w = wallets.where((x) => x.id == _id).firstOrNull ?? wallets.firstOrNull;
                return ListView(
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
                  children: [
                    const ProfileSwitcher(),
                    const ProfileNotice(),
                    const SizedBox(height: 12),
                    if (wallets.isNotEmpty) ...[
                      Text('Wallet', style: AppText.label),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          for (final x in wallets) ChoiceChip(label: Text('${x.label} · ${x.assetLabel}'), selected: x.id == w?.id, onSelected: (_) => setState(() => _id = x.id)),
                        ],
                      ),
                      const SizedBox(height: 14),
                    ],
                    if (w != null)
                      AppCard(padding: const EdgeInsets.all(20), child: AddressPanel(w))
                    else
                      AppCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Create a wallet first: each wallet has its own address.', style: AppText.body(15, height: 1.5)),
                            const SizedBox(height: 12),
                            if (creatable.isNotEmpty && (s.profile?.active ?? false))
                              AppButton(
                                label: 'New wallet',
                                height: 46,
                                fontSize: 15,
                                onPressed: () async {
                                  final nw = await showCreateWalletSheet(context, creatable);
                                  if (nw != null) {
                                    setState(() => _id = nw.id);
                                    await reload();
                                  }
                                },
                              ),
                          ],
                        ),
                      ),
                    if (w != null && creatable.isNotEmpty && (s.profile?.active ?? false)) ...[
                      const SizedBox(height: 12),
                      Center(
                        child: LinkText('Another coin or network? New wallet', size: 14, onTap: () async {
                          final nw = await showCreateWalletSheet(context, creatable);
                          if (nw != null) {
                            setState(() => _id = nw.id);
                            await reload();
                          }
                        }),
                      ),
                    ],
                  ],
                );
              },
            ),
    );
  }
}

class SendScreen extends StatefulWidget {
  const SendScreen({super.key});

  @override
  State<SendScreen> createState() => _SendScreenState();
}

class _SendScreenState extends State<SendScreen> with Busy {
  final _amount = TextEditingController();
  List<Balance> _balances = [];
  List<AddressEntry> _book = [];
  Asset? _asset;
  String? _picked;
  bool _loaded = false;
  Json? _estimate;
  Timer? _estTimer;
  int _estSeq = 0;

  double get _value => double.tryParse(_amount.text) ?? 0;
  Balance? get _balance => _balances.where((b) => b.asset.code == _asset?.code).firstOrNull;
  List<AddressEntry> get _entries => _book.where((e) => e.network == _asset?.network).toList();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_loaded) {
      _loaded = true;
      _load();
    }
  }

  Future<void> _load() async {
    final api = Session.read(context).api;
    await run(() async {
      final r = await Future.wait([api.get('/v1/wallet'), api.get('/v1/address-book')]);
      setState(() {
        final f = Session.read(context).features;
        _balances = [for (final b in r[0]['balances'] as List) Balance((b as Map).cast())].where((b) => b.value > 0 && f.assetOn(b.asset.code, 'withdrawals')).toList();
        _book = [for (final e in r[1]['entries'] as List) AddressEntry((e as Map).cast())];
        final arg = ModalRoute.of(context)?.settings.arguments;
        if (_asset == null && arg is String) _asset = _balances.where((b) => b.asset.code == arg).firstOrNull?.asset;
        _asset ??= _balances.firstOrNull?.asset;
        _picked ??= _entries.where((e) => !e.locked).firstOrNull?.id;
      });
    });
  }

  @override
  void dispose() {
    _estTimer?.cancel();
    _amount.dispose();
    super.dispose();
  }

  /// Asks the API what this send costs (fee, and whether it goes to another Onvo wallet for free).
  void _reestimate() {
    _estTimer?.cancel();
    setState(() => _estimate = null);
    if (_asset == null || _picked == null || _value <= 0) return;
    final n = ++_estSeq;
    _estTimer = Timer(const Duration(milliseconds: 350), () async {
      try {
        final r = await Session.read(context).api.post('/v1/withdrawals/estimate', {'asset': _asset!.code, 'addressBookId': _picked, 'amount': _value});
        if (mounted && n == _estSeq) setState(() => _estimate = (r['estimate'] as Map).cast());
      } catch (_) {}
    });
  }

  Future<void> _addAddress() async {
    final added = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      builder: (_) => _AddAddressSheet(network: _asset?.network ?? 'TRC20'),
    );
    if (added == true) _load();
  }

  Future<void> _review() async {
    final me = Session.read(context).me;
    if (me?.twoFactorEnabled != true) {
      setState(() => error = ApiException(403, 'twofa_required', 'Turn on 2FA in Account to send from the wallet.'));
      return;
    }
    final code = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      builder: (c) => _CodeSheet(
        title: 'Confirm send',
        lead: 'Send ${_amount.text} ${_asset!.coin} on ${_asset!.network} to ${_entries.firstWhere((e) => e.id == _picked).label}. Enter your 2FA code.',
      ),
    );
    if (code == null || !mounted) return;
    final api = Session.read(context).api;
    final r = await run(() => api.post('/v1/transfers', {'asset': _asset!.code, 'addressBookId': _picked, 'amount': _value, 'code': code}));
    if (r == null || !mounted) return;
    final t = (r['transfer'] as Map);
    final status = '${t['status']}';
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(t['internal'] == true
          ? 'Done. The coins arrived in the other Onvo wallet with no network fee.'
          : status == 'PROCESSING' || status == 'SENT' || status == 'COMPLETED'
              ? 'Sending. Follow it in Activity.'
              : 'Sent for a short check. We will update Activity when it goes out.'),
    ));
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final a = _asset;
    final est = _estimate;
    final internal = est?['internal'] == true;
    final fee = est != null ? double.tryParse('${est['fee']}') ?? 0 : Session.of(context).features.asset(a?.code ?? '') != null ? double.tryParse('${Session.of(context).features.asset(a!.code)!['withdrawalFee']}') ?? a.networkFee : (a?.networkFee ?? 0);
    final max = ((_balance?.value ?? 0) - fee).clamp(0, double.infinity).toDouble();
    final selected = _entries.where((e) => e.id == _picked).firstOrNull;
    final ok = a != null && selected != null && !selected.locked && _value > 0 && (est != null ? est['enough'] == true : _value <= max);
    return AppScreen(
      header: AppHeader.title(a == null ? 'Send' : 'Send ${a.coin}', back: true, trailing: a == null ? null : HeaderTag(a.network)),
      showTabBar: false,
      body: Column(
        children: [
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 12),
              children: [
                if (_balances.length > 1) ...[
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final b in _balances)
                        ChoiceChip(
                          label: Text(b.asset.label),
                          selected: b.asset.code == a?.code,
                          onSelected: (_) {
                            setState(() {
                              _asset = b.asset;
                              _picked = _entries.where((e) => !e.locked).firstOrNull?.id;
                            });
                            _reestimate();
                          },
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),
                ],
                if (_loaded && !busy && _balances.isEmpty && error == null)
                  Text('Your wallet is empty. Buy or receive coins first.', style: AppText.body(14, color: AppColors.muted)),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Semantics(header: true, child: Text('Send to', style: AppText.label)),
                    LinkText('Add address', size: 13, onTap: _addAddress),
                  ],
                ),
                const SizedBox(height: 4),
                if (_entries.isEmpty && a != null)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Text('No saved ${a.network} addresses yet.', style: AppText.body(14, color: AppColors.muted)),
                  ),
                for (final e in _entries) ...[
                  RadioCard(
                    title: e.label.isEmpty ? 'Saved address' : e.label,
                    subtitle: e.locked
                        ? '${shortAddress(e.address)} · unlocks in ${e.unlocksAt.difference(DateTime.now()).inHours.clamp(1, 24)} hours'
                        : '${shortAddress(e.address)} · saved ${ago(e.createdAt)}',
                    selected: _picked == e.id,
                    locked: e.locked,
                    minHeight: 58,
                    onTap: () {
                      setState(() => _picked = e.id);
                      _reestimate();
                    },
                  ),
                  const SizedBox(height: 8),
                ],
                const SizedBox(height: 6),
                AppCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        alignment: WrapAlignment.spaceBetween,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 12,
                        runSpacing: 2,
                        children: [
                          Text('Amount', style: AppText.label),
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text('Available ${_balance?.amount ?? '0'} · ', style: AppText.body(13, color: AppColors.muted)),
                              GestureDetector(
                                onTap: () {
                                  _amount.text = max.toStringAsFixed(a?.decimals ?? 2);
                                  _reestimate();
                                },
                                child: Text('Max', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.accent)),
                              ),
                            ],
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          Expanded(
                            child: Semantics(
                              label: 'Amount',
                              child: TextField(
                                controller: _amount,
                                onChanged: (_) => _reestimate(),
                                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d.]'))],
                                style: AppText.display(36),
                                decoration: InputDecoration(
                                  border: InputBorder.none,
                                  isDense: true,
                                  contentPadding: EdgeInsets.zero,
                                  hintText: '0',
                                  hintStyle: AppText.display(36, color: AppColors.subtle),
                                ),
                              ),
                            ),
                          ),
                          Text(a?.coin ?? '', style: AppText.body(15, weight: FontWeight.w600)),
                        ],
                      ),
                      const SizedBox(height: 12),
                      const RowDivider(),
                      const SizedBox(height: 12),
                      _FeeRow('Fee', internal ? 'Free (Onvo wallet)' : '${fee.toStringAsFixed(a?.decimals ?? 2)} ${a?.coin ?? ''}'),
                      if (est != null) ...[
                        const SizedBox(height: 6),
                        _FeeRow('Total from your wallet', '${est['total']} ${a?.coin ?? ''}'),
                      ],
                      const SizedBox(height: 6),
                      _FeeRow('They receive', '${money(_value, a?.decimals ?? 2)} ${a?.coin ?? ''}', bold: true),
                      if (est?['warning'] != null) ...[
                        const SizedBox(height: 8),
                        Text('${est!['warning']}', style: AppText.body(13, color: AppColors.warnFg)),
                      ],
                      if ((est != null ? est['enough'] != true : _value > max) && _value > 0) ...[
                        const SizedBox(height: 8),
                        Text('More than you can send after the network fee.', style: AppText.body(13, color: AppColors.dangerFg)),
                      ],
                    ],
                  ),
                ),
                if (error != null) ...[const SizedBox(height: 14), ErrorBanner(error)],
                const SizedBox(height: 14),
                const NoteText(icon: AppIcons.lock, text: 'You confirm with your 2FA code. Large amounts may need a short manual check.'),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
            child: AppButton(label: 'Review send', busy: busy && _loaded, onPressed: ok ? _review : null),
          ),
        ],
      ),
    );
  }
}

class _AddAddressSheet extends StatefulWidget {
  const _AddAddressSheet({required this.network});

  final String network;

  @override
  State<_AddAddressSheet> createState() => _AddAddressSheetState();
}

class _AddAddressSheetState extends State<_AddAddressSheet> with Busy {
  final _label = TextEditingController();
  final _address = TextEditingController();

  @override
  void dispose() {
    _label.dispose();
    _address.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 20, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Save a ${widget.network} address', style: AppText.display(20)),
          const SizedBox(height: 14),
          LabeledField(label: 'Name', controller: _label, hint: 'e.g. My Ledger'),
          const SizedBox(height: 12),
          LabeledField(label: 'Address', controller: _address, hint: 'Paste address'),
          const SizedBox(height: 12),
          const NoteText(icon: AppIcons.lock, fontSize: 12.5, text: 'New addresses can be used 24 hours after you add them. This protects you if someone gets into your account.'),
          if (error != null) ...[const SizedBox(height: 12), ErrorBanner(error)],
          const SizedBox(height: 16),
          AppButton(
            label: 'Save address',
            busy: busy,
            onPressed: () async {
              final api = Session.read(context).api;
              final nav = Navigator.of(context);
              final r = await run(() => api.post('/v1/address-book', {'label': _label.text.trim(), 'network': widget.network, 'address': _address.text.trim()}));
              if (r != null) nav.pop(true);
            },
          ),
        ],
      ),
    );
  }
}

/// Asks for a 6-digit 2FA code; pops with the code.
class _CodeSheet extends StatefulWidget {
  const _CodeSheet({required this.title, required this.lead});

  final String title;
  final String lead;

  @override
  State<_CodeSheet> createState() => _CodeSheetState();
}

class _CodeSheetState extends State<_CodeSheet> {
  String _code = '';

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 20, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(widget.title, style: AppText.display(20)),
          const SizedBox(height: 6),
          Text(widget.lead, style: AppText.body(14, color: AppColors.muted, height: 1.5)),
          const SizedBox(height: 16),
          OtpBoxes(onChanged: (c) => setState(() => _code = c), onCompleted: (c) => Navigator.pop(context, c)),
          const SizedBox(height: 16),
          AppButton(label: 'Confirm', onPressed: _code.length == 6 ? () => Navigator.pop(context, _code) : null),
        ],
      ),
    );
  }
}

class _FeeRow extends StatelessWidget {
  const _FeeRow(this.k, this.v, {this.bold = false});

  final String k;
  final String v;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(k, style: AppText.body(14, color: AppColors.muted)),
        Text(v, style: AppText.body(14, weight: bold ? FontWeight.w600 : FontWeight.w400)),
      ],
    );
  }
}

class AccountScreen extends StatelessWidget {
  const AccountScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final session = Session.of(context);
    final me = session.me;
    return AppScreen(
      header: const AppHeader.title('Account', back: true),
      showTabBar: false,
      body: me == null
          ? const SizedBox.shrink()
          : LiveQuery<Json>(
              events: const {'user.updated', 'balances.updated'},
              load: (api) => api.get('/v1/me'),
              builder: (context, data, reload) {
                final counts = (data['counts'] as Map? ?? {}).cast<String, dynamic>();
                final usage = (data['usage'] as Map? ?? {}).cast<String, dynamic>();
                final initials = me.displayName.split(RegExp(r'[\s@.]+')).where((p) => p.isNotEmpty).take(2).map((p) => p[0].toUpperCase()).join();
                final groups = [
                  (
                    title: 'Security',
                    rows: [
                      ('2FA (authenticator app)', me.twoFactorEnabled ? 'On' : 'Off', me.twoFactorEnabled, () => _twoFactor(context, me.twoFactorEnabled)),
                      ('Change password', '', false, () => _changePassword(context)),
                      ('Devices and sessions', '${counts['sessions'] ?? 0} active', false, () => _sessions(context)),
                      ('Address book', '${counts['addresses'] ?? 0} saved', false, () => Navigator.pushNamed(context, Routes.send)),
                    ],
                  ),
                  (
                    title: 'Verification',
                    rows: [
                      ('Identity', me.kycLabel, me.kycVerified, () => Navigator.pushNamed(context, Routes.identity, arguments: 'account')),
                      ('Limits', 'View', false, () => _limits(context, me, usage)),
                    ],
                  ),
                ];
                return ListView(
                  padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
                  children: [
                    AppCard(
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                      child: Row(
                        children: [
                          MarkCircle(initials, size: 48, dark: true, fontSize: 17),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(me.displayName, style: AppText.body(16, weight: FontWeight.w600)),
                                const SizedBox(height: 2),
                                Text(me.email, style: AppText.body(13, color: AppColors.muted)),
                              ],
                            ),
                          ),
                          me.kycVerified ? const Pill.success('Verified') : Pill.neutral(me.kycLabel),
                        ],
                      ),
                    ),
                    if (me.frozen) ...[
                      const SizedBox(height: 10),
                      const NoteText(warning: true, icon: AppIcons.warning, text: 'Your account is paused. Contact support.'),
                    ],
                    for (final g in groups) ...[
                      const SizedBox(height: 10),
                      AppCard(
                        padding: const EdgeInsets.fromLTRB(16, 10, 16, 2),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Semantics(header: true, child: Text(g.title, style: AppText.body(12.5, weight: FontWeight.w600, color: AppColors.muted))),
                            const SizedBox(height: 2),
                            for (final (label, value, ok, onTap) in g.rows) ...[
                              const RowDivider(),
                              InkWell(
                                onTap: onTap,
                                child: SizedBox(
                                  height: 44,
                                  child: Row(
                                    children: [
                                      Expanded(child: Text(label, style: AppText.body(15))),
                                      if (value.isNotEmpty)
                                        Text(value, style: AppText.body(13, weight: FontWeight.w500, color: ok ? AppColors.successFg : AppColors.muted)),
                                      const SizedBox(width: 12),
                                      const AppIcon(AppIcons.chevronRight, size: 16, strokeWidth: 2.4, color: AppColors.subtle),
                                    ],
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 16),
                    AppButton(
                      label: 'Log out',
                      height: 50,
                      fontSize: 15,
                      variant: AppButtonVariant.dangerOutline,
                      onPressed: () async {
                        final nav = Navigator.of(context);
                        await session.logout();
                        nav.pushNamedAndRemoveUntil(Routes.login, (_) => false);
                      },
                    ),
                  ],
                );
              },
            ),
    );
  }

  static Future<void> _twoFactor(BuildContext context, bool on) async {
    if (!on) {
      await Navigator.pushNamed(context, Routes.setup2fa, arguments: 'account');
      return;
    }
    final code = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      builder: (_) => const _CodeSheet(title: 'Turn off 2FA', lead: 'Sending from the wallet pauses for 24 hours after 2FA is turned off. Enter your current code.'),
    );
    if (code == null || !context.mounted) return;
    final session = Session.read(context);
    try {
      await session.api.post('/v1/me/2fa/disable', {'code': code});
      await session.reload();
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(e))));
    }
  }

  static Future<void> _changePassword(BuildContext context) => showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: AppColors.surface,
        builder: (_) => const _PasswordSheet(),
      );

  static Future<void> _sessions(BuildContext context) => showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: AppColors.surface,
        builder: (_) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: LiveQuery<List<Json>>(
              load: (api) async => [for (final s in (await api.get('/v1/me/sessions'))['sessions'] as List) (s as Map).cast<String, dynamic>()],
              builder: (context, list, reload) => Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Devices and sessions', style: AppText.display(20)),
                  const SizedBox(height: 10),
                  for (final s in list)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text('${s['deviceName']}'.isEmpty ? 'Unknown device' : '${s['deviceName']}', style: AppText.body(15)),
                      subtitle: Text(
                        s['current'] == true ? 'This device' : 'Last seen ${ago(DateTime.parse('${s['lastSeenAt']}').toLocal())}',
                        style: AppText.caption,
                      ),
                      trailing: s['current'] == true
                          ? null
                          : TextButton(
                              onPressed: () async {
                                await Session.read(context).api.delete('/v1/me/sessions/${s['id']}');
                                await reload();
                              },
                              child: const Text('Sign out'),
                            ),
                    ),
                ],
              ),
            ),
          ),
        ),
      );

  static Future<void> _limits(BuildContext context, Me me, Map<String, dynamic> usage) => showModalBottomSheet<void>(
        context: context,
        backgroundColor: AppColors.surface,
        builder: (c) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Daily limits', style: AppText.display(20)),
                const SizedBox(height: 12),
                for (final (label, used, limit) in [
                  ('Buy', usage['buyToday'], me.limits['buyDaily']),
                  ('Sell', usage['sellToday'], me.limits['sellDaily']),
                  ('Send from wallet', usage['withdrawToday'], me.limits['withdrawDaily']),
                ]) ...[
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(label, style: AppText.body(15)),
                      Text('${money(double.tryParse('$used') ?? 0, 0)} of ${money(double.tryParse('$limit') ?? 0, 0)} USD', style: AppText.body(14, color: AppColors.muted)),
                    ],
                  ),
                  const SizedBox(height: 6),
                  LinearProgressIndicator(
                    value: ((double.tryParse('$used') ?? 0) / ((double.tryParse('$limit') ?? 1).clamp(1, double.infinity))).clamp(0, 1).toDouble(),
                    color: AppColors.accent,
                    backgroundColor: AppColors.fill,
                  ),
                  const SizedBox(height: 14),
                ],
                Text('Limits reset at midnight UTC. Verify to Level 2 to raise them.', style: AppText.caption),
              ],
            ),
          ),
        ),
      );
}

class _PasswordSheet extends StatefulWidget {
  const _PasswordSheet();

  @override
  State<_PasswordSheet> createState() => _PasswordSheetState();
}

class _PasswordSheetState extends State<_PasswordSheet> with Busy {
  final _current = TextEditingController();
  final _next = TextEditingController();

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 20, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Change password', style: AppText.display(20)),
          const SizedBox(height: 14),
          LabeledField(label: 'Current password', obscure: true, controller: _current, autofillHints: const [AutofillHints.password]),
          const SizedBox(height: 12),
          LabeledField(
            label: 'New password',
            obscure: true,
            controller: _next,
            autofillHints: const [AutofillHints.newPassword],
            helper: 'At least 12 characters, with a number and a symbol.',
          ),
          const SizedBox(height: 12),
          const NoteText(warning: true, icon: AppIcons.warning, fontSize: 12.5, text: 'Withdrawals pause for 24 hours. Other devices are signed out.'),
          if (error != null) ...[const SizedBox(height: 12), ErrorBanner(error)],
          const SizedBox(height: 16),
          AppButton(
            label: 'Save new password',
            busy: busy,
            onPressed: () async {
              final api = Session.read(context).api;
              final nav = Navigator.of(context);
              final messenger = ScaffoldMessenger.of(context);
              final r = await run(() => api.post('/v1/me/password', {'current': _current.text, 'next': _next.text}));
              if (r != null) {
                nav.pop();
                messenger.showSnackBar(const SnackBar(content: Text('Password changed.')));
              }
            },
          ),
        ],
      ),
    );
  }
}
