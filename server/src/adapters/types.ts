/**
 * Interfaces for every third party the platform talks to. The built-in
 * simulator implements all of them so the product runs end to end without
 * keys; a real integration implements the same interface and is selected
 * with the matching *_PROVIDER env var in `adapters/index.ts`.
 */
import type { Network } from '../lib/assets.ts';

export type Side = 'BUY' | 'SELL';

export interface PartnerQuoteRequest {
  side: Side;
  fiatCurrency: string;
  /** Buy: fiat the user pays. Sell: computed from cryptoAmount. */
  fiatAmount?: number;
  /** Sell: crypto the user sells. */
  cryptoAmount?: number;
  asset: string;
  country: string;
  /** Market mid price of the coin in the fiat currency. */
  price: number;
}

export interface PartnerQuote {
  /** Buy: crypto delivered before our platform fee. Sell: fiat paid out before our platform fee. */
  grossOut: number;
  /** Partner fee expressed in fiat. */
  partnerFee: number;
  methods: string[];
}

export interface PartnerCreateOrder {
  orderId: string;
  side: Side;
  asset: string;
  fiatCurrency: string;
  fiatAmount: number;
  cryptoAmount: number;
  /** Buy: where the partner sends the coins. */
  walletAddress?: string;
  paymentMethod: string;
}

export interface PartnerOrderRef {
  partnerOrderId: string;
  /** Hosted checkout where the user pays (buy) — opened in a browser or web view. */
  checkoutUrl?: string;
  /** Sell: address the user (or our hot wallet) sends coins to. */
  depositAddress?: string;
}

export type PartnerEvent =
  | { type: 'payment_confirmed'; partnerOrderId: string }
  | { type: 'payment_failed'; partnerOrderId: string; reason: string }
  | { type: 'crypto_sent'; partnerOrderId: string; txHash: string }
  | { type: 'crypto_received'; partnerOrderId: string }
  | { type: 'payout_sent'; partnerOrderId: string }
  | { type: 'completed'; partnerOrderId: string }
  | { type: 'refunded'; partnerOrderId: string; reason: string };

export interface PartnerStatus {
  status: 'pending' | 'processing' | 'paid' | 'crypto_sent' | 'completed' | 'failed' | 'refunded';
  txHash?: string;
}

export interface PartnerAdapter {
  readonly id: string;
  quote(req: PartnerQuoteRequest): Promise<PartnerQuote>;
  createOrder(req: PartnerCreateOrder): Promise<PartnerOrderRef>;
  getStatus(partnerOrderId: string): Promise<PartnerStatus>;
  /** Check the signature of an incoming webhook. */
  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string): boolean;
  parseWebhook(body: unknown): PartnerEvent;
  /** Sell: tell the partner the coins are on their way (from our hot wallet). */
  notifyDeposit?(partnerOrderId: string, txHash: string): Promise<void>;
}

export type ChainEvent =
  | { type: 'tx_confirmed'; txHash: string }
  | { type: 'deposit'; network: Network; address: string; asset: string; amount: number; txHash: string; from: string };

export interface ChainAdapter {
  depositAddress(network: Network, seed: string): Promise<string>;
  /** Sign and broadcast from the hot wallet. */
  send(req: { asset: string; to: string; amount: number }): Promise<{ txHash: string }>;
  explorerUrl(network: Network, txHash: string): string;
  onEvent(handler: (e: ChainEvent) => void): void;
}

export type KycEvent = {
  reference: string;
  status: 'approved' | 'rejected';
  level: 1 | 2;
  document?: string;
  reason?: string;
};

export interface KycAdapter {
  readonly vendor: string;
  start(req: { userId: string; email: string; country: string; name: string }): Promise<{ reference: string; url?: string }>;
  onEvent(handler: (e: KycEvent) => void): void;
}

export interface EmailAdapter {
  send(msg: { to: string; subject: string; text: string }): Promise<void>;
}

export interface ScreeningAdapter {
  readonly vendor: string;
  screenAddress(network: Network, address: string): Promise<{ risk: 'LOW' | 'MEDIUM' | 'HIGH'; reason?: string }>;
  screenPerson(name: string, country: string): Promise<{ match: boolean; reason?: string }>;
}
