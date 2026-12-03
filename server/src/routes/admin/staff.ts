import type { FastifyInstance } from 'fastify';
import { email as mailer } from '../../adapters/index.ts';
import { requireStaff, staffActor } from '../../auth/guards.ts';
import { config } from '../../config.ts';
import { prisma, type Prisma } from '../../db.ts';
import { randomToken, sha256 } from '../../lib/crypto.ts';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.ts';
import { parse, z } from '../../lib/validate.ts';
import { hub } from '../../realtime/hub.ts';
import { audit, serializeAudit } from '../../services/audit.ts';
import { invalidatePermissions, PERMISSIONS, ROLE_LABEL, ROLES } from '../../services/permissions.ts';
import { csv } from './csv.ts';

const role = z.enum(['SUPPORT', 'OPERATIONS', 'COMPLIANCE', 'FINANCE', 'ADMIN']);

export async function adminStaffRoutes(app: FastifyInstance) {
  const view = { preHandler: requireStaff('orders.view') };
  const manage = { preHandler: requireStaff('staff.manage') };

  app.get('/staff', view, async () => {
    const [staff, matrix, changes] = await Promise.all([
      prisma.staff.findMany({ orderBy: [{ status: 'asc' }, { createdAt: 'asc' }] }),
      prisma.rolePermission.findMany(),
      prisma.permissionChange.findMany({ where: { status: 'pending' }, orderBy: { createdAt: 'asc' } }),
    ]);
    return {
      staff: staff.map((s) => ({
        id: s.id,
        name: s.name,
        email: s.email,
        role: s.role,
        roleLabel: ROLE_LABEL[s.role],
        twoFactor: s.totpSecret ? (s.twoFactorMethod ?? 'Authenticator') : null,
        lastActiveAt: s.lastActiveAt?.toISOString() ?? null,
        status: s.status,
      })),
      roles: ROLES.map((r) => ({ id: r, label: ROLE_LABEL[r] })),
      permissions: PERMISSIONS.map((p) => ({ ...p, roles: ROLES.filter((r) => matrix.some((m) => m.role === r && m.permission === p.id)) })),
      pendingChanges: changes.map((c) => ({
        id: c.id,
        role: c.role,
        roleLabel: ROLE_LABEL[c.role],
        permission: c.permission,
        permissionLabel: PERMISSIONS.find((p) => p.id === c.permission)?.label ?? c.permission,
        grant: c.grant,
        requestedBy: c.requestedBy,
        requestedById: c.requestedById,
        createdAt: c.createdAt.toISOString(),
      })),
    };
  });

  app.post('/staff', manage, async (req) => {
    const body = parse(z.object({ email: z.string().trim().toLowerCase().email(), name: z.string().trim().min(2).max(60), role }), req.body);
    if (await prisma.staff.findUnique({ where: { email: body.email } })) throw conflict('Someone with this email is already on the team.');
    const token = randomToken();
    const s = await prisma.staff.create({ data: { ...body, status: 'INVITED', inviteTokenHash: sha256(token) } });
    await mailer.send({
      to: s.email,
      subject: 'You are invited to the Onvo admin panel',
      text: `Set your password to join as ${ROLE_LABEL[s.role]}: invite code ${token}`,
    });
    await audit(staffActor(req), { category: 'access', action: 'staff.invite', target: s.email, change: `Role: ${ROLE_LABEL[s.role]}` });
    hub.toStaff('staff.updated', {});
    return { staff: { id: s.id, email: s.email }, inviteToken: config.exposeDevCodes ? token : undefined };
  });

  app.patch<{ Params: { id: string } }>('/staff/:id', manage, async (req) => {
    const body = parse(z.object({ role: role.optional(), status: z.enum(['ACTIVE', 'DISABLED']).optional() }), req.body);
    const s = await prisma.staff.findUnique({ where: { id: req.params.id } });
    if (!s) throw notFound('Staff member');
    if (s.id === req.staff!.id) throw forbidden('You cannot change your own role or status.');
    if (body.status === 'ACTIVE' && s.status === 'INVITED') throw badRequest('Invited staff become active when they accept the invite.');
    const updated = await prisma.staff.update({ where: { id: s.id }, data: body });
    if (body.status === 'DISABLED') {
      await prisma.session.updateMany({ where: { staffId: s.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    const change = [body.role && body.role !== s.role && `Role ${ROLE_LABEL[s.role]} → ${ROLE_LABEL[body.role]}`, body.status && body.status !== s.status && `${s.status.toLowerCase()} → ${body.status.toLowerCase()}`]
      .filter(Boolean)
      .join(', ');
    await audit(staffActor(req), { category: 'access', action: 'staff.update', target: s.email, change: change || 'No change' });
    hub.toStaff('staff.updated', {});
    return { staff: { id: updated.id, role: updated.role, status: updated.status } };
  });

  app.post<{ Params: { id: string } }>('/staff/:id/reset-2fa', manage, async (req) => {
    const s = await prisma.staff.findUnique({ where: { id: req.params.id } });
    if (!s) throw notFound('Staff member');
    await prisma.staff.update({ where: { id: s.id }, data: { totpSecret: null, twoFactorMethod: null } });
    await prisma.session.updateMany({ where: { staffId: s.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(staffActor(req), { category: 'access', action: 'staff.reset_2fa', target: s.email, change: '2FA removed; enrols again at next sign-in' });
    hub.toStaff('staff.updated', {});
    return { ok: true };
  });

  // Permission matrix: a change needs a second admin.
  app.post('/permissions/changes', manage, async (req) => {
    const body = parse(z.object({ role, permission: z.string(), grant: z.boolean() }), req.body);
    if (!PERMISSIONS.some((p) => p.id === body.permission)) throw badRequest('Unknown permission.');
    const has = !!(await prisma.rolePermission.findUnique({ where: { role_permission: { role: body.role, permission: body.permission } } }));
    if (has === body.grant) throw conflict('The role already has that setting.');
    const dup = await prisma.permissionChange.findFirst({ where: { role: body.role, permission: body.permission, status: 'pending' } });
    if (dup) throw conflict('A change for this cell is already waiting for approval.');
    const c = await prisma.permissionChange.create({ data: { ...body, requestedById: req.staff!.id, requestedBy: req.staff!.name } });
    await audit(staffActor(req), {
      category: 'access',
      action: 'permission.request',
      target: `${ROLE_LABEL[body.role]} · ${body.permission}`,
      change: `${body.grant ? 'Grant' : 'Revoke'} requested; needs a second admin`,
    });
    hub.toStaff('staff.updated', {});
    return { change: c };
  });

  app.post<{ Params: { id: string; decision: string } }>('/permissions/changes/:id/:decision', manage, async (req) => {
    const { decision } = req.params;
    if (decision !== 'approve' && decision !== 'reject') throw notFound('Action');
    const c = await prisma.permissionChange.findUnique({ where: { id: req.params.id } });
    if (!c || c.status !== 'pending') throw notFound('Pending change');
    if (decision === 'approve' && c.requestedById === req.staff!.id) throw forbidden('A different admin must approve your own change.', 'second_admin_required');
    const ops: Prisma.PrismaPromise<unknown>[] = [
      prisma.permissionChange.update({ where: { id: c.id }, data: { status: decision === 'approve' ? 'approved' : 'rejected', approvedBy: req.staff!.name, decidedAt: new Date() } }),
    ];
    if (decision === 'approve') {
      ops.push(
        c.grant
          ? prisma.rolePermission.upsert({ where: { role_permission: { role: c.role, permission: c.permission } }, create: { role: c.role, permission: c.permission }, update: {} })
          : prisma.rolePermission.deleteMany({ where: { role: c.role, permission: c.permission } }),
      );
    }
    await prisma.$transaction(ops);
    invalidatePermissions();
    await audit(staffActor(req), {
      category: 'access',
      action: decision === 'approve' ? 'permission.approve' : 'permission.reject',
      target: `${ROLE_LABEL[c.role]} · ${c.permission}`,
      change: `${c.grant ? 'Grant' : 'Revoke'} ${decision === 'approve' ? 'applied' : 'rejected'} (requested by ${c.requestedBy})`,
    });
    hub.toStaff('staff.updated', {});
    hub.toStaff('permissions.changed', {});
    return { ok: true };
  });

  // ───────── Audit log ─────────
  const auditQuery = z.object({
    category: z.enum(['all', 'orders', 'wallet', 'compliance', 'config', 'access']).default('all'),
    q: z.string().optional(),
    before: z.string().regex(/^\d+$/).optional(),
    limit: z.coerce.number().min(1).max(500).default(100),
  });

  function auditWhere(q: z.infer<typeof auditQuery>): Prisma.AuditLogWhereInput {
    const t = q.q?.trim();
    return {
      ...(q.category !== 'all' ? { category: q.category } : {}),
      ...(q.before ? { id: { lt: BigInt(q.before) } } : {}),
      ...(t
        ? {
            OR: [
              { actorName: { contains: t, mode: 'insensitive' } },
              { target: { contains: t, mode: 'insensitive' } },
              { action: { contains: t, mode: 'insensitive' } },
              { ip: { contains: t } },
            ],
          }
        : {}),
    };
  }

  app.get('/audit', view, async (req) => {
    const q = parse(auditQuery, req.query);
    const rows = await prisma.auditLog.findMany({ where: auditWhere(q), orderBy: { id: 'desc' }, take: q.limit });
    return { entries: rows.map(serializeAudit), nextBefore: rows.length === q.limit ? rows[rows.length - 1]!.id.toString() : null };
  });

  app.get('/audit.csv', { preHandler: requireStaff('reports.export') }, async (req, reply) => {
    const q = parse(auditQuery, req.query);
    const rows = await prisma.auditLog.findMany({ where: auditWhere(q), orderBy: { id: 'desc' }, take: 10_000 });
    await audit(staffActor(req), { category: 'access', action: 'report.export', target: 'Audit log', change: `${rows.length} rows` });
    reply.header('content-type', 'text/csv').header('content-disposition', 'attachment; filename="audit-log.csv"');
    return csv(
      ['id', 'time', 'staff', 'category', 'action', 'target', 'change', 'ip'],
      rows.map((r) => [r.id.toString(), r.at.toISOString(), r.actorName, r.category, r.action, r.target, r.change, r.ip]),
    );
  });
}
