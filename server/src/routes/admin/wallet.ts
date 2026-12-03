import type { FastifyInstance } from 'fastify';
import { requireStaff, staffActor } from '../../auth/guards.ts';
import { prisma } from '../../db.ts';
import { assetInfo } from '../../lib/assets.ts';
import { badRequest, notFound } from '../../lib/errors.ts';
import { fmt } from '../../lib/money.ts';
import { parse, z } from '../../lib/validate.ts';
import { hub } from '../../realtime/hub.ts';
import { audit } from '../../services/audit.ts';
import { serializeTransfer } from '../../services/serialize.ts';
import { getSetting, setSetting } from '../../services/settings.ts';
import { approveTransfer, rejectTransfer } from '../../services/transfers.ts';

interface ReconRow {
  k: string;
  v: string;
  tone: 'success' | 'warn' | 'danger';
}

async function runReconciliation(): Promise<ReconRow[]> {
  // Wallet balances vs ledger: every Balance row must equal the sum of its entries.
  const mismatches = await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT COUNT(*)::bigint AS n FROM "Balance" b
    LEFT JOIN (SELECT "profileId", asset, SUM(amount) AS s FROM "LedgerEntry" GROUP BY "profileId", asset) l
      ON l."profileId" = b."profileId" AND l.asset = b.asset
    WHERE b.amount <> COALESCE(l.s, 0)`;
  const gaps = await prisma.order.count({ where: { status: 'NEEDS_REVIEW' } });
  const unmatched = await prisma.transfer.count({ where: { direction: 'IN', status: { notIn: ['COMPLETED'] } } });
  const m = Number(mismatches[0]?.n ?? 0);
  return [
    { k: 'Wallets vs ledger', v: m ? `${m} mismatch${m > 1 ? 'es' : ''}` : 'Balanced', tone: m ? 'danger' : 'success' },
    { k: 'Partner reports vs orders', v: gaps ? `${gaps} gap${gaps > 1 ? 's' : ''}` : 'Matched', tone: gaps ? 'warn' : 'success' },
    { k: 'Unmatched deposits', v: unmatched ? String(unmatched) : 'None', tone: unmatched ? 'warn' : 'success' },
  ];
}

export async function adminWalletRoutes(app: FastifyInstance) {
  const view = { preHandler: requireStaff('orders.view') };
  const approve = { preHandler: requireStaff('withdrawals.approve') };

  app.get('/wallet', view, async () => {
    const [treasury, owed, pending, recon, threshold] = await Promise.all([
      prisma.treasuryAsset.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.balance.groupBy({ by: ['asset'], _sum: { amount: true } }),
      prisma.transfer.findMany({
        where: { status: { in: ['PENDING_APPROVAL', 'HELD'] } },
        include: { user: true, addressBook: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.reconciliation.findFirst({ orderBy: { ranAt: 'desc' } }),
      getSetting('manualApprovalUsd'),
    ]);
    return {
      assets: treasury.map((t) => {
        const a = assetInfo(t.asset);
        const dp = a.coin === 'BTC' ? 4 : 2;
        const pct = Number(t.dailyLimit) ? Math.round((Number(t.hot) / Number(t.dailyLimit)) * 100) : 0;
        return {
          asset: t.asset,
          label: t.label,
          hot: t.hot.toFixed(dp),
          cold: t.cold.toFixed(dp),
          owed: Number(owed.find((o) => o.asset === t.asset)?._sum.amount ?? 0).toFixed(dp),
          dailyLimit: t.dailyLimit.toFixed(dp),
          pct,
          low: pct < 25,
        };
      }),
      pending: pending.map(serializeTransfer),
      reconciliation: recon ? { ranAt: recon.ranAt.toISOString(), ranBy: recon.ranBy, results: recon.results } : null,
      manualApprovalUsd: threshold,
    };
  });

  app.post('/wallet/reconcile', { preHandler: requireStaff('reports.export') }, async (req) => {
    const results = await runReconciliation();
    const row = await prisma.reconciliation.create({ data: { ranBy: req.staff!.name, results: results as unknown as object } });
    await audit(staffActor(req), { category: 'wallet', action: 'wallet.reconcile', target: 'All assets', change: results.map((r) => `${r.k}: ${r.v}`).join('; ') });
    hub.toStaff('wallet.updated', {});
    return { reconciliation: { ranAt: row.ranAt.toISOString(), ranBy: row.ranBy, results } };
  });

  app.post('/wallet/top-up', approve, async (req) => {
    const body = parse(z.object({ asset: z.string(), amount: z.coerce.number().positive() }), req.body);
    const t = await prisma.treasuryAsset.findUnique({ where: { asset: body.asset } });
    if (!t) throw notFound('Asset');
    if (Number(t.cold) < body.amount) throw badRequest('Cold storage does not hold that much.');
    await prisma.treasuryAsset.update({ where: { asset: t.asset }, data: { hot: { increment: body.amount }, cold: { decrement: body.amount } } });
    const a = assetInfo(t.asset);
    await audit(staffActor(req), { category: 'wallet', action: 'wallet.top_up', target: t.label, change: `${fmt(body.amount, a.coin === 'BTC' ? 4 : 2)} moved cold → hot` });
    hub.toStaff('wallet.updated', {});
    hub.toStaff('stats.changed', { reason: 'treasury' });
    return { ok: true };
  });

  app.put('/wallet/threshold', approve, async (req) => {
    const { usd } = parse(z.object({ usd: z.coerce.number().min(0).max(1_000_000) }), req.body);
    const before = await getSetting('manualApprovalUsd');
    await setSetting('manualApprovalUsd', usd);
    await audit(staffActor(req), { category: 'wallet', action: 'wallet.threshold', target: 'Manual approval amount', change: `${before} → ${usd} USD` });
    return { manualApprovalUsd: usd };
  });

  app.post<{ Params: { id: string } }>('/withdrawals/:id/approve', approve, async (req) => ({ transfer: await approveTransfer(staffActor(req), req.params.id) }));

  app.post<{ Params: { id: string } }>('/withdrawals/:id/reject', approve, async (req) => {
    const { reason } = parse(z.object({ reason: z.string().max(300).optional() }), req.body);
    return { transfer: await rejectTransfer(staffActor(req), req.params.id, reason) };
  });
}
