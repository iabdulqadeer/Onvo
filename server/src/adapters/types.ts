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
  /** Payment method the customer picked, in our names (Card, Bank transfer, …). */
  method?: string;
  /** Where the coins come from (sell) or go to (buy). */
  destination?: 'inapp' | 'external';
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
  /** Our customer id, sent to the partner so returning customers skip their KYC. */
  customerId?: string;
  email?: string;
  country?: string;
  /** Sell from the in-app wallet: where the partner refunds coins. */
  refundAddress?: string;
  /** Sell: coins come from the in-app wallet (we send them) or the customer's own wallet. */
  destinationType?: 'inapp' | 'own' | 'external';
  /** Where the hosted checkout sends the customer back. */
  returnUrl?: string;
  /** Customer's IP, which some partners require for their checkout session. */
  userIp?: string;
}

export interface PartnerOrderRef {
  partnerOrderId: string;
  /** Hosted checkout where the user pays (buy) — opened in a browser or web view. */
  checkoutUrl?: string;
  /** Sell: address the user (or our hot wallet) sends coins to. */
  depositAddress?: string;
  /** A per-order secret the partner hands back (Ramp's purchase view token), kept to query the order later. */
  partnerSecret?: string;
}

export type PartnerEvent =
  | { type: 'payment_confirmed'; partnerOrderId: string }
  | { type: 'payment_failed'; partnerOrderId: string; reason: string }
  | { type: 'crypto_sent'; partnerOrderId: string; txHash: string }
  | { type: 'crypto_received'; partnerOrderId: string }
  | { type: 'payout_sent'; partnerOrderId: string }
  | { type: 'completed'; partnerOrderId: string }
  | { type: 'refunded'; partnerOrderId: string; reason: string }
  | { type: 'deposit_address'; partnerOrderId: string; address: string }
  /** Live partners: the order as the partner's API reports it, applied step by step. */
  | {
      type: 'status';
      partnerOrderId: string;
      snapshot: PartnerStatus;
      /** Buy: where the partner says it delivers; must match the order's address. */
      receiverAddress?: string;
    };

export interface PartnerStatus {
  status: 'pending' | 'processing' | 'paid' | 'crypto_sent' | 'completed' | 'failed' | 'refunded';
  txHash?: string;
  /** The partner's own status word, for the order log. */
  raw?: string;
  reason?: string;
  /** Sell: where the coins go, once the partner says. */
  depositAddress?: string;
  /** The partner's own reference for the order (kept to query it later). */
  partnerRef?: string;
}

export interface PartnerAdapter {
  readonly id: string;
  /** A real partner: its quote already carries our markup (set in the partner's dashboard), so no platform fee is added on top. */
  readonly live?: boolean;
  /** Null: this partner does not offer the pair, side or method. */
  quote(req: PartnerQuoteRequest): Promise<PartnerQuote | null>;
  createOrder(req: PartnerCreateOrder): Promise<PartnerOrderRef>;
  /** `partnerRef` is what an earlier status gave as its partnerRef (stored on the order). */
  getStatus(partnerOrderId: string, partnerRef?: string | null): Promise<PartnerStatus>;
  /**
   * Live partners: check the signature, then read the order from the partner's
   * API (a webhook is a signal, not the truth). Null: the signature is bad.
   */
  receiveWebhook?(req: { headers: Record<string, string | string[] | undefined>; rawBody: string; query: Record<string, string | undefined> }): Promise<PartnerEvent[] | null>;
  /**
   * The customer came back from the partner's checkout. Hosted sell flows hand
   * the deposit address over here; it is checked against the partner's API.
   */
  confirmReturn?(order: { id: string; partnerOrderId: string; partnerRef?: string | null; cryptoAmount: number }, query: Record<string, string | undefined>): Promise<PartnerStatus | null>;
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
  /** Set when the provider identifies the customer rather than our reference (Sumsub's externalUserId). */
  userId?: string;
  /** retry: the provider asked the customer to resubmit; the check stays open. */
  status: 'approved' | 'rejected' | 'retry';
  /** Provider labels behind a rejection, such as SANCTIONS or PEP. */
  labels?: string[];
  level: 1 | 2;
  document?: string;
  reason?: string;
};

export interface KycAdapter {
  readonly vendor: string;
  start(req: { userId: string; email: string; country: string; name: string }): Promise<{ reference: string; url?: string }>;
  onEvent(handler: (e: KycEvent) => void): void;
  /** Providers that call back over HTTP: verify the signature and emit the event. */
  handleWebhook?(headers: Record<string, string | string[] | undefined>, rawBody: string): Promise<{ ok: boolean; event?: string }>;
}

export interface EmailAdapter {
  send(msg: { to: string; subject: string; text: string }): Promise<void>;
}

export interface ScreeningAdapter {
  readonly vendor: string;
  screenAddress(network: Network, address: string): Promise<{ risk: 'LOW' | 'MEDIUM' | 'HIGH'; reason?: string }>;
  screenPerson(name: string, country: string): Promise<{ match: boolean; reason?: string }>;
}
