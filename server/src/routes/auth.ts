import { config } from '../config.ts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireUser } from '../auth/guards.ts';
import { createSession, refreshSession, revokeSession, signMfa, verifyMfa } from '../auth/tokens.ts';
import { checkTotp, matchBackupCode } from '../auth/totp.ts';
import { prisma } from '../db.ts';
import { hashPassword, passwordProblems, verifyPassword } from '../lib/crypto.ts';
import { COUNTRIES } from '../lib/countries.ts';
import { ApiError, badRequest, conflict, forbidden, unauthorized } from '../lib/errors.ts';
import { hours } from '../lib/time.ts';
import { parse, z } from '../lib/validate.ts';
import { hub } from '../realtime/hub.ts';
import { audit } from '../services/audit.ts';
import { isBlockedCountry, raiseAlert } from '../services/compliance.ts';
import { consumeCode, sendCode } from '../services/email-codes.ts';
import { serializeUser } from '../services/serialize.ts';

const email = z.string().trim().toLowerCase().email('Enter a valid email address.');
const password = z.string().min(1, 'Enter your password.');

export const sessionMeta = (req: FastifyRequest) => ({
  deviceName: (req.headers['x-device-name'] as string | undefined) ?? (req.headers['user-agent'] ?? '').slice(0, 80),
  ip: req.ip,
});

const strict = { config: { rateLimit: { max: config.AUTH_RATE_LIMIT, timeWindow: '1 minute' } } };

export async function authRoutes(app: FastifyInstance) {
  app.post('/signup', strict, async (req) => {
    const body = parse(
      z.object({
        email,
        password: z.string(),
        country: z.string().length(2).toUpperCase(),
        name: z.string().trim().max(80).optional(),
        acceptTerms: z.literal(true, { error: 'Accept the Terms and Privacy Policy to continue.' }),
      }),
      req.body,
    );
    if (!COUNTRIES[body.country]) throw badRequest('Select your country of residence.', 'country_invalid');
    if (await isBlockedCountry(body.country)) {
      await raiseAlert({
        severity: 'LOW',
        kind: 'Sign-up',
        title: 'Sign-up from blocked country',
        description: 'Stopped at registration.',
        subject: body.email,
        source: 'Internal rule',
      });
      throw forbidden('The service is not available in your country.', 'country_blocked');
    }
    const problems = passwordProblems(body.password);
    if (problems.length) throw badRequest(`Password needs: ${problems.join(', ').toLowerCase()}.`, 'weak_password', problems);
    if (await prisma.user.findUnique({ where: { email: body.email } })) throw conflict('An account with this email already exists. Log in instead.', 'email_taken');

    const user = await prisma.user.create({
      data: { email: body.email, passwordHash: await hashPassword(body.password), country: body.country, name: body.name ?? '' },
    });
    const devCode = await sendCode(user.email, 'VERIFY_EMAIL');
    const tokens = await createSession('user', user.id, sessionMeta(req));
    hub.toStaff('stats.changed', { reason: 'signup' });
    return { user: serializeUser(user), ...tokens, devCode };
  });

  app.post('/verify-email', { preHandler: requireUser({ verified: false }) }, async (req) => {
    const { code } = parse(z.object({ code: z.string().min(6) }), req.body);
    const user = req.user!;
    if (user.emailVerifiedAt) return { user: serializeUser(user) };
    await consumeCode(user.email, 'VERIFY_EMAIL', code);
    const updated = await prisma.user.update({
      where: { id: user.id },
      // Email confirmed: Level 1 lets external-wallet orders through with the partner's own checks.
      data: { emailVerifiedAt: new Date() },
    });
    return { user: serializeUser(updated) };
  });

  app.post('/verify-email/resend', { preHandler: requireUser({ verified: false }), ...strict }, async (req) => {
    if (req.user!.emailVerifiedAt) throw conflict('Your email is already verified.');
    const devCode = await sendCode(req.user!.email, 'VERIFY_EMAIL');
    return { sent: true, devCode };
  });

  app.post('/login', strict, async (req) => {
    const body = parse(z.object({ email, password }), req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
      throw unauthorized('Email or password is not right.', 'invalid_credentials');
    }
    if (await isBlockedCountry(user.country)) throw forbidden('The service is not available in your country.', 'country_blocked');
    if (user.totpEnabled) return { mfaRequired: true, mfaToken: await signMfa(user.id, 'user') };
    const tokens = await createSession('user', user.id, sessionMeta(req));
    return { mfaRequired: false, user: serializeUser(user), ...tokens };
  });

  app.post('/login/2fa', strict, async (req) => {
    const body = parse(z.object({ mfaToken: z.string(), code: z.string().optional(), backupCode: z.string().optional() }), req.body);
    const userId = await verifyMfa(body.mfaToken, 'user');
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (body.backupCode) {
      const i = await matchBackupCode(user.backupCodeHashes, body.backupCode);
      if (i < 0) throw badRequest('That backup code is not right or was already used.', 'code_invalid');
      await prisma.user.update({ where: { id: userId }, data: { backupCodeHashes: user.backupCodeHashes.filter((_, j) => j !== i) } });
    } else if (!checkTotp(user.totpSecret, body.code ?? '')) {
      throw badRequest('That code is not right. Codes change every 30 seconds.', 'code_invalid');
    }
    const tokens = await createSession('user', user.id, sessionMeta(req));
    return { user: serializeUser(user), ...tokens };
  });

  app.post('/refresh', async (req) => {
    const { refreshToken } = parse(z.object({ refreshToken: z.string() }), req.body);
    return refreshSession(refreshToken);
  });

  app.post('/logout', { preHandler: requireUser({ verified: false }) }, async (req) => {
    await revokeSession(req.sessionId!);
    return { ok: true };
  });

  app.post('/forgot', strict, async (req) => {
    const body = parse(z.object({ email }), req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email } });
    let devCode: string | undefined;
    if (user) {
      try {
        devCode = await sendCode(user.email, 'RESET_PASSWORD');
      } catch (err) {
        if (!(err instanceof ApiError && err.code === 'resend_cooldown')) throw err;
      }
    }
    // Same answer whether or not the account exists.
    return { sent: true, devCode };
  });

  app.post('/reset', strict, async (req) => {
    const body = parse(z.object({ email, code: z.string(), password: z.string() }), req.body);
    const problems = passwordProblems(body.password);
    if (problems.length) throw badRequest(`Password needs: ${problems.join(', ').toLowerCase()}.`, 'weak_password', problems);
    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user) throw badRequest('This code has expired. Ask for a new one.', 'code_expired');
    await consumeCode(user.email, 'RESET_PASSWORD', body.code);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: await hashPassword(body.password), withdrawalsPausedUntil: new Date(Date.now() + hours(24)) },
      }),
      // All other devices are signed out.
      prisma.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    hub.close(`user:${user.id}`);
    await audit({ type: 'user', id: user.id, name: user.email, ip: req.ip }, { category: 'access', action: 'user.password_reset', target: user.email, change: 'Password reset · withdrawals paused 24 h' });
    return { ok: true };
  });
}
