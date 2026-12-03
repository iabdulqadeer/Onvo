import { email, kyc, screening } from '../adapters/index.ts';
import { AML_LABELS } from '../integrations/sumsub/kyc.ts';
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
    if (open) {
      // Hosted checks (Sumsub) give a fresh link so the customer can pick up where they left off.
      if (open.vendor === 'Sumsub' && kyc.vendor === 'Sumsub') {
        const { url } = await kyc.start({ userId, email: user.email, country: user.country, name: user.name });
        return { reference: open.reference, url, status: 'PENDING' as const };
      }
      return { reference: open.reference, status: 'PENDING' as const };
    }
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
      const check = e.userId
        ? await prisma.kycCheck.findFirst({ where: { userId: e.userId, status: 'PENDING' }, orderBy: { createdAt: 'desc' }, include: { user: true } })
        : await prisma.kycCheck.findUnique({ where: { reference: e.reference }, include: { user: true } });
      if (!check || check.status !== 'PENDING') return;

      // Resubmission requested: the check stays open and the customer is told what to fix.
      if (e.status === 'retry') {
        await prisma.kycCheck.update({ where: { id: check.id }, data: { reason: e.reason } });
        await email.send({
          to: check.user.email,
          subject: 'Please resubmit your identity check',
          text: `Hi ${check.user.name},\n\nWe could not complete your identity check: ${e.reason ?? 'some details need another look'}.\nOpen the app and choose Verify identity to try again.`,
        });
        await audit(SYSTEM, { category: 'compliance', action: 'kyc.retry', target: check.user.email, change: e.reason ?? 'Resubmission requested' });
        await pushUser(check.userId);
        return;
      }

      const status = e.status === 'approved' ? (e.level === 2 ? 'LEVEL2' : 'LEVEL1') : 'REJECTED';
      await prisma.$transaction([
        prisma.kycCheck.update({ where: { id: check.id }, data: { status, document: e.document, reason: e.reason, completedAt: new Date() } }),
        prisma.user.update({ where: { id: check.userId }, data: { kycStatus: status, kycDocument: e.document ?? null, kycReviewedAt: new Date() } }),
      ]);
      await audit(SYSTEM, { category: 'compliance', action: 'kyc.result', target: check.user.email, change: `Pending → ${status === 'REJECTED' ? 'Rejected' : `Level ${e.level}`}` });

      // Sanctions, PEP and similar findings go to the compliance queue.
      const aml = (e.labels ?? []).filter((l) => AML_LABELS.includes(l));
      if (aml.length) {
        await raiseAlert({
          severity: 'HIGH',
          kind: 'Sanctions',
          title: `Identity check flagged: ${aml.join(', ')}`,
          description: e.reason ?? 'The identity provider reported an AML finding.',
          subject: check.user.email,
          source: kyc.vendor,
          userId: check.userId,
        });
      } else if (status !== 'REJECTED' && kyc.vendor !== 'Sumsub') {
        // Sumsub screens names as part of the review; other providers get a separate check.
        const s = await screening.screenPerson(check.user.name, check.user.country);
        if (s.match) {
          await raiseAlert({
            severity: 'MEDIUM',
            kind: 'Sanctions',
            title: 'Possible sanctions name match',
            description: s.reason ?? 'The screening provider matched the name. Review before allowing transfers.',
            subject: check.user.email,
            source: screening.vendor,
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
