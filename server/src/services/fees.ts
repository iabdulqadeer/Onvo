import type { FeeRule, Side } from '../db.ts';

export interface FeeContext {
  country: string;
  method: string;
  coin: string;
  side: Side;
}

/** The most specific matching rule wins: country, then payment method, then coin. */
export function matchFeeRule<R extends Pick<FeeRule, 'country' | 'method' | 'coins' | 'side'>>(rules: R[], ctx: FeeContext): R | undefined {
  let best: R | undefined;
  let bestScore = -1;
  for (const r of rules) {
    if (r.side !== ctx.side) continue;
    if (r.country && r.country !== ctx.country) continue;
    if (r.method && r.method !== ctx.method) continue;
    if (r.coins.length && !r.coins.includes(ctx.coin)) continue;
    const score = (r.country ? 4 : 0) + (r.method ? 2 : 0) + (r.coins.length ? 1 : 0);
    if (score > bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}

/** Platform fee in fiat: percent of the order with a USD minimum. */
export function platformFee(rule: Pick<FeeRule, 'percent' | 'minUsd'> | undefined, fiatAmount: number, fxRate: number) {
  if (!rule) return 0;
  const pct = (fiatAmount * Number(rule.percent)) / 100;
  const min = Number(rule.minUsd) * fxRate;
  return Math.max(pct, min);
}
