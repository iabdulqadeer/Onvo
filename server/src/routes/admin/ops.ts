import type { FastifyInstance } from 'fastify';
import { requireStaff, staffActor } from '../../auth/guards.ts';
import { prisma, type Prisma } from '../../db.ts';
import { ASSETS, assetInfo, shortAddress } from '../../lib/assets.ts';
import { D, type Dec } from '../../lib/money.ts';
import { serializeProfile } from '../../services/profiles.ts';
import { countryName } from '../../lib/countries.ts';
import { notFound } from '../../lib/errors.ts';
import { minutes, startOfDay, days } from '../../lib/time.ts';
import { parse, z } from '../../lib/validate.ts';
import { config } from '../../config.ts';
import { hub } from '../../realtime/hub.ts';
import { audit } from '../../services/audit.ts';
import { pushUser } from '../../services/kyc.ts';
import { getOrder, recheckOrder, resolveOrder } from '../../services/orders.ts';
import { serializeOrder, serializeTransfer, serializeUser } from '../../services/serialize.ts';
import { dashboard, orderKpis, periodStart, type Period } from '../../services/stats.ts';
import { csv } from './csv.ts';

const KYC_LABEL = { LEVEL2: 'Level 2', LEVEL1: 'Level 1', PENDING: 'Pending review', NOT_STARTED: 'Not started', REJECTED: 'Rejected' } as const;

/** Users are addressed by id or by the part of their email before the @. */
async function findUser(handle: string) {
  return (
    (await prisma.user.findUnique({ where: { id: handle } })) ??
    (await prisma.user.findFirst({ where: { email: { startsWith: `${handle}@` } } })) ??
    (await prisma.user.findUnique({ where: { email: handle } }))
  );
}

function orderSearch(q?: string): Prisma.OrderWhereInput {
  if (!q?.trim()) return {};
  const t = q.trim();
  return { OR: [{ id: { contains: t, mode: 'insensitive' } }, { txHash: { contains: t } }, { user: { email: { contains: t, mode: 'insensitive' } } }] };
}

export async function adminOpsRoutes(app: FastifyInstance) {
  const view = { preHandler: requireStaff('orders.view') };

  app.get('/dashboard', view, async (req) => {
    const { period } = parse(z.object({ period: z.enum(['today', '7d', '30d']).default('today') }), req.query);
    return dashboard(period as Period);
  });

  // ───────── Orders ─────────
  app.get('/orders', view, async (req) => {
    const q = parse(
      z.object({
        filter: z.enum(['all', 'review', 'failed', 'stuck', 'active']).default('all'),
        q: z.string().optional(),
        period: z.enum(['today', '7d', '30d', 'all']).default('all'),
        limit: z.coerce.number().min(1).max(200).default(50),
        before: z.coerce.number().optional(),
      }),
      req.query,
    );
    const cutoff = new Date(Date.now() - minutes(config.STUCK_AFTER_MINUTES));
    const status: Prisma.OrderWhereInput =
      q.filter === 'review'
        ? { status: 'NEEDS_REVIEW' }
        : q.filter === 'failed'
          ? { status: 'FAILED' }
          : q.filter === 'stuck'
            ? { OR: [{ status: 'NEEDS_REVIEW' }, { status: 'PAYMENT_CONFIRMED', statusChangedAt: { lt: cutoff } }] }
            : q.filter === 'active'
              ? { status: { in: ['AWAITING_PAYMENT', 'PAYMENT_CONFIRMED', 'CRYPTO_SENT', 'PAYOUT_SENT'] } }
              : {};
    const where: Prisma.OrderWhereInput = {
      AND: [status, orderSearch(q.q), q.period === 'all' ? {} : { createdAt: { gte: periodStart(q.period) } }, q.before ? { number: { lt: q.before } } : {}],
    };
    const rows = await prisma.order.findMany({ where, include: { partner: true, user: { select: { email: true } } }, orderBy: { number: 'desc' }, take: q.limit });
    return {
      orders: rows.map((o) => ({ ...serializeOrder(o), userEmail: o.user.email, number: o.number })),
      nextBefore: rows.length === q.limit ? rows[rows.length - 1]!.number : null,
    };
  });

  app.get('/orders/summary', view, async () => {
    const [today, recentAlerts, partners] = await Promise.all([
      orderKpis(startOfDay()),
      prisma.complianceAlert.findMany({ where: { status: { in: ['OPEN', 'ESCALATED'] } }, orderBy: { createdAt: 'desc' }, take: 3 }),
      prisma.partner.findMany({ orderBy: { weight: 'desc' } }),
    ]);
    const { successRates } = await import('../../services/quotes.ts');
    const rates = await successRates();
    return {
      today,
      partners: partners.map((p) => ({ id: p.id, name: p.name, enabled: p.enabled, successRate: rates[p.id] ?? p.baselineSuccess })),
      alerts: recentAlerts.map((a) => ({ id: a.id, title: a.title, subject: a.subject, severity: a.severity })),
    };
  });

  app.get<{ Params: { id: string } }>('/orders/:id', view, async (req) => {
    const o = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { user: true, notes: { orderBy: { createdAt: 'asc' } } },
    });
    if (!o) throw notFound('Order');
    const [ordersCount, sanctions] = await Promise.all([
      prisma.order.count({ where: { userId: o.userId } }),
      prisma.complianceAlert.findFirst({ where: { userId: o.userId, kind: 'Sanctions', status: { in: ['OPEN', 'ESCALATED'] } } }),
    ]);
    const paid = !['CREATED', 'AWAITING_PAYMENT', 'CANCELLED'].includes(o.status) && o.status !== 'FAILED';
    return {
      order: await getOrder(o.id),
      customer: {
        id: o.user.id,
        handle: o.user.email.split('@')[0],
        name: o.user.name,
        email: o.user.email,
        country: countryName(o.user.country),
        kyc: KYC_LABEL[o.user.kycStatus],
        kycStatus: o.user.kycStatus,
        twoFactor: o.user.totpEnabled,
        orders: ordersCount,
        status: o.user.status,
      },
      checks: [
        { k: 'Payment KYC (partner)', v: paid ? 'Passed' : o.status === 'FAILED' ? 'Not completed' : 'Pending', tone: paid ? 'success' : 'muted' },
        { k: 'Sanctions screening', v: sanctions ? 'Possible match' : 'Clear', tone: sanctions ? 'warn' : 'success' },
        {
          k: 'Wallet screening',
          v: o.side === 'SELL' ? 'Not needed' : o.destinationType === 'inapp' ? 'In-app wallet' : o.status === 'COMPLETED' ? 'Clear' : 'Runs on arrival',
          tone: o.status === 'COMPLETED' ? 'success' : 'muted',
        },
      ],
      notes: o.notes.map((n) => ({ id: n.id, author: n.authorName, body: n.body, at: n.createdAt.toISOString() })),
    };
  });

  app.post<{ Params: { id: string } }>('/orders/:id/recheck', { preHandler: requireStaff('orders.resolve') }, async (req) => recheckOrder(staffActor(req), req.params.id));

  app.post<{ Params: { id: string } }>('/orders/:id/resolve', { preHandler: requireStaff('orders.resolve') }, async (req) => {
    const { note } = parse(z.object({ note: z.string().max(500).optional() }), req.body);
    return { order: await resolveOrder(staffActor(req), req.params.id, note) };
  });

  app.post<{ Params: { id: string } }>('/orders/:id/notes', view, async (req) => {
    const { body } = parse(z.object({ body: z.string().trim().min(1).max(2000) }), req.body);
    const o = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!o) throw notFound('Order');
    const n = await prisma.note.create({ data: { orderId: o.id, authorId: req.staff!.id, authorName: req.staff!.name, body } });
    const note = { id: n.id, author: n.authorName, body: n.body, at: n.createdAt.toISOString() };
    hub.toStaff('order.note', { orderId: o.id, note });
    return { note };
  });

  // ───────── Users ─────────
  app.get('/users', view, async (req) => {
    const q = parse(
      z.object({
        filter: z.enum(['all', 'pending', 'no2fa', 'frozen']).default('all'),
        q: z.string().optional(),
        page: z.coerce.number().min(1).default(1),
        pageSize: z.coerce.number().min(1).max(100).default(25),
      }),
      req.query,
    );
    const where: Prisma.UserWhereInput = {
      ...(q.filter === 'pending' ? { kycStatus: 'PENDING' } : q.filter === 'no2fa' ? { totpEnabled: false } : q.filter === 'frozen' ? { status: 'FROZEN' } : {}),
      ...(q.q?.trim()
        ? { OR: [{ email: { contains: q.q.trim(), mode: 'insensitive' } }, { name: { contains: q.q.trim(), mode: 'insensitive' } }, { id: q.q.trim() }] }
        : {}),
    };
    const [rows, total, all] = await Promise.all([
      prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      prisma.user.count({ where }),
      prisma.user.count(),
    ]);
    const ids = rows.map((u) => u.id);
    const since = new Date(Date.now() - days(30));
    const [counts, volumes] = await Promise.all([
      prisma.order.groupBy({ by: ['userId'], where: { userId: { in: ids } }, _count: true }),
      prisma.order.groupBy({ by: ['userId'], where: { userId: { in: ids }, status: 'COMPLETED', createdAt: { gte: since } }, _sum: { usdValue: true } }),
    ]);
    return {
      users: rows.map((u) => ({
        id: u.id,
        handle: u.email.split('@')[0],
        name: u.name,
        email: u.email,
        country: countryName(u.country),
        kyc: KYC_LABEL[u.kycStatus],
        kycStatus: u.kycStatus,
        twoFactor: u.totpEnabled,
        orders: counts.find((c) => c.userId === u.id)?._count ?? 0,
        volumeUsd: Number(volumes.find((v) => v.userId === u.id)?._sum.usdValue ?? 0).toFixed(2),
        frozen: u.status === 'FROZEN',
        createdAt: u.createdAt.toISOString(),
      })),
      total,
      all,
      page: q.page,
      pageSize: q.pageSize,
    };
  });

  app.get('/users.csv', { preHandler: requireStaff('reports.export') }, async (req, reply) => {
    const rows = await prisma.user.findMany({ orderBy: { createdAt: 'desc' } });
    await audit(staffActor(req), { category: 'access', action: 'report.export', target: 'Users', change: `${rows.length} rows` });
    reply.header('content-type', 'text/csv').header('content-disposition', 'attachment; filename="users.csv"');
    return csv(
      ['id', 'name', 'email', 'country', 'kyc', 'two_factor', 'status', 'joined'],
      rows.map((u) => [u.id, u.name, u.email, countryName(u.country), KYC_LABEL[u.kycStatus], u.totpEnabled ? 'on' : 'off', u.status.toLowerCase(), u.createdAt.toISOString()]),
    );
  });

  app.get<{ Params: { id: string } }>('/users/:id', view, async (req) => {
    const u = await findUser(req.params.id);
    if (!u) throw notFound('User');
    const since = startOfDay();
    const [balances, orders, sessions, addresses, transfers, buy, sell, out, notes, check, profiles, wallets] = await Promise.all([
      prisma.balance.findMany({ where: { userId: u.id } }),
      prisma.order.findMany({ where: { userId: u.id }, include: { partner: true }, orderBy: { createdAt: 'desc' }, take: 25 }),
      prisma.session.findMany({ where: { userId: u.id, revokedAt: null, expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: 'desc' } }),
      prisma.addressBookEntry.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'asc' } }),
      prisma.transfer.findMany({ where: { userId: u.id }, include: { addressBook: true }, orderBy: { createdAt: 'desc' }, take: 25 }),
      prisma.order.aggregate({ where: { userId: u.id, side: 'BUY', createdAt: { gte: since }, status: { notIn: ['FAILED', 'CANCELLED', 'REFUNDED'] } }, _sum: { usdValue: true } }),
      prisma.order.aggregate({ where: { userId: u.id, side: 'SELL', createdAt: { gte: since }, status: { notIn: ['FAILED', 'CANCELLED', 'REFUNDED'] } }, _sum: { usdValue: true } }),
      prisma.transfer.aggregate({ where: { userId: u.id, direction: 'OUT', createdAt: { gte: since }, status: { notIn: ['REJECTED', 'FAILED'] } }, _sum: { usdValue: true } }),
      prisma.note.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'desc' } }),
      prisma.kycCheck.findFirst({ where: { userId: u.id }, orderBy: { createdAt: 'desc' } }),
      prisma.profile.findMany({ where: { userId: u.id }, orderBy: { type: 'asc' } }),
      prisma.wallet.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'asc' } }),
    ]);
    // Totals across the user's profiles.
    const bal: Record<string, Dec> = {};
    for (const b of balances) bal[b.asset] = (bal[b.asset] ?? D(0)).add(b.amount);
    return {
      user: { ...serializeUser(u), handle: u.email.split('@')[0], kyc: KYC_LABEL[u.kycStatus] },
      kyc: { level: KYC_LABEL[u.kycStatus], vendor: u.kycVendor, document: u.kycDocument, reviewedAt: u.kycReviewedAt?.toISOString() ?? null, reason: check?.reason ?? null },
      limits: [
        { key: 'buyDaily', label: 'Daily buy', used: Number(buy._sum.usdValue ?? 0).toFixed(2), limit: u.limitBuyDaily.toFixed(2) },
        { key: 'sellDaily', label: 'Daily sell', used: Number(sell._sum.usdValue ?? 0).toFixed(2), limit: u.limitSellDaily.toFixed(2) },
        { key: 'withdrawDaily', label: 'Daily withdrawal', used: Number(out._sum.usdValue ?? 0).toFixed(2), limit: u.limitWithdrawDaily.toFixed(2) },
      ],
      balances: ASSETS.filter((a) => bal[a.code] || ['USDT_TRC20', 'USDC_ERC20', 'BTC'].includes(a.code)).map((a) => ({
        asset: a.code,
        label: a.label,
        amount: (bal[a.code] ?? 0).toFixed(a.decimals),
      })),
      profiles: profiles.map((p) => ({
        ...serializeProfile(p),
        custodyAccountId: p.custodyAccountId,
        balances: balances
          .filter((b) => b.profileId === p.id && !b.amount.isZero())
          .map((b) => ({ asset: b.asset, label: assetInfo(b.asset).label, amount: b.amount.toFixed(assetInfo(b.asset).decimals) })),
        wallets: wallets
          .filter((w) => w.profileId === p.id)
          .map((w) => ({ id: w.id, asset: w.asset, label: w.label, assetLabel: assetInfo(w.asset).label, address: w.address, context: w.provider, createdAt: w.createdAt.toISOString() })),
      })),
      orders: orders.map(serializeOrder),
      transfers: transfers.map(serializeTransfer),
      sessions: sessions.map((s) => ({ id: s.id, deviceName: s.deviceName, ip: s.ip, location: s.location, lastSeenAt: s.lastSeenAt.toISOString() })),
      addresses: addresses.map((a) => ({ id: a.id, label: a.label, network: a.network, address: a.address, short: shortAddress(a.address), unlocksAt: a.unlocksAt.toISOString() })),
      notes: notes.map((n) => ({ id: n.id, author: n.authorName, body: n.body, at: n.createdAt.toISOString() })),
    };
  });

  const freeze = { preHandler: requireStaff('users.freeze') };

  app.post<{ Params: { id: string } }>('/users/:id/freeze', freeze, async (req) => {
    const { reason } = parse(z.object({ reason: z.string().max(500).optional() }), req.body);
    const u = await findUser(req.params.id);
    if (!u) throw notFound('User');
    if (u.status === 'FROZEN') return { user: serializeUser(u) };
    const updated = await prisma.user.update({ where: { id: u.id }, data: { status: 'FROZEN' } });
    if (reason) await prisma.note.create({ data: { userId: u.id, authorId: req.staff!.id, authorName: req.staff!.name, body: `Frozen: ${reason}` } });
    await audit(staffActor(req), { category: 'compliance', action: 'user.freeze', target: u.email, change: 'Active → Frozen' });
    await pushUser(u.id);
    return { user: serializeUser(updated) };
  });

  app.post<{ Params: { id: string } }>('/users/:id/unfreeze', freeze, async (req) => {
    const u = await findUser(req.params.id);
    if (!u) throw notFound('User');
    const updated = await prisma.user.update({ where: { id: u.id }, data: { status: 'ACTIVE' } });
    await audit(staffActor(req), { category: 'compliance', action: 'user.unfreeze', target: u.email, change: 'Frozen → Active' });
    await pushUser(u.id);
    return { user: serializeUser(updated) };
  });

  app.post<{ Params: { id: string } }>('/users/:id/reset-2fa', freeze, async (req) => {
    const u = await findUser(req.params.id);
    if (!u) throw notFound('User');
    const updated = await prisma.user.update({
      where: { id: u.id },
      data: { totpEnabled: false, totpSecret: null, totpPendingSecret: null, backupCodeHashes: [], withdrawalsPausedUntil: new Date(Date.now() + days(1)) },
    });
    await audit(staffActor(req), { category: 'access', action: 'user.reset_2fa', target: u.email, change: '2FA on → off · withdrawals paused 24 h' });
    await pushUser(u.id);
    return { user: serializeUser(updated) };
  });

  app.patch<{ Params: { id: string } }>('/users/:id/limits', freeze, async (req) => {
    const body = parse(
      z.object({
        buyDaily: z.coerce.number().min(0).max(1_000_000).optional(),
        sellDaily: z.coerce.number().min(0).max(1_000_000).optional(),
        withdrawDaily: z.coerce.number().min(0).max(1_000_000).optional(),
      }),
      req.body,
    );
    const u = await findUser(req.params.id);
    if (!u) throw notFound('User');
    const updated = await prisma.user.update({
      where: { id: u.id },
      data: { limitBuyDaily: body.buyDaily, limitSellDaily: body.sellDaily, limitWithdrawDaily: body.withdrawDaily },
    });
    const change = [
      body.buyDaily != null && `buy ${u.limitBuyDaily.toFixed(0)} → ${body.buyDaily}`,
      body.sellDaily != null && `sell ${u.limitSellDaily.toFixed(0)} → ${body.sellDaily}`,
      body.withdrawDaily != null && `withdrawal ${u.limitWithdrawDaily.toFixed(0)} → ${body.withdrawDaily}`,
    ]
      .filter(Boolean)
      .join(', ');
    await audit(staffActor(req), { category: 'compliance', action: 'user.limits', target: u.email, change: `Daily ${change} USD` });
    await pushUser(u.id);
    return { user: serializeUser(updated) };
  });

  app.delete<{ Params: { id: string; sid: string } }>('/users/:id/sessions/:sid', freeze, async (req) => {
    const u = await findUser(req.params.id);
    if (!u) throw notFound('User');
    const res = await prisma.session.updateMany({ where: { id: req.params.sid, userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!res.count) throw notFound('Session');
    await audit(staffActor(req), { category: 'access', action: 'user.session_revoke', target: u.email, change: 'Device signed out' });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/users/:id/notes', view, async (req) => {
    const { body } = parse(z.object({ body: z.string().trim().min(1).max(2000) }), req.body);
    const u = await findUser(req.params.id);
    if (!u) throw notFound('User');
    const n = await prisma.note.create({ data: { userId: u.id, authorId: req.staff!.id, authorName: req.staff!.name, body } });
    return { note: { id: n.id, author: n.authorName, body: n.body, at: n.createdAt.toISOString() } };
  });
}
