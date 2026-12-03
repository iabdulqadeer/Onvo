/**
 * Picks the implementation of each third party from the *_PROVIDER settings.
 *
 *   PARTNER_PROVIDER    simulator | live       (Transak, MoonPay, Ramp)
 *   CHAIN_PROVIDER      simulator | custody    (coins move through Vaultody)
 *   KYC_PROVIDER        simulator | sumsub
 *   EMAIL_PROVIDER      console   | smtp
 *   SCREENING_PROVIDER  simulator | blocklist
 *
 * In production the simulators and the console mailer are refused at start-up,
 * as is any live provider whose keys are missing.
 */
import { config } from '../config.ts';
import { CustodyChain } from '../integrations/custody-chain.ts';
import { SmtpEmail } from '../integrations/email/smtp.ts';
import { MoonPayPartner } from '../integrations/partners/moonpay.ts';
import { RampPartner } from '../integrations/partners/ramp.ts';
import { TransakPartner } from '../integrations/partners/transak.ts';
import { BlocklistScreening } from '../integrations/screening/blocklist.ts';
import { SumsubKyc } from '../integrations/sumsub/kyc.ts';
import { ConsoleEmail, SimChain, SimKyc, SimPartner, SimScreening } from './simulator.ts';
import type { ChainAdapter, EmailAdapter, KycAdapter, PartnerAdapter, PartnerEvent, ScreeningAdapter } from './types.ts';

export * from './types.ts';

const CHOICES = {
  PARTNER_PROVIDER: ['simulator', 'live'],
  CHAIN_PROVIDER: ['simulator', 'custody'],
  KYC_PROVIDER: ['simulator', 'sumsub'],
  EMAIL_PROVIDER: ['console', 'smtp'],
  SCREENING_PROVIDER: ['simulator', 'blocklist'],
} as const;
const STAND_INS = new Set(['simulator', 'console']);

/** Everything that keeps this configuration from serving real customers. Empty when it is ready. */
export function productionProblems(c = config): string[] {
  const out: string[] = [];
  for (const [key, allowed] of Object.entries(CHOICES)) {
    const v = c[key as keyof typeof CHOICES];
    if (!(allowed as readonly string[]).includes(v)) out.push(`${key}=${v} is not one of ${allowed.join(', ')}`);
    else if (STAND_INS.has(v)) out.push(`${key}=${v} is a stand-in; set ${key}=${allowed[1]}`);
  }
  if (!c.vaultodyConfigured) out.push('VAULTODY_API_KEY, VAULTODY_API_SECRET and VAULTODY_PASSPHRASE are required');
  if (!c.VAULTODY_WEBHOOK_SECRET) out.push('VAULTODY_WEBHOOK_SECRET is required');
  if (c.KYC_PROVIDER === 'sumsub' && !(c.SUMSUB_APP_TOKEN && c.SUMSUB_SECRET_KEY && c.SUMSUB_WEBHOOK_SECRET)) out.push('SUMSUB_APP_TOKEN, SUMSUB_SECRET_KEY and SUMSUB_WEBHOOK_SECRET are required');
  if (c.EMAIL_PROVIDER === 'smtp' && !(c.SMTP_HOST && c.EMAIL_FROM)) out.push('SMTP_HOST and EMAIL_FROM are required');
  if (c.PARTNER_PROVIDER === 'live' && !liveConfigured(c).length) out.push('no payment partner has its keys set (TRANSAK_*, MOONPAY_* or RAMP_*)');
  if (c.EXPOSE_DEV_CODES) out.push('EXPOSE_DEV_CODES must be off');
  if (c.WEBHOOK_SECRET === 'dev-webhook-secret' && c.PARTNER_PROVIDER === 'simulator') out.push('WEBHOOK_SECRET is the development default');
  if (!/^https:\/\//.test(c.PUBLIC_API_URL) || !/^https:\/\//.test(c.PUBLIC_WEB_URL)) out.push('PUBLIC_API_URL and PUBLIC_WEB_URL must be https:// addresses');
  return out;
}

function liveConfigured(c = config) {
  const ids: string[] = [];
  if (c.TRANSAK_API_KEY && c.TRANSAK_API_SECRET) ids.push('transak');
  if (c.MOONPAY_PUBLISHABLE_KEY && c.MOONPAY_SECRET_KEY && c.MOONPAY_WEBHOOK_KEY) ids.push('moonpay');
  if (c.RAMP_HOST_API_KEY) ids.push('ramp');
  return ids;
}

if (config.isProd) {
  const problems = productionProblems();
  if (problems.length) {
    console.error(`Refusing to start in production:\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
} else {
  for (const [key, allowed] of Object.entries(CHOICES)) {
    const v = config[key as keyof typeof CHOICES];
    if (!(allowed as readonly string[]).includes(v)) throw new Error(`${key}=${v} is not one of ${allowed.join(', ')}.`);
  }
}

export interface PartnerRow {
  id: string;
  name?: string;
  feeRate: { toString(): string };
  methods: string[];
}

/** A partner with no integration in this build (or no keys): never quoted, never ordered. */
class UnavailablePartner implements PartnerAdapter {
  readonly live = true;
  constructor(
    readonly id: string,
    private readonly why: string,
  ) {}
  async quote() {
    return null;
  }
  async createOrder(): Promise<never> {
    throw new Error(this.why);
  }
  async getStatus(): Promise<never> {
    throw new Error(this.why);
  }
  verifyWebhook() {
    return false;
  }
  parseWebhook(): PartnerEvent {
    throw new Error(this.why);
  }
}

const live: Record<string, PartnerAdapter> = {};
if (config.PARTNER_PROVIDER === 'live') {
  const ready = new Set(liveConfigured());
  const make: Record<string, () => PartnerAdapter> = { transak: () => new TransakPartner(), moonpay: () => new MoonPayPartner(), ramp: () => new RampPartner() };
  for (const [id, f] of Object.entries(make)) live[id] = ready.has(id) ? f() : new UnavailablePartner(id, `${id} has no API keys set`);
}

const simCache = new Map<string, PartnerAdapter>();

/** The adapter for a partner row. Simulated adapters are re-created when the fee or methods change. */
export function partnerAdapter(p: PartnerRow): PartnerAdapter {
  if (config.PARTNER_PROVIDER === 'live') return (live[p.id] ??= new UnavailablePartner(p.id, `${p.name ?? p.id} has no integration in this build`));
  const key = `${p.id}:${p.feeRate}:${p.methods.join(',')}`;
  let a = simCache.get(key);
  if (!a) {
    a = new SimPartner({ id: p.id, feeRate: Number(p.feeRate.toString()), methods: p.methods });
    simCache.set(key, a);
  }
  return a;
}

/** Which partners can take orders right now (live mode only). */
export function livePartnerIds() {
  return config.PARTNER_PROVIDER === 'live' ? liveConfigured() : [];
}

export const chain: ChainAdapter & Partial<Pick<SimChain, 'simulateDeposit' | 'watch'>> =
  config.CHAIN_PROVIDER === 'custody' ? new CustodyChain() : new SimChain();

export const kyc: KycAdapter = config.KYC_PROVIDER === 'sumsub' ? new SumsubKyc() : new SimKyc();

export const email: EmailAdapter = config.EMAIL_PROVIDER === 'smtp' ? new SmtpEmail() : new ConsoleEmail();

export const screening: ScreeningAdapter = config.SCREENING_PROVIDER === 'blocklist' ? new BlocklistScreening() : new SimScreening();

export const isSimulated = config.PARTNER_PROVIDER === 'simulator' || config.CHAIN_PROVIDER === 'simulator';
