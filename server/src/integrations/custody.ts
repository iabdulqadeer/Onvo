/**
 * Custody provider: holds customers' coins, makes deposit addresses and sends
 * withdrawals. Vaultody is the real provider; the simulator implements the
 * same interface (and sends Vaultody-shaped, signed webhooks) so the product
 * runs end to end without keys.
 */
import type { AssetInfo } from '../lib/assets.ts';

/** Where an outgoing transaction request stands. */
export type RequestStage = 'awaiting_approval' | 'signing' | 'broadcast' | 'mined' | 'failed' | 'rejected';

export const FINAL_STAGES: RequestStage[] = ['mined', 'failed', 'rejected'];

export type CustodyEvent =
  | { kind: 'request'; requestId: string; stage: RequestStage; txHash?: string; reason?: string }
  | {
      kind: 'deposit';
      accountId: string;
      address: string;
      providerAssetId: string;
      unit: string;
      amount: string;
      txHash: string;
      confirmations: number;
      target: number;
    };

export interface CustodyStatus {
  ok: boolean;
  message: string;
  vaultId?: string;
  vaultName?: string;
  vaults?: { id: string; name: string }[];
  signing?: SigningStatus;
}

/** Key-pair request signing (Vaultody only). */
export interface SigningStatus {
  ok: boolean;
  message: string;
  /** The fingerprint of the server's key, or null without one. */
  fingerprint: string | null;
  registered: { fingerprint: string; algorithm: string; status: string }[];
  /** Whether the date has passed from which Vaultody refuses keys without one. */
  required: boolean;
}

export interface SendInput {
  accountId: string;
  asset: AssetInfo;
  providerAssetId: string;
  from: string;
  to: string;
  amount: string;
  note: string;
  /** Stored with the withdrawal; a retry must reuse it. */
  nonce: string;
}

export interface FeeInput {
  accountId: string;
  asset: AssetInfo;
  providerAssetId: string;
  from: string;
  to: string;
  amount: string;
}

export interface FeeQuote {
  /** Network fee in the chain's native coin (ETH, TRX, BNB, BTC). */
  feeNative: number;
  nativeUnit: string;
  insufficient: boolean;
  error?: string;
}

export interface ProviderAsset {
  code: string;
  providerAssetId: string | null;
  name?: string;
  contract?: string;
  usd?: number;
}

export interface CustodyProvider {
  readonly id: 'vaultody' | 'simulator';
  /** True when real coins move. */
  readonly live: boolean;
  status(): Promise<CustodyStatus>;
  createAccount(name: string, nonce: string): Promise<string>;
  /** Adds the asset to the account. With `address`, reuses that address; otherwise derives one labelled `label`. */
  addAsset(input: { accountId: string; asset: AssetInfo; providerAssetId: string; label?: string; address?: string; nonce: string }): Promise<{ address: string }>;
  validateAddress(asset: AssetInfo, address: string): Promise<boolean>;
  estimateFee(input: FeeInput): Promise<FeeQuote>;
  send(input: SendInput): Promise<{ requestId: string; stage: RequestStage }>;
  getRequest(requestId: string): Promise<{ stage: RequestStage; txHash?: string; reason?: string }>;
  /** Provider asset IDs (and USD prices) for the catalog, on the configured network type. */
  listAssets(assets: AssetInfo[]): Promise<ProviderAsset[]>;
  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string): boolean;
  /** Null for events Onvo does not act on. */
  parseWebhook(body: unknown): { key: string; event: string; parsed: CustodyEvent | null };
  explorerUrl(asset: AssetInfo, txHash: string): string;
}

export const NATIVE_UNIT: Record<string, string> = { tron: 'TRX', ethereum: 'ETH', 'binance-smart-chain': 'BNB', bitcoin: 'BTC' };

/** Vaultody's request statuses → our stages. */
export function stageFromStatus(status: string): RequestStage {
  const s = status.toLowerCase();
  if (s === 'mined') return 'mined';
  if (s === 'broadcasted' || s === 'broadcast') return 'broadcast';
  if (s === 'rejected') return 'rejected';
  if (s.includes('fail') || s.includes('error')) return 'failed';
  if (s === 'approved' || s.includes('sign') || s === 'prepared') return 'signing';
  return 'awaiting_approval';
}

export function explorer(asset: AssetInfo, txHash: string, test: boolean) {
  const h = txHash.replace(/^0x/, '');
  switch (asset.chain.blockchain) {
    case 'tron':
      return test ? `https://nile.tronscan.org/#/transaction/${h}` : `https://tronscan.org/#/transaction/${h}`;
    case 'ethereum':
      return test ? `https://sepolia.etherscan.io/tx/0x${h}` : `https://etherscan.io/tx/0x${h}`;
    case 'binance-smart-chain':
      return test ? `https://testnet.bscscan.com/tx/0x${h}` : `https://bscscan.com/tx/0x${h}`;
    case 'bitcoin':
      return test ? `https://mempool.space/testnet/tx/${h}` : `https://mempool.space/tx/${h}`;
  }
}

/** Parses Vaultody's webhook envelope. Shared by the real provider and the simulator. */
export function parseVaultodyWebhook(body: unknown): { key: string; event: string; parsed: CustodyEvent | null } {
  const b = body as { idempotencyKey?: string; data?: { event?: string; item?: Record<string, unknown> } };
  const event = String(b?.data?.event ?? 'UNKNOWN');
  const item = b?.data?.item ?? {};
  const key = `vaultody:${b?.idempotencyKey ?? `${event}:${JSON.stringify(item)}`}`;
  const str = (k: string) => (item[k] == null ? undefined : String(item[k]));
  const requestStage: Record<string, RequestStage> = {
    TRANSACTION_REQUEST: 'awaiting_approval',
    TRANSACTION_APPROVED: 'signing',
    TRANSACTION_REJECTED: 'rejected',
    TRANSACTION_BROADCASTED: 'broadcast',
    OUTGOING_MINED: 'mined',
    OUTGOING_MINED_WITH_ERRORS: 'failed',
    OUTGOING_FAILED: 'failed',
  };
  if (requestStage[event] && str('requestId')) {
    return {
      key,
      event,
      parsed: {
        kind: 'request',
        requestId: str('requestId')!,
        stage: requestStage[event]!,
        txHash: str('transactionId'),
        reason: str('failedReason') ?? (event === 'TRANSACTION_REJECTED' ? 'Rejected by an approver' : undefined),
      },
    };
  }
  if (event === 'INCOMING_CONFIRMED_COIN_TX' || event === 'INCOMING_CONFIRMED_TOKEN_TX' || event === 'INCOMING_CONFIRMED_INTERNAL_TX') {
    if (str('status') && str('status') !== 'success') return { key, event, parsed: null };
    const token = item.token as { tokensAmount?: string; tokenSymbol?: string } | undefined;
    const txHash = event === 'INCOMING_CONFIRMED_INTERNAL_TX' ? `${str('parentTransactionId')}:${str('operationId')}` : str('transactionId');
    if (!txHash || !str('address')) return { key, event, parsed: null };
    return {
      key,
      event,
      parsed: {
        kind: 'deposit',
        accountId: str('vaultAccountId') ?? '',
        address: str('address')!,
        providerAssetId: str('assetId') ?? '',
        unit: token?.tokenSymbol ?? str('unit') ?? '',
        amount: token?.tokensAmount ?? str('amount') ?? '0',
        txHash,
        confirmations: Number(item.currentConfirmations ?? 0),
        target: Number(item.targetConfirmations ?? 1),
      },
    };
  }
  return { key, event, parsed: null };
}
