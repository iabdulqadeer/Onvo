/**
 * Sumsub REST client.
 *
 * Every request carries X-App-Token, X-App-Access-Ts (Unix seconds) and
 * X-App-Access-Sig: lowercase hex HMAC-SHA256, keyed with the secret, over
 * ts + METHOD + path-with-query + body (body omitted when empty).
 *
 * Docs: https://docs.sumsub.com/reference/authentication
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SUMSUB_BASE_URL = 'https://api.sumsub.com';

export interface SumsubCredentials {
  appToken: string;
  secretKey: string;
  baseUrl?: string;
}

export class SumsubError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | undefined,
    message: string,
  ) {
    super(message);
    this.name = 'SumsubError';
  }
}

/** The string Sumsub signs: ts + METHOD + path?query + body. */
export function sumsubSignature(secretKey: string, ts: string, method: string, pathWithQuery: string, body = '') {
  return createHmac('sha256', secretKey).update(ts + method.toUpperCase() + pathWithQuery + body).digest('hex');
}

const DIGESTS: Record<string, string> = { HMAC_SHA256_HEX: 'sha256', HMAC_SHA512_HEX: 'sha512', HMAC_SHA1_HEX: 'sha1' };

/**
 * Webhook check: X-Payload-Digest is an HMAC of the raw body with the webhook's
 * secret key, in the algorithm named by X-Payload-Digest-Alg (SHA-256 by default).
 * Docs: https://docs.sumsub.com/docs/webhooks#verify-webhook-sender
 */
export function verifySumsubDigest(secret: string, rawBody: string, digest: string | undefined, alg: string | undefined) {
  if (!secret || !digest) return false;
  const algo = DIGESTS[alg ?? 'HMAC_SHA256_HEX'];
  if (!algo || algo === 'sha1') return false; // SHA-1 is deprecated: switch the webhook to SHA256 in the Dashboard
  const expected = createHmac(algo, secret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(digest.toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

export class SumsubClient {
  private readonly base: string;
  constructor(
    private readonly creds: SumsubCredentials,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.base = creds.baseUrl ?? SUMSUB_BASE_URL;
  }

  async request<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> {
    const raw = body === undefined ? '' : JSON.stringify(body);
    const ts = Math.floor(Date.now() / 1000).toString();
    const res = await this.fetchImpl(this.base + path, {
      method,
      body: raw || undefined,
      headers: {
        accept: 'application/json',
        ...(raw ? { 'content-type': 'application/json' } : {}),
        'X-App-Token': this.creds.appToken,
        'X-App-Access-Ts': ts,
        'X-App-Access-Sig': sumsubSignature(this.creds.secretKey, ts, method, path, raw),
      },
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      throw new SumsubError(res.status, undefined, `Sumsub answered ${res.status} with a body that is not JSON.`);
    }
    if (!res.ok) throw new SumsubError(res.status, json.errorCode as number | undefined, String(json.description ?? `HTTP ${res.status}`));
    return json as T;
  }

  /**
   * A WebSDK link for the customer (the applicant is created on first use).
   * Docs: https://docs.sumsub.com/reference/generate-websdk-external-link
   */
  websdkLink(input: { levelName: string; userId: string; email?: string; ttlInSecs?: number; successUrl?: string; rejectUrl?: string; lang?: string }) {
    const q = input.lang ? `?lang=${encodeURIComponent(input.lang)}` : '';
    return this.request<{ url: string }>('POST', `/resources/sdkIntegrations/levels/-/websdkLink${q}`, {
      levelName: input.levelName,
      userId: input.userId,
      ...(input.email ? { applicantIdentifiers: { email: input.email } } : {}),
      ttlInSecs: input.ttlInSecs ?? 1800,
      ...(input.successUrl || input.rejectUrl ? { redirect: { successUrl: input.successUrl, rejectUrl: input.rejectUrl } } : {}),
    });
  }

  /** Docs: https://docs.sumsub.com/reference/get-applicant-data-via-externaluserid */
  applicantByExternalId(externalUserId: string) {
    return this.request<{ id: string; review?: SumsubReview }>('GET', `/resources/applicants/-;externalUserId=${encodeURIComponent(externalUserId)}/one`);
  }

  /** Docs: https://docs.sumsub.com/reference/get-applicant-review-status */
  reviewStatus(applicantId: string) {
    return this.request<SumsubReview>('GET', `/resources/applicants/${encodeURIComponent(applicantId)}/status`);
  }
}

export interface SumsubReview {
  reviewStatus?: string;
  reviewResult?: { reviewAnswer?: 'GREEN' | 'RED'; reviewRejectType?: 'FINAL' | 'RETRY'; rejectLabels?: string[]; moderationComment?: string };
  levelName?: string;
}

/** The fields of a user-verification webhook Onvo reads. Docs: https://docs.sumsub.com/docs/user-verification-webhooks */
export interface SumsubWebhook {
  type: string;
  applicantId?: string;
  externalUserId?: string;
  levelName?: string;
  sandboxMode?: boolean;
  reviewStatus?: string;
  reviewResult?: SumsubReview['reviewResult'];
  testMode?: boolean;
}
