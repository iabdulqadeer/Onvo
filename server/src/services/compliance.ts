import { prisma, type Severity, type Tx } from '../db.ts';
import { hub } from '../realtime/hub.ts';

export async function raiseAlert(
  a: {
    severity: Severity;
    kind: string;
    title: string;
    description: string;
    subject: string;
    source: string;
    userId?: string;
    orderId?: string;
    transferId?: string;
  },
  db: Tx = prisma,
) {
  const row = await db.complianceAlert.create({ data: a });
  hub.toStaff('alert.created', { id: row.id, severity: row.severity, title: row.title });
  hub.toStaff('stats.changed', { reason: 'alert' });
  return row;
}

export async function isBlockedCountry(code: string) {
  return !!(await prisma.blockedCountry.findUnique({ where: { code } }));
}
