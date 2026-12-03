/**
 * Transak (buy and sell). Quotes come from the public pricing API, checkout is
 * a single-use widget session made on the server, and order webhooks are JWTs
 * signed with the partner access token. Every webhook is followed by a read
 * of the order from Transak's API before anything changes here.
 *
 * Docs: https://docs.transak.com (Get Price, Refresh Access Token, Create
 * Widget URL, Get Order By ID, Webhooks).
 */
import jwt from 'jsonwebtoken';
import type { PartnerAdapter, PartnerCreateOrder, PartnerEvent, PartnerOrderRef, PartnerQuote, PartnerQuoteRequest, PartnerStatus } from '../../adapters/types.ts';
import { config } from '../../config.ts';
import { partnerAssetCode } from './assets.ts';
import { PartnerApiError, partnerFetch } from './http.ts';

const NAME = 'Transak';

interface TransakOrder {
  id?: string;
  _id?: string;
  status?: string;
  isBuyOrSell?: string;
  walletAddress?: string;
  transactionHash?: string;
  cryptoAmount?: number;
  cryptoCurrency?: string;
  network?: string;
  fiatAmount?: number;
  partnerOrderId?: string;
  statusReason?: string;
}

/** Our payment method names → Transak's payment method ids. Others are left to the customer. */
const METHOD: Record<string, string> = { Card: 'credit_debit_card' };

export function transakStatus(o: TransakOrder): PartnerStatus {
  const s = (o.status ?? '').toUpperCase();
  const sell = (o.isBuyOrSell ?? '').toUpperCase() === 'SELL';
  const partnerRef = o.id ?? o._id;
  const base = { raw: s, partnerRef, txHash: o.transactionHash || undefined };
  switch (s) {
    case 'AWAITING_PAYMENT_FROM_USER':
    case 'PAYMENT_DONE_MARKED_BY_USER':
      return { ...base, status: 'pending', depositAddress: sell ? o.walletAddress || undefined : undefined };
    case 'PROCESSING':
    case 'PENDING_DELIVERY_FROM_TRANSAK':
    case 'ON_HOLD_PENDING_DELIVERY_FROM_TRANSAK':
      return { ...base, status: !sell && o.transactionHash ? 'crypto_sent' : 'paid' };
    case 'COMPLETED':
      return { ...base, status: 'completed' };
    case 'REFUNDED':
      return { ...base, status: 'refunded', reason: 'Refunded by Transak' };
    case 'CANCELLED':
    case 'FAILED':
    case 'EXPIRED':
      return { ...base, status: 'failed', reason: o.statusReason || `Transak: ${s.toLowerCase()}` };
    default:
      return { ...base, status: 'processing' };
  }
}

export class TransakPartner implements PartnerAdapter {
  readonly id = 'transak';
  readonly live = true;
  private token: { value: string; expiresAt: number } | null = null;
  /** The token before the last refresh: webhooks in flight may still be signed with it. */
  private previousToken: string | null = null;
  private refreshing: Promise<string> | null = null;

  constructor(
    private readonly env = {
      apiKey: config.TRANSAK_API_KEY,
      apiSecret: config.TRANSAK_API_SECRET,
      production: config.TRANSAK_ENV === 'production',
    },
  ) {}

  get configured() {
    return Boolean(this.env.apiKey && this.env.apiSecret);
  }
  private get api() {
    return this.env.production ? 'https://api.transak.com' : 'https://api-stg.transak.com';
  }
  private get gateway() {
    return this.env.production ? 'https://api-gateway.transak.com' : 'https://api-gateway-stg.transak.com';
  }

  /** The partner access token, refreshed only when it has expired (it lasts 7 days). */
  async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - 60 > Date.now() / 1000) return this.token.value;
    this.refreshing ??= (async () => {
      try {
        const r = await partnerFetch<{ data?: { accessToken?: string; expiresAt?: number } }>(NAME, `${this.api}/partners/api/v2/refresh-token`, {
          method: 'POST',
          headers: { 'x-api-key': this.env.apiKey, 'api-secret': this.env.apiSecret },
          body: { apiKey: this.env.apiKey },
        });
        if (!r.data?.accessToken) throw new PartnerApiError(NAME, 502, 'no access token in the refresh response');
        if (this.token) this.previousToken = this.token.value;
        this.token = { value: r.data.accessToken, expiresAt: r.data.expiresAt ?? Date.now() / 1000 + 6 * 86400 };
        return this.token.value;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  private async code(asset: string) {
    const c = await partnerAssetCode(this.id, asset);
    if (!c) return null;
    const [cryptoCurrency, network] = c.split(':');
    return cryptoCurrency && network ? { cryptoCurrency, network } : null;
  }

  async quote(req: PartnerQuoteRequest): Promise<PartnerQuote | null> {
    const code = await this.code(req.asset);
    if (!code) return null;
    const q = new URLSearchParams({
      partnerApiKey: this.env.apiKey,
      fiatCurrency: req.fiatCurrency,
      cryptoCurrency: code.cryptoCurrency,
      network: code.network,
      isBuyOrSell: req.side,
      quoteCountryCode: req.country,
    });
    if (req.side === 'BUY') q.set('fiatAmount', String(req.fiatAmount));
    else q.set('cryptoAmount', String(req.cryptoAmount));
    const method = req.method && METHOD[req.method];
    if (method && req.side === 'BUY') q.set('paymentMethod', method);
    const r = await partnerFetch<{ response?: { cryptoAmount?: number; fiatAmount?: number; totalFee?: number } }>(NAME, `${this.api}/api/v1/pricing/public/quotes?${q}`, {
      headers: { 'x-api-key': this.env.apiKey },
      timeoutMs: config.PARTNER_QUOTE_TIMEOUT_MS,
    });
    const res = r.response;
    if (!res) return null;
    const grossOut = req.side === 'BUY' ? Number(res.cryptoAmount) : Number(res.fiatAmount);
    if (!Number.isFinite(grossOut) || grossOut <= 0) return null;
    return { grossOut, partnerFee: Number(res.totalFee ?? 0), methods: [] };
  }

  async createOrder(req: PartnerCreateOrder): Promise<PartnerOrderRef> {
    const code = await this.code(req.asset);
    if (!code) throw new PartnerApiError(NAME, 400, `no Transak code for ${req.asset}`);
    const web = new URL(config.PUBLIC_WEB_URL);
    const widgetParams: Record<string, unknown> = {
      apiKey: this.env.apiKey,
      referrerDomain: web.hostname,
      productsAvailed: req.side,
      cryptoCurrencyCode: code.cryptoCurrency,
      network: code.network,
      fiatCurrency: req.fiatCurrency,
      partnerOrderId: req.orderId,
      partnerCustomerId: req.customerId,
      redirectURL: req.returnUrl,
      ...(req.email ? { email: req.email } : {}),
    };
    if (req.side === 'BUY') {
      widgetParams.fiatAmount = req.fiatAmount;
      widgetParams.walletAddress = req.walletAddress;
      widgetParams.disableWalletAddressForm = true;
      const m = METHOD[req.paymentMethod];
      if (m) widgetParams.paymentMethod = m;
    } else {
      widgetParams.cryptoAmount = req.cryptoAmount;
      // In-app wallet: Transak hands the transfer step back to us (with the deposit address).
      if (req.destinationType === 'inapp') widgetParams.walletRedirection = true;
    }
    const r = await partnerFetch<{ data?: { widgetUrl?: string } }>(NAME, `${this.gateway}/api/v2/auth/session`, {
      method: 'POST',
      headers: { 'x-api-key': this.env.apiKey, 'access-token': await this.accessToken(), 'x-user-ip': req.userIp ?? '' },
      body: { widgetParams },
    });
    if (!r.data?.widgetUrl) throw new PartnerApiError(NAME, 502, 'no widget URL in the session response');
    // Our order id is the partner order id; Transak's own id arrives with the first status.
    return { partnerOrderId: req.orderId, checkoutUrl: r.data.widgetUrl };
  }

  private async fetchOrder(transakId: string): Promise<TransakOrder> {
    const r = await partnerFetch<{ data?: TransakOrder }>(NAME, `${this.api}/partners/api/v2/order/${encodeURIComponent(transakId)}`, {
      headers: { 'x-api-key': this.env.apiKey, 'access-token': await this.accessToken() },
    });
    if (!r.data) throw new PartnerApiError(NAME, 404, 'order not found');
    return r.data;
  }

  async getStatus(_partnerOrderId: string, partnerRef?: string | null): Promise<PartnerStatus> {
    if (!partnerRef) return { status: 'pending', raw: 'not started' }; // the customer has not reached Transak's checkout yet
    return transakStatus(await this.fetchOrder(partnerRef));
  }

  verifyWebhook() {
    return false; // receiveWebhook is used instead
  }
  parseWebhook(): PartnerEvent {
    throw new Error('Transak webhooks go through receiveWebhook');
  }

  /** Decodes the webhook JWT with the current (or previous) access token. */
  decodeWebhook(rawBody: string): { webhookData?: TransakOrder; eventID?: string } | null {
    let data: unknown;
    try {
      data = (JSON.parse(rawBody) as { data?: unknown }).data;
    } catch {
      return null;
    }
    if (typeof data !== 'string') return null;
    for (const key of [this.token?.value, this.previousToken]) {
      if (!key) continue;
      try {
        return jwt.verify(data, key, { algorithms: ['HS256'] }) as { webhookData?: TransakOrder; eventID?: string };
      } catch {
        /* try the next key */
      }
    }
    return null;
  }

  async receiveWebhook(req: { rawBody: string }): Promise<PartnerEvent[] | null> {
    if (!this.token) await this.accessToken();
    const claims = this.decodeWebhook(req.rawBody);
    if (!claims) return null;
    const w = claims.webhookData;
    const transakId = w?.id ?? w?._id;
    if (!w?.partnerOrderId || !transakId) return [];
    const order = await this.fetchOrder(transakId);
    if (order.partnerOrderId && order.partnerOrderId !== w.partnerOrderId) return [];
    return [{ type: 'status', partnerOrderId: w.partnerOrderId, snapshot: transakStatus({ ...order, id: transakId }) }];
  }

  /** Back from the widget: `orderId` is Transak's id; the order is read from the API, never from the URL. */
  async confirmReturn(order: { id: string; partnerRef?: string | null; cryptoAmount: number }, query: Record<string, string | undefined>): Promise<PartnerStatus | null> {
    const transakId = order.partnerRef ?? query.orderId;
    if (!transakId) return null;
    const o = await this.fetchOrder(transakId);
    if (o.partnerOrderId && o.partnerOrderId !== order.id) return null;
    if (!o.partnerOrderId && query.partnerOrderId !== order.id) return null;
    // The amount Transak expects must be the amount this order sells.
    if (o.cryptoAmount !== undefined && Math.abs(Number(o.cryptoAmount) - order.cryptoAmount) > order.cryptoAmount * 0.005) return null;
    return transakStatus({ ...o, id: transakId });
  }
}
