import { prisma, type Tx } from '../db.ts';

export interface RoutingSettings {
  rankBy: 'receive' | 'weighted' | 'margin';
  minSuccess: number;
  maxMarginGap: number;
  stickyPartner: boolean;
}

/** Custody integration (Vaultody). Secrets live in the environment, never here. */
export interface CustodySettings {
  /** Master switch: off hides wallets, deposits and withdrawals from customers. */
  enabled: boolean;
  /** `test` uses testnets (Nile, Sepolia, BSC testnet, Bitcoin testnet); `main` uses mainnets. */
  networkType: 'test' | 'main';
  /** The Vault to use. Empty: the first Vault of the network type. */
  vaultId: string;
  feePriority: 'slow' | 'standard' | 'fast';
  /** Tron only: let Vaultody rent energy so TRC-20 sends burn almost no TRX. */
  tronFeeOptimization: boolean;
  /**
   * Where withdrawals are sent from: each customer's own wallet address, or the
   * platform hot wallet (a Vault Account the operations team keeps funded with gas).
   */
  withdrawalSource: 'user_wallet' | 'hot_wallet';
  /** Vault Account used as the hot wallet. Created on first use when empty. */
  hotAccountId: string;
}

export interface FeatureSettings {
  wallets: boolean;
  deposits: boolean;
  withdrawals: boolean;
  swap: boolean;
  businessProfiles: boolean;
}

export interface SwapSettings {
  /** Fee taken from the amount swapped, in percent. */
  feePercent: number;
  minUsd: number;
  maxUsd: number;
  quoteTtlSeconds: number;
}

export interface Settings {
  custody: CustodySettings;
  features: FeatureSettings;
  swap: SwapSettings;
  routing: RoutingSettings;
  screening: ScreeningSettings;
  /** Per partner: our asset code → the partner's code for it. Overrides the built-in defaults. */
  partnerAssets: Record<string, Record<string, string>>;
  /** Withdrawals above this USD value wait for a staff approval. */
  manualApprovalUsd: number;
  /** Seconds a quote is valid. */
  quoteTtlSeconds: number;
}

/** Addresses the platform refuses to pay out to or deliver to, maintained by compliance staff. */
export interface ScreeningSettings {
  blockedAddresses: { address: string; reason: string }[];
}

export const DEFAULT_SETTINGS: Settings = {
  screening: { blockedAddresses: [] },
  partnerAssets: {},
  routing: { rankBy: 'receive', minSuccess: 85, maxMarginGap: 0.5, stickyPartner: true },
  manualApprovalUsd: 5000,
  quoteTtlSeconds: 60,
  custody: {
    enabled: true,
    networkType: 'test',
    vaultId: '',
    feePriority: 'standard',
    tronFeeOptimization: false,
    withdrawalSource: 'user_wallet',
    hotAccountId: '',
  },
  features: { wallets: true, deposits: true, withdrawals: true, swap: true, businessProfiles: true },
  swap: { feePercent: 0.5, minUsd: 1, maxUsd: 25_000, quoteTtlSeconds: 20 },
};

export async function getSetting<K extends keyof Settings>(key: K, db: Tx = prisma): Promise<Settings[K]> {
  const row = await db.setting.findUnique({ where: { key } });
  if (!row) return DEFAULT_SETTINGS[key];
  const v = row.value as unknown;
  if (typeof DEFAULT_SETTINGS[key] === 'object') return { ...(DEFAULT_SETTINGS[key] as object), ...(v as object) } as Settings[K];
  return v as Settings[K];
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K], db: Tx = prisma) {
  await db.setting.upsert({ where: { key }, create: { key, value: value as object }, update: { value: value as object } });
}
