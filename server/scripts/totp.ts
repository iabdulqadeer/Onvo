/** Print the current 2FA code for a seeded staff member or customer: npm run totp -- lena@onvo.test */
import { generateSync } from 'otplib';
import { prisma } from '../src/db.ts';

const email = process.argv[2]?.toLowerCase();
if (!email) {
  console.error('Usage: npm run totp -- <email>');
  process.exit(1);
}
const row = (await prisma.staff.findUnique({ where: { email } })) ?? (await prisma.user.findUnique({ where: { email } }));
if (!row?.totpSecret) {
  console.error(`No 2FA secret for ${email}.`);
  process.exit(1);
}
console.log(generateSync({ secret: row.totpSecret }));
await prisma.$disconnect();
