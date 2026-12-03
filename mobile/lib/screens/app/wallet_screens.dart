import 'package:material_ui/material_ui.dart';

import '../../routes.dart';
import '../../theme/app_colors.dart';
import '../../theme/app_text.dart';
import '../../widgets/app_icon.dart';
import '../../widgets/app_scaffold.dart';
import '../../widgets/buttons.dart';
import '../../widgets/choices.dart';
import '../../widgets/surfaces.dart';
import 'trade_screens.dart' show Network, NetworkLabel;

class WalletScreen extends StatelessWidget {
  const WalletScreen({super.key});

  static const _assets = [
    (mark: 'T', name: 'USDT', net: 'TRC20', amount: '987.90', usd: '987.90'),
    (mark: 'U', name: 'USDC', net: 'ERC20', amount: '200.00', usd: '200.00'),
    (mark: 'B', name: 'Bitcoin', net: 'BTC', amount: '0.00052', usd: '52.60'),
  ];

  static const _recent = [
    (what: 'Bought USDT', status: 'Coins on the way', amount: '+487.90'),
    (what: 'Sold USDT', status: 'Paid to bank', amount: '−500.00'),
    (what: 'Received USDC', status: 'Completed', amount: '+200.00'),
  ];

  @override
  Widget build(BuildContext context) {
    return AppScreen(
      header: const AppHeader.title('Wallet'),
      tab: AppTab.wallet,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
        children: [
          AppCard(
            color: AppColors.ink,
            borderColor: null,
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Total balance', style: AppText.body(13, color: AppColors.onDarkMuted)),
                const SizedBox(height: 6),
                Text.rich(
                  TextSpan(text: '1,240.50 ', children: [TextSpan(text: 'USD', style: AppText.display(18, color: Colors.white))]),
                  style: AppText.display(36, color: Colors.white, letterSpacing: -0.01),
                ),
                const SizedBox(height: 16),
                Row(
                  children: [
                    _QuickAction(AppIcons.plus, 'Buy', () => Navigator.pushReplacementNamed(context, Routes.buy)),
                    const SizedBox(width: 8),
                    _QuickAction(AppIcons.minus, 'Sell', () => Navigator.pushReplacementNamed(context, Routes.sell)),
                    const SizedBox(width: 8),
                    _QuickAction(AppIcons.receive, 'Receive', () => Navigator.pushNamed(context, Routes.receive)),
                    const SizedBox(width: 8),
                    _QuickAction(AppIcons.send, 'Send', () => Navigator.pushNamed(context, Routes.send)),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          AppCard(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Semantics(header: true, child: Text('Assets', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.muted))),
                const SizedBox(height: 2),
                for (final a in _assets) ...[
                  const RowDivider(),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 9),
                    child: Row(
                      children: [
                        MarkCircle(a.mark),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(a.name, style: AppText.body(15, weight: FontWeight.w600)),
                              const SizedBox(height: 2),
                              Text(a.net, style: AppText.caption),
                            ],
                          ),
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(a.amount, style: AppText.body(15, weight: FontWeight.w600)),
                            const SizedBox(height: 2),
                            Text('${a.usd} USD', style: AppText.caption),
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
                for (final r in _recent) ...[
                  const RowDivider(),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(r.what, style: AppText.body(14, weight: FontWeight.w500)),
                              const SizedBox(height: 2),
                              Text(r.status, style: AppText.caption),
                            ],
                          ),
                        ),
                        Text(r.amount, style: AppText.body(14, weight: FontWeight.w600)),
                      ],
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
            child: SizedBox(
              height: 56,
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  AppIcon(icon, size: 18, strokeWidth: 2.2, color: Colors.white),
                  const SizedBox(height: 4),
                  Text(label, style: AppText.body(12.5, weight: FontWeight.w600, color: Colors.white)),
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

enum _Kind { buy, sell, transfer }

enum _Status { sent, done, failed }

class _ActivityScreenState extends State<ActivityScreen> {
  static const _filters = ['All', 'Buys', 'Sells', 'Transfers'];
  static const _rows = [
    (kind: _Kind.buy, icon: AppIcons.plus, title: 'Bought USDT', when: 'Today 14:02', status: 'Coins on the way', s: _Status.sent, amount: '+487.90 USDT', fiat: '500.00 USD'),
    (kind: _Kind.sell, icon: AppIcons.minus, title: 'Sold USDT', when: 'Yesterday', status: 'Paid to bank', s: _Status.done, amount: '−500.00 USDT', fiat: '451.70 EUR'),
    (kind: _Kind.transfer, icon: AppIcons.receive, title: 'Received USDC', when: '28 Nov', status: 'Completed', s: _Status.done, amount: '+200.00 USDC', fiat: 'From external wallet'),
    (kind: _Kind.buy, icon: AppIcons.plus, title: 'Bought BTC', when: '25 Nov', status: 'Completed', s: _Status.done, amount: '+0.00052 BTC', fiat: '55.00 USD'),
    (kind: _Kind.buy, icon: AppIcons.plus, title: 'Bought USDT', when: '21 Nov', status: 'Payment declined', s: _Status.failed, amount: '0.00 USDT', fiat: '300.00 USD'),
    (kind: _Kind.transfer, icon: AppIcons.send, title: 'Sent USDT', when: '18 Nov', status: 'Completed', s: _Status.done, amount: '−100.00 USDT', fiat: 'To saved address'),
  ];

  int _filter = 0;

  @override
  Widget build(BuildContext context) {
    final rows = _filter == 0 ? _rows : _rows.where((r) => r.kind == _Kind.values[_filter - 1]).toList();
    return AppScreen(
      header: const AppHeader.title('Activity'),
      tab: AppTab.activity,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
        children: [
          FilterChips(labels: _filters, selected: _filter, onSelected: (i) => setState(() => _filter = i)),
          const SizedBox(height: 12),
          if (rows.isEmpty)
            Center(child: Text('Nothing here yet.', style: AppText.body(14, color: AppColors.muted)))
          else
            AppCard(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Column(
                children: [
                  for (var i = 0; i < rows.length; i++) ...[
                    if (i > 0) const RowDivider(),
                    InkWell(
                      onTap: () => Navigator.pushNamed(context, Routes.order),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        child: Row(
                          children: [
                            Container(
                              width: 38,
                              height: 38,
                              alignment: Alignment.center,
                              decoration: const BoxDecoration(color: AppColors.fill, shape: BoxShape.circle),
                              child: AppIcon(rows[i].icon, size: 18, color: AppColors.ink),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(rows[i].title, style: AppText.body(15, weight: FontWeight.w600)),
                                  const SizedBox(height: 3),
                                  Text.rich(
                                    TextSpan(
                                      text: '${rows[i].when} · ',
                                      children: [
                                        TextSpan(
                                          text: rows[i].status,
                                          style: AppText.body(12.5, weight: FontWeight.w600, color: switch (rows[i].s) {
                                            _Status.sent => AppColors.infoFg,
                                            _Status.done => AppColors.successFg,
                                            _Status.failed => AppColors.dangerFg,
                                          }),
                                        ),
                                      ],
                                    ),
                                    style: AppText.caption,
                                  ),
                                ],
                              ),
                            ),
                            Column(
                              crossAxisAlignment: CrossAxisAlignment.end,
                              children: [
                                Text(rows[i].amount, style: AppText.body(15, weight: FontWeight.w600)),
                                const SizedBox(height: 3),
                                Text(rows[i].fiat, style: AppText.caption),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
        ],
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
  Network _net = Network.trc20;
  bool _copied = false;

  @override
  Widget build(BuildContext context) {
    return AppScreen(
      header: const AppHeader.title('Receive', back: true),
      showTabBar: false,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        children: [
          Material(
            color: AppColors.surface,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12), side: const BorderSide(color: AppColors.field)),
            child: InkWell(
              onTap: () {},
              borderRadius: BorderRadius.circular(12),
              child: SizedBox(
                height: 52,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  child: Row(
                    children: [
                      const MarkCircle('T', size: 30, fontSize: 12),
                      const SizedBox(width: 12),
                      Expanded(child: Text('USDT', style: AppText.body(15, weight: FontWeight.w600))),
                      const AppIcon(AppIcons.chevronDown, size: 16, strokeWidth: 2.4, color: AppColors.muted),
                    ],
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 14),
          OptionRow(
            options: Network.values,
            value: _net,
            height: 44,
            labelOf: (n) => n.label,
            onChanged: (n) => setState(() {
              _net = n;
              _copied = false;
            }),
          ),
          const SizedBox(height: 14),
          AppCard(
            padding: const EdgeInsets.all(20),
            child: Column(
              children: [
                Container(
                  width: 184,
                  height: 184,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(border: Border.all(color: AppColors.line), borderRadius: BorderRadius.circular(12)),
                  child: const QrPlaceholder(size: 156, semanticLabel: 'QR code of your deposit address'),
                ),
                const SizedBox(height: 16),
                Text('Your USDT address on ${_net.label}', style: AppText.caption),
                const SizedBox(height: 6),
                Text('[DEPOSIT ADDRESS]', textAlign: TextAlign.center, style: AppText.mono(14, height: 1.5)),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: AppButton(
                        label: _copied ? 'Copied' : 'Copy address',
                        height: 46,
                        fontSize: 15,
                        onPressed: () => setState(() => _copied = true),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: AppButton(label: 'Share', height: 46, fontSize: 15, variant: AppButtonVariant.outline, onPressed: () {}),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          NoteText(
            warning: true,
            icon: AppIcons.warning,
            text: 'Send only USDT on ${_net.label} to this address. Other coins or networks can be lost for good.',
          ),
        ],
      ),
    );
  }
}

class SendScreen extends StatefulWidget {
  const SendScreen({super.key});

  @override
  State<SendScreen> createState() => _SendScreenState();
}

class _SendScreenState extends State<SendScreen> {
  static const _addresses = [
    (id: 'ledger', name: 'My Ledger', sub: 'TQ7m…8kLp · saved 3 months ago', locked: false),
    (id: 'exchange', name: 'Exchange account', sub: 'TBx2…Q9aZ · saved 2 weeks ago', locked: false),
    (id: 'new', name: 'Friend', sub: 'Added today · unlocks in 18 hours', locked: true),
  ];

  String _picked = 'ledger';

  @override
  Widget build(BuildContext context) {
    return AppScreen(
      header: const AppHeader.title('Send USDT', back: true, trailing: HeaderTag('TRC20')),
      showTabBar: false,
      body: Column(
        children: [
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 12),
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Semantics(header: true, child: Text('Send to', style: AppText.label)),
                    LinkText('Add address', size: 13, onTap: () {}),
                  ],
                ),
                const SizedBox(height: 4),
                for (final a in _addresses) ...[
                  RadioCard(
                    title: a.name,
                    subtitle: a.sub,
                    selected: _picked == a.id,
                    locked: a.locked,
                    minHeight: 58,
                    onTap: () => setState(() => _picked = a.id),
                  ),
                  const SizedBox(height: 8),
                ],
                const SizedBox(height: 6),
                AppCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text('Amount', style: AppText.label),
                          Text.rich(
                            TextSpan(
                              text: 'Available 987.90 · ',
                              children: [TextSpan(text: 'Max', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.accent))],
                            ),
                            style: AppText.body(13, color: AppColors.muted),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Row(
                        children: [
                          Expanded(
                            child: Semantics(
                              label: 'Amount',
                              child: TextFormField(
                                initialValue: '250',
                                keyboardType: const TextInputType.numberWithOptions(decimal: true),
                                style: AppText.display(36),
                                decoration: const InputDecoration(border: InputBorder.none, isDense: true, contentPadding: EdgeInsets.zero),
                              ),
                            ),
                          ),
                          Text('USDT', style: AppText.body(15, weight: FontWeight.w600)),
                        ],
                      ),
                      const SizedBox(height: 12),
                      const RowDivider(),
                      const SizedBox(height: 12),
                      _FeeRow('Network fee', '[NETWORK FEE]'),
                      const SizedBox(height: 6),
                      _FeeRow('They receive', '250.00 USDT', bold: true),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                const NoteText(
                  icon: AppIcons.lock,
                  text: 'You confirm with your 2FA code. Large amounts may need a short manual check.',
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
            child: AppButton(label: 'Review send', onPressed: () => Navigator.pushNamed(context, Routes.order)),
          ),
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

  static const _groups = [
    (
      title: 'Security',
      rows: [
        ('2FA (authenticator app)', 'On', true),
        ('Change password', '', false),
        ('Devices and sessions', '2 active', false),
        ('Address book', '3 saved', false),
        ('Face ID log-in', 'On', true),
      ],
    ),
    (title: 'Verification', rows: [('Identity', 'Verified', true), ('Limits', 'View', false)]),
    (title: 'Preferences and help', rows: [('Notifications', '', false), ('Help centre', '', false)]),
  ];

  @override
  Widget build(BuildContext context) {
    return AppScreen(
      header: const AppHeader.title('Account', back: true),
      showTabBar: false,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
        children: [
          AppCard(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
            child: Row(
              children: [
                const MarkCircle('AM', size: 48, dark: true, fontSize: 17),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Amara Mensah', style: AppText.body(16, weight: FontWeight.w600)),
                      const SizedBox(height: 2),
                      Text('amara@example.com', style: AppText.body(13, color: AppColors.muted)),
                    ],
                  ),
                ),
                const Pill.success('Verified'),
              ],
            ),
          ),
          for (final g in _groups) ...[
            const SizedBox(height: 10),
            AppCard(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 2),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(header: true, child: Text(g.title, style: AppText.body(12.5, weight: FontWeight.w600, color: AppColors.muted))),
                  const SizedBox(height: 2),
                  for (final (label, value, ok) in g.rows) ...[
                    const RowDivider(),
                    InkWell(
                      onTap: () {},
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
            onPressed: () => Navigator.pushNamedAndRemoveUntil(context, Routes.login, (_) => false),
          ),
        ],
      ),
    );
  }
}
