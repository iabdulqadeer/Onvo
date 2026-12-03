import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth/guards.ts';
import { checkTotp } from '../auth/totp.ts';
import { prisma } from '../db.ts';
import { ASSET_CODES, ASSETS, NETWORKS, assetInfo, type Network } from '../lib/assets.ts';
import { badRequest, forbidden, notFound } from '../lib/errors.ts';
import { parse, z } from '../lib/validate.ts';
import { activity } from '../services/activity.ts';
import { ensureDepositAddress } from '../services/orders.ts';
import { usdPrice } from '../services/pricing.ts';
import { addAddress, requestSend } from '../services/transfers.ts';

const network = z.enum([...NETWORKS, 'BTC'] as [string, ...string[]]);

export async function walletRoutes(app: FastifyInstance) {
  const auth = { preHandler: requireUser() };

  app.get('/wallet', auth, async (req) => {
    const rows = await prisma.balance.findMany({ where: { userId: req.user!.id } });
    const byAsset = Object.fromEntries(rows.map((r) => [r.asset, Number(r.amount)]));
    const balances = ASSETS.map((a) => {
      const amount = byAsset[a.code] ?? 0;
      return { asset: a.code, coin: a.coin, network: a.network, label: a.label, amount: amount.toFixed(a.decimals), usd: (amount * usdPrice(a.coin)).toFixed(2) };
    });
    const totalUsd = balances.reduce((n, b) => n + Number(b.usd), 0);
    const recent = await activity(req.user!.id, 'all', undefined, 3);
    return { balances, totalUsd: totalUsd.toFixed(2), recent: recent.items };
  });

  app.get('/wallet/deposit-address', auth, async (req) => {
    const q = parse(z.object({ network }), req.query);
    const user = req.user!;
    if (user.kycStatus !== 'LEVEL1' && user.kycStatus !== 'LEVEL2') throw forbidden('Verify your identity to receive coins in the wallet.', 'kyc_required');
    const d = await ensureDepositAddress(user.id, q.network as Network);
    return { network: d.network, address: d.address };
  });

  app.get<{ Querystring: { filter?: string; before?: string } }>('/activity', auth, async (req) => {
    const q = parse(z.object({ filter: z.enum(['all', 'buys', 'sells', 'transfers']).default('all'), before: z.iso.datetime().optional() }), req.query);
    return activity(req.user!.id, q.filter, q.before ? new Date(q.before) : undefined);
  });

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

  app.post('/transfers', { ...auth, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(
      z.object({ asset: z.enum(ASSET_CODES as [string, ...string[]]), addressBookId: z.string(), amount: z.coerce.number().positive(), code: z.string() }),
      req.body,
    );
    const user = req.user!;
    // Every withdrawal needs 2FA.
    if (!user.totpEnabled) throw forbidden('Turn on 2FA to send from the wallet.', 'twofa_required');
    if (!checkTotp(user.totpSecret, body.code)) throw badRequest('That 2FA code is not right.', 'code_invalid');
    assetInfo(body.asset);
    return { transfer: await requestSend(user.id, body) };
  });
}
