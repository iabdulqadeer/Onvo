/**
 * Built-in simulator for partners, blockchain, KYC, email and screening.
 * It behaves like the real services: asynchronous, signed webhooks, delays.
 */
import { createHash } from 'node:crypto';
import { config } from '../config.ts';
import { assetInfo, type Network } from '../lib/assets.ts';
import { hmac, randomHex, safeEqual } from '../lib/crypto.ts';
import type {
  ChainAdapter,
  ChainEvent,
  EmailAdapter,
  KycAdapter,
  KycEvent,
  PartnerAdapter,
  PartnerCreateOrder,
  PartnerEvent,
  PartnerQuote,
  PartnerQuoteRequest,
  PartnerStatus,
  ScreeningAdapter,
} from './types.ts';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BECH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function digest(seed: string) {
  return createHash('sha256').update(seed).digest();
}
function encode(alphabet: string, bytes: Buffer, len: number) {
  let out = '';
  for (let i = 0; out.length < len; i++) out += alphabet[bytes[i % bytes.length]! % alphabet.length];
  return out;
}

export function simAddress(network: Network, seed: string) {
  const d = digest(`${network}:${seed}`);
  switch (network) {
    case 'TRC20':
      return 'T' + encode(B58, Buffer.concat([d, digest(seed)]), 33);
    case 'ERC20':
    case 'BEP20':
      return '0x' + d.toString('hex').slice(0, 40);
    case 'BTC':
      return 'bc1q' + encode(BECH, Buffer.concat([d, digest(seed)]), 38);
  }
}

/** Timers that tests can flush or cancel. */
const timers = new Set<NodeJS.Timeout>();
export function later(ms: number, fn: () => void | Promise<void>) {
  const t = setTimeout(async () => {
    timers.delete(t);
    try {
      await fn();
    } catch (err) {
      console.error('[simulator]', err);
    }
  }, ms);
  timers.add(t);
}
export function cancelSimulatorTimers() {
  for (const t of timers) clearTimeout(t);
  timers.clear();
}

// ───────────────────────── Partners ─────────────────────────

/** How webhooks reach the API; set by the app (in-process inject or HTTP). */
export type WebhookSink = (path: string, headers: Record<string, string>, body: string) => Promise<void>;
let webhookSink: WebhookSink = async (path, headers, body) => {
  await fetch(`${config.PUBLIC_API_URL}${path}`, { method: 'POST', headers, body });
};
export function setWebhookSink(sink: WebhookSink) {
  webhookSink = sink;
}
/** Deliver a simulated provider webhook (in-process when the app is running). */
export function deliverWebhook(path: string, headers: Record<string, string>, body: string) {
  return webhookSink(path, headers, body);
}

export interface SimPartnerProfile {
  id: string;
  feeRate: number;
  methods: string[];
  /** Sell-side fee rate (on fiat payout). */
  sellFeeRate?: number;
}

interface SimOrder {
  req: PartnerCreateOrder;
  status: PartnerStatus['status'];
  txHash?: string;
  /** When true the simulator stops sending updates (used to demo stuck orders). */
  stall?: boolean;
}

const simOrders = new Map<string, SimOrder>();

/** Amounts ending in .13 stall after payment, to exercise the stuck-order flow. */
const shouldStall = (fiat: number) => Math.round(fiat * 100) % 100 === 13;
/** Amounts ending in .66 are declined. */
const shouldFail = (fiat: number) => Math.round(fiat * 100) % 100 === 66 || Math.random() < config.SIM_FAILURE_RATE;

export class SimPartner implements PartnerAdapter {
  constructor(private profile: SimPartnerProfile) {}
  get id() {
    return this.profile.id;
  }

  async quote(req: PartnerQuoteRequest): Promise<PartnerQuote> {
    const { feeRate, methods } = this.profile;
    if (req.side === 'BUY') {
      const fiat = req.fiatAmount ?? 0;
      const partnerFee = fiat * feeRate;
      return { grossOut: (fiat - partnerFee) / req.price, partnerFee, methods };
    }
    const crypto = req.cryptoAmount ?? 0;
    const gross = crypto * req.price;
    const partnerFee = gross * (this.profile.sellFeeRate ?? feeRate);
    return { grossOut: gross - partnerFee, partnerFee, methods };
  }

  async createOrder(req: PartnerCreateOrder) {
    const partnerOrderId = `${this.id.slice(0, 2).toUpperCase()}-${randomHex(6)}`;
    const o: SimOrder = { req, status: 'pending' };
    simOrders.set(partnerOrderId, o);
    if (req.side === 'BUY') {
      later(config.SIM_PAYMENT_DELAY_MS, async () => {
        if (shouldFail(req.fiatAmount)) {
          o.status = 'failed';
          return this.emit({ type: 'payment_failed', partnerOrderId, reason: 'Card payment declined by issuer' });
        }
        o.status = 'paid';
        await this.emit({ type: 'payment_confirmed', partnerOrderId });
        if (shouldStall(req.fiatAmount)) {
          o.stall = true;
          o.status = 'processing';
          return;
        }
        later(config.SIM_PAYMENT_DELAY_MS, () => this.sendCrypto(partnerOrderId));
      });
      // A real partner returns a hosted checkout URL here; the simulator pays automatically.
      return { partnerOrderId };
    }
    // Sell: the partner gives a deposit address and waits for coins.
    const net = assetInfo(req.asset).network;
    return { partnerOrderId, depositAddress: simAddress(net, `partner:${partnerOrderId}`) };
  }

  /** Buy: partner sends coins on-chain. Exposed for admin "re-check" on stalled orders. */
  async sendCrypto(partnerOrderId: string) {
    const o = simOrders.get(partnerOrderId);
    if (!o) return;
    o.status = 'crypto_sent';
    o.stall = false;
    o.txHash = randomHex(32);
    await this.emit({ type: 'crypto_sent', partnerOrderId, txHash: o.txHash });
  }

  async notifyDeposit(partnerOrderId: string) {
    const o = simOrders.get(partnerOrderId);
    if (!o) return;
    later(config.SIM_CHAIN_DELAY_MS, async () => {
      o.status = 'paid';
      await this.emit({ type: 'crypto_received', partnerOrderId });
      later(config.SIM_PAYMENT_DELAY_MS, async () => {
        o.status = 'completed';
        await this.emit({ type: 'payout_sent', partnerOrderId });
        later(config.SIM_PAYMENT_DELAY_MS, () => this.emit({ type: 'completed', partnerOrderId }));
      });
    });
  }

  async getStatus(partnerOrderId: string): Promise<PartnerStatus> {
    const o = simOrders.get(partnerOrderId);
    // Orders the simulator did not create (seed data, or a restart): the partner reports the coins as sent.
    if (!o) return { status: 'crypto_sent', txHash: createHash('sha256').update(`tx:${partnerOrderId}`).digest('hex') };
    // A re-check on a stalled order finds the partner has since sent the coins.
    if (o.stall) {
      await this.sendCrypto(partnerOrderId);
    }
    return { status: o.status, txHash: o.txHash };
  }

  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string) {
    const sig = headers['x-sim-signature'];
    return typeof sig === 'string' && safeEqual(sig, hmac(config.WEBHOOK_SECRET, rawBody));
  }

  parseWebhook(body: unknown): PartnerEvent {
    return body as PartnerEvent;
  }

  private async emit(e: PartnerEvent) {
    const body = JSON.stringify(e);
    await webhookSink(`/webhooks/partners/${this.id}`, { 'content-type': 'application/json', 'x-sim-signature': hmac(config.WEBHOOK_SECRET, body) }, body);
  }
}

// ───────────────────────── Blockchain ─────────────────────────

export class SimChain implements ChainAdapter {
  private handlers: ((e: ChainEvent) => void)[] = [];

  async depositAddress(network: Network, seed: string) {
    return simAddress(network, seed);
  }

  async send(_req: { asset: string; to: string; amount: number }) {
    const txHash = randomHex(32);
    later(config.SIM_CHAIN_DELAY_MS, () => this.emit({ type: 'tx_confirmed', txHash }));
    return { txHash };
  }

  /** Simulate coins arriving at a deposit address from outside. */
  simulateDeposit(network: Network, address: string, asset: string, amount: number) {
    const txHash = randomHex(32);
    later(Math.min(config.SIM_CHAIN_DELAY_MS, 2000), () =>
      this.emit({ type: 'deposit', network, address, asset, amount, txHash, from: simAddress(network, `ext:${txHash}`) }),
    );
    return txHash;
  }

  /** Confirm a tx that someone else (a partner) broadcast. */
  watch(txHash: string) {
    later(config.SIM_CHAIN_DELAY_MS, () => this.emit({ type: 'tx_confirmed', txHash }));
  }

  explorerUrl(network: Network, txHash: string) {
    switch (network) {
      case 'TRC20':
        return `https://tronscan.org/#/transaction/${txHash}`;
      case 'ERC20':
        return `https://etherscan.io/tx/0x${txHash}`;
      case 'BEP20':
        return `https://bscscan.com/tx/0x${txHash}`;
      case 'BTC':
        return `https://mempool.space/tx/${txHash}`;
    }
  }

  onEvent(handler: (e: ChainEvent) => void) {
    this.handlers.push(handler);
  }

  private emit(e: ChainEvent) {
    for (const h of this.handlers) h(e);
  }
}

// ───────────────────────── KYC ─────────────────────────

export class SimKyc implements KycAdapter {
  readonly vendor = 'Simulated KYC';
  private handlers: ((e: KycEvent) => void)[] = [];

  async start(req: { userId: string; email: string; country: string; name: string }) {
    const reference = `kyc_${randomHex(8)}`;
    // Emails containing "+reject" are rejected, to demo that path.
    const reject = req.email.includes('+reject');
    later(config.SIM_KYC_DELAY_MS, () =>
      this.emit(
        reject
          ? { reference, status: 'rejected', level: 1, reason: 'Document photo unreadable' }
          : { reference, status: 'approved', level: 2, document: 'Passport' },
      ),
    );
    return { reference };
  }

  onEvent(handler: (e: KycEvent) => void) {
    this.handlers.push(handler);
  }
  private emit(e: KycEvent) {
    for (const h of this.handlers) h(e);
  }
}

// ───────────────────────── Email ─────────────────────────

export interface OutboxMessage {
  to: string;
  subject: string;
  text: string;
  at: string;
}
export const outbox: OutboxMessage[] = [];

export class ConsoleEmail implements EmailAdapter {
  async send(msg: { to: string; subject: string; text: string }) {
    outbox.push({ ...msg, at: new Date().toISOString() });
    if (outbox.length > 200) outbox.shift();
    if (config.NODE_ENV !== 'test') console.log(`[email] to=${msg.to} subject="${msg.subject}"\n${msg.text}`);
  }
}

// ───────────────────────── Screening ─────────────────────────

export class SimScreening implements ScreeningAdapter {
  readonly vendor = 'Simulated screening';

  async screenAddress(_network: Network, address: string) {
    const h = digest(address)[0]!;
    // Deterministic: ~4% high risk, ~10% medium.
    if (h < 10) return { risk: 'HIGH' as const, reason: 'Address linked to a high-risk service' };
    if (h < 36) return { risk: 'MEDIUM' as const, reason: 'Address has indirect exposure to a mixer' };
    return { risk: 'LOW' as const };
  }

  async screenPerson(name: string) {
    // Names on the simulated watchlist produce a possible match.
    return /\b(silva)\b/i.test(name) ? { match: true, reason: 'Possible name match on sanctions list' } : { match: false };
  }
}
