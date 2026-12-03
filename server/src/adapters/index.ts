import { config } from '../config.ts';
import { ConsoleEmail, SimChain, SimKyc, SimPartner, SimScreening } from './simulator.ts';
import type { ChainAdapter, EmailAdapter, KycAdapter, PartnerAdapter, ScreeningAdapter } from './types.ts';

export * from './types.ts';

function unsupported(kind: string, value: string): never {
  throw new Error(`${kind}=${value} has no adapter in this build. Add one in src/adapters and register it in src/adapters/index.ts.`);
}

export interface PartnerRow {
  id: string;
  feeRate: { toString(): string };
  methods: string[];
}

const partnerCache = new Map<string, PartnerAdapter>();

/** The adapter for a partner row. Re-created when its fee or methods change. */
export function partnerAdapter(p: PartnerRow): PartnerAdapter {
  if (config.PARTNER_PROVIDER !== 'simulator') unsupported('PARTNER_PROVIDER', config.PARTNER_PROVIDER);
  const key = `${p.id}:${p.feeRate}:${p.methods.join(',')}`;
  let a = partnerCache.get(key);
  if (!a) {
    a = new SimPartner({ id: p.id, feeRate: Number(p.feeRate.toString()), methods: p.methods });
    partnerCache.set(key, a);
  }
  return a;
}

export const chain: ChainAdapter & Partial<Pick<SimChain, 'simulateDeposit' | 'watch'>> =
  config.CHAIN_PROVIDER === 'simulator' ? new SimChain() : unsupported('CHAIN_PROVIDER', config.CHAIN_PROVIDER);

export const kyc: KycAdapter = config.KYC_PROVIDER === 'simulator' ? new SimKyc() : unsupported('KYC_PROVIDER', config.KYC_PROVIDER);

export const email: EmailAdapter = config.EMAIL_PROVIDER === 'console' ? new ConsoleEmail() : unsupported('EMAIL_PROVIDER', config.EMAIL_PROVIDER);

export const screening: ScreeningAdapter =
  config.SCREENING_PROVIDER === 'simulator' ? new SimScreening() : unsupported('SCREENING_PROVIDER', config.SCREENING_PROVIDER);

export const isSimulated = config.PARTNER_PROVIDER === 'simulator' || config.CHAIN_PROVIDER === 'simulator';
