/**
 * Vaultody REST client (API version 2026-03-20).
 *
 * Every request is signed with HMAC-SHA256, signature version 2: the signed
 * message covers the timestamp, method, path, API version, passphrase, nonce,
 * query string and body exactly as sent. Writes carry a nonce that the caller
 * stores with the operation, so a retry after a timeout reuses it and Vaultody
 * carries the operation out at most once.
 *
 * Docs: https://developers.vaultody.com/get-started/authentication
 */
import { createHmac, randomUUID } from 'node:crypto';

export const VAULTODY_BASE_URL = 'https://rest.vaultody.com';
export const VAULTODY_API_VERSION = '2026-03-20';

export interface VaultodyCredentials {
  apiKey: string;
  /** Base64-encoded API secret, as shown in the Dashboard. */
  apiSecret: string;
  passphrase: string;
  baseUrl?: string;
  apiVersion?: string;
}

export class VaultodyError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly details?: { attribute?: string; message?: string }[],
  ) {
    super(message);
    this.name = 'VaultodyError';
  }

  /** Worth retrying with the same nonce: the operation may not have run. */
  get retryable() {
    return this.status === 429 || this.status >= 500 || this.code === 'duplicate_api_request_in_progress' || this.code === 'technical_issues';
  }
}

export interface SignInput {
  timestamp: string;
  method: string;
  path: string;
  apiVersion: string;
  passphrase: string;
  nonce: string;
  query: string;
  body: string;
}

/** The nine-line message of signature version 2. Nothing follows the body. */
export function v2Message(i: SignInput) {
  return ['v2', i.timestamp, i.method.toUpperCase(), i.path, i.apiVersion, i.passphrase, i.nonce, i.query, i.body].join('\n');
}

/** HMAC-SHA256 keyed with the Base64-decoded secret, Base64-encoded. */
export function sign(apiSecret: string, message: string) {
  return createHmac('sha256', Buffer.from(apiSecret, 'base64')).update(message, 'utf8').digest('base64');
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  /** The fields inside data.item. */
  item?: Record<string, unknown>;
  /** One per operation; reuse it on every retry of the same write. */
  nonce?: string;
  context?: string;
}

interface Envelope<T> {
  apiVersion?: string;
  requestId?: string;
  context?: string;
  data?: T;
  error?: { code: string; message: string; details?: { attribute?: string; message?: string }[] };
}

export interface Page<T> {
  limit: number;
  hasMore: boolean;
  startingAfter?: string;
  items: T[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class VaultodyClient {
  private readonly base: string;
  private readonly version: string;

  constructor(
    private readonly creds: VaultodyCredentials,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.base = creds.baseUrl ?? VAULTODY_BASE_URL;
    this.version = creds.apiVersion ?? VAULTODY_API_VERSION;
  }

  /**
   * Sends one signed request. GETs are retried with a fresh nonce; writes are
   * retried only with the same nonce and body, after a timeout, 429 or 5xx.
   */
  async request<T>(method: 'GET' | 'POST' | 'PUT', path: string, opts: RequestOptions = {}, attempts = 3): Promise<{ data: T; requestId?: string }> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) qs.set(k, String(v));
    const query = qs.toString();
    const body = method === 'GET' ? '' : JSON.stringify({ ...(opts.context ? { context: opts.context } : {}), data: { item: opts.item ?? {} } });
    const writeNonce = method === 'GET' ? undefined : (opts.nonce ?? randomUUID());

    let lastErr: unknown;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const nonce = writeNonce ?? randomUUID();
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const signature = sign(this.creds.apiSecret, v2Message({ timestamp, method, path, apiVersion: this.version, passphrase: this.creds.passphrase, nonce, query, body }));
      try {
        const res = await this.fetchImpl(`${this.base}${path}${query ? `?${query}` : ''}`, {
          method,
          body: method === 'GET' ? undefined : body,
          headers: {
            'content-type': 'application/json',
            'x-api-key': this.creds.apiKey,
            'x-api-sign': signature,
            'x-api-sign-version': '2',
            'x-api-timestamp': timestamp,
            'x-api-passphrase': this.creds.passphrase,
            'x-api-version': this.version,
            'x-api-nonce': nonce,
          },
          signal: AbortSignal.timeout(20_000),
        });
        const text = await res.text();
        let json: Envelope<T>;
        try {
          json = JSON.parse(text) as Envelope<T>;
        } catch {
          throw new VaultodyError(res.status, 'invalid_response', `Vaultody answered ${res.status} with a body that is not JSON.`);
        }
        if (!res.ok || json.error) {
          const e = json.error ?? { code: 'http_' + res.status, message: `HTTP ${res.status}` };
          throw new VaultodyError(res.status, e.code, e.message, json.requestId, e.details);
        }
        return { data: json.data as T, requestId: json.requestId };
      } catch (err) {
        lastErr = err;
        const timeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || err.name === 'TypeError');
        const retry = (err instanceof VaultodyError && err.retryable) || timeout;
        if (!retry || attempt === attempts - 1) break;
        await sleep(400 * 2 ** attempt + Math.random() * 200);
      }
    }
    throw lastErr;
  }

  async item<T>(method: 'GET' | 'POST' | 'PUT', path: string, opts?: RequestOptions) {
    return (await this.request<{ item: T }>(method, path, opts)).data.item;
  }

  async page<T>(path: string, query: RequestOptions['query'] = {}) {
    return (await this.request<Page<T>>('GET', path, { query })).data;
  }

  /** Pages through a list until the end (or `max` items). */
  async all<T extends Record<string, unknown>>(path: string, query: RequestOptions['query'] = {}, idField = 'id', max = 2000) {
    const out: T[] = [];
    let startingAfter: string | undefined;
    for (;;) {
      const p = await this.page<T>(path, { ...query, limit: 50, startingAfter });
      out.push(...p.items);
      if (!p.hasMore || !p.items.length || out.length >= max) return out;
      startingAfter = String(p.items[p.items.length - 1]![idField]);
    }
  }

  // ───────────── Endpoints used by Onvo ─────────────

  listVaults(networkType: 'test' | 'main') {
    return this.page<VaultSummary>(`/vaults/${networkType}`);
  }

  createVaultAccount(vaultId: string, name: string, nonce?: string) {
    return this.item<VaultAccount>('POST', `/vaults/${vaultId}/vault-account`, {
      item: { name, color: '#2D5BE3', isHiddenInDashboard: false },
      nonce,
    });
  }

  listSupportedAssets(query: { assetUnit?: string; blockchain?: string; networkType?: 'test' | 'main' }) {
    return this.all<SupportedAsset>('/supported-assets', query, 'assetId');
  }

  /** Adds an asset to a Vault Account. With `label`, derives a new address; with `address`, reuses one. */
  addAsset(vaultId: string, vaultAccountId: string, item: { assetId: string; label?: string; address?: string }, nonce?: string) {
    return this.item<AddedAsset>('PUT', `/vaults/${vaultId}/vault-accounts/${vaultAccountId}/add-asset`, { item, nonce });
  }

  generateAddress(vaultId: string, blockchain: string, network: string, vaultAccountId: string, label: string, nonce?: string) {
    return this.item<GeneratedAddress>('POST', `/vaults/${vaultId}/${blockchain}/${network}/addresses`, { item: { vaultAccountId, label }, nonce });
  }

  validateAddress(blockchain: string, network: string, address: string) {
    return this.item<{ address: string; isValid: boolean }>('POST', `/info/${blockchain}/${network}/addresses/validate`, { item: { address } });
  }

  estimateFee(vaultId: string, item: Record<string, unknown>) {
    return this.item<FeeEstimate>('POST', `/vaults/${vaultId}/approximate-fee`, { item });
  }

  singleTransfer(vaultId: string, item: Record<string, unknown>, nonce: string) {
    return this.item<CreatedRequest>('POST', `/vaults/${vaultId}/transaction-requests/single-transfer`, { item, nonce });
  }

  multipleTransfer(vaultId: string, item: Record<string, unknown>, nonce: string) {
    return this.item<CreatedRequest>('POST', `/vaults/${vaultId}/transaction-requests/multiple-transfer`, { item, nonce });
  }

  getTransactionRequest(id: string) {
    return this.item<TransactionRequest>('GET', `/transaction-requests/${id}`);
  }

  listAssetsByVaultAccount(vaultId: string, vaultAccountId: string) {
    return this.page<VaultAccountAsset>(`/vaults/${vaultId}/vault-accounts/${vaultAccountId}/list-assets`);
  }
}

// ───────────── Response shapes (the fields Onvo reads) ─────────────

export interface VaultSummary {
  id: string;
  name: string;
  type?: string;
}

export interface VaultAccount {
  vaultAccountId: string;
  vaultAccountName: string;
  vaultId: string;
}

export interface SupportedAsset extends Record<string, unknown> {
  assetId: string;
  assetName: string;
  assetType: 'COIN' | 'TOKEN' | string;
  assetUnit: string;
  blockchain: string;
  network: string;
  contractAddress?: string;
  decimals: string;
  active?: string | boolean;
  price?: { amount: string; calculationTimestamp: number; unit: string };
}

export interface AddedAsset {
  address: string;
  assetUnit: string;
  blockchain: string;
  network: string;
  balance?: string;
}

export interface GeneratedAddress {
  address: string;
  blockchain: string;
  network: string;
  label: string;
}

export interface FeeEstimate {
  errorMessage?: string;
  feeInNative: string;
  insufficientBalance?: boolean;
  maxAmount?: string;
}

export interface CreatedRequest {
  transactionRequestId: string;
  transactionRequestStatus: string;
  totalTransactionAmount?: string;
}

export interface TransactionRequest {
  transactionRequestStatus: string;
  transactionId?: string;
  blockchain?: string;
  network?: string;
  vaultAccountId?: string;
  failedReason?: string;
}

export interface VaultAccountAsset {
  assetId: string;
  assetUnit: string;
  availableAmount?: string;
  totalAmount?: string;
  exchangeRateUnit?: string;
  latestExchangeRateToUSD?: string;
}
