import { config } from '../../config.ts';
import type { FastifyInstance } from 'fastify';
import { requireStaff } from '../../auth/guards.ts';
import { createSession, refreshSession, revokeSession, signMfa, verifyMfa } from '../../auth/tokens.ts';
import { checkTotp, newTotpSecret } from '../../auth/totp.ts';
import { prisma } from '../../db.ts';
import { hashPassword, passwordProblems, sha256, verifyPassword } from '../../lib/crypto.ts';
import { badRequest, unauthorized } from '../../lib/errors.ts';
import { parse, z } from '../../lib/validate.ts';
import { audit } from '../../services/audit.ts';
import { PERMISSIONS, ROLE_LABEL } from '../../services/permissions.ts';
import { sessionMeta } from '../auth.ts';

const strict = { config: { rateLimit: { max: config.AUTH_RATE_LIMIT, timeWindow: '1 minute' } } };

export async function adminAuthRoutes(app: FastifyInstance) {
  app.post('/login', strict, async (req) => {
    const body = parse(z.object({ email: z.string().trim().toLowerCase(), password: z.string() }), req.body);
    const staff = await prisma.staff.findUnique({ where: { email: body.email } });
    if (!staff || staff.status !== 'ACTIVE' || !staff.passwordHash || !(await verifyPassword(body.password, staff.passwordHash))) {
      await audit(
        { type: 'staff', id: staff?.id, name: staff?.name ?? 'Unknown', ip: req.ip },
        { category: 'access', action: 'staff.login_failed', target: body.email, change: staff && staff.status !== 'ACTIVE' ? 'Account not active' : 'Wrong password' },
      );
      throw unauthorized('Email or password is not right.', 'invalid_credentials');
    }
    const mfaToken = await signMfa(staff.id, 'staff');
    // Two-factor is required for every staff sign-in; first sign-in enrols the authenticator.
    if (!staff.totpSecret) {
      const { secret, otpauthUrl } = newTotpSecret(staff.email);
      return { mfaToken, email: staff.email, setup: { secret, otpauthUrl } };
    }
    return { mfaToken, email: staff.email };
  });

  app.post('/2fa', strict, async (req) => {
    const body = parse(z.object({ mfaToken: z.string(), code: z.string(), setupSecret: z.string().optional() }), req.body);
    const staffId = await verifyMfa(body.mfaToken, 'staff');
    const staff = await prisma.staff.findUniqueOrThrow({ where: { id: staffId } });
    const secret = staff.totpSecret ?? body.setupSecret;
    if (!checkTotp(secret, body.code)) {
      await audit({ type: 'staff', id: staff.id, name: staff.name, ip: req.ip }, { category: 'access', action: 'staff.login_failed', target: staff.email, change: 'Wrong 2FA code' });
      throw badRequest('That code is not right. Codes change every 30 seconds.', 'code_invalid');
    }
    if (!staff.totpSecret) await prisma.staff.update({ where: { id: staff.id }, data: { totpSecret: secret, twoFactorMethod: 'Authenticator' } });
    await prisma.staff.update({ where: { id: staff.id }, data: { lastActiveAt: new Date() } });
    const tokens = await createSession('staff', staff.id, sessionMeta(req));
    await audit({ type: 'staff', id: staff.id, name: staff.name, ip: req.ip }, { category: 'access', action: 'staff.login', target: 'Admin panel', change: '2FA passed' });
    return tokens;
  });

  app.post('/accept-invite', strict, async (req) => {
    const body = parse(z.object({ token: z.string(), password: z.string() }), req.body);
    const staff = await prisma.staff.findUnique({ where: { inviteTokenHash: sha256(body.token) } });
    if (!staff || staff.status !== 'INVITED') throw badRequest('This invite link is not valid any more.', 'invite_invalid');
    const problems = passwordProblems(body.password);
    if (problems.length) throw badRequest(`Password needs: ${problems.join(', ').toLowerCase()}.`, 'weak_password', problems);
    await prisma.staff.update({
      where: { id: staff.id },
      data: { passwordHash: await hashPassword(body.password), status: 'ACTIVE', inviteTokenHash: null },
    });
    await audit({ type: 'staff', id: staff.id, name: staff.name, ip: req.ip }, { category: 'access', action: 'staff.invite_accepted', target: staff.email, change: 'Invited → Active' });
    return { ok: true, email: staff.email };
  });

  app.post('/refresh', async (req) => {
    const { refreshToken } = parse(z.object({ refreshToken: z.string() }), req.body);
    return refreshSession(refreshToken);
  });

  app.post('/logout', { preHandler: requireStaff() }, async (req) => {
    await revokeSession(req.sessionId!);
    await audit({ type: 'staff', id: req.staff!.id, name: req.staff!.name, ip: req.ip }, { category: 'access', action: 'staff.logout', target: 'Admin panel', change: 'Signed out' });
    return { ok: true };
  });

  app.get('/me', { preHandler: requireStaff() }, async (req) => {
    const s = req.staff!;
    return {
      staff: { id: s.id, email: s.email, name: s.name, role: s.role, roleLabel: ROLE_LABEL[s.role] },
      permissions: PERMISSIONS.map((p) => p.id).filter((p) => req.perms!.has(p)),
    };
  });
}
