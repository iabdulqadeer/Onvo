/**
 * Identity verification through Sumsub: the customer opens a WebSDK link
 * (ID document, selfie and liveness, plus the AML screening configured on the
 * level), and the applicantReviewed webhook reports the result.
 */
import type { KycAdapter, KycEvent } from '../../adapters/types.ts';
import { config } from '../../config.ts';
import { SumsubClient, verifySumsubDigest, type SumsubWebhook } from './client.ts';

/** Reject labels that are compliance matters, not just a bad photo. */
export const AML_LABELS = ['SANCTIONS', 'PEP', 'COMPROMISED_PERSONS', 'CRIMINAL', 'ADVERSE_MEDIA', 'FRAUDULENT_PATTERNS', 'BLOCKLIST'];

const header = (h: Record<string, string | string[] | undefined>, name: string) => {
  const v = h[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

export class SumsubKyc implements KycAdapter {
  readonly vendor = 'Sumsub';
  private handlers: ((e: KycEvent) => void)[] = [];
  readonly client: SumsubClient;

  constructor(client?: SumsubClient) {
    this.client = client ?? new SumsubClient({ appToken: config.SUMSUB_APP_TOKEN, secretKey: config.SUMSUB_SECRET_KEY, baseUrl: config.SUMSUB_BASE_URL });
  }

  async start(req: { userId: string; email: string; country: string; name: string }) {
    const back = config.PUBLIC_WEB_URL.replace(/\/$/, '');
    const { url } = await this.client.websdkLink({
      levelName: config.SUMSUB_LEVEL_NAME,
      userId: req.userId, // Sumsub's externalUserId: webhooks name the customer by it
      email: req.email,
      successUrl: `${back}/wallet?kyc=done`,
      rejectUrl: `${back}/wallet?kyc=done`,
    });
    // One applicant per customer; each attempt gets its own reference.
    return { reference: `sumsub:${req.userId}:${Date.now()}`, url };
  }

  onEvent(handler: (e: KycEvent) => void) {
    this.handlers.push(handler);
  }

  async handleWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string) {
    if (!verifySumsubDigest(config.SUMSUB_WEBHOOK_SECRET, rawBody, header(headers, 'x-payload-digest'), header(headers, 'x-payload-digest-alg'))) return { ok: false };
    const body = JSON.parse(rawBody) as SumsubWebhook;
    const event = toKycEvent(body);
    if (event) for (const h of this.handlers) h(event);
    return { ok: true, event: body.type };
  }
}

/** applicantReviewed → approved / rejected / retry. Other types are acknowledged and ignored. */
export function toKycEvent(b: SumsubWebhook): KycEvent | null {
  if (b.type !== 'applicantReviewed' || !b.externalUserId || b.testMode) return null;
  const r = b.reviewResult ?? {};
  const base = { reference: '', userId: b.externalUserId, level: 2 as const };
  if (r.reviewAnswer === 'GREEN') return { ...base, status: 'approved', document: 'Sumsub verified' };
  if (r.reviewAnswer === 'RED') {
    const labels = r.rejectLabels ?? [];
    const reason = r.moderationComment?.trim() || labels.join(', ') || 'Verification was not successful';
    return { ...base, status: r.reviewRejectType === 'RETRY' ? 'retry' : 'rejected', labels, reason };
  }
  return null;
}
