import type { FastifyInstance } from 'fastify';
import { requireStaff, staffActor } from '../../auth/guards.ts';
import { prisma, type AlertStatus } from '../../db.ts';
import { COUNTRIES, countryName } from '../../lib/countries.ts';
import { badRequest, conflict, notFound } from '../../lib/errors.ts';
import { parse, z } from '../../lib/validate.ts';
import { hub } from '../../realtime/hub.ts';
import { audit } from '../../services/audit.ts';
import { pushUser } from '../../services/kyc.ts';
import { csv } from './csv.ts';
import { screening } from '../../adapters/index.ts';
import { getSetting, setSetting } from '../../services/settings.ts';

export async function adminComplianceRoutes(app: FastifyInstance) {
  const view = { preHandler: requireStaff('orders.view') };
  const clear = { preHandler: requireStaff('compliance.clear') };

  app.get('/compliance', view, async () => {
    const [alerts, blocked, travel] = await Promise.all([
      prisma.complianceAlert.findMany({
        where: { status: { in: ['OPEN', 'ESCALATED'] } },
        include: { assignee: true },
        orderBy: [{ createdAt: 'desc' }],
      }),
      prisma.blockedCountry.findMany({ orderBy: { name: 'asc' } }),
      prisma.travelRuleMessage.findMany({ orderBy: { createdAt: 'desc' }, take: 10 }),
    ]);
    const screeningSettings = await getSetting('screening');
    const rank = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    alerts.sort((a, b) => rank[a.severity] - rank[b.severity] || b.createdAt.getTime() - a.createdAt.getTime());
    return {
      alerts: alerts.map((a) => ({
        id: a.id,
        ref: `A-${a.number}`,
        severity: a.severity,
        kind: a.kind,
        title: a.title,
        description: a.description,
        subject: a.subject,
        source: a.source,
        status: a.status,
        owner: a.assignee?.name ?? (a.source === 'System' ? 'System' : 'Unassigned'),
        assigneeId: a.assigneeId,
        userId: a.userId,
        transferId: a.transferId,
        createdAt: a.createdAt.toISOString(),
      })),
      blocked: blocked.map((b) => ({ code: b.code, name: b.name })),
      blockedAddresses: screeningSettings.blockedAddresses,
      screeningVendor: screening.vendor,
      travel: travel.map((t) => ({ id: t.id, ref: t.ref, direction: t.direction, counterparty: t.counterparty, status: t.status, at: t.createdAt.toISOString() })),
    };
  });

  async function decide(id: string, status: AlertStatus, staff: ReturnType<typeof staffActor>, note: string, action: string, change: string) {
    const a = await prisma.complianceAlert.findUnique({ where: { id } });
    if (!a) throw notFound('Alert');
    if (a.status === 'CLEARED' || a.status === 'REPORTED') throw conflict('This alert is already closed.');
    const closed = status === 'CLEARED' || status === 'REPORTED';
    const updated = await prisma.complianceAlert.update({
      where: { id },
      data: { status, caseNote: note, closedAt: closed ? new Date() : null, assigneeId: a.assigneeId ?? staff.id },
    });
    await audit(staff, { category: 'compliance', action, target: `Alert A-${a.number}`, change });
    hub.toStaff('alert.updated', { id });
    hub.toStaff('stats.changed', { reason: 'alert' });
    return updated;
  }

  const noteBody = z.object({ note: z.string().trim().min(3, 'A case note is required to close an alert.').max(2000) });

  app.post<{ Params: { id: string } }>('/alerts/:id/clear', clear, async (req) => {
    const { note } = parse(noteBody, req.body);
    return { alert: await decide(req.params.id, 'CLEARED', staffActor(req), note, 'alert.clear', 'Open → Cleared') };
  });

  app.post<{ Params: { id: string } }>('/alerts/:id/escalate', clear, async (req) => {
    const { note } = parse(z.object({ note: z.string().max(2000).default('') }), req.body);
    return { alert: await decide(req.params.id, 'ESCALATED', staffActor(req), note, 'alert.escalate', 'Open → Escalated') };
  });

  app.post<{ Params: { id: string } }>('/alerts/:id/report', clear, async (req) => {
    const { note } = parse(noteBody, req.body);
    return { alert: await decide(req.params.id, 'REPORTED', staffActor(req), note, 'alert.report', 'Report prepared for the regulator') };
  });

  app.post<{ Params: { id: string } }>('/alerts/:id/assign', view, async (req) => {
    const a = await prisma.complianceAlert.update({ where: { id: req.params.id }, data: { assigneeId: req.staff!.id } }).catch(() => null);
    if (!a) throw notFound('Alert');
    hub.toStaff('alert.updated', { id: a.id });
    return { alert: a };
  });

  /** Freeze the user an alert is about. */
  app.post<{ Params: { id: string } }>('/alerts/:id/freeze-user', { preHandler: requireStaff('users.freeze') }, async (req) => {
    const a = await prisma.complianceAlert.findUnique({ where: { id: req.params.id }, include: { user: true } });
    if (!a) throw notFound('Alert');
    if (!a.user) throw badRequest('This alert is not linked to a user.');
    await prisma.user.update({ where: { id: a.user.id }, data: { status: 'FROZEN' } });
    await audit(staffActor(req), { category: 'compliance', action: 'user.freeze', target: a.user.email, change: `Active → Frozen (alert A-${a.number})` });
    await pushUser(a.user.id);
    hub.toStaff('alert.updated', { id: a.id });
    return { ok: true };
  });

  /** Wallet addresses nobody may deliver to or withdraw to (sanctions lists, fraud reports). */
  app.put('/blocked-addresses', clear, async (req) => {
    const { entries } = parse(
      z.object({ entries: z.array(z.object({ address: z.string().trim().min(10).max(120), reason: z.string().trim().min(2).max(200) })).max(5000) }),
      req.body,
    );
    const seen = new Set<string>();
    const clean = entries.filter((e) => {
      const k = e.address.startsWith('0x') ? e.address.toLowerCase() : e.address;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    const before = (await getSetting('screening')).blockedAddresses;
    await setSetting('screening', { blockedAddresses: clean });
    await audit(staffActor(req), {
      category: 'compliance',
      action: 'blocked_addresses.update',
      target: 'Blocked addresses',
      change: `${before.length} → ${clean.length} addresses`,
    });
    hub.toStaff('compliance.updated', {});
    return { blockedAddresses: clean };
  });

  app.put('/blocked-countries', clear, async (req) => {
    const { codes } = parse(z.object({ codes: z.array(z.string().length(2).toUpperCase()).max(100) }), req.body);
    const unknown = codes.filter((c) => !COUNTRIES[c]);
    if (unknown.length) throw badRequest(`Unknown country codes: ${unknown.join(', ')}`);
    const before = await prisma.blockedCountry.findMany();
    await prisma.$transaction([
      prisma.blockedCountry.deleteMany({ where: { code: { notIn: codes } } }),
      ...codes.map((code) => prisma.blockedCountry.upsert({ where: { code }, create: { code, name: countryName(code) }, update: {} })),
    ]);
    const added = codes.filter((c) => !before.some((b) => b.code === c)).map(countryName);
    const removed = before.filter((b) => !codes.includes(b.code)).map((b) => b.name);
    await audit(staffActor(req), {
      category: 'compliance',
      action: 'blocked_countries.update',
      target: 'Blocked countries',
      change: [added.length && `Added ${added.join(', ')}`, removed.length && `Removed ${removed.join(', ')}`].filter(Boolean).join('; ') || 'No change',
    });
    hub.toStaff('compliance.updated', {});
    return { blocked: codes.map((code) => ({ code, name: countryName(code) })) };
  });

  app.get('/compliance/export', { preHandler: requireStaff('reports.export') }, async (req, reply) => {
    const rows = await prisma.complianceAlert.findMany({ orderBy: { createdAt: 'desc' }, include: { assignee: true } });
    await audit(staffActor(req), { category: 'compliance', action: 'report.export', target: 'Compliance alerts', change: `${rows.length} rows` });
    reply.header('content-type', 'text/csv').header('content-disposition', 'attachment; filename="compliance-alerts.csv"');
    return csv(
      ['ref', 'opened', 'severity', 'kind', 'title', 'subject', 'source', 'status', 'owner', 'case_note', 'closed'],
      rows.map((a) => [
        `A-${a.number}`,
        a.createdAt.toISOString(),
        a.severity.toLowerCase(),
        a.kind,
        a.title,
        a.subject,
        a.source,
        a.status.toLowerCase(),
        a.assignee?.name ?? '',
        a.caseNote ?? '',
        a.closedAt?.toISOString() ?? '',
      ]),
    );
  });
}
