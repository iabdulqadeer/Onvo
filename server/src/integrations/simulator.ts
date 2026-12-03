/**
 * Custody simulator: stands in for Vaultody when no API key is set (never in
 * production). Addresses have the real formats; withdrawals move through
 * Vaultody's stages, and every update arrives as a Vaultody-shaped webhook,
 * signed with X-Signature, through the real /webhooks/vaultody route.
 */
import { config } from '../config.ts';
import { deliverWebhook, later, simAddress } from '../adapters/simulator.ts';
import { ASSETS, isValidAddress, type AssetInfo } from '../lib/assets.ts';
import { hmac, randomHex, safeEqual } from '../lib/crypto.ts';
import {
  NATIVE_UNIT,
  explorer,
  parseVaultodyWebhook,
  type CustodyProvider,
  type FeeInput,
  type ProviderAsset,
  type RequestStage,
  type SendInput,
} from './custody.ts';

/** Fee the simulated network charges, in the native coin. */
const SIM_FEE: Record<string, number> = { tron: 1.1, ethereum: 0.00042, 'binance-smart-chain': 0.00009, bitcoin: 0.000012 };

export const simWebhookSecret = () => config.VAULTODY_WEBHOOK_SECRET || `${config.WEBHOOK_SECRET}:vaultody`;

interface SimRequest {
  stage: RequestStage;
  txHash?: string;
  reason?: string;
  accountId: string;
  asset: string;
  providerAssetId: string;
}

export class SimCustody implements CustodyProvider {
  readonly id = 'simulator' as const;
  readonly live = false;
  private requests = new Map<string, SimRequest>();
  private btcIndex = new Map<string, number>();

  async status() {
    return { ok: true, message: 'Simulated custody: addresses and transfers are not on a real blockchain. Set the VAULTODY_* keys to connect.', vaultId: 'sim-vault', vaultName: 'Simulated vault', vaults: [{ id: 'sim-vault', name: 'Simulated vault' }] };
  }

  async createAccount(_name: string, nonce: string) {
    return `sim-va-${nonce.replace(/[^a-z0-9]/gi, '').slice(0, 20)}`;
  }

  async addAsset(input: { accountId: string; asset: AssetInfo; label?: string; address?: string }) {
    if (input.address) return { address: input.address };
    const a = input.asset;
    if (a.chain.utxo) {
      // Bitcoin: one address per asset added.
      const n = (this.btcIndex.get(input.accountId) ?? 0) + 1;
      this.btcIndex.set(input.accountId, n);
      return { address: simAddress('BTC', `${input.accountId}:${n}:${input.label}`) };
    }
    return { address: simAddress(a.network, `${input.accountId}:${a.chain.blockchain}`) };
  }

  async validateAddress(asset: AssetInfo, address: string) {
    if (asset.chain.blockchain === 'bitcoin') return isValidAddress('BTC', address) || /^(tb1|[mn2])[0-9a-zA-Z]{25,62}$/.test(address);
    return isValidAddress(asset.network, address);
  }

  async estimateFee(i: FeeInput) {
    return { feeNative: SIM_FEE[i.asset.chain.blockchain] ?? 0, nativeUnit: NATIVE_UNIT[i.asset.chain.blockchain] ?? i.asset.coin, insufficient: false };
  }

  async send(i: SendInput) {
    const requestId = randomHex(12);
    const r: SimRequest = { stage: 'awaiting_approval', accountId: i.accountId, asset: i.asset.code, providerAssetId: i.providerAssetId };
    this.requests.set(requestId, r);
    const step = Math.max(400, Math.round(config.SIM_CHAIN_DELAY_MS / 4));
    const emit = (event: string, extra: Record<string, unknown> = {}) =>
      this.webhook(event, { vaultAccountId: i.accountId, assetId: i.providerAssetId, unit: i.asset.chain.unit, requestId, transactionType: i.asset.chain.kind.toUpperCase(), ...extra });
    later(step, async () => {
      await emit('TRANSACTION_REQUEST');
    });
    later(step * 2, async () => {
      r.stage = 'signing';
      await emit('TRANSACTION_APPROVED', { requiredApprovals: 1, requiredRejections: 1, currentApprovals: 1, currentRejections: 0 });
    });
    later(step * 3, async () => {
      r.stage = 'broadcast';
      r.txHash = randomHex(32);
      await emit('TRANSACTION_BROADCASTED', { transactionId: r.txHash });
    });
    later(step * 4, async () => {
      r.stage = 'mined';
      await emit('OUTGOING_MINED', { transactionId: r.txHash });
    });
    return { requestId, stage: 'awaiting_approval' as const };
  }

  async getRequest(requestId: string) {
    const r = this.requests.get(requestId);
    // Requests from before a restart are treated as done.
    return r ? { stage: r.stage, txHash: r.txHash, reason: r.reason } : { stage: 'mined' as const };
  }

  async listAssets(assets: AssetInfo[]): Promise<ProviderAsset[]> {
    return assets.map((a) => ({ code: a.code, providerAssetId: `sim-${a.code.toLowerCase()}`, name: a.name }));
  }

  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string) {
    const sig = headers['x-signature'];
    return typeof sig === 'string' && safeEqual(hmac(simWebhookSecret(), rawBody), sig.toLowerCase());
  }

  parseWebhook(body: unknown) {
    return parseVaultodyWebhook(body);
  }

  explorerUrl(asset: AssetInfo, txHash: string) {
    return explorer(asset, txHash, true);
  }

  /**
   * Coins arrive at an address: one confirmed-transaction event per
   * confirmation, as Vaultody sends them, until the target is reached.
   */
  simulateDeposit(input: { accountId: string; address: string; asset: string; amount: string; txHash?: string }) {
    const a = ASSETS.find((x) => x.code === input.asset)!;
    const txHash = input.txHash ?? randomHex(32);
    const target = 3;
    const gap = Math.max(300, Math.round(Math.min(config.SIM_CHAIN_DELAY_MS, 3000) / target));
    for (let c = 1; c <= target; c++) {
      later(gap * c, async () => {
        const common = {
          vaultAccountId: input.accountId,
          assetId: `sim-${a.code.toLowerCase()}`,
          address: input.address,
          minedInBlock: { height: 4_500_000 + c, hash: randomHex(32), timestamp: Math.floor(Date.now() / 1000) },
          currentConfirmations: c,
          targetConfirmations: target,
          transactionId: txHash,
          status: 'success',
        };
        if (a.chain.kind === 'coin') await this.webhook('INCOMING_CONFIRMED_COIN_TX', { ...common, amount: input.amount, unit: a.chain.unit });
        else
          await this.webhook('INCOMING_CONFIRMED_TOKEN_TX', {
            ...common,
            tokenType: a.network === 'TRC20' ? 'TRC-20' : a.network === 'BEP20' ? 'BEP-20' : 'ERC-20',
            token: { tokenName: a.name, tokenSymbol: a.chain.unit, decimals: 6, tokensAmount: input.amount, contract: 'sim-contract' },
          });
      });
    }
    return txHash;
  }

  private async webhook(event: string, item: Record<string, unknown>) {
    const body = JSON.stringify({ walletId: 'sim-vault', webhookId: 'sim-webhook', idempotencyKey: randomHex(32), apiVersion: '2026-03-20', data: { event, item } });
    await deliverWebhook('/webhooks/vaultody', { 'content-type': 'application/json', 'x-signature': hmac(simWebhookSecret(), body) }, body);
  }
}
