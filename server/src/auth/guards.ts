import type { FastifyReply, FastifyRequest } from 'fastify';
import { prisma, type Staff, type User } from '../db.ts';
import { forbidden, unauthorized } from '../lib/errors.ts';
import type { Actor } from '../services/audit.ts';
import { permissionsFor, type Permission } from '../services/permissions.ts';
import { STAFF_IDLE_MS, verifyAccess } from './tokens.ts';

declare module 'fastify' {
  interface FastifyRequest {
    user?: User;
    staff?: Staff;
    perms?: Set<string>;
    sessionId?: string;
  }
}

function bearer(req: FastifyRequest) {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) throw unauthorized();
  return h.slice(7);
}

async function liveSession(sid: string) {
  const s = await prisma.session.findUnique({ where: { id: sid } });
  if (!s || s.revokedAt || s.expiresAt < new Date()) throw unauthorized('Your session has ended. Sign in again.', 'session_ended');
  return s;
}

/** Signed-in customer. `verified` (default true) also requires a confirmed email. */
export function requireUser(opts: { verified?: boolean } = {}) {
  const verified = opts.verified ?? true;
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    const c = await verifyAccess(bearer(req));
    if (c.typ !== 'user') throw unauthorized();
    await liveSession(c.sid);
    const user = await prisma.user.findUnique({ where: { id: c.sub } });
    if (!user) throw unauthorized();
    if (verified && !user.emailVerifiedAt) throw forbidden('Verify your email first.', 'email_unverified');
    req.user = user;
    req.sessionId = c.sid;
  };
}

/** Optional customer auth: sets req.user when a valid token is present. */
export async function optionalUser(req: FastifyRequest) {
  if (!req.headers.authorization) return;
  try {
    await requireUser({ verified: false })(req, undefined as never);
  } catch {
    /* anonymous */
  }
}

/** Signed-in staff member with every listed permission. */
export function requireStaff(...needs: Permission[]) {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    const c = await verifyAccess(bearer(req));
    if (c.typ !== 'staff') throw unauthorized();
    const s = await liveSession(c.sid);
    if (Date.now() - s.lastSeenAt.getTime() > STAFF_IDLE_MS) {
      await prisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
      throw unauthorized('Signed out after 30 minutes without activity.', 'session_idle');
    }
    const staff = await prisma.staff.findUnique({ where: { id: c.sub } });
    if (!staff || staff.status !== 'ACTIVE') throw unauthorized('Your staff account is not active.', 'staff_inactive');
    const perms = await permissionsFor(staff.role);
    for (const n of needs) if (!perms.has(n)) throw forbidden(`Your role (${staff.role.toLowerCase()}) cannot do this.`, 'missing_permission');
    // Activity keeps the session alive; write at most once a minute.
    if (Date.now() - s.lastSeenAt.getTime() > 60_000) {
      await prisma.$transaction([
        prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } }),
        prisma.staff.update({ where: { id: staff.id }, data: { lastActiveAt: new Date() } }),
      ]);
    }
    req.staff = staff;
    req.perms = perms;
    req.sessionId = c.sid;
  };
}

export function staffActor(req: FastifyRequest): Actor & { id: string } {
  return { type: 'staff', id: req.staff!.id, name: req.staff!.name, ip: req.ip };
}

export function userActor(req: FastifyRequest): Actor {
  return { type: 'user', id: req.user!.id, name: req.user!.email, ip: req.ip };
}
