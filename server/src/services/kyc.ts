import { kyc, screening } from '../adapters/index.ts';
import { prisma } from '../db.ts';
import { conflict, forbidden } from '../lib/errors.ts';
import { hub } from '../realtime/hub.ts';
import { audit, SYSTEM } from './audit.ts';
import { raiseAlert } from './compliance.ts';
import { serializeUser } from './serialize.ts';

export async function startKyc(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.emailVerifiedAt) throw forbidden('Verify your email first.', 'email_unverified');
  if (user.kycStatus === 'LEVEL2') throw conflict('Your identity is already verified.');
  if (user.kycStatus === 'PENDING') {
    const open = await prisma.kycCheck.findFirst({ where: { userId, status: 'PENDING' }, orderBy: { createdAt: 'desc' } });
    if (open) return { reference: open.reference, status: 'PENDING' as const };
  }
  const { reference, url } = await kyc.start({ userId, email: user.email, country: user.country, name: user.name });
  await prisma.$transaction([
    prisma.kycCheck.create({ data: { userId, vendor: kyc.vendor, reference, status: 'PENDING' } }),
    prisma.user.update({ where: { id: userId }, data: { kycStatus: 'PENDING', kycVendor: kyc.vendor } }),
  ]);
  await pushUser(userId);
  hub.toStaff('stats.changed', { reason: 'kyc' });
  return { reference, url, status: 'PENDING' as const };
}

export async function pushUser(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId } });
  if (!u) return;
  hub.toUser(userId, 'user.updated', serializeUser(u));
  hub.toStaff('user.updated', { id: u.id });
}

export function wireKycEvents() {
  kyc.onEvent(async (e) => {
    try {
      const check = await prisma.kycCheck.findUnique({ where: { reference: e.reference }, include: { user: true } });
      if (!check || check.status !== 'PENDING') return;
      const status = e.status === 'approved' ? (e.level === 2 ? 'LEVEL2' : 'LEVEL1') : 'REJECTED';
      await prisma.$transaction([
        prisma.kycCheck.update({ where: { id: check.id }, data: { status, document: e.document, reason: e.reason, completedAt: new Date() } }),
        prisma.user.update({ where: { id: check.userId }, data: { kycStatus: status, kycDocument: e.document ?? null, kycReviewedAt: new Date() } }),
      ]);
      await audit(SYSTEM, { category: 'compliance', action: 'kyc.result', target: check.user.email, change: `Pending → ${status === 'REJECTED' ? 'Rejected' : `Level ${e.level}`}` });
      if (status !== 'REJECTED') {
        const s = await screening.screenPerson(check.user.name, check.user.country);
        if (s.match) {
          await raiseAlert({
            severity: 'LOW',
            kind: 'Sanctions',
            title: 'Possible name match, auto-cleared',
            description: 'Matched on name only; date of birth and country differ. Confirm the auto-clear.',
            subject: check.user.email,
            source: kyc.vendor,
            userId: check.userId,
          });
        }
      }
      await pushUser(check.userId);
      hub.toStaff('stats.changed', { reason: 'kyc' });
    } catch (err) {
      console.error('[kyc]', err);
    }
  });
}
