/**
 * Which custody provider runs, the per-asset switches, Vault Accounts for
 * profiles and the hot wallet. See integrations/custody.ts for the provider
 * interface.
 */
import { config } from '../config.ts';
import { prisma, type CryptoAsset, type Profile } from '../db.ts';
import type { CustodyProvider } from '../integrations/custody.ts';
import { SimCustody } from '../integrations/simulator.ts';
import { VaultodyProvider } from '../integrations/vaultody/provider.ts';
import { ASSETS, assetInfo, type AssetInfo } from '../lib/assets.ts';
import { ApiError, forbidden } from '../lib/errors.ts';
import { D } from '../lib/money.ts';
import { setLivePrices } from './pricing.ts';
import { getSetting, type FeatureSettings } from './settings.ts';

let provider: CustodyProvider | null | undefined;
export const simCustody = new SimCustody();

/** Vaultody when its keys are set; the simulator outside production otherwise; none in production without keys. */
export function custodyProvider(): CustodyProvider | null {
  if (provider === undefined) provider = config.vaultodyConfigured ? new VaultodyProvider() : config.isProd ? null : simCustody;
  return provider;
}

/** For tests: swap the provider. */
export function setCustodyProvider(p: CustodyProvider | null | undefined) {
  provider = p;
}

export async function custodyState() {
  const s = await getSetting('custody');
  const p = custodyProvider();
  return {
    enabled: s.enabled && !!p,
    switchedOn: s.enabled,
    provider: p?.id ?? null,
    live: p?.live ?? false,
    configured: config.vaultodyConfigured,
    networkType: s.networkType,
  };
}

/** The provider, or a clear error when custody is off or not set up. */
export async function requireCustody(): Promise<CustodyProvider> {
  const s = await getSetting('custody');
  const p = custodyProvider();
  if (!s.enabled) throw forbidden('Wallets are switched off right now.', 'custody_disabled');
  if (!p) throw new ApiError(503, 'custody_not_configured', 'Wallets are not set up yet.');
  return p;
}

export async function requireFeature(f: keyof FeatureSettings, message: string) {
  if (!(await getSetting('features'))[f]) throw forbidden(message, 'feature_disabled');
}

// ───────────── Per-asset switches ─────────────

/** Creates rows for catalog assets that have none (first boot, or an asset added to the catalog). */
export async function ensureAssetRows() {
  const have = new Set((await prisma.cryptoAsset.findMany({ select: { code: true } })).map((r) => r.code));
  const missing = ASSETS.filter((a) => !have.has(a.code));
  if (missing.length) {
    await prisma.cryptoAsset.createMany({
      data: missing.map((a) => ({ code: a.code, withdrawalFee: D(a.networkFee), sortOrder: ASSETS.indexOf(a) })),
      skipDuplicates: true,
    });
  }
}

/** Demo float for treasury rows created outside production (production starts at zero and is topped up). */
const DEMO_FLOAT: Record<string, [number, number, number]> = {
  USDT: [25_000, 200_000, 50_000],
  USDC: [15_000, 120_000, 50_000],
  BTC: [0.8, 10, 1.5],
  ETH: [12, 150, 25],
  TRX: [250_000, 2_000_000, 500_000],
  BNB: [40, 400, 80],
};

/** Treasury rows (platform inventory per asset) for catalog assets that have none. */
export async function ensureTreasuryRows() {
  const have = new Set((await prisma.treasuryAsset.findMany({ select: { asset: true } })).map((r) => r.asset));
  const missing = ASSETS.filter((a) => !have.has(a.code));
  if (!missing.length) return;
  await prisma.treasuryAsset.createMany({
    data: missing.map((a) => {
      const [hot, cold, limit] = config.isProd ? [0, 0, 0] : DEMO_FLOAT[a.coin]!;
      return { asset: a.code, label: a.label, hot, cold, dailyLimit: limit, sortOrder: ASSETS.indexOf(a) + 1 };
    }),
    skipDuplicates: true,
  });
}

export async function assetRows() {
  await ensureAssetRows();
  const rows = await prisma.cryptoAsset.findMany({ orderBy: { sortOrder: 'asc' } });
  return rows.filter((r) => ASSETS.some((a) => a.code === r.code));
}

export async function assetRow(code: string): Promise<CryptoAsset> {
  await ensureAssetRows();
  return prisma.cryptoAsset.findUniqueOrThrow({ where: { code } });
}

export type AssetFeature = 'walletsEnabled' | 'depositsEnabled' | 'withdrawalsEnabled' | 'swapEnabled';

export async function requireAssetFeature(code: string, f: AssetFeature) {
  const r = await assetRow(code);
  const a = assetInfo(code);
  const what = { walletsEnabled: 'New wallets', depositsEnabled: 'Deposits', withdrawalsEnabled: 'Withdrawals', swapEnabled: 'Swaps' }[f];
  if (!r.enabled || !r[f]) throw forbidden(`${what} of ${a.label} are paused right now.`, 'asset_disabled');
  return r;
}

/** The provider's ID for an asset on the configured network type, looked up and saved on first use. */
export async function providerAssetId(p: CustodyProvider, asset: AssetInfo): Promise<string> {
  const s = await getSetting('custody');
  const row = await assetRow(asset.code);
  const field = s.networkType === 'main' ? 'providerAssetIdMain' : 'providerAssetIdTest';
  if (p.id === 'vaultody' && row[field]) return row[field]!;
  const [found] = await p.listAssets([asset]);
  if (!found?.providerAssetId) {
    throw new ApiError(409, 'asset_unsupported', `${asset.label} is not available on the custody provider's ${s.networkType === 'main' ? 'mainnet' : 'testnet'}.`);
  }
  if (p.id === 'vaultody') await prisma.cryptoAsset.update({ where: { code: asset.code }, data: { [field]: found.providerAssetId } });
  return found.providerAssetId;
}

/** Blockchain and network names of an asset for new wallets. */
export async function chainNames(asset: AssetInfo) {
  const s = await getSetting('custody');
  return { blockchain: asset.chain.blockchain, network: s.networkType === 'main' ? asset.chain.mainnet : asset.chain.testnet };
}

/**
 * Refresh provider asset IDs and USD prices for the whole catalog.
 * Run by "Sync assets" in the admin and every few minutes when connected.
 */
export async function syncAssets(p: CustodyProvider = custodyProvider()!) {
  const s = await getSetting('custody');
  const found = await p.listAssets(ASSETS);
  const field = s.networkType === 'main' ? 'providerAssetIdMain' : 'providerAssetIdTest';
  await ensureAssetRows();
  if (p.id === 'vaultody') {
    for (const f of found) await prisma.cryptoAsset.update({ where: { code: f.code }, data: { [field]: f.providerAssetId } });
  }
  const prices: Record<string, number> = {};
  for (const f of found) if (f.usd) prices[assetInfo(f.code).coin] ??= f.usd;
  if (Object.keys(prices).length) setLivePrices(prices, p.id);
  return found;
}

// ───────────── Vault Accounts ─────────────

/**
 * Addresses and Vault Accounts belong to one Vault. Wallets and accounts are
 * stored with this key, so switching network type or Vault starts fresh ones
 * instead of reusing addresses from another Vault.
 */
export async function custodyContext(p: CustodyProvider) {
  const s = await getSetting('custody');
  return `${p.id}:${s.networkType}:${s.vaultId || 'default'}`;
}

/** The profile's Vault Account, created the first time it needs one. */
export async function ensureCustodyAccount(p: CustodyProvider, profile: Profile): Promise<string> {
  const ctx = await custodyContext(p);
  if (profile.custodyAccountId && profile.custodyProvider === ctx) return profile.custodyAccountId;
  // Named by profile, not by person: the Vault holds no personal data.
  const name = `Onvo ${profile.type === 'BUSINESS' ? 'business' : 'personal'} ${profile.id}`;
  const accountId = await p.createAccount(name, `acct-${profile.id}-${ctx}`.slice(0, 128));
  const res = await prisma.profile.updateMany({
    where: { id: profile.id, OR: [{ custodyAccountId: null }, { custodyProvider: { not: ctx } }] },
    data: { custodyAccountId: accountId, custodyProvider: ctx },
  });
  if (res.count === 0) {
    // Another request made it first.
    const fresh = await prisma.profile.findUniqueOrThrow({ where: { id: profile.id } });
    return fresh.custodyAccountId!;
  }
  profile.custodyAccountId = accountId;
  profile.custodyProvider = ctx;
  return accountId;
}

// ───────────── Hot wallet ─────────────

interface HotWallets {
  context: string;
  accountId: string;
  addresses: Record<string, string>;
}

/** The platform hot wallet's address for an asset (withdrawals sent from the hot wallet). */
export async function hotWallet(p: CustodyProvider, asset: AssetInfo): Promise<{ accountId: string; address: string }> {
  const s = await getSetting('custody');
  const ctx = await custodyContext(p);
  const row = await prisma.setting.findUnique({ where: { key: 'hotWallets' } });
  let hw = (row?.value as unknown as HotWallets | undefined) ?? null;
  // A Vault Account set in the admin wins; otherwise one is created per custody context.
  if (!hw || hw.context !== ctx || (s.hotAccountId && hw.accountId !== s.hotAccountId)) {
    const accountId = s.hotAccountId || (await p.createAccount('Onvo hot wallet', `hot-${ctx}`.slice(0, 128)));
    hw = { context: ctx, accountId, addresses: {} };
  }
  let address = hw.addresses[asset.code];
  if (!address) {
    const assetId = await providerAssetId(p, asset);
    const sibling = asset.chain.utxo ? undefined : Object.entries(hw.addresses).find(([code]) => assetInfo(code).chain.blockchain === asset.chain.blockchain)?.[1];
    address = (await p.addAsset({ accountId: hw.accountId, asset, providerAssetId: assetId, label: `Onvo hot wallet ${asset.code}`, address: sibling, nonce: `hot-${hw.accountId}-${asset.code}` })).address;
    hw.addresses[asset.code] = address;
    await prisma.setting.upsert({ where: { key: 'hotWallets' }, create: { key: 'hotWallets', value: hw as object }, update: { value: hw as object } });
  }
  return { accountId: hw.accountId, address };
}

export async function hotWalletAddresses() {
  const row = await prisma.setting.findUnique({ where: { key: 'hotWallets' } });
  return (row?.value as unknown as HotWallets | undefined) ?? null;
}
