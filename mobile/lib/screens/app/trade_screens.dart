import 'package:material_ui/material_ui.dart';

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

/// Big amount input with currency chip, then the estimated amount received.
class _AmountCard extends StatelessWidget {
  const _AmountCard({
    required this.label,
    required this.initial,
    required this.currency,
    required this.getValue,
    required this.getUnit,
    this.trailingLabel,
  });

  final String label;
  final String initial;
  final String currency;
  final String getValue;
  final String getUnit;
  final Widget? trailingLabel;

  @override
  Widget build(BuildContext context) {
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [Text(label, style: AppText.label), ?trailingLabel],
          ),
          const SizedBox(height: 4),
          Row(
            children: [
              Expanded(
                child: Semantics(
                  label: label,
                  child: TextFormField(
                    initialValue: initial,
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    style: AppText.display(40),
                    decoration: const InputDecoration(
                      border: InputBorder.none,
                      isDense: true,
                      contentPadding: EdgeInsets.zero,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Container(
                height: 44,
                padding: const EdgeInsets.symmetric(horizontal: 14),
                alignment: Alignment.center,
                decoration: BoxDecoration(color: AppColors.fill, borderRadius: BorderRadius.circular(22)),
                child: Text(currency, style: AppText.body(15, weight: FontWeight.w600)),
              ),
            ],
          ),
          const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Divider(height: 1, color: AppColors.line)),
          Text('You get about', style: AppText.label),
          const SizedBox(height: 4),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Text(getValue, style: AppText.display(28)),
              Text(getUnit, style: AppText.body(15, weight: FontWeight.w600)),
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

class _MaxAvailable extends StatelessWidget {
  const _MaxAvailable();

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text('Available 987.90 · ', style: AppText.body(13, color: AppColors.muted)),
        GestureDetector(
          onTap: () {},
          child: Text('Max', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.accent)),
        ),
      ],
    );
  }
}

class BuyScreen extends StatefulWidget {
  const BuyScreen({super.key});

  @override
  State<BuyScreen> createState() => _BuyScreenState();
}

class _BuyScreenState extends State<BuyScreen> {
  Network _net = Network.trc20;
  WalletSide _dest = WalletSide.inApp;

  @override
  Widget build(BuildContext context) {
    return AppScreen(
      header: const AppHeader.brand(),
      tab: AppTab.buy,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        children: [
          const _TradeSwitch(isBuy: true),
          const SizedBox(height: 16),
          const _AmountCard(label: 'You pay', initial: '500', currency: 'USD', getValue: '487.90', getUnit: 'USDT'),
          const SizedBox(height: 16),
          const _SectionLabel('Network'),
          OptionRow(options: Network.values, value: _net, labelOf: (n) => n.label, onChanged: (n) => setState(() => _net = n)),
          const SizedBox(height: 16),
          const _SectionLabel('Deliver to'),
          OptionRow(
            options: WalletSide.values,
            value: _dest,
            labelOf: _walletLabel,
            onChanged: (d) => setState(() => _dest = d),
          ),
          if (_dest == WalletSide.external) ...[
            const SizedBox(height: 10),
            Text('Wallet address (${_net.label})', style: AppText.label),
            const SizedBox(height: 6),
            const AppInput(hint: 'Paste or scan address', semanticLabel: 'Wallet address'),
          ],
          const SizedBox(height: 16),
          _BestOfferLink(onTap: () => Navigator.pushNamed(context, Routes.quotes)),
          const SizedBox(height: 16),
          AppButton(label: 'Review offers', onPressed: () => Navigator.pushNamed(context, Routes.quotes)),
        ],
      ),
    );
  }
}

class _BestOfferLink extends StatelessWidget {
  const _BestOfferLink({required this.onTap});

  final VoidCallback onTap;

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
                    Text('Best of 4 offers · Transak', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.accent)),
                    const SizedBox(height: 2),
                    Text('All fees 12.10 USD · price held 0:42', style: AppText.body(13, color: AppColors.muted)),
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

class _SellScreenState extends State<SellScreen> {
  WalletSide _from = WalletSide.inApp;
  String _payout = 'bank';

  static const _payouts = [
    ('bank', 'Bank transfer', 'EUR account ···· 4410'),
    ('card', 'Visa debit card', 'Card ···· 7731'),
  ];

  @override
  Widget build(BuildContext context) {
    return AppScreen(
      header: const AppHeader.brand(),
      tab: AppTab.sell,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        children: [
          const _TradeSwitch(isBuy: false),
          const SizedBox(height: 16),
          const _AmountCard(
            label: 'You sell',
            initial: '500',
            currency: 'USDT · TRC20',
            getValue: '451.70',
            getUnit: 'EUR',
            trailingLabel: _MaxAvailable(),
          ),
          const SizedBox(height: 16),
          const _SectionLabel('Send from'),
          OptionRow(
            options: WalletSide.values,
            value: _from,
            labelOf: _walletLabel,
            onChanged: (w) => setState(() => _from = w),
          ),
          const SizedBox(height: 8),
          Text(
            _from == WalletSide.inApp
                ? 'We send the coins to the partner for you once you confirm.'
                : 'You will get a deposit address to send the coins to from your own wallet.',
            style: AppText.body(12.5, color: AppColors.muted, height: 1.45),
          ),
          const SizedBox(height: 16),
          const _SectionLabel('Payout to'),
          for (final (id, title, sub) in _payouts) ...[
            RadioCard(title: title, subtitle: sub, selected: _payout == id, onTap: () => setState(() => _payout = id)),
            const SizedBox(height: 8),
          ],
          const SizedBox(height: 8),
          AppButton(label: 'Review sell offers', onPressed: () => Navigator.pushNamed(context, Routes.order)),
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

class _QuotesScreenState extends State<QuotesScreen> {
  static const _offers = [
    (name: 'Transak', get: '487.90', fees: '12.10', methods: 'Card · Apple Pay · Google Pay'),
    (name: 'MoonPay', get: '486.40', fees: '13.60', methods: 'Card · Apple Pay · PayPal'),
    (name: 'Banxa', get: '485.10', fees: '14.90', methods: 'Card · Bank transfer'),
    (name: 'Ramp', get: '484.70', fees: '15.30', methods: 'Card · Open banking'),
  ];

  int _picked = 0;

  @override
  Widget build(BuildContext context) {
    return AppScreen(
      header: const AppHeader.title('Compare offers', back: true, trailing: HeaderTag('0:42', accent: true)),
      showTabBar: false,
      body: Column(
        children: [
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 12),
              children: [
                Text(
                  '500 USD to USDT on TRC20, delivered to your in-app wallet. Every price below already includes all fees.',
                  style: AppText.body(14, color: AppColors.muted, height: 1.5),
                ),
                const SizedBox(height: 16),
                for (var i = 0; i < _offers.length; i++) ...[
                  _OfferCard(offer: _offers[i], best: i == 0, selected: _picked == i, onTap: () => setState(() => _picked = i)),
                  const SizedBox(height: 10),
                ],
                const SizedBox(height: 4),
                Text(
                  'Next you pay and confirm your identity in the partner\'s secure screen. If you have verified with them before, it is quicker.',
                  style: AppText.body(12.5, color: AppColors.subtle, height: 1.5),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: AppButton(
              label: 'Continue with ${_offers[_picked].name}',
              onPressed: () => Navigator.pushNamed(context, Routes.order),
            ),
          ),
        ],
      ),
    );
  }
}

class _OfferCard extends StatelessWidget {
  const _OfferCard({required this.offer, required this.best, required this.selected, required this.onTap});

  final ({String name, String get, String fees, String methods}) offer;
  final bool best;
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
                        text: '${offer.get} ',
                        children: [TextSpan(text: 'USDT', style: AppText.body(13, weight: FontWeight.w600))],
                      ),
                      style: AppText.display(19),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Flexible(child: Text(offer.methods, style: AppText.body(13, color: AppColors.muted))),
                    Text('Fees ${offer.fees} USD', style: AppText.body(13, color: AppColors.muted)),
                  ],
                ),
                if (best) ...[
                  const SizedBox(height: 10),
                  const Pill.success('Most USDT for your money'),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class OrderScreen extends StatelessWidget {
  const OrderScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return AppScreen(
      header: const AppHeader.title('Order R-20417', back: true),
      tab: AppTab.activity,
      body: ListView(
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
        children: [
          AppCard(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Coins on the way', style: AppText.body(13, weight: FontWeight.w600, color: AppColors.accent)),
                const SizedBox(height: 6),
                Text.rich(
                  TextSpan(text: '487.90 ', children: [TextSpan(text: 'USDT', style: AppText.display(18))]),
                  style: AppText.display(34, letterSpacing: -0.01),
                ),
                const SizedBox(height: 4),
                Text('Paid 500.00 USD with Transak', style: AppText.body(14, color: AppColors.muted)),
              ],
            ),
          ),
          const SizedBox(height: 14),
          const AppCard(
            padding: EdgeInsets.all(18),
            child: Column(
              children: [
                _Step(state: _StepState.done, title: 'Order created', sub: 'Price locked at 487.90 USDT'),
                _Step(state: _StepState.done, title: 'Payment confirmed', sub: 'Transak confirmed your card payment'),
                _Step(state: _StepState.current, title: 'Crypto sent', sub: 'Waiting for network confirmations', link: 'View transaction'),
                _Step(state: _StepState.todo, title: 'Completed', sub: 'Balance updates in your wallet', last: true),
              ],
            ),
          ),
          const SizedBox(height: 14),
          const AppCard(
            padding: EdgeInsets.symmetric(horizontal: 18, vertical: 6),
            child: Column(
              children: [
                _DetailRow('Delivered to', 'In-app wallet · TRC20'),
                RowDivider(),
                _DetailRow('Fees', '12.10 USD'),
                RowDivider(),
                _DetailRow('Partner order', '[PARTNER ID]'),
              ],
            ),
          ),
          const SizedBox(height: 14),
          AppButton(label: 'Get help with this order', height: 48, fontSize: 15, variant: AppButtonVariant.outline, onPressed: () {}),
        ],
      ),
    );
  }
}

enum _StepState { done, current, todo }

class _Step extends StatelessWidget {
  const _Step({required this.state, required this.title, required this.sub, this.link, this.last = false});

  final _StepState state;
  final String title;
  final String sub;
  final String? link;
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
    return IntrinsicHeight(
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
                  Text(sub, style: AppText.body(13, color: state == _StepState.todo ? AppColors.subtle : AppColors.muted)),
                  if (link != null) LinkText(link!, size: 13, onTap: () {}),
                ],
              ),
            ),
          ),
        ],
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
          Text(v, style: AppText.body(14, weight: FontWeight.w500)),
        ],
      ),
    );
  }
}
