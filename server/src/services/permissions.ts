import { prisma, type StaffRole } from '../db.ts';

export const ROLES: StaffRole[] = ['SUPPORT', 'OPERATIONS', 'COMPLIANCE', 'FINANCE', 'ADMIN'];
export const ROLE_LABEL: Record<StaffRole, string> = {
  SUPPORT: 'Support',
  OPERATIONS: 'Operations',
  COMPLIANCE: 'Compliance',
  FINANCE: 'Finance',
  ADMIN: 'Admin',
};

export const PERMISSIONS = [
  { id: 'orders.view', label: 'View orders and users' },
  { id: 'orders.resolve', label: 'Resolve stuck orders' },
  { id: 'users.freeze', label: 'Freeze or unfreeze accounts' },
  { id: 'compliance.clear', label: 'Clear compliance alerts' },
  { id: 'withdrawals.approve', label: 'Approve large withdrawals' },
  { id: 'config.edit', label: 'Edit fees and routing' },
  { id: 'staff.manage', label: 'Manage staff and roles' },
  { id: 'reports.export', label: 'Export reports' },
  { id: 'integrations.manage', label: 'Manage crypto integration and assets' },
  { id: 'business.review', label: 'Review business profiles' },
] as const;
export type Permission = (typeof PERMISSIONS)[number]['id'];

/** Default matrix from the design. */
export const DEFAULT_MATRIX: Record<Permission, StaffRole[]> = {
  'orders.view': ['SUPPORT', 'OPERATIONS', 'COMPLIANCE', 'FINANCE', 'ADMIN'],
  'orders.resolve': ['OPERATIONS', 'ADMIN'],
  'users.freeze': ['COMPLIANCE', 'ADMIN'],
  'compliance.clear': ['COMPLIANCE', 'ADMIN'],
  'withdrawals.approve': ['FINANCE', 'ADMIN'],
  'config.edit': ['OPERATIONS', 'FINANCE', 'ADMIN'],
  'staff.manage': ['ADMIN'],
  'reports.export': ['OPERATIONS', 'COMPLIANCE', 'FINANCE', 'ADMIN'],
  'integrations.manage': ['ADMIN'],
  'business.review': ['COMPLIANCE', 'ADMIN'],
};

/**
 * Permissions added after a database was seeded get their default roles.
 * Only permissions no role has yet: a matrix edited by staff is left alone.
 */
export async function ensureDefaultPermissions() {
  const have = new Set((await prisma.rolePermission.findMany({ select: { permission: true }, distinct: ['permission'] })).map((r) => r.permission));
  const data = Object.entries(DEFAULT_MATRIX)
    .filter(([perm]) => !have.has(perm))
    .flatMap(([permission, roles]) => roles.map((role) => ({ role, permission })));
  if (data.length) {
    await prisma.rolePermission.createMany({ data, skipDuplicates: true });
    invalidatePermissions();
  }
}

let cache: Map<StaffRole, Set<string>> | null = null;

export async function permissionsFor(role: StaffRole): Promise<Set<string>> {
  if (!cache) {
    const rows = await prisma.rolePermission.findMany();
    cache = new Map(ROLES.map((r) => [r, new Set<string>()]));
    for (const r of rows) cache.get(r.role)!.add(r.permission);
  }
  // Admins can always manage staff, so the matrix cannot lock everyone out.
  const set = new Set(cache.get(role) ?? []);
  if (role === 'ADMIN') set.add('staff.manage');
  return set;
}

export function invalidatePermissions() {
  cache = null;
}
