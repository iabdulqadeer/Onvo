import { email as mailer } from '../adapters/index.ts';
import { config } from '../config.ts';
import { prisma, type CodePurpose } from '../db.ts';
import { sha256, sixDigitCode } from '../lib/crypto.ts';
import { ApiError, badRequest } from '../lib/errors.ts';
import { minutes } from '../lib/time.ts';

const TTL = { VERIFY_EMAIL: minutes(30), RESET_PASSWORD: minutes(15) };
export const RESEND_COOLDOWN_S = 45;

/** Send a 6-digit code. Returns the code only when dev codes are exposed. */
export async function sendCode(emailAddr: string, purpose: CodePurpose) {
  const last = await prisma.emailCode.findFirst({ where: { email: emailAddr, purpose }, orderBy: { createdAt: 'desc' } });
  if (last && Date.now() - last.createdAt.getTime() < RESEND_COOLDOWN_S * 1000) {
    const wait = Math.ceil(RESEND_COOLDOWN_S - (Date.now() - last.createdAt.getTime()) / 1000);
    throw new ApiError(429, 'resend_cooldown', `Wait ${wait} seconds before asking for another code.`, { retryAfter: wait });
  }
  const code = sixDigitCode();
  await prisma.emailCode.create({ data: { email: emailAddr, purpose, codeHash: sha256(code), expiresAt: new Date(Date.now() + TTL[purpose]) } });
  const mins = TTL[purpose] / 60_000;
  await mailer.send({
    to: emailAddr,
    subject: purpose === 'VERIFY_EMAIL' ? 'Your Onvo verification code' : 'Reset your Onvo password',
    text: `Your code is ${code}. It expires in ${mins} minutes. If you did not ask for it, ignore this email.`,
  });
  return config.exposeDevCodes ? code : undefined;
}

export async function consumeCode(emailAddr: string, purpose: CodePurpose, code: string) {
  const row = await prisma.emailCode.findFirst({
    where: { email: emailAddr, purpose, usedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });
  if (!row || row.attempts >= 5) throw badRequest('This code has expired. Ask for a new one.', 'code_expired');
  if (row.codeHash !== sha256(code.replace(/\s/g, ''))) {
    await prisma.emailCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
    throw badRequest('That code is not right. Check the email and try again.', 'code_invalid');
  }
  await prisma.emailCode.update({ where: { id: row.id }, data: { usedAt: new Date() } });
}
