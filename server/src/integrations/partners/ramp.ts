/**
 * Ramp Network (buy). Quotes come from the v3 on-ramp quote API, checkout is
 * the hosted app with our order id on the webhook URL, and webhooks are
 * ECDSA-signed (X-Body-Signature). After a valid webhook the purchase is read
 * back from Ramp's API with its purchase view token.
 *
 * Sells are not offered through Ramp here: its hosted off-ramp asks the
 * customer to send from a wallet they connect, which does not fit the in-app
 * wallet.
 *
 * Docs: https://docs.rampnetwork.com (REST API V3 Reference, REST API
 * Reference → Purchase status, Configuration, Webhooks, Testing environment).
 */
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import stableStringify from 'fast-json-stable-stringify';
import type { PartnerAdapter, PartnerCreateOrder, PartnerEvent, PartnerOrderRef, PartnerQuote, PartnerQuoteRequest, PartnerStatus } from '../../adapters/types.ts';
import { config } from '../../config.ts';
import { partnerAssetCode } from './assets.ts';
import { PartnerApiError, header, partnerFetch } from './http.ts';

const NAME = 'Ramp';

const PRODUCTION_KEY = `-----BEGIN PUBLIC KEY-----
MFYwEAYHKoZIzj0CAQYFK4EEAAoDQgAElvxpYOhgdAmI+7oL4mABRAfM5CwLkCbZ
m64ERVKAisSulWFC3oRZom/PeyE2iXPX1ekp9UD1r+51c9TiuIHU4w==
-----END PUBLIC KEY-----`;
const TEST_KEY = `-----BEGIN PUBLIC KEY-----
MFYwEAYHKoZIzj0CAQYFK4EEAAoDQgAEevN2PMEeIaaMkS4VIfXOqsLebj19kVeu
wWl0AnkIA6DJU0r3ixkXVhJTltycJtkDoEAYtPHfARyTofB5ZNw9xA==
-----END PUBLIC KEY-----`;

/** Our payment method names → Ramp's quote keys. */
const METHOD: Record<string, string[]> = {
  Card: ['CARD_PAYMENT'],
  'Apple Pay': ['APPLE_PAY'],
  'Google Pay': ['GOOGLE_PAY'],
  'Bank transfer': ['AUTO_BANK_TRANSFER', 'MANUAL_BANK_TRANSFER'],
  PIX: ['PIX'],
};
const RAMP_TO_OURS: Record<string, string> = {
  CARD_PAYMENT: 'Card',
  APPLE_PAY: 'Apple Pay',
  GOOGLE_PAY: 'Google Pay',
  AUTO_BANK_TRANSFER: 'Bank transfer',
  MANUAL_BANK_TRANSFER: 'Bank transfer',
  PIX: 'PIX',
};

interface RampPurchase {
  id?: string;
  status?: string;
  finalTxHash?: string | null;
  receiverAddress?: string;
  purchaseViewToken?: string;
  cryptoAmount?: string;
  asset?: { decimals?: number };
}

export function rampStatus(p: RampPurchase): PartnerStatus {
  const base = { raw: p.status, partnerRef: p.id && p.purchaseViewToken ? `${p.id}:${p.purchaseViewToken}` : undefined, txHash: p.finalTxHash || undefined };
  switch (p.status) {
    case 'INITIALIZED':
    case 'PAYMENT_STARTED':
    case 'PAYMENT_IN_PROGRESS':
      return { ...base, status: 'pending' };
    case 'PAYMENT_EXECUTED':
    case 'FIAT_RECEIVED':
    case 'FIAT_SENT':
      return { ...base, status: 'paid' };
    case 'RELEASING':
      return { ...base, status: p.finalTxHash ? 'crypto_sent' : 'paid' };
    case 'RELEASED':
      return { ...base, status: 'completed' };
    case 'PAYMENT_FAILED':
    case 'EXPIRED':
    case 'CANCELLED':
      return { ...base, status: 'failed', reason: `Ramp: ${(p.status ?? '').toLowerCase().replace('_', ' ')}` };
    default:
      return { ...base, status: 'processing' };
  }
}

export function verifyRampSignature(body: unknown, signature: string | undefined, key: KeyObject) {
  if (!signature) return false;
  try {
    return verify('sha256', Buffer.from(stableStringify(body)), key, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

export class RampPartner implements PartnerAdapter {
  readonly id = 'ramp';
  readonly live = true;
  private readonly key: KeyObject;

  constructor(
    private readonly env = {
      hostApiKey: config.RAMP_HOST_API_KEY,
      production: config.RAMP_ENV === 'production',
      logoUrl: config.RAMP_LOGO_URL,
      appName: process.env.BRAND_NAME || 'Onvo',
    },
  ) {
    this.key = createPublicKey(env.production ? PRODUCTION_KEY : TEST_KEY);
  }

  get configured() {
    return Boolean(this.env.hostApiKey);
  }
  private get api() {
    return this.env.production ? 'https://api.rampnetwork.com/api' : 'https://api.dev.ramp-network.org/api';
  }
  private get app() {
    return this.env.production ? 'https://app.rampnetwork.com' : 'https://app.dev.ramp-network.org';
  }

  async quote(req: PartnerQuoteRequest): Promise<PartnerQuote | null> {
    if (req.side !== 'BUY') return null;
    const code = await partnerAssetCode(this.id, req.asset);
    if (!code) return null;
    const r = await partnerFetch<Record<string, { cryptoAmount?: string; fiatValue?: number; appliedFee?: number } | { decimals?: number } | undefined>>(
      NAME,
      `${this.api}/host-api/v3/onramp/quote/all?hostApiKey=${encodeURIComponent(this.env.hostApiKey)}`,
      {
        method: 'POST',
        body: { cryptoAssetSymbol: code, fiatCurrency: req.fiatCurrency, fiatValue: req.fiatAmount, userCountryCode: req.country.toLowerCase() },
        timeoutMs: config.PARTNER_QUOTE_TIMEOUT_MS,
      },
    );
    const decimals = Number((r.asset as { decimals?: number } | undefined)?.decimals);
    if (!Number.isInteger(decimals)) return null;
    const wanted = req.method ? METHOD[req.method] : undefined;
    const options = Object.entries(r)
      .filter(([k, v]) => k !== 'asset' && v && typeof (v as { cryptoAmount?: string }).cryptoAmount === 'string')
      .map(([k, v]) => ({ method: k, ...(v as { cryptoAmount: string; appliedFee?: number }) }));
    const pick = (wanted ? options.filter((o) => wanted.includes(o.method)) : options).sort((a, b) => Number(b.cryptoAmount) - Number(a.cryptoAmount))[0];
    if (!pick) return null;
    const out = Number(pick.cryptoAmount) / 10 ** decimals;
    if (!Number.isFinite(out) || out <= 0) return null;
    const methods = [...new Set(options.map((o) => RAMP_TO_OURS[o.method]).filter((m): m is string => !!m))];
    return { grossOut: out, partnerFee: Number(pick.appliedFee ?? 0), methods };
  }

  async createOrder(req: PartnerCreateOrder): Promise<PartnerOrderRef> {
    if (req.side !== 'BUY') throw new PartnerApiError(NAME, 400, 'sells are not offered through Ramp');
    const code = await partnerAssetCode(this.id, req.asset);
    if (!code) throw new PartnerApiError(NAME, 400, `no Ramp code for ${req.asset}`);
    const webhook = new URL(`${config.PUBLIC_API_URL.replace(/\/$/, '')}/webhooks/partners/ramp`);
    webhook.searchParams.set('order', req.orderId);
    const q = new URLSearchParams({
      hostApiKey: this.env.hostApiKey,
      hostAppName: this.env.appName,
      enabledFlows: 'ONRAMP',
      defaultFlow: 'ONRAMP',
      swapAsset: code,
      fiatCurrency: req.fiatCurrency,
      fiatValue: String(req.fiatAmount),
      userAddress: req.walletAddress ?? '',
      webhookStatusUrl: webhook.toString(),
    });
    if (this.env.logoUrl) q.set('hostLogoUrl', this.env.logoUrl);
    if (req.email) q.set('userEmailAddress', req.email);
    if (req.returnUrl) q.set('finalUrl', req.returnUrl);
    const m = METHOD[req.paymentMethod]?.[0];
    if (m) q.set('paymentMethodType', m);
    return { partnerOrderId: req.orderId, checkoutUrl: `${this.app}/?${q}` };
  }

  private async fetchPurchase(id: string, token: string): Promise<RampPurchase> {
    return partnerFetch<RampPurchase>(NAME, `${this.api}/host-api/purchase/${encodeURIComponent(id)}?secret=${encodeURIComponent(token)}`);
  }

  async getStatus(_partnerOrderId: string, partnerRef?: string | null): Promise<PartnerStatus> {
    if (!partnerRef) return { status: 'pending', raw: 'not started' };
    const [id, token] = partnerRef.split(':');
    if (!id || !token) return { status: 'pending', raw: 'not started' };
    return rampStatus(await this.fetchPurchase(id, token));
  }

  verifyWebhook() {
    return false;
  }
  parseWebhook(): PartnerEvent {
    throw new Error('Ramp webhooks go through receiveWebhook');
  }

  async receiveWebhook(req: { headers: Record<string, string | string[] | undefined>; rawBody: string; query: Record<string, string | undefined> }): Promise<PartnerEvent[] | null> {
    let body: { type?: string; purchase?: RampPurchase };
    try {
      body = JSON.parse(req.rawBody);
    } catch {
      return null;
    }
    // Ramp signs the JSON body only (not our ?order= on the URL).
    if (!verifyRampSignature(body, header(req.headers, 'x-body-signature'), this.key)) return null;
    const orderId = req.query.order;
    const p = body.purchase;
    if (!orderId || !p?.id || !p.purchaseViewToken) return [];
    const fresh = await this.fetchPurchase(p.id, p.purchaseViewToken);
    const snapshot = rampStatus({ ...fresh, id: fresh.id ?? p.id, purchaseViewToken: fresh.purchaseViewToken ?? p.purchaseViewToken });
    // The address check ties this purchase to the order named on the URL (see applyPartnerSnapshot).
    return [{ type: 'status', partnerOrderId: orderId, snapshot, receiverAddress: fresh.receiverAddress ?? p.receiverAddress }];
  }
}
