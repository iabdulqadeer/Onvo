import { prisma, type Tx } from '../db.ts';
import { hub } from '../realtime/hub.ts';

export type AuditCategory = 'orders' | 'wallet' | 'compliance' | 'config' | 'access';

export interface Actor {
  type: 'staff' | 'user' | 'system';
  id?: string | null;
  name: string;
  ip?: string;
}

export const SYSTEM: Actor = { type: 'system', name: 'System' };

export async function audit(
  actor: Actor,
  entry: { category: AuditCategory; action: string; target: string; change: string; meta?: object },
  db: Tx = prisma,
) {
  const row = await db.auditLog.create({
    data: {
      actorType: actor.type,
      actorId: actor.id ?? null,
      actorName: actor.name,
      ip: actor.ip ?? '',
      category: entry.category,
      action: entry.action,
      target: entry.target,
      change: entry.change,
      meta: entry.meta,
    },
  });
  hub.toStaff('audit.created', serializeAudit(row));
  return row;
}

export function serializeAudit(r: {
  id: bigint;
  at: Date;
  actorName: string;
  actorType: string;
  category: string;
  action: string;
  target: string;
  change: string;
  ip: string;
}) {
  return {
    id: r.id.toString(),
    at: r.at.toISOString(),
    who: r.actorName,
    actorType: r.actorType,
    category: r.category,
    action: r.action,
    target: r.target,
    change: r.change,
    ip: r.ip,
  };
}
