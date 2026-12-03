/** Networks the platform supports, as customers see them. */
export const NETWORKS = ['TRC20', 'ERC20', 'BEP20'] as const;
export type Network = (typeof NETWORKS)[number] | 'BTC';
/** Coins customers can buy and sell through partners. */
export const COINS = ['USDT', 'USDC', 'BTC'] as const;
/** Every coin the wallets hold (trading coins plus the native coins of each chain). */
export const WALLET_COINS = ['USDT', 'USDC', 'BTC', 'ETH', 'TRX', 'BNB'] as const;
export type Coin = (typeof WALLET_COINS)[number];

/** How the custody provider (Vaultody) names an asset's chain. */
export interface ProviderChain {
  blockchain: 'tron' | 'ethereum' | 'binance-smart-chain' | 'bitcoin';
  /** Network on main and on test vaults. */
  mainnet: string;
  testnet: string;
  /** Unit to look the asset up by, and whether it is the chain's own coin. */
  unit: string;
  kind: 'coin' | 'token';
  /** Bitcoin-family chains send with "multiple transfer" and hold one asset per address. */
  utxo: boolean;
}

export interface AssetInfo {
  code: string;
  coin: Coin;
  network: Network;
  label: string;
  name: string;
  decimals: number;
  /** Default fee charged to the customer per withdrawal, in units of the coin (editable in the admin). */
  networkFee: number;
  /** Bought and sold through partners. */
  tradable: boolean;
  chain: ProviderChain;
}

const TRON = { blockchain: 'tron', mainnet: 'mainnet', testnet: 'nile', utxo: false } as const;
const ETH = { blockchain: 'ethereum', mainnet: 'mainnet', testnet: 'sepolia', utxo: false } as const;
const BSC = { blockchain: 'binance-smart-chain', mainnet: 'mainnet', testnet: 'testnet', utxo: false } as const;
const BTC = { blockchain: 'bitcoin', mainnet: 'mainnet', testnet: 'testnet', utxo: true } as const;

export const ASSETS: AssetInfo[] = [
  { code: 'USDT_TRC20', coin: 'USDT', network: 'TRC20', label: 'USDT (TRC20)', name: 'Tether', decimals: 2, networkFee: 1, tradable: true, chain: { ...TRON, unit: 'USDT', kind: 'token' } },
  { code: 'USDT_ERC20', coin: 'USDT', network: 'ERC20', label: 'USDT (ERC20)', name: 'Tether', decimals: 2, networkFee: 4.5, tradable: true, chain: { ...ETH, unit: 'USDT', kind: 'token' } },
  { code: 'USDT_BEP20', coin: 'USDT', network: 'BEP20', label: 'USDT (BEP20)', name: 'Tether', decimals: 2, networkFee: 0.3, tradable: true, chain: { ...BSC, unit: 'USDT', kind: 'token' } },
  { code: 'USDC_TRC20', coin: 'USDC', network: 'TRC20', label: 'USDC (TRC20)', name: 'USD Coin', decimals: 2, networkFee: 1, tradable: true, chain: { ...TRON, unit: 'USDC', kind: 'token' } },
  { code: 'USDC_ERC20', coin: 'USDC', network: 'ERC20', label: 'USDC (ERC20)', name: 'USD Coin', decimals: 2, networkFee: 4.5, tradable: true, chain: { ...ETH, unit: 'USDC', kind: 'token' } },
  { code: 'USDC_BEP20', coin: 'USDC', network: 'BEP20', label: 'USDC (BEP20)', name: 'USD Coin', decimals: 2, networkFee: 0.3, tradable: true, chain: { ...BSC, unit: 'USDC', kind: 'token' } },
  { code: 'BTC', coin: 'BTC', network: 'BTC', label: 'BTC', name: 'Bitcoin', decimals: 5, networkFee: 0.00002, tradable: true, chain: { ...BTC, unit: 'BTC', kind: 'coin' } },
  { code: 'ETH', coin: 'ETH', network: 'ERC20', label: 'ETH (Ethereum)', name: 'Ether', decimals: 5, networkFee: 0.0008, tradable: false, chain: { ...ETH, unit: 'ETH', kind: 'coin' } },
  { code: 'TRX', coin: 'TRX', network: 'TRC20', label: 'TRX (Tron)', name: 'Tron', decimals: 2, networkFee: 1.1, tradable: false, chain: { ...TRON, unit: 'TRX', kind: 'coin' } },
  { code: 'BNB', coin: 'BNB', network: 'BEP20', label: 'BNB (BNB Chain)', name: 'BNB', decimals: 4, networkFee: 0.0005, tradable: false, chain: { ...BSC, unit: 'BNB', kind: 'coin' } },
];

export const ASSET_CODES = ASSETS.map((a) => a.code);

export function assetInfo(code: string): AssetInfo {
  const a = ASSETS.find((x) => x.code === code);
  if (!a) throw new Error(`Unknown asset ${code}`);
  return a;
}

const NATIVE: Record<string, string> = { BTC: 'BTC', ETH: 'ETH', TRX: 'TRX', BNB: 'BNB' };

export function assetCode(coin: string, network?: string | null): string {
  if (NATIVE[coin]) return NATIVE[coin]!;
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
