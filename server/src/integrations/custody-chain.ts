/**
 * The chain adapter for live deployments. Coins move through the custody
 * provider (Vaultody) and its webhooks; partner deliveries to outside wallets
 * are confirmed by the partner's own webhooks. This adapter only supplies
 * block-explorer links.
 */
import type { ChainAdapter } from '../adapters/types.ts';
import type { Network } from '../lib/assets.ts';

const EXPLORERS: Record<string, string> = {
  TRC20: 'https://tronscan.org/#/transaction/',
  ERC20: 'https://etherscan.io/tx/',
  BEP20: 'https://bscscan.com/tx/',
  BTC: 'https://mempool.space/tx/',
};

export class CustodyChain implements ChainAdapter {
  async depositAddress(): Promise<string> {
    throw new Error('Deposit addresses come from the custody provider (wallets).');
  }
  async send(): Promise<{ txHash: string }> {
    throw new Error('Outgoing coins are sent through the custody provider (transfers).');
  }
  explorerUrl(network: Network, txHash: string) {
    return `${EXPLORERS[network] ?? EXPLORERS.ERC20}${txHash}`;
  }
  onEvent() {}
}
