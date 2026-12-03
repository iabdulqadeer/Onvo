import { createHmac, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { simWebhookSecret } from '../src/integrations/simulator.ts';
import { sign, v2Message, VaultodyClient } from '../src/integrations/vaultody/client.ts';
import { challengeMessage, keypairMessage, parseSigningKey, proveChallenge } from '../src/integrations/vaultody/keypair.ts';
import { VaultodyProvider } from '../src/integrations/vaultody/provider.ts';
import { setSetting, DEFAULT_SETTINGS } from '../src/services/settings.ts';
import { api, getApp, loginCustomer, loginStaff, totpFor, waitFor } from './helpers.ts';

const AMARA = 'a.mensah@example.com';

async function profilesOf(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email } });
  const rows = await prisma.profile.findMany({ where: { userId: u.id } });
  return { user: u, personal: rows.find((r) => r.type === 'PERSONAL')!, business: rows.find((r) => r.type === 'BUSINESS') };
}

async function balance(profileId: string, asset: string) {
  return Number((await prisma.balance.findUnique({ where: { profileId_asset: { profileId, asset } } }))?.amount ?? 0);
}

/** Sends a webhook signed like Vaultody's (X-Signature: hex HMAC-SHA256 of the raw body). */
async function vaultodyWebhook(body: object, secret = simWebhookSecret()) {
  const raw = JSON.stringify(body);
  const app = await getApp();
  const res = await app.inject({
    method: 'POST',
    url: '/webhooks/vaultody',
    headers: { 'content-type': 'application/json', 'x-signature': createHmac('sha256', secret).update(raw).digest('hex') },
    payload: raw,
  });
  return { status: res.statusCode, body: res.json() };
}

afterAll(async () => {
  await setSetting('features', DEFAULT_SETTINGS.features);
  await setSetting('swap', DEFAULT_SETTINGS.swap);
  await prisma.cryptoAsset.updateMany({ data: { enabled: true, walletsEnabled: true, depositsEnabled: true, withdrawalsEnabled: true, swapEnabled: true } });
});

describe('Vaultody request signing', () => {
  it('builds the v2 message and signs it with the Base64-decoded secret', () => {
    const secret = Buffer.from('test-secret-bytes').toString('base64');
    const msg = v2Message({ timestamp: '1767225600', method: 'post', path: '/vaults/abc/vault-account', apiVersion: '2026-03-20', passphrase: 'pp', nonce: 'n-1', query: '', body: '{"data":{"item":{}}}' });
    expect(msg).toBe('v2\n1767225600\nPOST\n/vaults/abc/vault-account\n2026-03-20\npp\nn-1\n\n{"data":{"item":{}}}');
    const expected = createHmac('sha256', Buffer.from('test-secret-bytes')).update(msg).digest('base64');
    expect(sign(secret, msg)).toBe(expected);
  });

  it('sends the signed headers and reuses the nonce when a write is retried', async () => {
    const calls: { headers: Record<string, string>; body?: string }[] = [];
    let n = 0;
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      calls.push({ headers: init.headers as Record<string, string>, body: init.body as string | undefined });
      n++;
      if (n === 1) return new Response(JSON.stringify({ error: { code: 'technical_issues', message: 'try again' } }), { status: 503 });
      return new Response(JSON.stringify({ apiVersion: '2026-03-20', requestId: 'r1', data: { item: { id: 'va-1' } } }), { status: 200 });
    }) as unknown as typeof fetch;
    const secret = Buffer.from('s3cret').toString('base64');
    const c = new VaultodyClient({ apiKey: 'k', apiSecret: secret, passphrase: 'pp' }, fakeFetch);
    const item = await c.item<{ id: string }>('POST', '/vaults/v1/vault-account', { item: { name: 'x' }, nonce: 'same-op' });
    expect(item.id).toBe('va-1');
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.headers['x-api-key']).toBe('k');
      expect(call.headers['x-api-nonce']).toBe('same-op');
      expect(call.headers['x-api-sign-version']).toBe('2');
      const msg = v2Message({ timestamp: call.headers['x-api-timestamp']!, method: 'POST', path: '/vaults/v1/vault-account', apiVersion: call.headers['x-api-version']!, passphrase: 'pp', nonce: 'same-op', query: '', body: call.body! });
      expect(call.headers['x-api-sign']).toBe(sign(secret, msg));
    }
  });
});

describe('Vaultody key-pair signing', () => {
  const pem = (type: 'ed25519' | 'ec') =>
    (type === 'ed25519' ? generateKeyPairSync('ed25519') : generateKeyPairSync('ec', { namedCurve: 'prime256v1' })).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  it('reads Ed25519 and P-256 keys, also with literal \\n, and refuses anything else', () => {
    const ed = parseSigningKey(pem('ed25519'));
    expect(ed.algorithm).toBe('ed25519');
    expect(ed.fingerprint).toMatch(/^SHA256:[A-Za-z0-9+/]{43}$/);
    expect(parseSigningKey(pem('ec').replace(/\n/g, '\\n')).algorithm).toBe('p-256');
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
    expect(() => parseSigningKey(rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString())).toThrow(/Ed25519 or ECDSA P-256/);
    expect(() => parseSigningKey(createPublicKey(ed.privateKey).export({ type: 'spki', format: 'pem' }).toString())).toThrow(/PRIVATE key/);
    expect(() => parseSigningKey('nonsense')).toThrow(/not a readable/);
  });

  it('answers the Dashboard challenge with the four-line proof', () => {
    const key = parseSigningKey(pem('ed25519'));
    const challenge = `vk-chal-${'ab'.repeat(32)}`;
    const sig = proveChallenge(key, 'key_1', challenge);
    expect(challengeMessage('key_1', key.fingerprint, challenge)).toBe(`vaultody-keypair-challenge-v1\nkey_1\n${key.fingerprint}\n${challenge}`);
    expect(verify(null, Buffer.from(challengeMessage('key_1', key.fingerprint, challenge)), createPublicKey(key.privateKey), Buffer.from(sig, 'base64'))).toBe(true);
    expect(() => proveChallenge(key, 'key_1', 'vk-chal-short')).toThrow(/64 hex/);
  });

  it('builds the ten-line string', () => {
    expect(keypairMessage({ apiKey: 'k', timestamp: '1', method: 'get', path: '/p', apiVersion: 'v', passphrase: 'pp', nonce: 'n', query: '', body: '' })).toBe(
      'vaultody-request-keypair-v1\nk\n1\nGET\n/p\nv\npp\nn\n\n',
    );
  });

  for (const type of ['ed25519', 'ec'] as const) {
    it(`signs every request with ${type === 'ec' ? 'P-256' : 'Ed25519'}, a fresh nonce for each GET retry`, async () => {
      const key = parseSigningKey(pem(type));
      const calls: { url: string; headers: Record<string, string> }[] = [];
      const fakeFetch = (async (url: string, init: RequestInit) => {
        calls.push({ url, headers: init.headers as Record<string, string> });
        if (calls.length === 1) return new Response('{"error":{"code":"technical_issues","message":"x"}}', { status: 503 });
        return new Response(JSON.stringify({ data: { limit: 2, offset: 0, total: 0, items: [] } }), { status: 200 });
      }) as unknown as typeof fetch;
      const c = new VaultodyClient({ apiKey: 'k', apiSecret: Buffer.from('s').toString('base64'), passphrase: 'pp', signingKey: key }, fakeFetch);
      await c.page('/vaults/test', { limit: 5 });
      expect(calls).toHaveLength(2);
      expect(calls[0]!.headers['x-api-nonce']).not.toBe(calls[1]!.headers['x-api-nonce']);
      for (const { headers: h } of calls) {
        expect(h['x-api-keypair-id']).toBe(key.fingerprint);
        const msg = keypairMessage({ apiKey: 'k', timestamp: h['x-api-timestamp']!, method: 'GET', path: '/vaults/test', apiVersion: h['x-api-version']!, passphrase: 'pp', nonce: h['x-api-nonce']!, query: 'limit=5', body: '' });
        const ok = verify(type === 'ed25519' ? null : 'sha256', Buffer.from(msg), createPublicKey(key.privateKey), Buffer.from(h['x-api-keypair-sign']!, 'base64'));
        expect(ok).toBe(true);
      }
    });
  }

  it('sends no key-pair headers without a key, and explains signing refusals', async () => {
    const fakeFetch = (async (_u: string, init: RequestInit) => {
      expect((init.headers as Record<string, string>)['x-api-keypair-sign']).toBeUndefined();
      return new Response('{"error":{"code":"api_keypair_required","message":"Signing key required."}}', { status: 403 });
    }) as unknown as typeof fetch;
    const c = new VaultodyClient({ apiKey: 'k', apiSecret: 'cw==', passphrase: 'pp' }, fakeFetch);
    await expect(c.page('/vaults/main')).rejects.toThrow(/VAULTODY_SIGNING_KEY/);
  });

  it('compares the server key with the keys registered on the API key', async () => {
    const key = parseSigningKey(pem('ed25519'));
    const withKeys = (items: object[], signingKey: typeof key | null) =>
      new VaultodyProvider(new VaultodyClient({ apiKey: 'k', apiSecret: 'cw==', passphrase: 'pp', signingKey }, (async () => new Response(JSON.stringify({ data: { limit: 2, offset: 0, total: items.length, items } }))) as unknown as typeof fetch));
    const before = new Date('2026-12-03T00:00:00Z');
    const after = new Date('2027-01-02T00:00:00Z');

    expect((await withKeys([{ fingerprint: key.fingerprint, algorithm: 'ed25519', status: 'active' }], key).signingStatus(after)).ok).toBe(true);
    const pending = await withKeys([{ fingerprint: key.fingerprint, algorithm: 'ed25519', status: 'pending' }], key).signingStatus(before);
    expect(pending.ok).toBe(false);
    expect(pending.message).toMatch(/approve/);
    expect((await withKeys([{ fingerprint: 'SHA256:other', algorithm: 'ed25519', status: 'active' }], key).signingStatus(before)).message).toMatch(/not registered/);
    expect((await withKeys([], key).signingStatus(before)).ok).toBe(true);
    expect((await withKeys([], key).signingStatus(after)).ok).toBe(false);
    expect((await withKeys([], null).signingStatus(before)).message).toMatch(/1 January 2027/);
    expect((await withKeys([{ fingerprint: 'SHA256:x', algorithm: 'p-256', status: 'active' }], null).signingStatus(before)).message).toMatch(/server has none/);
  });
});

describe('labelled wallets', () => {
  it('creates one wallet per currency network, and account chains share an address', async () => {
    const token = await loginCustomer(AMARA);
    const { personal } = await profilesOf(AMARA);
    const list = await api('GET', '/v1/wallets', { token });
    expect(list.status).toBe(200);
    expect(list.body.profileId).toBe(personal.id);
    const have = list.body.wallets.map((w: any) => w.asset);
    expect(have).toContain('USDT_TRC20');
    expect(list.body.creatable.map((c: any) => c.asset)).toContain('TRX');

    const trx = await api('POST', '/v1/wallets', { token, body: { asset: 'TRX', label: 'Tron gas' } });
    expect(trx.status).toBe(200);
    expect(trx.body.wallet.label).toBe('Tron gas');
    const usdt = list.body.wallets.find((w: any) => w.asset === 'USDT_TRC20');
    expect(trx.body.wallet.address).toBe(usdt.address);

    const again = await api('POST', '/v1/wallets', { token, body: { asset: 'TRX' } });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('wallet_exists');

    const renamed = await api('PATCH', `/v1/wallets/${trx.body.wallet.id}`, { token, body: { label: 'Gas money' } });
    expect(renamed.body.wallet.label).toBe('Gas money');

    const eth = await api('POST', '/v1/wallets', { token, body: { asset: 'ETH' } });
    expect(eth.status).toBe(200);
    const usdtEth = list.body.wallets.find((w: any) => w.asset === 'USDT_ERC20');
    expect(eth.body.wallet.address).toBe(usdtEth.address);
  });

  it('keeps business wallets apart from personal ones', async () => {
    const token = await loginCustomer(AMARA);
    const { business, personal } = await profilesOf(AMARA);
    const biz = await api('GET', '/v1/wallets', { token, headers: { 'x-profile-id': business!.id } });
    expect(biz.body.profileId).toBe(business!.id);
    const personalWallets = await prisma.wallet.findMany({ where: { profileId: personal.id } });
    for (const w of biz.body.wallets) expect(personalWallets.map((p) => p.address)).not.toContain(w.address);
    // Someone else's profile id is refused.
    const other = await profilesOf('p.reyes@example.com');
    const nope = await api('GET', '/v1/wallets', { token, headers: { 'x-profile-id': other.personal.id } });
    expect(nope.status).toBe(404);
  });
});

describe('deposits through the Vaultody webhook', () => {
  it('rejects a bad signature', async () => {
    const r = await vaultodyWebhook({ data: { event: 'INCOMING_CONFIRMED_COIN_TX', item: {} } }, 'wrong-secret');
    expect(r.status).toBe(401);
  });

  it('credits once, when confirmations reach the target, however often the webhook arrives', async () => {
    const { personal } = await profilesOf(AMARA);
    const w = await prisma.wallet.findFirstOrThrow({ where: { profileId: personal.id, asset: 'USDT_TRC20' } });
    const before = await balance(personal.id, 'USDT_TRC20');
    const event = (c: number) => ({
      walletId: 'w',
      webhookId: 'h',
      idempotencyKey: `dep-test-${c}`,
      apiVersion: '2026-03-20',
      data: {
        event: 'INCOMING_CONFIRMED_TOKEN_TX',
        item: { vaultAccountId: personal.custodyAccountId, address: w.address, assetId: 'sim-usdt_trc20', transactionId: 'abc123def', currentConfirmations: c, targetConfirmations: 2, status: 'success', token: { tokensAmount: '77.5', tokenSymbol: 'USDT' } },
      },
    });
    expect((await vaultodyWebhook(event(1))).status).toBe(200);
    expect(await balance(personal.id, 'USDT_TRC20')).toBe(before);
    const pending = await prisma.transfer.findFirstOrThrow({ where: { txHash: 'abc123def', direction: 'IN' } });
    expect(pending.status).toBe('PROCESSING');

    expect((await vaultodyWebhook(event(2))).status).toBe(200);
    expect(await balance(personal.id, 'USDT_TRC20')).toBeCloseTo(before + 77.5, 6);
    // Same delivery again, and a later confirmation: no second credit.
    expect((await vaultodyWebhook(event(2))).body.duplicate).toBe(true);
    expect((await vaultodyWebhook(event(3))).status).toBe(200);
    expect(await balance(personal.id, 'USDT_TRC20')).toBeCloseTo(before + 77.5, 6);
    expect(await prisma.transfer.count({ where: { txHash: 'abc123def', direction: 'IN' } })).toBe(1);
  });

  it('simulated deposits arrive through the same route', async () => {
    const token = await loginCustomer(AMARA);
    const { personal } = await profilesOf(AMARA);
    const before = await balance(personal.id, 'BTC');
    const d = await api('POST', '/v1/dev/deposit', { token, body: { asset: 'BTC', amount: 0.01 } });
    expect(d.status).toBe(200);
    await waitFor(async () => Math.abs((await balance(personal.id, 'BTC')) - (before + 0.01)) < 1e-9);
    const events = await prisma.webhookEvent.count({ where: { payload: { path: ['data', 'item', 'transactionId'], equals: d.body.txHash } } });
    expect(events).toBeGreaterThanOrEqual(1);
  });
});

describe('withdrawals from the wallet', () => {
  it('estimates, sends through custody and completes; an Onvo address settles in-app', async () => {
    const token = await loginCustomer(AMARA);
    const { user, personal, business } = await profilesOf(AMARA);
    const entry = await prisma.addressBookEntry.findFirstOrThrow({ where: { userId: user.id, label: 'My Ledger' } });
    const est = await api('POST', '/v1/withdrawals/estimate', { token, body: { asset: 'USDT_TRC20', addressBookId: entry.id, amount: 20 } });
    expect(est.status).toBe(200);
    expect(Number(est.body.estimate.fee)).toBeGreaterThan(0);

    const before = await balance(personal.id, 'USDT_TRC20');
    const sent = await api('POST', '/v1/transfers', { token, body: { asset: 'USDT_TRC20', addressBookId: entry.id, amount: 20, code: await totpFor(AMARA) } });
    expect(sent.status).toBe(200);
    const id = sent.body.transfer.id;
    const done = await waitFor(async () => {
      const t = await prisma.transfer.findUniqueOrThrow({ where: { id } });
      return t.status === 'COMPLETED' && t;
    });
    expect(done.providerRequestId).toBeTruthy();
    expect(done.txHash).toBeTruthy();
    expect(await balance(personal.id, 'USDT_TRC20')).toBeCloseTo(before - 20 - Number(est.body.estimate.fee), 6);

    // To her own business wallet: no network fee, credited at once.
    const bizWallet = await prisma.wallet.findFirstOrThrow({ where: { profileId: business!.id, asset: 'USDT_TRC20' } });
    const own = await prisma.addressBookEntry.create({ data: { userId: user.id, label: 'Business', network: 'TRC20', address: bizWallet.address, unlocksAt: new Date(Date.now() - 1000) } });
    const bizBefore = await balance(business!.id, 'USDT_TRC20');
    const internal = await api('POST', '/v1/transfers', { token, body: { asset: 'USDT_TRC20', addressBookId: own.id, amount: 5, code: await totpFor(AMARA) } });
    expect(internal.status).toBe(200);
    expect(internal.body.transfer.internal).toBe(true);
    expect(await balance(business!.id, 'USDT_TRC20')).toBeCloseTo(bizBefore + 5, 6);
  });
});

describe('swap', () => {
  it('quotes from USD prices, executes once, and moves both balances', async () => {
    const token = await loginCustomer(AMARA);
    const { personal } = await profilesOf(AMARA);
    const rates = await api('GET', '/v1/swap/rates', { token });
    expect(rates.body.assets.length).toBeGreaterThan(3);
    const q = await api('POST', '/v1/swap/quote', { token, body: { fromAsset: 'USDT_TRC20', toAsset: 'BTC', amount: 50 } });
    expect(q.status).toBe(200);
    const quote = q.body.quote;
    expect(Number(quote.feeAmount)).toBeCloseTo(50 * 0.005, 6);
    const usdtBefore = await balance(personal.id, 'USDT_TRC20');
    const btcBefore = await balance(personal.id, 'BTC');
    const x = await api('POST', `/v1/swap/${quote.id}/execute`, { token });
    expect(x.status).toBe(200);
    expect(x.body.swap.status).toBe('COMPLETED');
    expect(await balance(personal.id, 'USDT_TRC20')).toBeCloseTo(usdtBefore - 50, 6);
    expect(await balance(personal.id, 'BTC')).toBeCloseTo(btcBefore + Number(quote.toAmount), 8);
    // Executing again changes nothing.
    await api('POST', `/v1/swap/${quote.id}/execute`, { token });
    expect(await balance(personal.id, 'USDT_TRC20')).toBeCloseTo(usdtBefore - 50, 6);

    const act = await api('GET', '/v1/activity?filter=swaps', { token });
    expect(act.body.items.some((i: any) => i.id === quote.id || i.ref === quote.id || JSON.stringify(i).includes(quote.id))).toBe(true);
  });

  it('refuses an expired quote and more than the balance', async () => {
    const token = await loginCustomer(AMARA);
    const q = await api('POST', '/v1/swap/quote', { token, body: { fromAsset: 'USDT_TRC20', toAsset: 'USDC_ERC20', amount: 10 } });
    await prisma.swap.update({ where: { id: q.body.quote.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const x = await api('POST', `/v1/swap/${q.body.quote.id}/execute`, { token });
    expect(x.status).toBe(410);
    const big = await api('POST', '/v1/swap/quote', { token, body: { fromAsset: 'BTC', toAsset: 'USDT_TRC20', amount: 0.2 } });
    expect(big.status).toBe(400);
    expect(big.body.error.code).toBe('insufficient_funds');
  });
});

describe('admin switches', () => {
  it('turns features and single assets off and on', async () => {
    const admin = await loginStaff('admin@onvo.test');
    const token = await loginCustomer(AMARA);
    const f = await api('GET', '/admin/v1/features', { token: admin });
    const off = await api('PUT', '/admin/v1/features', { token: admin, body: { ...f.body.features, swap: false } });
    expect(off.status).toBe(200);
    const q = await api('POST', '/v1/swap/quote', { token, body: { fromAsset: 'USDT_TRC20', toAsset: 'BTC', amount: 10 } });
    expect(q.status).toBe(403);
    expect(q.body.error.code).toBe('feature_disabled');
    const meta = await api('GET', '/v1/meta');
    expect(meta.body.crypto.features.swap).toBe(false);
    await api('PUT', '/admin/v1/features', { token: admin, body: { ...f.body.features, swap: true } });

    const a = await api('PATCH', '/admin/v1/crypto-assets/BNB', { token: admin, body: { walletsEnabled: false } });
    expect(a.body.asset.walletsEnabled).toBe(false);
    const w = await api('POST', '/v1/wallets', { token, body: { asset: 'BNB' } });
    expect(w.status).toBe(403);
    expect(w.body.error.code).toBe('asset_disabled');
    const list = await api('GET', '/v1/wallets', { token });
    expect(list.body.creatable.map((c: any) => c.asset)).not.toContain('BNB');
    await api('PATCH', '/admin/v1/crypto-assets/BNB', { token: admin, body: { walletsEnabled: true } });
    expect((await api('POST', '/v1/wallets', { token, body: { asset: 'BNB' } })).status).toBe(200);

    // Support staff cannot change integration settings.
    const support = await loginStaff('omar@onvo.test');
    expect((await api('PATCH', '/admin/v1/crypto-assets/BNB', { token: support, body: { enabled: false } })).status).toBe(403);
  });

  it('shows the integration, tests the connection and syncs assets', async () => {
    const admin = await loginStaff('admin@onvo.test');
    const i = await api('GET', '/admin/v1/integrations/vaultody', { token: admin });
    expect(i.status).toBe(200);
    expect(i.body.webhookUrl).toMatch(/\/webhooks\/vaultody$/);
    expect(i.body.state.provider).toBe('simulator');
    expect(i.body.secrets.apiKey).toBe(false);
    const t = await api('POST', '/admin/v1/integrations/vaultody/test', { token: admin });
    expect(t.body.status.ok).toBe(true);
    const s = await api('POST', '/admin/v1/integrations/vaultody/sync', { token: admin });
    expect(s.body.found).toBeGreaterThan(5);
  });

  it('reviews business profiles before they can move money', async () => {
    const token = await loginCustomer('p.reyes@example.com');
    const { business } = await profilesOf('p.reyes@example.com');
    expect(business!.status).toBe('PENDING_REVIEW');
    const blocked = await api('POST', '/v1/wallets', { token, headers: { 'x-profile-id': business!.id }, body: { asset: 'USDT_TRC20', label: 'Studio' } });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('profile_in_review');

    const compliance = await loginStaff('ade@onvo.test');
    const list = await api('GET', '/admin/v1/business-profiles?status=PENDING_REVIEW', { token: compliance });
    expect(list.body.profiles.map((p: any) => p.id)).toContain(business!.id);
    const ok = await api('POST', `/admin/v1/business-profiles/${business!.id}/approve`, { token: compliance, body: { note: 'Registry checked' } });
    expect(ok.body.profile.status).toBe('ACTIVE');
    const made = await api('POST', '/v1/wallets', { token, headers: { 'x-profile-id': business!.id }, body: { asset: 'USDT_TRC20', label: 'Studio' } });
    expect(made.status).toBe(200);
    expect(made.body.wallet.profileId).toBe(business!.id);
  });

  it('a customer can apply for one business profile', async () => {
    const token = await loginCustomer('l.novak@example.com');
    const body = { businessName: 'Novak Labs s.r.o.', registrationNumber: 'CZ12345678', businessCountry: 'CZ', businessType: 'Software' };
    const r = await api('POST', '/v1/profiles/business', { token, body });
    expect(r.status).toBe(200);
    expect(r.body.profile.status).toBe('PENDING_REVIEW');
    expect((await api('POST', '/v1/profiles/business', { token, body })).status).toBe(409);
    const profiles = await api('GET', '/v1/profiles', { token });
    expect(profiles.body.profiles.map((p: any) => p.type).sort()).toEqual(['BUSINESS', 'PERSONAL']);
  });
});
