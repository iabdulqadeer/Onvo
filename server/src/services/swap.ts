/**
 * Swap one coin for another inside a profile.
 *
 * Vaultody's API has no exchange endpoint, so swaps settle on Onvo's own
 * ledger against the platform treasury, priced from the custody provider's
 * USD prices (Vaultody's asset prices when connected). The customer gets a
 * quote that holds for a few seconds; executing it debits one balance and
 * credits the other in one database transaction.
 */
import { prisma, type Profile, type Swap, type User } from '../db.ts';
import { assetInfo } from '../lib/assets.ts';
import { ApiError, badRequest, conflict, forbidden, notFound } from '../lib/errors.ts';
import { D, fmt } from '../lib/money.ts';
import { hub } from '../realtime/hub.ts';
import { audit } from './audit.ts';
import { requireAssetFeature, requireFeature } from './custody.ts';
import { credit, debit, pushBalances, type Holder } from './ledger.ts';
import { assertFreshPrices, priceSource, usdPrice } from './pricing.ts';
import { assertActive } from './profiles.ts';
import { getSetting } from './settings.ts';
import { requireVerified } from './wallets.ts';

export function serializeSwap(s: Swap) {
  const from = assetInfo(s.fromAsset);
  const to = assetInfo(s.toAsset);
  return {
    id: s.id,
    profileId: s.profileId,
    fromAsset: s.fromAsset,
    toAsset: s.toAsset,
    fromCoin: from.coin,
    toCoin: to.coin,
    fromLabel: from.label,
    toLabel: to.label,
    // Exact amounts: rounding to display decimals could show more than is credited.
    fromAmount: s.fromAmount.toString(),
    toAmount: s.toAmount.toString(),
    rate: Number(s.rate).toPrecision(8),
    feePercent: s.feePercent.toString(),
    feeAmount: s.feeAmount.toString(),
    usdValue: s.usdValue.toFixed(2),
    status: s.status,
    priceSource: s.priceSource,
    expiresAt: s.expiresAt.toISOString(),
    executedAt: s.executedAt?.toISOString() ?? null,
    createdAt: s.createdAt.toISOString(),
  };
}

/** Indicative rates between the swappable assets (for the swap screen). */
export async function swapRates() {
  const rows = await prisma.cryptoAsset.findMany({ where: { enabled: true, swapEnabled: true }, orderBy: { sortOrder: 'asc' } });
  const s = await getSetting('swap');
  return {
    feePercent: s.feePercent,
    minUsd: s.minUsd,
    maxUsd: s.maxUsd,
    quoteTtlSeconds: s.quoteTtlSeconds,
    source: priceSource(),
    assets: rows.map((r) => {
      const a = assetInfo(r.code);
      return { asset: a.code, coin: a.coin, network: a.network, label: a.label, usd: usdPrice(a.coin) };
    }),
  };
}

async function checks(user: User, profile: Profile, fromAsset: string, toAsset: string) {
  await requireFeature('swap', 'Swaps are switched off right now.');
  requireVerified(user, 'swap');
  assertActive(profile);
  if (fromAsset === toAsset) throw badRequest('Pick two different coins.', 'same_asset');
  await requireAssetFeature(fromAsset, 'swapEnabled');
  await requireAssetFeature(toAsset, 'swapEnabled');
}

export async function quoteSwap(user: User, profile: Profile, input: { fromAsset: string; toAsset: string; amount: number }) {
  await checks(user, profile, input.fromAsset, input.toAsset);
  assertFreshPrices();
  const from = assetInfo(input.fromAsset);
  const to = assetInfo(input.toAsset);
  const s = await getSetting('swap');
  const fromAmount = D(input.amount).toDecimalPlaces(8);
  if (!fromAmount.gt(0)) throw badRequest('Enter an amount.');
  const pFrom = usdPrice(from.coin);
  const pTo = usdPrice(to.coin);
  const usdValue = Number(fromAmount) * pFrom;
  if (usdValue < s.minUsd) throw badRequest(`The smallest swap is ${s.minUsd} USD.`, 'below_minimum');
  if (usdValue > s.maxUsd) throw badRequest(`The largest swap is ${s.maxUsd.toLocaleString('en-US')} USD.`, 'above_maximum');
  const bal = await prisma.balance.findUnique({ where: { profileId_asset: { profileId: profile.id, asset: from.code } } });
  if (!bal || bal.amount.lt(fromAmount)) throw new ApiError(400, 'insufficient_funds', `You have ${fmt(bal?.amount ?? 0, from.decimals)} ${from.coin} in this profile.`);

  const feeAmount = fromAmount.mul(s.feePercent).div(100).toDecimalPlaces(8);
  const net = fromAmount.sub(feeAmount);
  const toAmount = net.mul(pFrom).div(pTo).toDecimalPlaces(8, 1); // round down
  if (!toAmount.gt(0)) throw badRequest('This amount is too small to swap.');
  const rate = toAmount.div(fromAmount);
  const swap = await prisma.swap.create({
    data: {
      userId: user.id,
      profileId: profile.id,
      fromAsset: from.code,
      toAsset: to.code,
      fromAmount,
      toAmount,
      rate,
      feePercent: D(s.feePercent),
      feeAmount,
      usdValue,
      priceSource: priceSource(),
      expiresAt: new Date(Date.now() + s.quoteTtlSeconds * 1000),
    },
  });
  return serializeSwap(swap);
}

export async function executeSwap(user: User, profile: Profile, id: string) {
  const q = await prisma.swap.findFirst({ where: { id, profileId: profile.id } });
  if (!q) throw notFound('Swap quote');
  if (q.status === 'COMPLETED') return serializeSwap(q);
  if (q.status !== 'QUOTED') throw conflict('This quote can no longer be used.', 'quote_used');
  if (q.expiresAt < new Date()) {
    await prisma.swap.updateMany({ where: { id, status: 'QUOTED' }, data: { status: 'EXPIRED' } });
    throw new ApiError(410, 'quote_expired', 'This rate has expired. Get a new quote.');
  }
  await checks(user, profile, q.fromAsset, q.toAsset);
  const h: Holder = { userId: user.id, profileId: profile.id };
  const done = await prisma.$transaction(async (tx) => {
    const res = await tx.swap.updateMany({ where: { id, status: 'QUOTED' }, data: { status: 'COMPLETED', executedAt: new Date() } });
    if (res.count !== 1) throw conflict('This quote was already used.', 'quote_used');
    // Treasury liquidity: the platform pays out of its inventory of the target coin.
    const inv = await tx.treasuryAsset.findUnique({ where: { asset: q.toAsset } });
    if (inv && inv.hot.lt(q.toAmount)) throw new ApiError(409, 'no_liquidity', `There is not enough ${assetInfo(q.toAsset).coin} available to swap right now. Try a smaller amount.`);
    await debit(tx, h, q.fromAsset, q.fromAmount, 'swap_out', q.id);
    await credit(tx, h, q.toAsset, q.toAmount, 'swap_in', q.id);
    await tx.treasuryAsset.updateMany({ where: { asset: q.fromAsset }, data: { hot: { increment: q.fromAmount } } });
    await tx.treasuryAsset.updateMany({ where: { asset: q.toAsset }, data: { hot: { decrement: q.toAmount } } });
    return tx.swap.findUniqueOrThrow({ where: { id } });
  });
  const data = serializeSwap(done);
  const from = assetInfo(q.fromAsset);
  const to = assetInfo(q.toAsset);
  await audit({ type: 'user', id: user.id, name: 'Customer' }, { category: 'wallet', action: 'swap', target: user.email, change: `${data.fromAmount} ${from.coin} (${from.network}) → ${data.toAmount} ${to.coin} (${to.network})` });
  hub.toUser(user.id, 'swap.completed', data);
  hub.toStaff('swap.completed', { ...data, user: { id: user.id, email: user.email } });
  hub.toStaff('stats.changed', { reason: 'swap' });
  await pushBalances(h);
  return data;
}

export async function swapHistory(profileId: string, limit = 30) {
  const rows = await prisma.swap.findMany({ where: { profileId, status: 'COMPLETED' }, orderBy: { createdAt: 'desc' }, take: limit });
  return rows.map(serializeSwap);
}

export function assertNotBlocked(user: User) {
  if (user.status === 'FROZEN') throw forbidden('Your account is frozen. Contact support.', 'account_frozen');
}
