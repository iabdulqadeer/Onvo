import { jwtVerify, SignJWT } from 'jose';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { randomToken, sha256 } from '../lib/crypto.ts';
import { unauthorized } from '../lib/errors.ts';
import { days, minutes } from '../lib/time.ts';

const key = new TextEncoder().encode(config.JWT_SECRET);

export type Principal = 'user' | 'staff';

export interface AccessClaims {
  sub: string;
  typ: Principal;
  sid: string;
}

export const ACCESS_TTL_S = 15 * 60;
/** Staff sessions end after 30 minutes without activity. */
export const STAFF_IDLE_MS = minutes(30);
const REFRESH_TTL = { user: days(30), staff: days(1) };

export async function signAccess(c: AccessClaims) {
  return new SignJWT({ typ: c.typ, sid: c.sid })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(c.sub)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_S}s`)
    .sign(key);
}

export async function verifyAccess(token: string): Promise<AccessClaims> {
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
    if ((payload.typ !== 'user' && payload.typ !== 'staff') || typeof payload.sid !== 'string' || !payload.sub) throw new Error('bad claims');
    return { sub: payload.sub, typ: payload.typ, sid: payload.sid };
  } catch {
    throw unauthorized('Your session has expired. Sign in again.', 'token_invalid');
  }
}

/** Short-lived token proving the password step passed; exchanged for a session after 2FA. */
export async function signMfa(sub: string, typ: Principal) {
  return new SignJWT({ typ: `${typ}_mfa` }).setProtectedHeader({ alg: 'HS256' }).setSubject(sub).setIssuedAt().setExpirationTime('5m').sign(key);
}

export async function verifyMfa(token: string, typ: Principal) {
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'] });
    if (payload.typ !== `${typ}_mfa` || !payload.sub) throw new Error();
    return payload.sub;
  } catch {
    throw unauthorized('This sign-in attempt expired. Start again.', 'mfa_expired');
  }
}

export interface SessionMeta {
  deviceName?: string;
  ip?: string;
}

export async function createSession(typ: Principal, id: string, meta: SessionMeta) {
  const refreshToken = randomToken();
  const s = await prisma.session.create({
    data: {
      userId: typ === 'user' ? id : null,
      staffId: typ === 'staff' ? id : null,
      refreshHash: sha256(refreshToken),
      deviceName: meta.deviceName?.slice(0, 80) || 'Unknown device',
      ip: meta.ip ?? '',
      expiresAt: new Date(Date.now() + REFRESH_TTL[typ]),
    },
  });
  return { accessToken: await signAccess({ sub: id, typ, sid: s.id }), refreshToken, expiresIn: ACCESS_TTL_S, sessionId: s.id };
}

/** Rotate a refresh token. The old token stops working. */
export async function refreshSession(refreshToken: string) {
  const s = await prisma.session.findUnique({ where: { refreshHash: sha256(refreshToken) } });
  if (!s || s.revokedAt || s.expiresAt < new Date()) throw unauthorized('Your session has ended. Sign in again.', 'session_ended');
  if (s.staffId && Date.now() - s.lastSeenAt.getTime() > STAFF_IDLE_MS) {
    await prisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
    throw unauthorized('Signed out after 30 minutes without activity.', 'session_idle');
  }
  const next = randomToken();
  await prisma.session.update({ where: { id: s.id }, data: { refreshHash: sha256(next), lastSeenAt: new Date() } });
  const typ: Principal = s.staffId ? 'staff' : 'user';
  const sub = (s.staffId ?? s.userId)!;
  return { accessToken: await signAccess({ sub, typ, sid: s.id }), refreshToken: next, expiresIn: ACCESS_TTL_S, sessionId: s.id };
}

export async function revokeSession(id: string) {
  await prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
}
