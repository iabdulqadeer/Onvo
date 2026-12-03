/**
 * MoonPay (buy and sell). Quotes come from the buy/sell quote APIs, checkout
 * is a signed widget URL, and webhooks (Moonpay-Signature-V2) only prompt a
 * read of the transaction by our order id, which is the truth.
 *
 * Docs: https://dev.moonpay.com (Get Real-time Buy quote, Get Sell quote,
 * Get buy/sell transaction by external id, URL signing, Request signing).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { PartnerAdapter, PartnerCreateOrder, PartnerEvent, PartnerOrderRef, PartnerQuote, PartnerQuoteRequest, PartnerStatus } from '../../adapters/types.ts';
import { config } from '../../config.ts';
import { partnerAssetCode } from './assets.ts';
import { PartnerApiError, header, partnerFetch } from './http.ts';

const NAME = 'MoonPay';
const API = 'https://api.moonpay.com';

/** Our payment method names → MoonPay's. */
const METHOD: Record<string, string> = { Card: 'credit_debit_card', 'Bank transfer': 'sepa_bank_transfer', PIX: 'pix_instant_payment' };

interface MoonPayBuy {
  id?: string;
  status?: string;
  failureReason?: string | null;
  cryptoTransactionId?: string | null;
  walletAddress?: string;
  externalTransactionId?: string;
}
interface MoonPaySell {
  id?: string;
  status?: string;
  failureReason?: string | null;
  depositHash?: string | null;
  baseCurrencyAmount?: number;
  externalTransactionId?: string;
}

export function moonpayBuyStatus(t: MoonPayBuy): PartnerStatus {
  const base = { raw: t.status, partnerRef: t.id, txHash: t.cryptoTransactionId || undefined };
  switch (t.status) {
    case 'waitingPayment':
    case 'waitingAuthorization':
      return { ...base, status: 'pending' };
    case 'pending':
      return { ...base, status: t.cryptoTransactionId ? 'crypto_sent' : 'paid' };
    case 'completed':
      return { ...base, status: 'completed' };
    case 'failed':
      return { ...base, status: 'failed', reason: t.failureReason || 'MoonPay: failed' };
    default:
      return { ...base, status: 'processing' };
  }
}

export function moonpaySellStatus(t: MoonPaySell): PartnerStatus {
  const base = { raw: t.status, partnerRef: t.id, txHash: t.depositHash || undefined };
  switch (t.status) {
    case 'waitingForDeposit':
      return { ...base, status: 'pending' };
    case 'pending':
      return { ...base, status: t.depositHash ? 'paid' : 'pending' };
    case 'completed':
      return { ...base, status: 'completed' };
    case 'failed':
      return { ...base, status: 'failed', reason: t.failureReason || 'MoonPay: failed' };
    default:
      return { ...base, status: 'processing' };
  }
}

/** Base64 HMAC-SHA256 of the query string (with its leading "?"), keyed with the secret key. */
export function moonpaySignUrl(url: string, secretKey: string) {
  const signature = createHmac('sha256', secretKey).update(new URL(url).search).digest('base64');
  return `${url}&signature=${encodeURIComponent(signature)}`;
}

/** Moonpay-Signature-V2: t=<seconds>,s=<hex HMAC-SHA256 of "t.body"> keyed with the webhook key. */
export function verifyMoonpaySignature(webhookKey: string, rawBody: string, value: string | undefined, toleranceSeconds = 600, now = Date.now()) {
  if (!webhookKey || !value) return false;
  const parts = Object.fromEntries(value.split(',').map((p) => p.trim().split('=') as [string, string]));
  const t = parts.t;
  const s = parts.s;
  if (!t || !s || !/^[0-9a-f]+$/i.test(s)) return false;
  if (Math.abs(now / 1000 - Number(t)) > toleranceSeconds) return false;
  const expected = createHmac('sha256', webhookKey).update(`${t}.${rawBody}`).digest();
  const given = Buffer.from(s, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export class MoonPayPartner implements PartnerAdapter {
  readonly id = 'moonpay';
  readonly live = true;

  constructor(
    private readonly env = {
      publishableKey: config.MOONPAY_PUBLISHABLE_KEY,
      secretKey: config.MOONPAY_SECRET_KEY,
      webhookKey: config.MOONPAY_WEBHOOK_KEY,
      production: config.MOONPAY_ENV === 'production',
    },
  ) {}

  get configured() {
    return Boolean(this.env.publishableKey && this.env.secretKey && this.env.webhookKey);
  }

  async quote(req: PartnerQuoteRequest): Promise<PartnerQuote | null> {
    const code = await partnerAssetCode(this.id, req.asset);
    if (!code) return null;
    const fiat = req.fiatCurrency.toLowerCase();
    const method = req.method ? METHOD[req.method] : undefined;
    if (req.side === 'BUY') {
      const q = new URLSearchParams({ apiKey: this.env.publishableKey, baseCurrencyCode: fiat, baseCurrencyAmount: String(req.fiatAmount), areFeesIncluded: 'true' });
      if (method) q.set('paymentMethod', method);
      const r = await partnerFetch<{ quoteCurrencyAmount?: number; feeAmount?: number; extraFeeAmount?: number; networkFeeAmount?: number }>(
        NAME,
        `${API}/v3/currencies/${encodeURIComponent(code)}/buy_quote?${q}`,
        { timeoutMs: config.PARTNER_QUOTE_TIMEOUT_MS },
      );
      const out = Number(r.quoteCurrencyAmount);
      if (!Number.isFinite(out) || out <= 0) return null;
      return { grossOut: out, partnerFee: Number(r.feeAmount ?? 0) + Number(r.extraFeeAmount ?? 0) + Number(r.networkFeeAmount ?? 0), methods: [] };
    }
    const q = new URLSearchParams({ apiKey: this.env.publishableKey, quoteCurrencyCode: fiat, baseCurrencyAmount: String(req.cryptoAmount) });
    const r = await partnerFetch<{ quoteCurrencyAmount?: number; feeAmount?: number; extraFeeAmount?: number }>(
      NAME,
      `${API}/v3/currencies/${encodeURIComponent(code)}/sell_quote?${q}`,
      { timeoutMs: config.PARTNER_QUOTE_TIMEOUT_MS },
    );
    const out = Number(r.quoteCurrencyAmount);
    if (!Number.isFinite(out) || out <= 0) return null;
    return { grossOut: out, partnerFee: Number(r.feeAmount ?? 0) + Number(r.extraFeeAmount ?? 0), methods: [] };
  }

  async createOrder(req: PartnerCreateOrder): Promise<PartnerOrderRef> {
    const code = await partnerAssetCode(this.id, req.asset);
    if (!code) throw new PartnerApiError(NAME, 400, `no MoonPay code for ${req.asset}`);
    const q = new URLSearchParams({ apiKey: this.env.publishableKey });
    const add = (k: string, v: string | number | undefined) => {
      if (v !== undefined && v !== '') q.set(k, String(v));
    };
    let host: string;
    if (req.side === 'BUY') {
      host = this.env.production ? 'https://buy.moonpay.com' : 'https://buy-sandbox.moonpay.com';
      add('currencyCode', code);
      add('walletAddress', req.walletAddress);
      add('baseCurrencyCode', req.fiatCurrency.toLowerCase());
      add('baseCurrencyAmount', req.fiatAmount);
      add('paymentMethod', METHOD[req.paymentMethod]);
    } else {
      host = this.env.production ? 'https://sell.moonpay.com' : 'https://sell-sandbox.moonpay.com';
      add('baseCurrencyCode', code);
      add('baseCurrencyAmount', req.cryptoAmount);
      add('quoteCurrencyCode', req.fiatCurrency.toLowerCase());
      add('refundWalletAddress', req.refundAddress);
    }
    add('email', req.email);
    add('externalTransactionId', req.orderId);
    add('externalCustomerId', req.customerId);
    add('redirectURL', req.returnUrl);
    // URLSearchParams encodes values; the signature covers exactly this query string.
    const url = moonpaySignUrl(`${host}?${q.toString()}`, this.env.secretKey);
    return { partnerOrderId: req.orderId, checkoutUrl: url };
  }

  private async fetchTx(side: 'BUY' | 'SELL', orderId: string): Promise<PartnerStatus | null> {
    const path = side === 'BUY' ? `/v1/transactions/ext/${encodeURIComponent(orderId)}` : `/v3/sell_transactions/ext/${encodeURIComponent(orderId)}`;
    let r: unknown;
    try {
      r = await partnerFetch<unknown>(NAME, `${API}${path}?apiKey=${encodeURIComponent(this.env.publishableKey)}`);
    } catch (err) {
      if (err instanceof PartnerApiError && err.status === 404) return null; // not started at MoonPay yet
      throw err;
    }
    // Documented as one object; older API versions answer with a list.
    const t = (Array.isArray(r) ? r[r.length - 1] : r) as (MoonPayBuy & MoonPaySell) | undefined;
    if (!t) return null;
    if (t.externalTransactionId && t.externalTransactionId !== orderId) return null;
    return side === 'BUY' ? moonpayBuyStatus(t) : moonpaySellStatus(t);
  }

  async getStatus(partnerOrderId: string, partnerRef?: string | null): Promise<PartnerStatus> {
    // The side is stored with the ref ("sell:" prefix) once known; buys are tried first otherwise.
    if (partnerRef?.startsWith('sell:')) return (await this.fetchTx('SELL', partnerOrderId)) ?? { status: 'pending', raw: 'not started' };
    return (await this.fetchTx('BUY', partnerOrderId)) ?? (await this.fetchTx('SELL', partnerOrderId)) ?? { status: 'pending', raw: 'not started' };
  }

  verifyWebhook() {
    return false;
  }
  parseWebhook(): PartnerEvent {
    throw new Error('MoonPay webhooks go through receiveWebhook');
  }

  async receiveWebhook(req: { headers: Record<string, string | string[] | undefined>; rawBody: string }): Promise<PartnerEvent[] | null> {
    if (!verifyMoonpaySignature(this.env.webhookKey, req.rawBody, header(req.headers, 'moonpay-signature-v2'))) return null;
    let body: { type?: string; data?: { externalTransactionId?: string } };
    try {
      body = JSON.parse(req.rawBody);
    } catch {
      return [];
    }
    const orderId = body.data?.externalTransactionId;
    if (!orderId) return [];
    const sell = (body.type ?? '').startsWith('sell_');
    const snapshot = await this.fetchTx(sell ? 'SELL' : 'BUY', orderId);
    if (!snapshot) return [];
    if (sell) snapshot.partnerRef = `sell:${snapshot.partnerRef ?? ''}`;
    return [{ type: 'status', partnerOrderId: orderId, snapshot }];
  }

  /**
   * Back from the sell widget. MoonPay appends the deposit address to the
   * redirect; it is used only if MoonPay's API confirms the sale is ours and
   * waiting for exactly this deposit.
   */
  async confirmReturn(order: { id: string; cryptoAmount: number }, query: Record<string, string | undefined>): Promise<PartnerStatus | null> {
    const snap = await this.fetchTx('SELL', order.id);
    if (!snap) return (await this.fetchTx('BUY', order.id)) ?? null;
    snap.partnerRef = `sell:${snap.partnerRef ?? ''}`;
    if (snap.raw === 'waitingForDeposit' && query.depositWalletAddress) {
      if (query.depositWalletAddressTag) return { ...snap, status: 'pending', reason: 'MoonPay asked for a deposit tag, which this asset does not support' };
      if (query.baseCurrencyAmount && Math.abs(Number(query.baseCurrencyAmount) - order.cryptoAmount) > order.cryptoAmount * 0.005) return snap;
      if (query.transactionId && snap.partnerRef !== `sell:${query.transactionId}`) return snap;
      snap.depositAddress = query.depositWalletAddress;
    }
    return snap;
  }
}
