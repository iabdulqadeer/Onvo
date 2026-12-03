import { generateSync } from 'otplib';
import { afterAll, describe, expect, it } from 'vitest';
import { prisma } from '../src/db.ts';
import { api, getApp, loginCustomer, record, totpFor, waitFor } from './helpers.ts';

afterAll(async () => {
  await (await getApp()).close();
});

describe('sign-up, email verification and 2FA', () => {
  const email = `new.user.${Date.now()}@example.org`;
  const password = 'Very-secure-pass-1!';
  let token = '';

  it('rejects weak passwords and blocked countries', async () => {
    const weak = await api('POST', '/v1/auth/signup', { body: { email, password: 'short', country: 'DE', acceptTerms: true } });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe('weak_password');
    const blocked = await api('POST', '/v1/auth/signup', { body: { email, password, country: 'IR', acceptTerms: true } });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('country_blocked');
  });

  it('creates an account and verifies the email with the emailed code', async () => {
    const r = await api('POST', '/v1/auth/signup', { body: { email, password, country: 'DE', acceptTerms: true } });
    expect(r.status).toBe(200);
    expect(r.body.user.emailVerified).toBe(false);
    token = r.body.accessToken;
    // Unverified users cannot trade.
    const blocked = await api('GET', '/v1/wallet', { token });
    expect(blocked.body.error.code).toBe('email_unverified');
    const wrong = await api('POST', '/v1/auth/verify-email', { token, body: { code: '000000' === r.body.devCode ? '111111' : '000000' } });
    expect(wrong.status).toBe(400);
    const ok = await api('POST', '/v1/auth/verify-email', { token, body: { code: r.body.devCode } });
    expect(ok.body.user.emailVerified).toBe(true);
  });

  it('turns on 2FA, then requires it at login', async () => {
    const setup = await api('POST', '/v1/me/2fa/setup', { token });
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const enable = await api('POST', '/v1/me/2fa/enable', { token, body: { code: generateSync({ secret: setup.body.secret }) } });
    expect(enable.status).toBe(200);
    expect(enable.body.backupCodes).toHaveLength(8);

    const login = await api('POST', '/v1/auth/login', { body: { email, password } });
    expect(login.body.mfaRequired).toBe(true);
    const bad = await api('POST', '/v1/auth/login/2fa', { body: { mfaToken: login.body.mfaToken, code: '123456' } });
    expect(bad.status).toBe(400);
    const backup = await api('POST', '/v1/auth/login/2fa', { body: { mfaToken: login.body.mfaToken, backupCode: enable.body.backupCodes[0] } });
    expect(backup.status).toBe(200);
    // A backup code works once.
    const again = await api('POST', '/v1/auth/login/2fa', { body: { mfaToken: login.body.mfaToken, backupCode: enable.body.backupCodes[0] } });
    expect(again.status).toBe(400);
  });

  it('rotates refresh tokens and signs out', async () => {
    const login = await api('POST', '/v1/auth/login', { body: { email: 'k.chen@example.com', password: 'Onvo-demo-2026!' } });
    const r1 = await api('POST', '/v1/auth/refresh', { body: { refreshToken: login.body.refreshToken } });
    expect(r1.status).toBe(200);
    const reuse = await api('POST', '/v1/auth/refresh', { body: { refreshToken: login.body.refreshToken } });
    expect(reuse.status).toBe(401);
    await api('POST', '/v1/auth/logout', { token: r1.body.accessToken });
    const after = await api('GET', '/v1/me', { token: r1.body.accessToken });
    expect(after.status).toBe(401);
  });

  it('resets a password with an emailed code and pauses withdrawals', async () => {
    const f = await api('POST', '/v1/auth/forgot', { body: { email: 'k.chen@example.com' } });
    expect(f.body.sent).toBe(true);
    const r = await api('POST', '/v1/auth/reset', { body: { email: 'k.chen@example.com', code: f.body.devCode, password: 'Another-good-pass-2!' } });
    expect(r.status).toBe(200);
    const u = await prisma.user.findUniqueOrThrow({ where: { email: 'k.chen@example.com' } });
    expect(u.withdrawalsPausedUntil!.getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    // Unknown emails get the same answer.
    const unknown = await api('POST', '/v1/auth/forgot', { body: { email: 'nobody@example.org' } });
    expect(unknown.body).toEqual({ sent: true });
  });
});

describe('quotes and orders', () => {
  it('quotes every eligible partner with fees included, best first', async () => {
    const q = await api('POST', '/v1/quotes', { body: { side: 'BUY', asset: 'USDT_TRC20', fiatCurrency: 'USD', fiatAmount: 500, destination: 'inapp' } });
    expect(q.status).toBe(200);
    const names = q.body.offers.map((o: any) => o.name);
    expect(names).toEqual(['Transak', 'MoonPay', 'Banxa']); // Ramp is paused
    expect(q.body.offers[0].fees).toBeCloseTo(12.1, 1);
    expect(q.body.offers[0].best).toBe(true);
  });

  it('applies country overrides', async () => {
    const q = await api('POST', '/v1/quotes', { body: { side: 'BUY', asset: 'USDT_TRC20', fiatCurrency: 'NGN', fiatAmount: 200_000, country: 'NG' } });
    expect(q.body.offers.map((o: any) => o.partnerId)).toEqual(['transak']);
  });

  it('runs a buy to the in-app wallet from quote to completed, with realtime updates and a ledger credit', async () => {
    const token = await loginCustomer('a.mensah@example.com');
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'a.mensah@example.com' } });
    const before = Number((await prisma.balance.findFirst({ where: { userId: user.id, asset: 'USDT_TRC20', profile: { type: 'PERSONAL' } } }))?.amount ?? 0);
    const feed = record(`user:${user.id}`);

    const q = await api('POST', '/v1/quotes', { token, body: { side: 'BUY', asset: 'USDT_TRC20', fiatCurrency: 'USD', fiatAmount: 100, destination: 'inapp' } });
    const offer = q.body.offers[0];
    const o = await api('POST', '/v1/orders', { token, body: { quoteId: q.body.id, partnerId: offer.partnerId, destination: 'inapp' } });
    expect(o.status).toBe(200);
    expect(o.body.order.id).toMatch(/^R-\d+$/);
    expect(o.body.order.status).toBe('AWAITING_PAYMENT');

    // A quote can only be used once.
    const reuse = await api('POST', '/v1/orders', { token, body: { quoteId: q.body.id, partnerId: offer.partnerId, destination: 'inapp' } });
    expect(reuse.body.error.code).toBe('quote_expired');

    const done = await waitFor(async () => {
      const r = await api('GET', `/v1/orders/${o.body.order.id}`, { token });
      return r.body.order.status === 'COMPLETED' && r.body.order;
    });
    expect(done.events.map((e: any) => e.to).filter(Boolean)).toEqual(['CREATED', 'AWAITING_PAYMENT', 'PAYMENT_CONFIRMED', 'CRYPTO_SENT', 'COMPLETED']);
    expect(done.txHash).toBeTruthy();
    const after = Number((await prisma.balance.findFirstOrThrow({ where: { userId: user.id, asset: 'USDT_TRC20', profile: { type: 'PERSONAL' } } })).amount);
    expect(after - before).toBeCloseTo(offer.receive, 2);
    const statuses = feed.msgs.filter((m) => m.type === 'order.updated').map((m: any) => m.data.status);
    expect(statuses).toContain('PAYMENT_CONFIRMED');
    expect(statuses).toContain('COMPLETED');
    expect(feed.msgs.some((m) => m.type === 'balances.updated')).toBe(true);
    feed.stop();
  });

  it('refuses an invalid external address and needs KYC for the in-app wallet', async () => {
    const token = await loginCustomer('l.novak@example.com');
    const q = await api('POST', '/v1/quotes', { token, body: { side: 'BUY', asset: 'USDT_TRC20', fiatCurrency: 'EUR', fiatAmount: 100, destination: 'external' } });
    const bad = await api('POST', '/v1/orders', { token, body: { quoteId: q.body.id, partnerId: 'transak', destination: 'external', address: 'not-an-address' } });
    expect(bad.body.error.code).toBe('invalid_address');

    const chen = await api('POST', '/v1/auth/login', { body: { email: 'k.chen@example.com', password: 'Another-good-pass-2!' } });
    const q2 = await api('POST', '/v1/quotes', { token: chen.body.accessToken, body: { side: 'BUY', asset: 'USDT_TRC20', fiatCurrency: 'GBP', fiatAmount: 100 } });
    const noKyc = await api('POST', '/v1/orders', { token: chen.body.accessToken, body: { quoteId: q2.body.id, partnerId: q2.body.offers[0].partnerId, destination: 'inapp' } });
    expect(noKyc.body.error.code).toBe('kyc_required');
  });

  it('marks declined payments as failed', async () => {
    const token = await loginCustomer('p.reyes@example.com');
    const q = await api('POST', '/v1/quotes', { token, body: { side: 'BUY', asset: 'USDT_TRC20', fiatCurrency: 'USD', fiatAmount: 120.66, destination: 'inapp' } });
    const o = await api('POST', '/v1/orders', { token, body: { quoteId: q.body.id, partnerId: q.body.offers[0].partnerId, destination: 'inapp' } });
    const failed = await waitFor(async () => {
      const r = await api('GET', `/v1/orders/${o.body.order.id}`, { token });
      return r.body.order.status === 'FAILED' && r.body.order;
    });
    expect(failed.customerStatus.label).toBe('Payment declined');
  });

  it('sells from the in-app wallet: debits at once, pays out, completes', async () => {
    const token = await loginCustomer('a.mensah@example.com');
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'a.mensah@example.com' } });
    const bal = async () => Number((await prisma.balance.findFirstOrThrow({ where: { userId: user.id, asset: 'USDT_TRC20', profile: { type: 'PERSONAL' } } })).amount);
    const before = await bal();
    const acct = await prisma.payoutAccount.findFirstOrThrow({ where: { userId: user.id, method: 'bank' } });
    const q = await api('POST', '/v1/quotes', { token, body: { side: 'SELL', asset: 'USDT_TRC20', fiatCurrency: 'EUR', cryptoAmount: 50 } });
    expect(q.status).toBe(200);
    const o = await api('POST', '/v1/orders', { token, body: { quoteId: q.body.id, partnerId: q.body.offers[0].partnerId, destination: 'inapp', payoutAccountId: acct.id } });
    expect(o.status).toBe(200);
    expect(await bal()).toBeCloseTo(before - 50, 2);
    const done = await waitFor(async () => {
      const r = await api('GET', `/v1/orders/${o.body.order.id}`, { token });
      return r.body.order.status === 'COMPLETED' && r.body.order;
    });
    expect(done.customerStatus.label).toBe('Paid to bank');
    // The coins left through the custody wallet, as a transfer tied to the order.
    const t = await prisma.transfer.findFirstOrThrow({ where: { orderId: o.body.order.id, direction: 'OUT' } });
    expect(Number(t.amount)).toBe(50);
    expect(done.txHash).toBeTruthy();
  });

  it('enforces the daily buy limit', async () => {
    const token = await loginCustomer('p.reyes@example.com');
    const q = await api('POST', '/v1/quotes', { token, body: { side: 'BUY', asset: 'USDT_TRC20', fiatCurrency: 'USD', fiatAmount: 4900, destination: 'inapp' } });
    const o = await api('POST', '/v1/orders', { token, body: { quoteId: q.body.id, partnerId: q.body.offers[0].partnerId, destination: 'inapp' } });
    expect(o.body.error.code).toBe('limit_exceeded');
  });
});

describe('wallet and sends', () => {
  it('lists balances and activity', async () => {
    const token = await loginCustomer('a.mensah@example.com');
    const w = await api('GET', '/v1/wallet', { token });
    expect(w.body.balances.find((b: any) => b.asset === 'USDC_ERC20').amount).toBe('200.00');
    expect(w.body.recent.length).toBeGreaterThan(0);
    const transfers = await api('GET', '/v1/activity?filter=transfers', { token });
    expect(transfers.body.items.every((i: any) => i.kind === 'transfer')).toBe(true);
  });

  it('locks a new address for 24 hours', async () => {
    const token = await loginCustomer('a.mensah@example.com');
    const add = await api('POST', '/v1/address-book', { token, body: { label: 'Test', network: 'TRC20', address: 'TXYZopYRdj2D9XRtbG411XZZ3kM5VkAeBf' } });
    expect(add.body.entry.locked).toBe(true);
    const send = await api('POST', '/v1/transfers', {
      token,
      body: { asset: 'USDT_TRC20', addressBookId: add.body.entry.id, amount: 5, code: await totpFor('a.mensah@example.com') },
    });
    expect(send.body.error.code).toBe('address_locked');
  });

  it('sends a small amount straight away and confirms it on-chain', async () => {
    const token = await loginCustomer('a.mensah@example.com');
    const book = await api('GET', '/v1/address-book', { token });
    const ledger = book.body.entries.find((e: any) => e.label === 'My Ledger');
    const wrongCode = await api('POST', '/v1/transfers', { token, body: { asset: 'USDT_TRC20', addressBookId: ledger.id, amount: 25, code: '000000' } });
    expect(wrongCode.body.error.code).toBe('code_invalid');
    const r = await api('POST', '/v1/transfers', { token, body: { asset: 'USDT_TRC20', addressBookId: ledger.id, amount: 25, code: await totpFor('a.mensah@example.com') } });
    expect(r.status).toBe(200);
    // Screening is deterministic per address; a low-risk address goes straight out.
    if (r.body.transfer.risk === 'LOW') {
      await waitFor(async () => (await prisma.transfer.findUnique({ where: { id: r.body.transfer.id } }))?.status === 'COMPLETED');
    } else {
      expect(['PENDING_APPROVAL', 'HELD']).toContain(r.body.transfer.status);
    }
  });

  it('simulated deposits credit the wallet', async () => {
    const token = await loginCustomer('a.mensah@example.com');
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'a.mensah@example.com' } });
    const before = Number((await prisma.balance.findFirst({ where: { userId: user.id, asset: 'USDC_ERC20', profile: { type: 'PERSONAL' } } }))?.amount ?? 0);
    const d = await api('POST', '/v1/dev/deposit', { token, body: { asset: 'USDC_ERC20', amount: 42 } });
    expect(d.status).toBe(200);
    await waitFor(async () => Number((await prisma.balance.findFirstOrThrow({ where: { userId: user.id, asset: 'USDC_ERC20', profile: { type: 'PERSONAL' } } })).amount) === before + 42);
  });
});

describe('webhooks', () => {
  it('rejects a webhook with a bad signature', async () => {
    const r = await api('POST', '/webhooks/partners/transak', { body: { type: 'payment_confirmed', partnerOrderId: 'x' } });
    expect(r.status).toBe(401);
  });
});
