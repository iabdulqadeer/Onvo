/**
 * Labelled wallets: one per profile and currency network (USDT on TRC20, BTC,
 * ETH …), each with a deposit address from the custody provider. Wallets of
 * one profile on the same account-based chain share that chain's address, as
 * Vaultody derives one address per Vault Account and blockchain.
 */
import { prisma, type Profile, type User, type Wallet } from '../db.ts';
import { ASSETS, assetInfo, type AssetInfo } from '../lib/assets.ts';
import { conflict, forbidden, notFound } from '../lib/errors.ts';
import { hub } from '../realtime/hub.ts';
import { audit } from './audit.ts';
import {
  assetRows,
  chainNames,
  custodyContext,
  custodyProvider,
  ensureCustodyAccount,
  providerAssetId,
  requireAssetFeature,
  requireCustody,
  requireFeature,
} from './custody.ts';
import { assertActive } from './profiles.ts';
import { usdPrice } from './pricing.ts';

export function requireVerified(user: User, what = 'use wallets') {
  if (user.status === 'FROZEN') throw forbidden('Your account is frozen. Contact support.', 'account_frozen');
  if (user.kycStatus !== 'LEVEL1' && user.kycStatus !== 'LEVEL2') throw forbidden(`Verify your identity to ${what}.`, 'kyc_required');
}

/** Wallets of the current custody context (others belong to a Vault no longer in use). */
export async function walletsOf(profileId: string) {
  const p = custodyProvider();
  if (!p) return [];
  const ctx = await custodyContext(p);
  return prisma.wallet.findMany({ where: { profileId, provider: ctx }, orderBy: { createdAt: 'asc' } });
}

export async function walletFor(profileId: string, asset: string) {
  const p = custodyProvider();
  if (!p) return null;
  return prisma.wallet.findUnique({ where: { profileId_asset_provider: { profileId, asset, provider: await custodyContext(p) } } });
}

export function serializeWallet(w: Wallet, amount = 0) {
  const a = assetInfo(w.asset);
  return {
    id: w.id,
    profileId: w.profileId,
    asset: w.asset,
    coin: a.coin,
    network: a.network,
    assetLabel: a.label,
    name: a.name,
    label: w.label,
    address: w.address,
    blockchain: w.blockchain,
    chainNetwork: w.network,
    testnet: w.network !== 'mainnet',
    balance: amount.toFixed(a.decimals),
    usd: (amount * usdPrice(a.coin)).toFixed(2),
    createdAt: w.createdAt.toISOString(),
  };
}

/** The profile's wallets with balances, plus what can still be created. */
export async function walletOverview(profile: Profile) {
  const [wallets, balances, rows] = await Promise.all([walletsOf(profile.id), prisma.balance.findMany({ where: { profileId: profile.id } }), assetRows()]);
  const byAsset = new Map(balances.map((b) => [b.asset, Number(b.amount)]));
  const have = new Set(wallets.map((w) => w.asset));
  const creatable = ASSETS.filter((a) => {
    const r = rows.find((x) => x.code === a.code);
    return r?.enabled && r.walletsEnabled && !have.has(a.code);
  }).map((a) => ({ asset: a.code, coin: a.coin, network: a.network, label: a.label, name: a.name }));
  const list = wallets.map((w) => serializeWallet(w, byAsset.get(w.asset) ?? 0));
  const totalUsd = list.reduce((n, w) => n + Number(w.usd), 0);
  return { wallets: list, creatable, totalUsd: totalUsd.toFixed(2) };
}

function defaultLabel(a: AssetInfo) {
  return a.label;
}

/** Make a wallet. One per profile and asset: asking twice is a conflict. */
export async function createWallet(user: User, profile: Profile, input: { asset: string; label?: string }, opts: { auto?: boolean } = {}) {
  await requireFeature('wallets', 'Creating wallets is switched off right now.');
  const p = await requireCustody();
  requireVerified(user, 'create a wallet');
  assertActive(profile);
  const a = assetInfo(input.asset);
  await requireAssetFeature(a.code, 'walletsEnabled');
  const ctx = await custodyContext(p);
  const existing = await prisma.wallet.findUnique({ where: { profileId_asset_provider: { profileId: profile.id, asset: a.code, provider: ctx } } });
  if (existing) {
    if (opts.auto) return existing;
    throw conflict(`You already have a ${a.label} wallet in this profile.`, 'wallet_exists');
  }
  const label = (input.label?.trim() || defaultLabel(a)).slice(0, 40);
  const accountId = await ensureCustodyAccount(p, profile);
  const assetId = await providerAssetId(p, a);
  // Account-based chains: reuse the address this profile already has on the chain.
  const sibling = a.chain.utxo
    ? null
    : await prisma.wallet.findFirst({ where: { profileId: profile.id, provider: ctx, blockchain: a.chain.blockchain }, orderBy: { createdAt: 'asc' } });
  const { address } = await p.addAsset({
    accountId,
    asset: a,
    providerAssetId: assetId,
    label: `${label} (${profile.type === 'BUSINESS' ? 'business' : 'personal'})`,
    address: sibling?.address,
    nonce: `wallet-${profile.id}-${a.code}-${ctx}`.slice(0, 128),
  });
  const { blockchain, network } = await chainNames(a);
  let w: Wallet;
  try {
    w = await prisma.wallet.create({ data: { profileId: profile.id, userId: user.id, asset: a.code, label, address, provider: ctx, blockchain, network } });
  } catch (err) {
    // Two requests at once: the first one wins.
    const again = await prisma.wallet.findUnique({ where: { profileId_asset_provider: { profileId: profile.id, asset: a.code, provider: ctx } } });
    if (again && opts.auto) return again;
    if (again) throw conflict(`You already have a ${a.label} wallet in this profile.`, 'wallet_exists');
    throw err;
  }
  await audit({ type: 'user', id: user.id, name: 'Customer' }, { category: 'wallet', action: 'wallet.create', target: user.email, change: `${a.label} wallet "${label}" (${profile.type.toLowerCase()})` });
  const balance = await prisma.balance.findUnique({ where: { profileId_asset: { profileId: profile.id, asset: a.code } } });
  const data = serializeWallet(w, Number(balance?.amount ?? 0));
  hub.toUser(user.id, 'wallet.updated', data);
  return w;
}

export async function renameWallet(user: User, profile: Profile, id: string, label: string) {
  const w = await prisma.wallet.findFirst({ where: { id, profileId: profile.id } });
  if (!w) throw notFound('Wallet');
  const updated = await prisma.wallet.update({ where: { id }, data: { label: label.trim().slice(0, 40) || w.label } });
  const balance = await prisma.balance.findUnique({ where: { profileId_asset: { profileId: profile.id, asset: w.asset } } });
  const data = serializeWallet(updated, Number(balance?.amount ?? 0));
  hub.toUser(user.id, 'wallet.updated', data);
  return data;
}

export async function getWallet(profile: Profile, id: string) {
  const w = await prisma.wallet.findFirst({ where: { id, profileId: profile.id } });
  if (!w) throw notFound('Wallet');
  const balance = await prisma.balance.findUnique({ where: { profileId_asset: { profileId: profile.id, asset: w.asset } } });
  return { wallet: w, data: serializeWallet(w, Number(balance?.amount ?? 0)) };
}
