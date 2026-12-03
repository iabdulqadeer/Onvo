/**
 * Custody through Vaultody Organization Wallets.
 *
 *   Vault (made in the Dashboard)
 *     └ Vault Account   — one per Onvo profile (personal or business)
 *         └ Address     — one per blockchain on account-based chains (shared by
 *                         that chain's coin and tokens), one per asset on Bitcoin
 *             └ Asset   — added explicitly; deposits of an asset that was not
 *                         added are not credited
 *
 * Withdrawals are transaction requests: they wait for the Vault's approval
 * policy, are signed with MPC, broadcast and mined. Webhooks report each step.
 */
import { config } from '../../config.ts';
import type { AssetInfo } from '../../lib/assets.ts';
import { hmac, safeEqual } from '../../lib/crypto.ts';
import { getSetting } from '../../services/settings.ts';
import {
  NATIVE_UNIT,
  explorer,
  parseVaultodyWebhook,
  stageFromStatus,
  type CustodyProvider,
  type CustodyStatus,
  type FeeInput,
  type ProviderAsset,
  type SendInput,
  type SigningStatus,
} from '../custody.ts';
import { VaultodyClient, VaultodyError, type SigningKeyInfo, type SupportedAsset } from './client.ts';
import { KEYPAIR_REQUIRED_FROM } from './keypair.ts';

export class VaultodyProvider implements CustodyProvider {
  readonly id = 'vaultody' as const;
  readonly live = true;
  readonly client: VaultodyClient;
  private vaultCache: { key: string; id: string; name: string; at: number } | null = null;

  constructor(client?: VaultodyClient) {
    this.client =
      client ??
      new VaultodyClient({
        apiKey: config.VAULTODY_API_KEY,
        apiSecret: config.VAULTODY_API_SECRET,
        passphrase: config.VAULTODY_PASSPHRASE,
        baseUrl: config.VAULTODY_BASE_URL,
        signingKey: config.vaultodySigningKey,
      });
  }

  private async settings() {
    return getSetting('custody');
  }

  private async networkType() {
    return (await this.settings()).networkType;
  }

  /** The configured Vault, or the first Vault of the network type. */
  async vault(): Promise<{ id: string; name: string }> {
    const s = await this.settings();
    const key = `${s.networkType}:${s.vaultId}`;
    if (this.vaultCache && this.vaultCache.key === key && Date.now() - this.vaultCache.at < 5 * 60_000) return this.vaultCache;
    const page = await this.client.listVaults(s.networkType);
    const v = s.vaultId ? page.items.find((x) => x.id === s.vaultId) : page.items[0];
    if (!v) {
      throw new VaultodyError(404, 'vault_not_found', s.vaultId ? `Vault ${s.vaultId} is not among your ${s.networkType} Vaults.` : `There is no ${s.networkType} Vault. Create one in the Vaultody Dashboard.`);
    }
    this.vaultCache = { key, id: v.id, name: v.name, at: Date.now() };
    return this.vaultCache;
  }

  private async network(asset: AssetInfo) {
    return (await this.networkType()) === 'main' ? asset.chain.mainnet : asset.chain.testnet;
  }

  async status(): Promise<CustodyStatus> {
    const s = await this.settings();
    try {
      const page = await this.client.listVaults(s.networkType);
      const vaults = page.items.map((v) => ({ id: v.id, name: v.name }));
      const v = s.vaultId ? vaults.find((x) => x.id === s.vaultId) : vaults[0];
      const signing = await this.signingStatus();
      if (!v) return { ok: false, vaults, signing, message: s.vaultId ? `Vault ${s.vaultId} was not found on this key.` : `This key sees no ${s.networkType} Vault. Create one in the Dashboard.` };
      return { ok: signing.ok, vaults, signing, vaultId: v.id, vaultName: v.name, message: `Connected to "${v.name}" (${s.networkType === 'main' ? 'mainnet' : 'testnet'}). ${signing.message}` };
    } catch (err) {
      const e = err as VaultodyError;
      const signing = await this.signingStatus().catch(() => undefined);
      return { ok: false, signing, message: e.code ? `${e.code}: ${e.message}` : String(err) };
    }
  }

  /**
   * Compares the server's signing key with the keys registered on the API key.
   * The list endpoint needs only HMAC, so it answers even when the key pair is wrong.
   */
  async signingStatus(now = new Date()): Promise<SigningStatus> {
    const ours = this.client.signingFingerprint;
    const required = now >= KEYPAIR_REQUIRED_FROM;
    let registered: SigningKeyInfo[] = [];
    try {
      registered = (await this.client.listSigningKeys()).items;
    } catch (err) {
      return { ok: !required && !ours, fingerprint: ours, registered: [], required, message: `Could not list signing keys: ${(err as Error).message}` };
    }
    const reg = registered.map((k) => ({ fingerprint: k.fingerprint, algorithm: k.algorithm, status: k.status }));
    const match = ours ? registered.find((k) => k.fingerprint === ours) : undefined;
    const base = { fingerprint: ours, registered: reg, required };
    if (match && match.status === 'active') return { ...base, ok: true, message: 'Request signing is set up.' };
    if (match) return { ...base, ok: false, message: `The server's signing key is registered but ${match.status}: an account owner must approve it in the Vaultody app.` };
    if (ours && registered.length) return { ...base, ok: false, message: `The server signs with ${ours}, which is not registered on this API key. Remove any key that is not yours.` };
    if (ours) return { ...base, ok: !required, message: `Register the server's public key (${ours}) on the API key in the Dashboard${required ? '' : ' before 1 January 2027'}.` };
    if (registered.length) return { ...base, ok: false, message: 'The API key has a signing key but the server has none: set VAULTODY_SIGNING_KEY.' };
    return { ...base, ok: !required, message: required ? 'Vaultody refuses API keys without a signing key: set VAULTODY_SIGNING_KEY and register its public key.' : 'No signing key yet. Vaultody requires one from 1 January 2027.' };
  }

  async createAccount(name: string, nonce: string) {
    const v = await this.vault();
    const acc = await this.client.createVaultAccount(v.id, name.slice(0, 100), nonce);
    return acc.vaultAccountId;
  }

  async addAsset(input: { accountId: string; asset: AssetInfo; providerAssetId: string; label?: string; address?: string; nonce: string }) {
    const v = await this.vault();
    const label = (input.label ?? 'Onvo wallet').padEnd(3, '.').slice(0, 100);
    try {
      const res = await this.client.addAsset(
        v.id,
        input.accountId,
        input.address ? { assetId: input.providerAssetId, address: input.address } : { assetId: input.providerAssetId, label },
        input.nonce,
      );
      return { address: res.address };
    } catch (err) {
      // Asking for an asset the address already holds: keep the address.
      if (input.address && err instanceof VaultodyError && err.status === 409 && /already/i.test(err.message)) return { address: input.address };
      throw err;
    }
  }

  async validateAddress(asset: AssetInfo, address: string) {
    const r = await this.client.validateAddress(asset.chain.blockchain, await this.network(asset), address);
    return Boolean(r.isValid);
  }

  async estimateFee(i: FeeInput) {
    const v = await this.vault();
    const s = await this.settings();
    const item: Record<string, unknown> = i.asset.chain.utxo
      ? { transactionType: 'multiple', vaultAccountId: i.accountId, assetId: i.providerAssetId, recipients: [{ address: i.to, amount: i.amount }], feePriority: s.feePriority, prepareStrategy: 'optimize_size' }
      : {
          transactionType: 'single',
          vaultAccountId: i.accountId,
          assetId: i.providerAssetId,
          fromAddress: i.from,
          toAddress: i.to,
          amount: i.amount,
          ...(i.asset.chain.blockchain === 'tron' ? (s.tronFeeOptimization ? { feeOptimization: true } : {}) : { feePriority: s.feePriority }),
        };
    const r = await this.client.estimateFee(v.id, item);
    return {
      feeNative: Number(r.feeInNative ?? 0),
      nativeUnit: NATIVE_UNIT[i.asset.chain.blockchain] ?? i.asset.coin,
      insufficient: Boolean(r.insufficientBalance),
      error: r.errorMessage || undefined,
    };
  }

  async send(i: SendInput) {
    const v = await this.vault();
    const s = await this.settings();
    try {
      const res = i.asset.chain.utxo
        ? await this.client.multipleTransfer(
            v.id,
            { vaultAccountId: i.accountId, assetId: i.providerAssetId, recipients: [{ address: i.to, amount: i.amount }], feePriority: s.feePriority, prepareStrategy: 'optimize-size', note: i.note },
            i.nonce,
          )
        : await this.client.singleTransfer(
            v.id,
            {
              vaultAccountId: i.accountId,
              assetId: i.providerAssetId,
              fromAddress: i.from,
              toAddress: i.to,
              amount: i.amount,
              note: i.note,
              ...(i.asset.chain.blockchain === 'tron' ? (s.tronFeeOptimization ? { feeOptimization: true } : {}) : { feePriority: s.feePriority }),
            },
            i.nonce,
          );
      return { requestId: res.transactionRequestId, stage: stageFromStatus(res.transactionRequestStatus) };
    } catch (err) {
      // The same body sent again after a lost response: Vaultody names the request it already made.
      if (err instanceof VaultodyError && err.code === 'double_spending') {
        const id = err.message.match(/[0-9a-f]{24}/i)?.[0];
        if (id) return { requestId: id, stage: 'awaiting_approval' as const };
      }
      throw err;
    }
  }

  async getRequest(requestId: string) {
    const r = await this.client.getTransactionRequest(requestId);
    return { stage: stageFromStatus(r.transactionRequestStatus), txHash: r.transactionId, reason: r.failedReason };
  }

  async listAssets(assets: AssetInfo[]): Promise<ProviderAsset[]> {
    const networkType = await this.networkType();
    const [onType, onMain] = await Promise.all([
      this.client.listSupportedAssets({ networkType }),
      networkType === 'main' ? Promise.resolve(null) : this.client.listSupportedAssets({ networkType: 'main' }),
    ]);
    const find = (list: SupportedAsset[], a: AssetInfo, network: string) => {
      const hits = list.filter(
        (x) =>
          x.blockchain?.toLowerCase() === a.chain.blockchain &&
          x.network?.toLowerCase() === network &&
          x.assetUnit?.toUpperCase() === a.chain.unit &&
          (a.chain.kind === 'coin' ? x.assetType?.toUpperCase() === 'COIN' : x.assetType?.toUpperCase() !== 'COIN'),
      );
      return hits.find((x) => String(x.active) !== 'false') ?? hits[0];
    };
    return assets.map((a) => {
      const hit = find(onType, a, networkType === 'main' ? a.chain.mainnet : a.chain.testnet);
      // Prices: test-network assets carry no market price, so read them from the mainnet listing.
      const priced = onMain ? find(onMain, a, a.chain.mainnet) : hit;
      const usd = Number(priced?.price?.amount ?? 0);
      return { code: a.code, providerAssetId: hit?.assetId ?? null, name: hit?.assetName, contract: hit?.contractAddress, usd: usd > 0 ? usd : undefined };
    });
  }

  verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string) {
    const secret = config.VAULTODY_WEBHOOK_SECRET;
    const sig = headers['x-signature'];
    if (!secret || typeof sig !== 'string') return false;
    return safeEqual(hmac(secret, rawBody), sig.toLowerCase());
  }

  parseWebhook(body: unknown) {
    return parseVaultodyWebhook(body);
  }

  explorerUrl(asset: AssetInfo, txHash: string) {
    // Network type is read synchronously from the last vault lookup; test is the safe default for links.
    const test = !this.vaultCache || this.vaultCache.key.startsWith('test');
    return explorer(asset, txHash, test);
  }
}
