/** Coins and networks supported by the platform. */
export const NETWORKS = ['TRC20', 'ERC20', 'BEP20'] as const;
export type Network = (typeof NETWORKS)[number] | 'BTC';
export const COINS = ['USDT', 'USDC', 'BTC'] as const;
export type Coin = (typeof COINS)[number];

export interface AssetInfo {
  code: string;
  coin: Coin;
  network: Network;
  label: string;
  decimals: number;
  /** Minimum on-chain withdrawal fee charged to the user, in units of the coin. */
  networkFee: number;
}

export const ASSETS: AssetInfo[] = [
  { code: 'USDT_TRC20', coin: 'USDT', network: 'TRC20', label: 'USDT (TRC20)', decimals: 2, networkFee: 1 },
  { code: 'USDT_ERC20', coin: 'USDT', network: 'ERC20', label: 'USDT (ERC20)', decimals: 2, networkFee: 4.5 },
  { code: 'USDT_BEP20', coin: 'USDT', network: 'BEP20', label: 'USDT (BEP20)', decimals: 2, networkFee: 0.3 },
  { code: 'USDC_TRC20', coin: 'USDC', network: 'TRC20', label: 'USDC (TRC20)', decimals: 2, networkFee: 1 },
  { code: 'USDC_ERC20', coin: 'USDC', network: 'ERC20', label: 'USDC (ERC20)', decimals: 2, networkFee: 4.5 },
  { code: 'USDC_BEP20', coin: 'USDC', network: 'BEP20', label: 'USDC (BEP20)', decimals: 2, networkFee: 0.3 },
  { code: 'BTC', coin: 'BTC', network: 'BTC', label: 'BTC', decimals: 5, networkFee: 0.00002 },
];

export const ASSET_CODES = ASSETS.map((a) => a.code);

export function assetInfo(code: string): AssetInfo {
  const a = ASSETS.find((x) => x.code === code);
  if (!a) throw new Error(`Unknown asset ${code}`);
  return a;
}

export function assetCode(coin: string, network?: string | null): string {
  if (coin === 'BTC') return 'BTC';
  return `${coin}_${network ?? 'TRC20'}`;
}

export function isAsset(code: string) {
  return ASSET_CODES.includes(code);
}

export const FIAT = ['USD', 'EUR', 'GBP', 'NGN', 'BRL', 'PHP', 'ZAR', 'GHS'] as const;
export type Fiat = (typeof FIAT)[number];

/** Validates an address for a network (format only). */
export function isValidAddress(network: Network, address: string): boolean {
  switch (network) {
    case 'TRC20':
      return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address);
    case 'ERC20':
    case 'BEP20':
      return /^0x[0-9a-fA-F]{40}$/.test(address);
    case 'BTC':
      return /^(bc1[0-9a-z]{25,62}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(address);
  }
}

export function shortAddress(a: string) {
  return a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}
