import 'dart:async';

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:qr_flutter/qr_flutter.dart';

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

const walletListEvents = {'balances.updated', 'transfer.updated', 'wallet.updated', 'swap.completed', 'order.updated'};

String coinMark(String coin) => switch (coin) { 'USDT' => 'T', 'USDC' => 'U', 'ETH' => 'E', 'TRX' => 'X', 'BNB' => 'N', _ => 'B' };

/// Personal / business switch. Shows "+ Business" when the customer can apply.
class ProfileSwitcher extends StatelessWidget {
  const ProfileSwitcher({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Session.of(context);
    final current = s.profile;
    if (current == null) return const SizedBox.shrink();
    final hasBusiness = s.profiles.any((p) => p.isBusiness);
    final canApply = !hasBusiness && s.features.businessProfiles && (s.me?.kycVerified ?? false);
    if (s.profiles.length < 2 && !canApply) return const SizedBox.shrink();
    final labels = [for (final p in s.profiles) p.inReview ? '${p.label} · in review' : p.label, if (canApply) '+ Business'];
    return FilterChips(
      labels: labels,
      selected: s.profiles.indexWhere((p) => p.id == current.id),
      onSelected: (i) {
        if (i >= s.profiles.length) {
          Navigator.pushNamed(context, Routes.business);
        } else {
          s.selectProfile(s.profiles[i].id);
        }
      },
    );
  }
}

/// Banner for a business profile that cannot move money yet.
class ProfileNotice extends StatelessWidget {
  const ProfileNotice({super.key});

  @override
  Widget build(BuildContext context) {
    final p = Session.of(context).profile;
    if (p == null || p.active) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: NoteText(
        warning: true,
        icon: AppIcons.info,
        text: p.inReview
            ? '${p.label} is being reviewed. Wallets, buys and swaps open once it is approved.'
            : '${p.label} was not approved${p.reviewNote.isEmpty ? '.' : ': ${p.reviewNote}'}',
      ),
    );
  }
}

/// The profile's labelled wallets, with "New wallet".
class WalletsCard extends StatelessWidget {
  const WalletsCard({super.key});

  @override
  Widget build(BuildContext context) {
    final s = Session.of(context);
    if (!s.features.wallets) return const SizedBox.shrink();
    return LiveQuery<Json>(
      events: walletListEvents,
      load: (api) => api.get('/v1/wallets'),
      builder: (context, data, reload) {
        final wallets = [for (final w in data['wallets'] as List) WalletInfo((w as Map).cast())];
        final creatable = [for (final c in data['creatable'] as List) CreatableAsset((c as Map).cast())];
        final canCreate = creatable.isNotEmpty && (s.me?.kycVerified ?? false) && (s.profile?.active ?? false);
        return AppCard(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Semantics(header: true, child: Text('Wallets', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.muted))),
                  if (canCreate)
                    LinkText('New wallet', size: 13, onTap: () async {
                      final w = await showCreateWalletSheet(context, creatable);
                      if (w != null && context.mounted) {
                        await reload();
                        if (context.mounted) Navigator.pushNamed(context, Routes.walletDetail, arguments: w.id);
                      }
                    }),
                ],
              ),
              if (wallets.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Text(
                    (s.me?.kycVerified ?? false) ? 'No wallets yet. Create one to get an address for receiving coins and in-app buys.' : 'Verify your identity to create wallets.',
                    style: AppText.caption,
                  ),
                ),
              for (final w in wallets) ...[
                const RowDivider(),
                InkWell(
                  onTap: () => Navigator.pushNamed(context, Routes.walletDetail, arguments: w.id),
                  child: Padding(padding: const EdgeInsets.symmetric(vertical: 9), child: WalletRow(w)),
                ),
              ],
            ],
          ),
        );
      },
    );
  }
}

class WalletRow extends StatelessWidget {
  const WalletRow(this.w, {super.key});

  final WalletInfo w;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        MarkCircle(coinMark(w.coin)),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(w.label, maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.body(15, weight: FontWeight.w600)),
              const SizedBox(height: 2),
              Text('${w.assetLabel} · ${shortAddress(w.address)}${w.testnet ? ' · testnet' : ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: AppText.caption),
            ],
          ),
        ),
        const SizedBox(width: 8),
        Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text('${w.balance} ${w.coin}', style: AppText.body(15, weight: FontWeight.w600)),
            const SizedBox(height: 2),
            Text('${money(w.usd)} USD', style: AppText.caption),
          ],
        ),
      ],
    );
  }
}

Future<WalletInfo?> showCreateWalletSheet(BuildContext context, List<CreatableAsset> creatable) => showModalBottomSheet<WalletInfo>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      builder: (_) => _CreateWalletSheet(creatable),
    );

class _CreateWalletSheet extends StatefulWidget {
  const _CreateWalletSheet(this.creatable);

  final List<CreatableAsset> creatable;

  @override
  State<_CreateWalletSheet> createState() => _CreateWalletSheetState();
}

class _CreateWalletSheetState extends State<_CreateWalletSheet> with Busy {
  late String _asset = widget.creatable.first.asset;
  final _label = TextEditingController();

  @override
  void dispose() {
    _label.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 20, 20, 20 + MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('New wallet', style: AppText.display(20)),
            const SizedBox(height: 6),
            Text('One wallet per coin and network in each profile.', style: AppText.body(14, color: AppColors.muted)),
            const SizedBox(height: 14),
            Text('Coin and network', style: AppText.label),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final c in widget.creatable)
                  ChoiceChip(label: Text(c.label), selected: c.asset == _asset, onSelected: (_) => setState(() => _asset = c.asset)),
              ],
            ),
            const SizedBox(height: 14),
            LabeledField(label: 'Label (optional)', controller: _label, hint: 'e.g. Savings, Supplier payments'),
            if (error != null) ...[const SizedBox(height: 12), ErrorBanner(error)],
            const SizedBox(height: 16),
            AppButton(
              label: 'Create wallet',
              busy: busy,
              onPressed: () async {
                final api = Session.read(context).api;
                final nav = Navigator.of(context);
                final label = _label.text.trim();
                final r = await run(() => api.post('/v1/wallets', {'asset': _asset, if (label.isNotEmpty) 'label': label}));
                if (r != null) nav.pop(WalletInfo((r['wallet'] as Map).cast()));
              },
            ),
          ],
        ),
      ),
    );
  }
}

/// QR, address and copy button for a wallet.
class AddressPanel extends StatefulWidget {
  const AddressPanel(this.w, {super.key});

  final WalletInfo w;

  @override
  State<AddressPanel> createState() => _AddressPanelState();
}

class _AddressPanelState extends State<AddressPanel> {
  bool _copied = false;

  @override
  void didUpdateWidget(covariant AddressPanel old) {
    super.didUpdateWidget(old);
    if (old.w.address != widget.w.address) _copied = false;
  }

  @override
  Widget build(BuildContext context) {
    final w = widget.w;
    final net = w.coin == 'BTC'
        ? 'the Bitcoin network'
        : switch (w.network) { 'TRC20' => 'Tron (TRC-20)', 'ERC20' => 'Ethereum (ERC-20)', _ => 'BNB Smart Chain (BEP-20)' };
    return Column(
      children: [
        Container(
          width: 184,
          height: 184,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: Colors.white, border: Border.all(color: AppColors.line), borderRadius: BorderRadius.circular(12)),
          child: Semantics(label: 'QR code of the ${w.label} address', child: QrImageView(data: w.address, size: 160, padding: EdgeInsets.zero)),
        ),
        const SizedBox(height: 14),
        SelectableText(w.address, textAlign: TextAlign.center, style: AppText.mono(14, height: 1.5)),
        const SizedBox(height: 12),
        AppButton(
          label: _copied ? 'Copied' : 'Copy address',
          icon: AppIcons.copy,
          height: 46,
          fontSize: 15,
          onPressed: () {
            Clipboard.setData(ClipboardData(text: w.address));
            setState(() => _copied = true);
          },
        ),
        const SizedBox(height: 12),
        NoteText(
          warning: true,
          icon: AppIcons.warning,
          text: 'Send only ${w.coin} on $net to this address.${w.testnet ? ' This is a test network address (${w.chainNetwork}): do not send real coins.' : ' Other coins or networks can be lost for good.'}',
        ),
      ],
    );
  }
}

class WalletDetailScreen extends StatelessWidget {
  const WalletDetailScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final id = ModalRoute.of(context)?.settings.arguments as String? ?? '';
    final s = Session.of(context);
    return AppScreen(
      header: const AppHeader.title('Wallet', back: true),
      showTabBar: false,
      body: LiveQuery<Json>(
        events: walletListEvents,
        load: (api) => api.get('/v1/wallets/$id'),
        builder: (context, data, reload) {
          final w = WalletInfo((data['wallet'] as Map).cast());
          final transfers = [for (final t in data['transfers'] as List) (t as Map).cast<String, dynamic>()];
          final f = s.features;
          final canSend = f.withdrawals && f.assetOn(w.asset, 'withdrawals') && w.value > 0 && (s.profile?.active ?? false);
          return RefreshIndicator(
            onRefresh: reload,
            child: ListView(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
              children: [
                Row(
                  children: [
                    Expanded(child: Text(w.label, style: AppText.display(24))),
                    LinkText('Rename', size: 14, onTap: () => _rename(context, w, reload)),
                  ],
                ),
                const SizedBox(height: 2),
                Text('${w.name} · ${w.assetLabel}${w.testnet ? ' · test network' : ''}', style: AppText.caption),
                const SizedBox(height: 12),
                AppCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Balance', style: AppText.body(13, color: AppColors.muted)),
                      const SizedBox(height: 4),
                      Semantics(liveRegion: true, child: Text('${w.balance} ${w.coin}', style: AppText.display(30))),
                      Text('${money(w.usd)} USD', style: AppText.caption),
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          if (f.swap && f.assetOn(w.asset, 'swap'))
                            Expanded(
                              child: AppButton(label: 'Swap', height: 44, fontSize: 15, variant: AppButtonVariant.outline, onPressed: () => Navigator.pushNamed(context, Routes.swap, arguments: w.asset)),
                            ),
                          if (f.swap && f.assetOn(w.asset, 'swap') && f.withdrawals) const SizedBox(width: 8),
                          if (f.withdrawals)
                            Expanded(
                              child: AppButton(label: 'Send', height: 44, fontSize: 15, onPressed: canSend ? () => Navigator.pushNamed(context, Routes.send, arguments: w.asset) : null),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                AppCard(
                  padding: const EdgeInsets.all(20),
                  child: f.deposits && f.assetOn(w.asset, 'deposits')
                      ? AddressPanel(w)
                      : Text('Deposits of ${w.assetLabel} are paused right now. Do not send coins to this wallet until they reopen.', style: AppText.body(14, color: AppColors.warnFg)),
                ),
                const SizedBox(height: 12),
                AppCard(
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Semantics(header: true, child: Text('History', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.muted))),
                      if (transfers.isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: 10), child: Text('No transfers in this wallet yet.', style: AppText.caption)),
                      for (final t in transfers) ...[
                        const RowDivider(),
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 9),
                          child: Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('${t['direction'] == 'IN' ? 'Received' : 'Sent'}${t['internal'] == true ? ' (Onvo)' : ''}', style: AppText.body(14, weight: FontWeight.w600)),
                                    const SizedBox(height: 2),
                                    Text('${_status('${t['status']}')} · ${ago(DateTime.tryParse('${t['createdAt']}')?.toLocal() ?? DateTime.now())}', style: AppText.caption),
                                  ],
                                ),
                              ),
                              Text('${t['direction'] == 'IN' ? '+' : '−'}${t['amount']} ${t['coin']}', style: AppText.body(14, weight: FontWeight.w600)),
                            ],
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  static String _status(String s) => switch (s) {
        'COMPLETED' => 'Completed',
        'PROCESSING' => 'Processing',
        'SENT' => 'On the network',
        'PENDING_APPROVAL' || 'HELD' => 'In review',
        'REJECTED' => 'Rejected',
        'FAILED' => 'Failed',
        _ => s,
      };

  Future<void> _rename(BuildContext context, WalletInfo w, Future<void> Function() reload) async {
    final c = TextEditingController(text: w.label);
    final label = await showDialog<String>(
      context: context,
      builder: (d) => AlertDialog(
        title: const Text('Rename wallet'),
        content: TextField(controller: c, autofocus: true, maxLength: 40, decoration: const InputDecoration(labelText: 'Label')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(d), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(d, c.text.trim()), child: const Text('Save')),
        ],
      ),
    );
    if (label == null || label.isEmpty || !context.mounted) return;
    try {
      await Session.read(context).api.patch('/v1/wallets/${w.id}', {'label': label});
      await reload();
    } catch (e) {
      if (context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorText(e))));
    }
  }
}

class SwapScreen extends StatefulWidget {
  const SwapScreen({super.key});

  @override
  State<SwapScreen> createState() => _SwapScreenState();
}

class _SwapScreenState extends State<SwapScreen> with Busy {
  final _amount = TextEditingController();
  List<Json> _assets = [];
  Map<String, String> _balances = {};
  double _feePercent = 0;
  String _from = 'USDT_TRC20';
  String _to = 'BTC';
  SwapQuote? _quote;
  SwapQuote? _done;
  Timer? _tick;
  bool _loaded = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_loaded) {
      _loaded = true;
      final arg = ModalRoute.of(context)?.settings.arguments;
      if (arg is String) _from = arg;
      _load();
      _tick = Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted && _quote != null) setState(() {});
      });
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    _amount.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final api = Session.read(context).api;
    await run(() async {
      final r = await Future.wait([api.get('/v1/swap/rates'), api.get('/v1/wallet')]);
      setState(() {
        _assets = [for (final a in r[0]['assets'] as List) (a as Map).cast<String, dynamic>()];
        _feePercent = (r[0]['feePercent'] as num?)?.toDouble() ?? 0;
        _balances = {for (final b in r[1]['balances'] as List) '${(b as Map)['asset']}': '${b['amount']}'};
        if (_assets.isNotEmpty && !_assets.any((a) => a['asset'] == _from)) _from = '${_assets.first['asset']}';
        if (!_assets.any((a) => a['asset'] == _to) || _to == _from) _to = '${_assets.firstWhere((a) => a['asset'] != _from, orElse: () => {'asset': ''})['asset']}';
      });
    });
  }

  Json? _a(String code) => _assets.where((a) => a['asset'] == code).firstOrNull;
  double get _value => double.tryParse(_amount.text) ?? 0;

  Future<void> _getQuote() async {
    final api = Session.read(context).api;
    final r = await run(() => api.post('/v1/swap/quote', {'fromAsset': _from, 'toAsset': _to, 'amount': _value}));
    if (r != null) {
      setState(() {
        _done = null;
        _quote = SwapQuote((r['quote'] as Map).cast());
      });
    }
  }

  Future<void> _execute() async {
    final api = Session.read(context).api;
    final r = await run(() => api.post('/v1/swap/${_quote!.id}/execute'));
    if (r != null) {
      setState(() {
        _done = SwapQuote((r['swap'] as Map).cast());
        _quote = null;
        _amount.clear();
      });
      _load();
    } else if (error is ApiException && (error as ApiException).code == 'quote_expired') {
      setState(() => _quote = null);
    }
  }

  void _pick(bool from) async {
    final options = from ? _assets : _assets.where((a) => a['asset'] != _from).toList();
    final code = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: AppColors.surface,
      builder: (c) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            for (final a in options)
              ListTile(
                leading: MarkCircle(coinMark('${a['coin']}'), size: 30, fontSize: 12),
                title: Text('${a['label']}'),
                subtitle: from ? Text('${_balances['${a['asset']}'] ?? '0'} available') : null,
                onTap: () => Navigator.pop(c, '${a['asset']}'),
              ),
          ],
        ),
      ),
    );
    if (code == null) return;
    setState(() {
      _quote = null;
      if (from) {
        _from = code;
        if (_to == code) _to = '${_assets.firstWhere((a) => a['asset'] != code)['asset']}';
      } else {
        _to = code;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final s = Session.of(context);
    final fa = _a(_from);
    final ta = _a(_to);
    final rate = fa != null && ta != null ? (fa['usd'] as num) / (ta['usd'] as num) : null;
    final left = _quote == null ? 0 : _quote!.expiresAt.difference(DateTime.now()).inSeconds.clamp(0, 999);
    final ok = s.features.swap && (s.profile?.active ?? false) && _value > 0 && ta != null;
    return AppScreen(
      header: const AppHeader.title('Swap', back: true),
      showTabBar: false,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
        children: [
          const ProfileSwitcher(),
          const ProfileNotice(),
          if (!s.features.swap) const Padding(padding: EdgeInsets.only(top: 12), child: NoteText(warning: true, icon: AppIcons.info, text: 'Swaps are switched off right now.')),
          const SizedBox(height: 12),
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _PickRow(label: 'From', asset: fa, sub: '${_balances[_from] ?? '0'} available', onTap: () => _pick(true)),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: Semantics(
                        label: 'Amount',
                        child: TextField(
                          controller: _amount,
                          onChanged: (_) => setState(() => _quote = null),
                          keyboardType: const TextInputType.numberWithOptions(decimal: true),
                          inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[\d.]'))],
                          style: AppText.display(32),
                          decoration: InputDecoration(border: InputBorder.none, isDense: true, hintText: '0', hintStyle: AppText.display(32, color: AppColors.subtle)),
                        ),
                      ),
                    ),
                    LinkText('Max', size: 14, onTap: () => setState(() {
                      _amount.text = _balances[_from] ?? '0';
                      _quote = null;
                    })),
                  ],
                ),
                const RowDivider(),
                Center(
                  child: IconButton(
                    tooltip: 'Swap direction',
                    onPressed: ta == null
                        ? null
                        : () => setState(() {
                              final f = _from;
                              _from = _to;
                              _to = f;
                              _quote = null;
                            }),
                    icon: const Text('⇅', style: TextStyle(fontSize: 20)),
                  ),
                ),
                _PickRow(label: 'To', asset: ta, sub: rate == null ? '' : '1 ${fa!['coin']} ≈ ${rate.toStringAsPrecision(6)} ${ta!['coin']}', onTap: () => _pick(false)),
                if (rate != null && _value > 0 && _quote == null) ...[
                  const SizedBox(height: 10),
                  Text('You get about ${(_value * (1 - _feePercent / 100) * rate).toStringAsPrecision(6)} ${ta!['coin']} · fee $_feePercent%', style: AppText.caption),
                ],
              ],
            ),
          ),
          if (_quote != null) ...[
            const SizedBox(height: 12),
            AppCard(
              color: AppColors.accentSoft,
              borderColor: AppColors.accentLine,
              child: Column(
                children: [
                  _Kv('You pay', '${_quote!.fromAmount} ${_quote!.fromCoin}'),
                  const SizedBox(height: 6),
                  _Kv('Fee (${_quote!.feePercent}%)', '${_quote!.feeAmount} ${_quote!.fromCoin}'),
                  const SizedBox(height: 6),
                  _Kv('You get', '${_quote!.toAmount} ${_quote!.toCoin}', bold: true),
                  const SizedBox(height: 8),
                  Text(left > 0 ? 'This rate holds for ${left}s.' : 'This rate has expired.', style: AppText.caption),
                ],
              ),
            ),
          ],
          if (_done != null) ...[
            const SizedBox(height: 12),
            NoteText(icon: AppIcons.check, text: 'Swapped ${_done!.fromAmount} ${_done!.fromCoin} for ${_done!.toAmount} ${_done!.toCoin}.'),
          ],
          if (error != null) ...[const SizedBox(height: 12), ErrorBanner(error)],
          const SizedBox(height: 16),
          if (_quote != null && left > 0)
            AppButton(label: 'Confirm swap', busy: busy, onPressed: _execute)
          else
            AppButton(label: _quote != null ? 'Get a new rate' : 'Get rate', busy: busy && _loaded && _assets.isNotEmpty, onPressed: ok ? _getQuote : null),
          const SizedBox(height: 12),
          const NoteText(icon: AppIcons.info, fontSize: 12.5, text: 'Swaps happen inside your wallet: no network fee, done in a second.'),
        ],
      ),
    );
  }
}

class _PickRow extends StatelessWidget {
  const _PickRow({required this.label, required this.asset, required this.sub, required this.onTap});

  final String label;
  final Json? asset;
  final String sub;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(
          children: [
            MarkCircle(coinMark('${asset?['coin'] ?? ''}'), size: 32, fontSize: 12),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('$label · ${asset?['label'] ?? 'Pick a coin'}', style: AppText.body(15, weight: FontWeight.w600)),
                  if (sub.isNotEmpty) Text(sub, style: AppText.caption),
                ],
              ),
            ),
            const AppIcon(AppIcons.chevronDown, size: 16, strokeWidth: 2.4, color: AppColors.muted),
          ],
        ),
      ),
    );
  }
}

class _Kv extends StatelessWidget {
  const _Kv(this.k, this.v, {this.bold = false});

  final String k;
  final String v;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(k, style: AppText.body(14, color: AppColors.muted)),
        const SizedBox(width: 12),
        Flexible(child: Text(v, textAlign: TextAlign.right, style: AppText.body(14, weight: bold ? FontWeight.w700 : FontWeight.w400))),
      ],
    );
  }
}

/// Apply for a business profile.
class BusinessScreen extends StatefulWidget {
  const BusinessScreen({super.key});

  @override
  State<BusinessScreen> createState() => _BusinessScreenState();
}

class _BusinessScreenState extends State<BusinessScreen> with Busy {
  static const _types = ['Sole trader', 'Limited company', 'Partnership', 'Non-profit', 'Online shop', 'Agency', 'Import and export', 'Other'];
  final _name = TextEditingController();
  final _reg = TextEditingController();
  final _website = TextEditingController();
  String _type = _types[1];
  Country? _country;
  List<Country> _countries = [];
  bool _loaded = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_loaded) {
      _loaded = true;
      Session.read(context).api.get('/v1/meta', auth: false).then((r) {
        if (mounted) setState(() => _countries = [for (final c in r['countries'] as List) Country((c as Map).cast())]);
      }).catchError((_) {});
    }
  }

  @override
  void dispose() {
    _name.dispose();
    _reg.dispose();
    _website.dispose();
    super.dispose();
  }

  Future<void> _pickCountry() async {
    final c = await showModalBottomSheet<Country>(
      context: context,
      backgroundColor: AppColors.surface,
      builder: (s) => SafeArea(child: ListView(children: [for (final c in _countries) ListTile(title: Text(c.name), onTap: () => Navigator.pop(s, c))])),
    );
    if (c != null) setState(() => _country = c);
  }

  @override
  Widget build(BuildContext context) {
    final ok = _name.text.trim().length >= 2 && _reg.text.trim().length >= 2 && _country != null;
    return AppScreen(
      header: const AppHeader.title('Business profile', back: true),
      showTabBar: false,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        children: [
          Text('A business profile has its own wallets, balances and history, separate from your personal ones. We check the registration first.', style: AppText.body(14, color: AppColors.muted, height: 1.5)),
          const SizedBox(height: 16),
          LabeledField(label: 'Registered business name', controller: _name, onChanged: (_) => setState(() {})),
          const SizedBox(height: 12),
          LabeledField(label: 'Registration number', controller: _reg, onChanged: (_) => setState(() {})),
          const SizedBox(height: 12),
          Text('Country of registration', style: AppText.label),
          const SizedBox(height: 6),
          OptionTile(label: _country?.name ?? 'Select…', selected: _country != null, onTap: _pickCountry),
          const SizedBox(height: 12),
          Text('Type of business', style: AppText.label),
          const SizedBox(height: 6),
          Wrap(spacing: 6, runSpacing: 6, children: [for (final t in _types) ChoiceChip(label: Text(t), selected: t == _type, onSelected: (_) => setState(() => _type = t))]),
          const SizedBox(height: 12),
          LabeledField(label: 'Website (optional)', controller: _website, keyboardType: TextInputType.url),
          if (error != null) ...[const SizedBox(height: 12), ErrorBanner(error)],
          const SizedBox(height: 16),
          AppButton(
            label: 'Send for review',
            busy: busy,
            onPressed: ok
                ? () async {
                    final s = Session.read(context);
                    final nav = Navigator.of(context);
                    final messenger = ScaffoldMessenger.of(context);
                    final r = await run(() => s.api.post('/v1/profiles/business', {
                          'businessName': _name.text.trim(),
                          'registrationNumber': _reg.text.trim(),
                          'businessCountry': _country!.code,
                          'businessType': _type,
                          if (_website.text.trim().isNotEmpty) 'website': _website.text.trim(),
                        }));
                    if (r == null) return;
                    await s.loadProfiles();
                    s.selectProfile('${(r['profile'] as Map)['id']}');
                    messenger.showSnackBar(const SnackBar(content: Text('Sent for review. We usually decide within a business day.')));
                    nav.pop();
                  }
                : null,
          ),
        ],
      ),
    );
  }
}
