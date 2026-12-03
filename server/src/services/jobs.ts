import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { ASSETS } from '../lib/assets.ts';
import { fiatFor } from '../lib/countries.ts';
import { simAddress } from '../adapters/simulator.ts';
import { chain, partnerAdapter } from '../adapters/index.ts';
import { minutes } from '../lib/time.ts';
import { createOrder, flagStuckOrders, pollLivePartnerOrders, transition } from './orders.ts';
import { refreshFxRates, tick } from './pricing.ts';
import { ensurePersonalProfile } from './profiles.ts';
import { custodyProvider, syncAssets } from './custody.ts';
import { syncOpenWithdrawals } from './transfers.ts';
import { buildQuote } from './quotes.ts';

const intervals: NodeJS.Timeout[] = [];

function every(ms: number, fn: () => unknown) {
  intervals.push(
    setInterval(async () => {
      try {
        await fn();
      } catch (err) {
        console.error('[job]', err);
      }
    }, ms),
  );
}

/** A demo customer places an order, so the admin panel shows live traffic. */
export async function simulatedCustomerOrder() {
  const users = await prisma.user.findMany({ where: { status: 'ACTIVE', kycStatus: 'LEVEL2', emailVerifiedAt: { not: null }, email: { endsWith: '@example.com' } } });
  if (!users.length) return;
  const u = users[Math.floor(Math.random() * users.length)]!;
  const asset = ASSETS.filter((a) => a.coin !== 'BTC')[Math.floor(Math.random() * 6)]!;
  const fiat = fiatFor(u.country);
  const usd = [50, 80, 120, 150, 250, 300, 500, 750][Math.floor(Math.random() * 8)]!;
  const { fxRate } = await import('./pricing.ts');
  // A few orders are declined (.66) or stall after payment (.13), to exercise those flows.
  const r = Math.random();
  const amount = Math.round(usd * fxRate(fiat)) + (r < 0.06 ? 0.66 : r < 0.1 ? 0.13 : 0);
  const quote = await buildQuote({ side: 'BUY', fiatCurrency: fiat, fiatAmount: amount, asset: asset.code, country: u.country, destination: 'external', userId: u.id });
  const best = quote.offers[0]!;
  const profile = await ensurePersonalProfile(u);
  await createOrder(u.id, profile, { quoteId: quote.id, partnerId: best.partnerId, destination: 'external', address: simAddress(asset.network, `ext:${u.id}`) });
}

/** Checkout links expire: unpaid buys are cancelled after 30 minutes. */
export async function expireUnpaidOrders() {
  const stale = await prisma.order.findMany({
    where: { side: 'BUY', status: 'AWAITING_PAYMENT', statusChangedAt: { lt: new Date(Date.now() - minutes(30)) } },
    include: { partner: true },
    take: 50,
  });
  // Live partners say themselves when a checkout expires (bank transfers can take days); see pollLivePartnerOrders.
  for (const o of stale) if (!partnerAdapter(o.partner).live) await transition(o.id, 'CANCELLED', 'system', 'Payment window expired after 30 minutes');
}

/** After a restart, keep watching transactions that were in flight. */
async function resumeInFlight() {
  if (!chain.watch) return;
  const [orders, transfers] = await Promise.all([
    prisma.order.findMany({ where: { status: 'CRYPTO_SENT', txHash: { not: null } }, select: { txHash: true } }),
    prisma.transfer.findMany({ where: { status: 'SENT', txHash: { not: null } }, select: { txHash: true } }),
  ]);
  for (const r of [...orders, ...transfers]) chain.watch(r.txHash!);
}

export function startJobs() {
  if (config.DISABLE_JOBS) return;
  resumeInFlight().catch((err) => console.error('[job]', err));
  every(3000, tick);
  refreshFxRates().catch(() => undefined);
  every(3600_000, refreshFxRates);
  every(30_000, flagStuckOrders);
  every(60_000, expireUnpaidOrders);
  every(60_000, pollLivePartnerOrders);
  // Custody: catch up on withdrawals whose webhook was missed, and refresh live prices.
  every(30_000, syncOpenWithdrawals);
  if (custodyProvider()?.live) {
    syncAssets().catch((err) => console.error('[job] asset sync', err));
    every(60_000, syncAssets);
  }
  if (config.SIM_BACKGROUND_ORDERS_SECONDS > 0 && !config.isProd) every(config.SIM_BACKGROUND_ORDERS_SECONDS * 1000, () => simulatedCustomerOrder().catch(() => undefined));
}

export function stopJobs() {
  for (const i of intervals) clearInterval(i);
  intervals.length = 0;
}
