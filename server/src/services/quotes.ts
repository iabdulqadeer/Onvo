/**
 * Quote routing: ask every eligible partner for a price, add our platform fee,
 * apply country overrides and the routing rules, and rank the offers.
 */
import { partnerAdapter } from '../adapters/index.ts';
import { prisma, type Partner, type Side } from '../db.ts';
import { assetInfo } from '../lib/assets.ts';
import { badRequest } from '../lib/errors.ts';
import { ago, hours } from '../lib/time.ts';
import { isBlockedCountry } from './compliance.ts';
import { matchFeeRule, platformFee } from './fees.ts';
import { assertFreshPrices, fxRate, price } from './pricing.ts';
import { getSetting } from './settings.ts';
import { config } from '../config.ts';

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no answer in ${ms} ms`)), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e)),
    );
  });
}

export interface QuoteInput {
  side: Side;
  fiatCurrency: string;
  fiatAmount?: number;
  cryptoAmount?: number;
  asset: string;
  country: string;
  method?: string;
  destination: 'inapp' | 'external';
  userId?: string | null;
}

export interface Offer {
  partnerId: string;
  name: string;
  /** Buy: crypto the user receives. Sell: fiat the user receives. */
  receive: number;
  /** Buy: fiat the user pays. Sell: crypto the user sells. */
  pay: number;
  partnerFee: number;
  platformFee: number;
  /** Partner fee + platform fee, in fiat. */
  fees: number;
  methods: string[];
  successRate: number;
  verifiedBefore: boolean;
  best: boolean;
}

/** Success rate over the last 24 hours, from orders that reached a terminal state. */
export async function successRates(): Promise<Record<string, number>> {
  const partners = await prisma.partner.findMany();
  const since = ago(hours(24));
  const rows = await prisma.order.groupBy({
    by: ['partnerId', 'status'],
    where: { createdAt: { gte: since }, status: { in: ['COMPLETED', 'FAILED', 'REFUNDED', 'CRYPTO_SENT', 'PAYOUT_SENT'] } },
    _count: true,
  });
  const out: Record<string, number> = {};
  for (const p of partners) {
    const mine = rows.filter((r) => r.partnerId === p.id);
    const total = mine.reduce((n, r) => n + r._count, 0);
    const ok = mine.filter((r) => r.status !== 'FAILED' && r.status !== 'REFUNDED').reduce((n, r) => n + r._count, 0);
    // Blend with the baseline so a handful of orders does not swing the rate wildly.
    const prior = 20;
    out[p.id] = Math.round(((ok + (p.baselineSuccess / 100) * prior) / (total + prior)) * 100);
  }
  return out;
}

export async function eligiblePartners(side: Side, country: string, method?: string) {
  const [partners, overrides] = await Promise.all([
    prisma.partner.findMany({ where: { enabled: true, ...(side === 'BUY' ? { supportsBuy: true } : { supportsSell: true }) } }),
    prisma.countryOverride.findMany({ where: { country } }),
  ]);
  let list: Partner[] = partners;
  const only = overrides.find((o) => o.kind === 'only' && o.partnerId);
  if (only) list = list.filter((p) => p.id === only.partnerId);
  const blocked = new Set(overrides.filter((o) => o.kind === 'block').map((o) => o.partnerId));
  list = list.filter((p) => !blocked.has(p.id));
  const preferMethod = overrides.find((o) => o.kind === 'prefer_method')?.method;
  if (method) {
    const withMethod = list.filter((p) => p.methods.includes(method));
    if (withMethod.length) list = withMethod;
  }
  return { partners: list, preferMethod };
}

export async function buildQuote(input: QuoteInput) {
  const a = assetInfo(input.asset);
  if (await isBlockedCountry(input.country)) throw badRequest('The service is not available in your country.', 'country_blocked');
  if (input.side === 'BUY' && !(input.fiatAmount && input.fiatAmount > 0)) throw badRequest('Enter an amount to pay.');
  if (input.side === 'SELL' && !(input.cryptoAmount && input.cryptoAmount > 0)) throw badRequest('Enter an amount to sell.');

  assertFreshPrices();
  const rate = fxRate(input.fiatCurrency);
  const px = price(a.coin, input.fiatCurrency);
  const fiatAmount = input.side === 'BUY' ? input.fiatAmount! : input.cryptoAmount! * px;
  const usd = fiatAmount / rate;
  if (usd < 10) throw badRequest('The minimum order is 10 USD or the same in your currency.', 'amount_too_small');
  if (usd > 50_000) throw badRequest('The maximum order is 50,000 USD per order.', 'amount_too_large');

  const [{ partners, preferMethod }, rules, routing, rates, history] = await Promise.all([
    eligiblePartners(input.side, input.country, input.method),
    prisma.feeRule.findMany(),
    getSetting('routing'),
    successRates(),
    input.userId
      ? prisma.order.findMany({ where: { userId: input.userId, status: 'COMPLETED' }, select: { partnerId: true }, distinct: ['partnerId'] })
      : Promise.resolve([]),
  ]);
  const verified = new Set(history.map((h) => h.partnerId));
  const method = input.method ?? (input.side === 'BUY' ? 'Card' : 'Bank transfer');
  const rule = matchFeeRule(rules, { country: input.country, method, coin: a.coin, side: input.side });

  // Ask every partner at once; a slow or failing partner is left out, not waited for.
  const eligible = partners.filter((p) => (rates[p.id] ?? p.baselineSuccess) >= routing.minSuccess);
  const answers = await Promise.all(
    eligible.map(async (p) => {
      const adapter = partnerAdapter(p);
      try {
        const q = await withTimeout(
          adapter.quote({
            side: input.side,
            fiatCurrency: input.fiatCurrency,
            fiatAmount: input.fiatAmount,
            cryptoAmount: input.cryptoAmount,
            asset: input.asset,
            country: input.country,
            price: px,
            method: input.method,
            destination: input.destination,
          }),
          config.PARTNER_QUOTE_TIMEOUT_MS + 500,
        );
        return { p, adapter, q };
      } catch (err) {
        console.warn(`[quotes] ${p.name}: ${(err as Error).message}`);
        return { p, adapter, q: null };
      }
    }),
  );

  const offers: Offer[] = [];
  for (const { p, adapter, q } of answers) {
    if (!q) continue;
    const successRate = rates[p.id] ?? p.baselineSuccess;
    // A live partner's price already carries our markup, set in its dashboard; nothing is added on top.
    const pf = adapter.live ? 0 : platformFee(rule, fiatAmount, rate);
    const receive = input.side === 'BUY' ? q.grossOut - pf / px : q.grossOut - pf;
    if (receive <= 0) continue;
    const methods = q.methods.length ? q.methods.filter((m) => p.methods.includes(m) || !p.methods.length) : p.methods;
    offers.push({
      partnerId: p.id,
      name: p.name,
      receive: Number(receive.toFixed(input.side === 'BUY' ? a.decimals : 2)),
      pay: input.side === 'BUY' ? fiatAmount : input.cryptoAmount!,
      partnerFee: Number(q.partnerFee.toFixed(2)),
      platformFee: Number(pf.toFixed(2)),
      fees: Number((q.partnerFee + pf).toFixed(2)),
      methods: methods.length ? methods : p.methods,
      successRate,
      verifiedBefore: verified.has(p.id),
      best: false,
    });
  }
  if (!offers.length) throw badRequest('No partner can take this order right now. Try another amount or network.', 'no_offers');

  const score = (o: Offer) => {
    let s = routing.rankBy === 'weighted' ? o.receive * (o.successRate / 100) : o.receive;
    if (preferMethod && o.methods.includes(preferMethod)) s *= 1.0001;
    return s;
  };
  offers.sort((x, y) => score(y) - score(x));
  // Returning users go to the partner they verified with, if its price is within the allowed gap.
  if (routing.stickyPartner) {
    const top = offers[0]!;
    const known = offers.find((o) => o.verifiedBefore);
    if (known && known !== top && (top.receive - known.receive) / top.receive <= routing.maxMarginGap / 100) {
      offers.splice(offers.indexOf(known), 1);
      offers.unshift(known);
    }
  }
  offers[0]!.best = true;

  const ttl = await getSetting('quoteTtlSeconds');
  const quote = await prisma.quote.create({
    data: {
      userId: input.userId ?? null,
      side: input.side,
      fiatCurrency: input.fiatCurrency,
      fiatAmount,
      cryptoAmount: input.cryptoAmount ?? null,
      asset: input.asset,
      country: input.country,
      destination: input.destination,
      offers: offers as unknown as object,
      expiresAt: new Date(Date.now() + ttl * 1000),
    },
  });
  return {
    id: quote.id,
    side: input.side,
    asset: input.asset,
    coin: a.coin,
    network: a.network,
    fiatCurrency: input.fiatCurrency,
    fiatAmount: Number(fiatAmount.toFixed(2)),
    cryptoAmount: input.cryptoAmount ?? null,
    destination: input.destination,
    method,
    price: px,
    expiresAt: quote.expiresAt.toISOString(),
    offers,
  };
}
