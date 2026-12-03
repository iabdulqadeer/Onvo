/**
 * Adds the first admin (or another staff member) to a fresh database and
 * prints a one-time invite code. The person opens /admin/accept-invite, sets
 * a password and turns on two-factor sign-in.
 *
 *   npm run admin:create -- owner@yourcompany.com "Your Name" [ROLE]
 */
import { randomBytes, createHash } from 'node:crypto';
import { prisma } from '../src/db.ts';
import { config } from '../src/config.ts';

const ROLES = ['ADMIN', 'OPERATIONS', 'COMPLIANCE', 'FINANCE', 'SUPPORT'] as const;
const [emailArg, nameArg, roleArg = 'ADMIN'] = process.argv.slice(2);
const email = emailArg?.trim().toLowerCase();
const name = nameArg?.trim();
const role = roleArg.toUpperCase() as (typeof ROLES)[number];

if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !name || name.length < 2 || !ROLES.includes(role)) {
  console.error('Usage: npm run admin:create -- <email> "<full name>" [ADMIN|OPERATIONS|COMPLIANCE|FINANCE|SUPPORT]');
  process.exit(1);
}

const existing = await prisma.staff.findUnique({ where: { email } });
if (existing && existing.status !== 'INVITED') {
  console.error(`${email} is already an active staff member.`);
  process.exit(1);
}
const token = randomBytes(24).toString('base64url');
const inviteTokenHash = createHash('sha256').update(token).digest('hex');
if (existing) await prisma.staff.update({ where: { id: existing.id }, data: { name, role, inviteTokenHash } });
else await prisma.staff.create({ data: { email, name, role, status: 'INVITED', inviteTokenHash } });

const url = `${config.PUBLIC_WEB_URL.replace(/\/$/, '')}/admin/accept-invite`;
console.log(`\n${name} <${email}> can now join as ${role}.`);
console.log(`Open ${url} and enter this invite code (shown once):\n\n  ${token}\n`);
await prisma.$disconnect();
