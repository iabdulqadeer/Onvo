import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth/guards.ts';
import { checkTotp } from '../auth/totp.ts';
import { prisma } from '../db.ts';
import { ASSET_CODES, ASSETS, NETWORKS, assetCode, assetInfo, type Network } from '../lib/assets.ts';
import { COUNTRIES } from '../lib/countries.ts';
import { badRequest, forbidden, notFound } from '../lib/errors.ts';
import { parse, z } from '../lib/validate.ts';
import { activity } from '../services/activity.ts';
import { usdPrice } from '../services/pricing.ts';
import { createBusinessProfile, listProfiles, profileOf } from '../services/profiles.ts';
import { serializeTransfer } from '../services/serialize.ts';
import { executeSwap, quoteSwap, swapHistory, swapRates } from '../services/swap.ts';
import { addAddress, estimateSend, requestSend } from '../services/transfers.ts';
import { createWallet, getWallet, renameWallet, serializeWallet, walletOverview } from '../services/wallets.ts';

const network = z.enum([...NETWORKS, 'BTC'] as [string, ...string[]]);
const asset = z.enum(ASSET_CODES as [string, ...string[]]);

export async function walletRoutes(app: FastifyInstance) {
  const auth = { preHandler: requireUser() };

  // ───────────── Profiles (personal / business) ─────────────

  app.get('/profiles', auth, async (req) => ({ profiles: await listProfiles(req.user!) }));

  app.post('/profiles/business', auth, async (req) => {
    const body = parse(
      z.object({
        businessName: z.string().trim().min(2).max(80),
        registrationNumber: z.string().trim().min(2).max(40),
        businessCountry: z.string().length(2).toUpperCase().refine((c) => c in COUNTRIES, 'Pick a country'),
        businessType: z.string().trim().min(2).max(40),
        website: z.string().trim().max(120).optional(),
      }),
      req.body,
    );
    return { profile: await createBusinessProfile(req.user!, body) };
  });

  // ───────────── Wallet summary (balances of the current profile) ─────────────

  app.get('/wallet', auth, async (req) => {
    const profile = await profileOf(req);
    const rows = await prisma.balance.findMany({ where: { profileId: profile.id } });
    const byAsset = Object.fromEntries(rows.map((r) => [r.asset, Number(r.amount)]));
    const balances = ASSETS.map((a) => {
      const amount = byAsset[a.code] ?? 0;
      return { asset: a.code, coin: a.coin, network: a.network, label: a.label, amount: amount.toFixed(a.decimals), usd: (amount * usdPrice(a.coin)).toFixed(2) };
    });
    const totalUsd = balances.reduce((n, b) => n + Number(b.usd), 0);
    const recent = await activity(profile.id, 'all', undefined, 3);
    return { profileId: profile.id, balances, totalUsd: totalUsd.toFixed(2), recent: recent.items };
  });

  // ───────────── Wallets ─────────────

  app.get('/wallets', auth, async (req) => {
    const profile = await profileOf(req);
    return { profileId: profile.id, ...(await walletOverview(profile)) };
  });

  app.post('/wallets', { ...auth, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(z.object({ asset, label: z.string().trim().max(40).optional() }), req.body);
    const profile = await profileOf(req);
    const w = await createWallet(req.user!, profile, body);
    return { wallet: (await getWallet(profile, w.id)).data };
  });

  app.get<{ Params: { id: string } }>('/wallets/:id', auth, async (req) => {
    const profile = await profileOf(req);
    const { wallet, data } = await getWallet(profile, req.params.id);
    const transfers = await prisma.transfer.findMany({ where: { profileId: profile.id, asset: wallet.asset }, include: { addressBook: true }, orderBy: { createdAt: 'desc' }, take: 30 });
    return { wallet: data, transfers: transfers.map(serializeTransfer) };
  });

  app.patch<{ Params: { id: string } }>('/wallets/:id', auth, async (req) => {
    const body = parse(z.object({ label: z.string().trim().min(1).max(40) }), req.body);
    return { wallet: await renameWallet(req.user!, await profileOf(req), req.params.id, body.label) };
  });

  /** Older apps: the USDT wallet address on a network (made if needed). */
  app.get('/wallet/deposit-address', auth, async (req) => {
    const q = parse(z.object({ network }), req.query);
    const profile = await profileOf(req);
    const w = await createWallet(req.user!, profile, { asset: assetCode('USDT', q.network as Network) }, { auto: true });
    return { network: q.network, address: w.address, wallet: serializeWallet(w) };
  });

  // ───────────── History ─────────────

  app.get('/activity', auth, async (req) => {
    const q = parse(z.object({ filter: z.enum(['all', 'buys', 'sells', 'transfers', 'swaps']).default('all'), before: z.iso.datetime().optional() }), req.query);
    const profile = await profileOf(req);
    return activity(profile.id, q.filter, q.before ? new Date(q.before) : undefined);
  });

  // ───────────── Saved addresses (shared by the user's profiles) ─────────────

  app.get('/address-book', auth, async (req) => {
    const rows = await prisma.addressBookEntry.findMany({ where: { userId: req.user!.id }, orderBy: { createdAt: 'asc' } });
    return {
      entries: rows.map((e) => ({
        id: e.id,
        label: e.label,
        network: e.network,
        address: e.address,
        createdAt: e.createdAt.toISOString(),
        unlocksAt: e.unlocksAt.toISOString(),
        locked: e.unlocksAt > new Date(),
      })),
    };
  });

  app.post('/address-book', auth, async (req) => {
    const body = parse(z.object({ label: z.string().max(40).default(''), network, address: z.string().min(10).max(120) }), req.body);
    const e = await addAddress(req.user!.id, body as { label: string; network: Network; address: string });
    return { entry: { ...e, locked: true, createdAt: e.createdAt.toISOString(), unlocksAt: e.unlocksAt.toISOString() } };
  });

  app.delete<{ Params: { id: string } }>('/address-book/:id', auth, async (req) => {
    const res = await prisma.addressBookEntry.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
    if (!res.count) throw notFound('Saved address');
    return { ok: true };
  });

  // ───────────── Withdrawals ─────────────

  const sendBody = z.object({ asset, addressBookId: z.string(), amount: z.coerce.number().positive() });

  app.post('/withdrawals/estimate', auth, async (req) => {
    const body = parse(sendBody, req.body);
    return { estimate: await estimateSend(req.user!, await profileOf(req), body) };
  });

  app.post('/transfers', { ...auth, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(sendBody.extend({ code: z.string() }), req.body);
    const user = req.user!;
    // Every withdrawal needs 2FA.
    if (!user.totpEnabled) throw forbidden('Turn on 2FA to send from the wallet.', 'twofa_required');
    if (!checkTotp(user.totpSecret, body.code)) throw badRequest('That 2FA code is not right.', 'code_invalid');
    assetInfo(body.asset);
    return { transfer: await requestSend(user, await profileOf(req), body) };
  });

  // ───────────── Swap ─────────────

  app.get('/swap/rates', auth, async () => swapRates());

  app.post('/swap/quote', { ...auth, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(z.object({ fromAsset: asset, toAsset: asset, amount: z.coerce.number().positive() }), req.body);
    return { quote: await quoteSwap(req.user!, await profileOf(req), body) };
  });

  app.post<{ Params: { id: string } }>('/swap/:id/execute', { ...auth, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => ({
    swap: await executeSwap(req.user!, await profileOf(req), req.params.id),
  }));

  app.get('/swaps', auth, async (req) => ({ swaps: await swapHistory((await profileOf(req)).id) }));
}
