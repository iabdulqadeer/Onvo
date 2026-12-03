import { Prisma } from '../db.ts';

export type Dec = Prisma.Decimal;
export const D = (v: Prisma.Decimal | number | string) => new Prisma.Decimal(v);
export const ZERO = D(0);

export function round(v: Dec | number, dp: number) {
  return D(v).toDecimalPlaces(dp, Prisma.Decimal.ROUND_DOWN);
}

/** "1,951.60" style string with fixed decimals. */
export function fmt(v: Dec | number | string, dp = 2) {
  const n = typeof v === 'number' ? v : Number(v.toString());
  return n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

/** Plain decimal string for JSON. */
export const str = (v: Dec | null | undefined, dp?: number) => (v == null ? null : dp == null ? v.toString() : v.toFixed(dp));
