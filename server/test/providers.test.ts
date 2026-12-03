/**
 * The live provider integrations, checked against the rules in each
 * provider's documentation: signatures, status mapping, and how a partner's
 * reported status moves an order.
 */
import { createHmac, generateKeyPairSync, sign } from 'node:crypto';
import stableStringify from 'fast-json-stable-stringify';
import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { productionProblems } from '../src/adapters/index.ts';
import { config } from '../src/config.ts';
import { prisma } from '../src/db.ts';
import { moonpayBuyStatus, moonpaySellStatus, moonpaySignUrl, verifyMoonpaySignature, MoonPayPartner } from '../src/integrations/partners/moonpay.ts';
import { rampStatus, verifyRampSignature } from '../src/integrations/partners/ramp.ts';
import { TransakPartner, transakStatus } from '../src/integrations/partners/transak.ts';
import { sumsubSignature, verifySumsubDigest } from '../src/integrations/sumsub/client.ts';
import { toKycEvent } from '../src/integrations/sumsub/kyc.ts';
import { applyPartnerSnapshot } from '../src/services/orders.ts';
import { setSetting, DEFAULT_SETTINGS } from '../src/services/settings.ts';
import { getApp } from './helpers.ts';

afterEach(() => vi.unstubAllGlobals());

/** Answers fetch calls from a table of URL prefixes → JSON bodies. */
function stubFetch(routes: [string, unknown, number?][]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const hit = routes.find(([p]) => url.startsWith(p));
    if (!hit) return new Response(JSON.stringify({ message: 'no route' }), { status: 404 });
    return new Response(JSON.stringify(hit[1]), { status: hit[2] ?? 200, headers: { 'content-type': 'application/json' } });
  });
  return calls;
}

describe('production guard', () => {
  it('lists every stand-in and missing key', () => {
    const p = productionProblems();
    expect(p.join('\n')).toMatch(/PARTNER_PROVIDER=simulator is a stand-in/);
    expect(p.join('\n')).toMatch(/EMAIL_PROVIDER=console is a stand-in/);
    expect(p.join('\n')).toMatch(/VAULTODY_API_KEY/);
  });

  it('is empty for a complete live configuration', () => {
    const live = {
      ...config,
      PARTNER_PROVIDER: 'live',
      CHAIN_PROVIDER: 'custody',
      KYC_PROVIDER: 'sumsub',
      EMAIL_PROVIDER: 'smtp',
      SCREENING_PROVIDER: 'blocklist',
      vaultodyConfigured: true,
      VAULTODY_WEBHOOK_SECRET: 'w',
      SUMSUB_APP_TOKEN: 't',
      SUMSUB_SECRET_KEY: 's',
      SUMSUB_WEBHOOK_SECRET: 'w',
      SMTP_HOST: 'smtp.example.com',
      EMAIL_FROM: 'Onvo <no-reply@example.com>',
      TRANSAK_API_KEY: 'k',
      TRANSAK_API_SECRET: 's',
      EXPOSE_DEV_CODES: false,
      PUBLIC_API_URL: 'https://api.example.com',
      PUBLIC_WEB_URL: 'https://example.com',
    };
    expect(productionProblems(live)).toEqual([]);
  });
});

describe('Sumsub', () => {
  it('signs requests as ts + METHOD + path + body (hex HMAC-SHA256)', () => {
    const expected = createHmac('sha256', 'secret').update('1700000000POST/resources/applicants?levelName=x{"a":1}').digest('hex');
    expect(sumsubSignature('secret', '1700000000', 'post', '/resources/applicants?levelName=x', '{"a":1}')).toBe(expected);
  });

  it('checks webhook digests and refuses SHA-1', () => {
    const body = '{"type":"applicantReviewed"}';
    const hex = createHmac('sha256', 'whsec').update(body).digest('hex');
    expect(verifySumsubDigest('whsec', body, hex, 'HMAC_SHA256_HEX')).toBe(true);
    expect(verifySumsubDigest('whsec', body + ' ', hex, 'HMAC_SHA256_HEX')).toBe(false);
    expect(verifySumsubDigest('whsec', body, createHmac('sha1', 'whsec').update(body).digest('hex'), 'HMAC_SHA1_HEX')).toBe(false);
  });

  it('maps review answers, retries and AML labels', () => {
    expect(toKycEvent({ type: 'applicantReviewed', externalUserId: 'u1', reviewResult: { reviewAnswer: 'GREEN' } } as never)?.status).toBe('approved');
    expect(toKycEvent({ type: 'applicantReviewed', externalUserId: 'u1', reviewResult: { reviewAnswer: 'RED', reviewRejectType: 'RETRY' } } as never)?.status).toBe('retry');
    const red = toKycEvent({ type: 'applicantReviewed', externalUserId: 'u1', reviewResult: { reviewAnswer: 'RED', reviewRejectType: 'FINAL', rejectLabels: ['SANCTIONS'] } } as never);
    expect(red?.status).toBe('rejected');
    expect(red?.labels).toContain('SANCTIONS');
    expect(toKycEvent({ type: 'applicantPending', externalUserId: 'u1' } as never)).toBeNull();
  });
});

describe('MoonPay', () => {
  it('signs widget URLs over the query string with its leading "?"', () => {
    const url = 'https://buy-sandbox.moonpay.com?apiKey=pk_test_key&currencyCode=eth&walletAddress=0xde0b295669a9fd93d5f28d9ec85e40f4cb697bae';
    const sig = createHmac('sha256', 'sk_test_key').update(new URL(url).search).digest('base64');
    expect(moonpaySignUrl(url, 'sk_test_key')).toBe(`${url}&signature=${encodeURIComponent(sig)}`);
  });

  it('verifies Moonpay-Signature-V2 with a time window', () => {
    const body = '{"type":"transaction_updated"}';
    const t = Math.floor(Date.now() / 1000);
    const s = createHmac('sha256', 'wk').update(`${t}.${body}`).digest('hex');
    expect(verifyMoonpaySignature('wk', body, `t=${t},s=${s}`)).toBe(true);
    expect(verifyMoonpaySignature('other', body, `t=${t},s=${s}`)).toBe(false);
    expect(verifyMoonpaySignature('wk', body, `t=${t - 3600},s=${createHmac('sha256', 'wk').update(`${t - 3600}.${body}`).digest('hex')}`)).toBe(false);
  });

  it('maps buy and sell statuses', () => {
    expect(moonpayBuyStatus({ status: 'waitingPayment' }).status).toBe('pending');
    expect(moonpayBuyStatus({ status: 'pending', cryptoTransactionId: '0xabc' }).status).toBe('crypto_sent');
    expect(moonpayBuyStatus({ status: 'failed', failureReason: 'Card declined' })).toMatchObject({ status: 'failed', reason: 'Card declined' });
    expect(moonpaySellStatus({ status: 'waitingForDeposit' }).status).toBe('pending');
    expect(moonpaySellStatus({ status: 'completed' }).status).toBe('completed');
  });

  it('reads the transaction back after a valid webhook', async () => {
    const mp = new MoonPayPartner({ publishableKey: 'pk_test', secretKey: 'sk_test', webhookKey: 'wk', production: false });
    stubFetch([['https://api.moonpay.com/v1/transactions/ext/R-1', { id: 'mp-1', status: 'completed', cryptoTransactionId: '0xfeed', externalTransactionId: 'R-1' }]]);
    const raw = JSON.stringify({ type: 'transaction_updated', data: { externalTransactionId: 'R-1', status: 'completed' } });
    const t = Math.floor(Date.now() / 1000);
    const headers = { 'moonpay-signature-v2': `t=${t},s=${createHmac('sha256', 'wk').update(`${t}.${raw}`).digest('hex')}` };
    const events = await mp.receiveWebhook({ headers, rawBody: raw });
    expect(events).toEqual([{ type: 'status', partnerOrderId: 'R-1', snapshot: expect.objectContaining({ status: 'completed', txHash: '0xfeed', partnerRef: 'mp-1' }) }]);
    expect(await mp.receiveWebhook({ headers: { 'moonpay-signature-v2': `t=${t},s=00` }, rawBody: raw })).toBeNull();
  });
});

describe('Ramp', () => {
  it('verifies the ECDSA signature over the key-sorted body', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'secp256k1' });
    const body = { type: 'RELEASED', purchase: { status: 'RELEASED', id: 'p1' } };
    const sig = sign('sha256', Buffer.from(stableStringify(body)), privateKey).toString('base64');
    expect(verifyRampSignature(body, sig, publicKey)).toBe(true);
    expect(verifyRampSignature({ ...body, type: 'CREATED' }, sig, publicKey)).toBe(false);
    expect(verifyRampSignature(body, undefined, publicKey)).toBe(false);
  });

  it('maps purchase statuses', () => {
    expect(rampStatus({ status: 'PAYMENT_IN_PROGRESS' }).status).toBe('pending');
    expect(rampStatus({ status: 'FIAT_RECEIVED' }).status).toBe('paid');
    expect(rampStatus({ status: 'RELEASED', id: 'p', purchaseViewToken: 't', finalTxHash: '0x1' })).toMatchObject({ status: 'completed', partnerRef: 'p:t', txHash: '0x1' });
    expect(rampStatus({ status: 'EXPIRED' }).status).toBe('failed');
  });
});

describe('Transak', () => {
  it('maps statuses, with the deposit address on sells', () => {
    expect(transakStatus({ status: 'PROCESSING', isBuyOrSell: 'BUY' }).status).toBe('paid');
    expect(transakStatus({ status: 'PENDING_DELIVERY_FROM_TRANSAK', isBuyOrSell: 'BUY', transactionHash: '0x9' }).status).toBe('crypto_sent');
    expect(transakStatus({ status: 'AWAITING_PAYMENT_FROM_USER', isBuyOrSell: 'SELL', walletAddress: 'TXyz' })).toMatchObject({ status: 'pending', depositAddress: 'TXyz' });
    expect(transakStatus({ status: 'EXPIRED' }).status).toBe('failed');
  });

  it('verifies webhook JWTs with the access token, then reads the order', async () => {
    const tk = new TransakPartner({ apiKey: 'ak', apiSecret: 'as', production: false });
    stubFetch([
      ['https://api-stg.transak.com/partners/api/v2/refresh-token', { data: { accessToken: 'access-1', expiresAt: Math.floor(Date.now() / 1000) + 86400 } }],
      ['https://api-stg.transak.com/partners/api/v2/order/tk-1', { data: { id: 'tk-1', status: 'COMPLETED', isBuyOrSell: 'BUY', partnerOrderId: 'R-2', transactionHash: '0xaa' } }],
    ]);
    const data = jwt.sign({ eventID: 'ORDER_COMPLETED', webhookData: { id: 'tk-1', partnerOrderId: 'R-2', status: 'COMPLETED' } }, 'access-1');
    const events = await tk.receiveWebhook({ rawBody: JSON.stringify({ data }) });
    expect(events?.[0]).toMatchObject({ type: 'status', partnerOrderId: 'R-2', snapshot: { status: 'completed', partnerRef: 'tk-1', txHash: '0xaa' } });
    const forged = jwt.sign({ webhookData: { id: 'tk-1', partnerOrderId: 'R-2' } }, 'wrong-key');
    expect(await tk.receiveWebhook({ rawBody: JSON.stringify({ data: forged }) })).toBeNull();
  });

  it('quotes from the pricing API', async () => {
    const tk = new TransakPartner({ apiKey: 'ak', apiSecret: 'as', production: false });
    const calls = stubFetch([['https://api-stg.transak.com/api/v1/pricing/public/quotes', { response: { cryptoAmount: 96.5, fiatAmount: 100, totalFee: 3.2 } }]]);
    const q = await tk.quote({ side: 'BUY', fiatCurrency: 'USD', fiatAmount: 100, asset: 'USDT_TRC20', country: 'US', price: 1 });
    expect(q).toEqual({ grossOut: 96.5, partnerFee: 3.2, methods: [] });
    const url = new URL(calls[0]!.url);
    expect(url.searchParams.get('cryptoCurrency')).toBe('USDT');
    expect(url.searchParams.get('network')).toBe('tron');
  });
});

describe('partner asset codes', () => {
  it('admin overrides win and an empty code takes the asset off', async () => {
    const tk = new TransakPartner({ apiKey: 'ak', apiSecret: 'as', production: false });
    await setSetting('partnerAssets', { transak: { USDT_TRC20: '' } });
    try {
      expect(await tk.quote({ side: 'BUY', fiatCurrency: 'USD', fiatAmount: 100, asset: 'USDT_TRC20', country: 'US', price: 1 })).toBeNull();
    } finally {
      await setSetting('partnerAssets', DEFAULT_SETTINGS.partnerAssets);
    }
  });
});

describe('partner status snapshots', () => {
  async function freshOrder(side: 'BUY' | 'SELL', destinationType: string) {
    await getApp();
    const base = await prisma.order.findFirstOrThrow({ where: { side } });
    const id = `R-T${Date.now()}${Math.floor(Math.random() * 1000)}`;
    const { id: _id, number: _n, createdAt: _c, updatedAt: _u, statusChangedAt: _s, ...rest } = base;
    return prisma.order.create({
      data: { ...rest, id, status: 'AWAITING_PAYMENT', destinationType, txHash: null, partnerSecret: null, depositAddress: null, partnerOrderId: id, failureReason: null },
    });
  }

  it('walks a buy forward step by step, never backwards', async () => {
    const o = await freshOrder('BUY', 'external');
    await applyPartnerSnapshot(o.id, { status: 'completed', txHash: '0xdone', partnerRef: 'ref-1' }, 'webhook');
    const after = await prisma.order.findUniqueOrThrow({ where: { id: o.id }, include: { events: true } });
    expect(after.status).toBe('COMPLETED');
    expect(after.txHash).toBe('0xdone');
    expect(after.events.map((e) => e.to).filter(Boolean)).toEqual(['PAYMENT_CONFIRMED', 'CRYPTO_SENT', 'COMPLETED']);
    // A late "paid" changes nothing.
    await applyPartnerSnapshot(o.id, { status: 'paid', partnerRef: 'ref-1' }, 'webhook');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('COMPLETED');
  });

  it('ignores a second partner order for the same order', async () => {
    const o = await freshOrder('BUY', 'external');
    await applyPartnerSnapshot(o.id, { status: 'paid', partnerRef: 'first' }, 'webhook');
    await applyPartnerSnapshot(o.id, { status: 'failed', partnerRef: 'second', reason: 'x' }, 'webhook');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe('PAYMENT_CONFIRMED');
  });

  it('fails an order the partner failed', async () => {
    const o = await freshOrder('BUY', 'external');
    await applyPartnerSnapshot(o.id, { status: 'failed', reason: 'Card declined' }, 'webhook');
    const after = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(after.status).toBe('FAILED');
    expect(after.failureReason).toBe('Card declined');
  });
});
