import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { assetInfo } from '../lib/assets.ts';
import { countryName } from '../lib/countries.ts';
import { days, minutes, startOfDay } from '../lib/time.ts';

export type Period = 'today' | '7d' | '30d';

export function periodStart(p: Period) {
  if (p === 'today') return startOfDay();
  return new Date(Date.now() - days(p === '7d' ? 7 : 30));
}

/** Orders that reached payment: the base for the completion rate. */
const REACHED_PAYMENT = ['PAYMENT_CONFIRMED', 'CRYPTO_SENT', 'PAYOUT_SENT', 'COMPLETED', 'NEEDS_REVIEW', 'REFUNDED'] as const;

export async function orderKpis(since: Date) {
  const where = { createdAt: { gte: since } };
  const [total, completed, reached, volume, revenue, stuck] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.count({ where: { ...where, status: 'COMPLETED' } }),
    prisma.order.count({ where: { ...where, status: { in: [...REACHED_PAYMENT] } } }),
    prisma.order.aggregate({ where: { ...where, status: 'COMPLETED' }, _sum: { usdValue: true } }),
    prisma.$queryRaw<{ usd: number | null }[]>`
      SELECT SUM("platformFee" * "usdValue" / NULLIF(CASE WHEN side = 'BUY' THEN "fiatAmount" ELSE "fiatAmount" + "partnerFee" + "platformFee" END, 0))::float AS usd
      FROM "Order" WHERE "createdAt" >= ${since} AND status = 'COMPLETED'`,
    stuckCount(),
  ]);
  return {
    orders: total,
    completed,
    completionRate: reached ? Number(((completed / reached) * 100).toFixed(1)) : 0,
    volumeUsd: Number(volume._sum.usdValue ?? 0).toFixed(2),
    revenueUsd: Number(revenue[0]?.usd ?? 0).toFixed(2),
    stuck,
  };
}

export async function stuckCount() {
  const cutoff = new Date(Date.now() - minutes(config.STUCK_AFTER_MINUTES));
  return prisma.order.count({
    where: { OR: [{ status: 'NEEDS_REVIEW' }, { status: 'PAYMENT_CONFIRMED', statusChangedAt: { lt: cutoff } }] },
  });
}

export async function dashboard(period: Period) {
  const since = periodStart(period);
  const [kpis, byPartner, partners, pendingWithdrawals, openAlerts, kycPending, treasury, countries] = await Promise.all([
    orderKpis(since),
    prisma.order.groupBy({ by: ['partnerId'], where: { createdAt: { gte: since }, status: 'COMPLETED' }, _sum: { usdValue: true } }),
    prisma.partner.findMany({ orderBy: { weight: 'desc' } }),
    prisma.transfer.count({ where: { status: { in: ['PENDING_APPROVAL', 'HELD'] } } }),
    prisma.complianceAlert.count({ where: { status: { in: ['OPEN', 'ESCALATED'] } } }),
    prisma.user.count({ where: { kycStatus: 'PENDING' } }),
    prisma.treasuryAsset.findMany({ orderBy: { sortOrder: 'asc' } }),
    prisma.order.groupBy({
      by: ['country'],
      where: { createdAt: { gte: since }, status: 'COMPLETED' },
      _sum: { usdValue: true },
      _count: true,
      orderBy: { _sum: { usdValue: 'desc' } },
      take: 5,
    }),
  ]);
  const totalVol = byPartner.reduce((n, r) => n + Number(r._sum.usdValue ?? 0), 0);
  return {
    period,
    kpis,
    shares: partners.map((p) => {
      const v = Number(byPartner.find((r) => r.partnerId === p.id)?._sum.usdValue ?? 0);
      return { partnerId: p.id, name: p.name, pct: totalVol ? Math.round((v / totalVol) * 100) : 0 };
    }),
    attention: {
      stuckOrders: kpis.stuck,
      pendingWithdrawals,
      openAlerts,
      kycPending,
    },
    float: treasury.map((t) => {
      const pct = Number(t.dailyLimit) ? Math.round((Number(t.hot) / Number(t.dailyLimit)) * 100) : 0;
      return { asset: t.asset, label: t.label, hot: t.hot.toFixed(assetInfo(t.asset).decimals), pct, low: pct < 25 };
    }),
    countries: countries.map((c) => ({ code: c.country, name: countryName(c.country), orders: c._count, volumeUsd: Number(c._sum.usdValue ?? 0).toFixed(2) })),
  };
}
