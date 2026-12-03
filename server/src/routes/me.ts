import type { FastifyInstance } from 'fastify';
import { requireUser } from '../auth/guards.ts';
import { checkTotp, makeBackupCodes, newTotpSecret } from '../auth/totp.ts';
import { prisma } from '../db.ts';
import { hashPassword, passwordProblems, verifyPassword } from '../lib/crypto.ts';
import { badRequest, conflict, notFound } from '../lib/errors.ts';
import { hours, startOfDay } from '../lib/time.ts';
import { parse, z } from '../lib/validate.ts';
import { hub } from '../realtime/hub.ts';
import { audit } from '../services/audit.ts';
import { pushUser, startKyc } from '../services/kyc.ts';
import { serializeUser } from '../services/serialize.ts';

async function usage(userId: string) {
  const since = startOfDay();
  const [buy, sell, out] = await Promise.all([
    prisma.order.aggregate({ where: { userId, side: 'BUY', createdAt: { gte: since }, status: { notIn: ['FAILED', 'CANCELLED', 'REFUNDED'] } }, _sum: { usdValue: true } }),
    prisma.order.aggregate({ where: { userId, side: 'SELL', createdAt: { gte: since }, status: { notIn: ['FAILED', 'CANCELLED', 'REFUNDED'] } }, _sum: { usdValue: true } }),
    prisma.transfer.aggregate({ where: { userId, direction: 'OUT', createdAt: { gte: since }, status: { notIn: ['REJECTED', 'FAILED'] } }, _sum: { usdValue: true } }),
  ]);
  return {
    buyToday: Number(buy._sum.usdValue ?? 0).toFixed(2),
    sellToday: Number(sell._sum.usdValue ?? 0).toFixed(2),
    withdrawToday: Number(out._sum.usdValue ?? 0).toFixed(2),
  };
}

export async function meRoutes(app: FastifyInstance) {
  const auth = { preHandler: requireUser({ verified: false }) };
  const verified = { preHandler: requireUser() };

  app.get('/', auth, async (req) => {
    const u = req.user!;
    const [sessions, addresses] = await Promise.all([
      prisma.session.count({ where: { userId: u.id, revokedAt: null, expiresAt: { gt: new Date() } } }),
      prisma.addressBookEntry.count({ where: { userId: u.id } }),
    ]);
    return { user: serializeUser(u), usage: await usage(u.id), counts: { sessions, addresses } };
  });

  app.patch('/', auth, async (req) => {
    const body = parse(z.object({ name: z.string().trim().max(80).optional(), faceIdEnabled: z.boolean().optional() }), req.body);
    const u = await prisma.user.update({ where: { id: req.user!.id }, data: body });
    await pushUser(u.id);
    return { user: serializeUser(u) };
  });

  app.post('/password', verified, async (req) => {
    const body = parse(z.object({ current: z.string(), next: z.string() }), req.body);
    if (!(await verifyPassword(body.current, req.user!.passwordHash))) throw badRequest('Your current password is not right.', 'invalid_credentials');
    const problems = passwordProblems(body.next);
    if (problems.length) throw badRequest(`Password needs: ${problems.join(', ').toLowerCase()}.`, 'weak_password', problems);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: req.user!.id },
        data: { passwordHash: await hashPassword(body.next), withdrawalsPausedUntil: new Date(Date.now() + hours(24)) },
      }),
      prisma.session.updateMany({ where: { userId: req.user!.id, revokedAt: null, id: { not: req.sessionId } }, data: { revokedAt: new Date() } }),
    ]);
    return { ok: true };
  });

  // ── 2FA ──
  app.post('/2fa/setup', auth, async (req) => {
    const u = req.user!;
    if (u.totpEnabled) throw conflict('2FA is already on.');
    const { secret, otpauthUrl } = newTotpSecret(u.email);
    await prisma.user.update({ where: { id: u.id }, data: { totpPendingSecret: secret } });
    return { secret, otpauthUrl };
  });

  app.post('/2fa/enable', auth, async (req) => {
    const { code } = parse(z.object({ code: z.string() }), req.body);
    const u = req.user!;
    if (u.totpEnabled) throw conflict('2FA is already on.');
    if (!checkTotp(u.totpPendingSecret, code)) throw badRequest('That code is not right. Codes change every 30 seconds.', 'code_invalid');
    const { codes, hashes } = await makeBackupCodes();
    const updated = await prisma.user.update({
      where: { id: u.id },
      data: { totpSecret: u.totpPendingSecret, totpPendingSecret: null, totpEnabled: true, backupCodeHashes: hashes },
    });
    await pushUser(u.id);
    return { user: serializeUser(updated), backupCodes: codes };
  });

  app.post('/2fa/disable', verified, async (req) => {
    const { code } = parse(z.object({ code: z.string() }), req.body);
    const u = req.user!;
    if (!u.totpEnabled) throw conflict('2FA is already off.');
    if (!checkTotp(u.totpSecret, code)) throw badRequest('That code is not right.', 'code_invalid');
    const updated = await prisma.user.update({
      where: { id: u.id },
      data: { totpEnabled: false, totpSecret: null, backupCodeHashes: [], withdrawalsPausedUntil: new Date(Date.now() + hours(24)) },
    });
    await pushUser(u.id);
    return { user: serializeUser(updated) };
  });

  // ── Sessions ──
  app.get('/sessions', auth, async (req) => {
    const rows = await prisma.session.findMany({
      where: { userId: req.user!.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: 'desc' },
    });
    return {
      sessions: rows.map((s) => ({
        id: s.id,
        deviceName: s.deviceName,
        ip: s.ip,
        lastSeenAt: s.lastSeenAt.toISOString(),
        current: s.id === req.sessionId,
      })),
    };
  });

  app.delete<{ Params: { id: string } }>('/sessions/:id', auth, async (req) => {
    const s = await prisma.session.findFirst({ where: { id: req.params.id, userId: req.user!.id } });
    if (!s) throw notFound('Session');
    await prisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
    return { ok: true };
  });

  // ── KYC ──
  app.post('/kyc', verified, async (req) => startKyc(req.user!.id));

  // ── Payout accounts (sell) ──
  app.get('/payout-accounts', auth, async (req) => {
    const rows = await prisma.payoutAccount.findMany({ where: { userId: req.user!.id }, orderBy: { label: 'asc' } });
    return { accounts: rows };
  });

  app.post('/payout-accounts', verified, async (req) => {
    const body = parse(
      z.object({
        method: z.enum(['bank', 'card']),
        label: z.string().trim().min(1).max(40),
        number: z.string().trim().min(4).max(34),
        currency: z.string().length(3).toUpperCase(),
      }),
      req.body,
    );
    const acct = await prisma.payoutAccount.create({
      data: {
        userId: req.user!.id,
        method: body.method,
        label: body.label,
        detail: `${body.method === 'bank' ? `${body.currency} account` : 'Card'} ···· ${body.number.replace(/\s/g, '').slice(-4)}`,
        currency: body.currency,
      },
    });
    await audit({ type: 'user', id: req.user!.id, name: req.user!.email, ip: req.ip }, { category: 'wallet', action: 'payout.add', target: req.user!.email, change: acct.detail });
    hub.toUser(req.user!.id, 'payout.updated', {});
    return { account: acct };
  });
}
