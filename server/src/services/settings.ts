import { prisma, type Tx } from '../db.ts';

export interface RoutingSettings {
  rankBy: 'receive' | 'weighted' | 'margin';
  minSuccess: number;
  maxMarginGap: number;
  stickyPartner: boolean;
}

export interface Settings {
  routing: RoutingSettings;
  /** Withdrawals above this USD value wait for a staff approval. */
  manualApprovalUsd: number;
  /** Seconds a quote is valid. */
  quoteTtlSeconds: number;
}

export const DEFAULT_SETTINGS: Settings = {
  routing: { rankBy: 'receive', minSuccess: 85, maxMarginGap: 0.5, stickyPartner: true },
  manualApprovalUsd: 5000,
  quoteTtlSeconds: 60,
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
