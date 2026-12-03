import { generateSecret, generateURI, verifySync } from 'otplib';
import { hashPassword, randomHex, verifyPassword } from '../lib/crypto.ts';

export const ISSUER = 'Onvo';

export function newTotpSecret(label: string) {
  const secret = generateSecret();
  return { secret, otpauthUrl: generateURI({ issuer: ISSUER, label, secret }) };
}

export function checkTotp(secret: string | null | undefined, code: string) {
  if (!secret) return false;
  const token = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(token)) return false;
  try {
    return verifySync({ token, secret, epochTolerance: 30 }).valid;
  } catch {
    return false;
  }
}

export async function makeBackupCodes() {
  const codes = Array.from({ length: 8 }, () => `${randomHex(2)}-${randomHex(2)}`);
  return { codes, hashes: await Promise.all(codes.map((c) => hashPassword(c))) };
}

/** Returns the index of the matching backup code, or -1. */
export async function matchBackupCode(hashes: string[], code: string) {
  const c = code.trim().toLowerCase();
  for (let i = 0; i < hashes.length; i++) if (await verifyPassword(c, hashes[i]!)) return i;
  return -1;
}
