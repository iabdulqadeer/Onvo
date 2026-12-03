import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const randomHex = (bytes: number) => randomBytes(bytes).toString('hex');
export const sixDigitCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export function hmac(secret: string, body: string) {
  return createHmac('sha256', secret).update(body).digest('hex');
}

export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Password policy from the design: 12+ characters, a number and a symbol. */
export function passwordProblems(pw: string): string[] {
  const out: string[] = [];
  if (pw.length < 12) out.push('At least 12 characters');
  if (!/\d/.test(pw)) out.push('Includes a number');
  if (!/[^A-Za-z0-9]/.test(pw)) out.push('Includes a symbol');
  return out;
}
