/**
 * Market reference prices. The simulator runs a gentle random walk so the UI
 * shows live numbers; a real deployment would feed this from a price oracle.
 */
import { hub } from '../realtime/hub.ts';
import type { Coin } from '../lib/assets.ts';

const usd: Record<Coin, number> = { USDT: 1, USDC: 1, BTC: 98_400 };
const BASE_FX: Record<string, number> = { USD: 1, EUR: 0.92, GBP: 0.79, NGN: 1550, BRL: 5.4, PHP: 58.2, ZAR: 18.2, GHS: 15.5 };
const fx: Record<string, number> = { ...BASE_FX };
let updatedAt = new Date();

export function usdPrice(coin: Coin) {
  return usd[coin];
}

/** Price of one coin in the fiat currency. */
export function price(coin: Coin, fiat: string) {
  return usd[coin] * fxRate(fiat);
}

export function fxRate(fiat: string) {
  const r = fx[fiat];
  if (r == null) throw new Error(`Unsupported currency ${fiat}`);
  return r;
}

/** Convert a fiat amount to USD. */
export function toUsd(amount: number, fiat: string) {
  return amount / fxRate(fiat);
}

export function snapshot() {
  return { usd: { ...usd }, fx: { ...fx }, updatedAt: updatedAt.toISOString() };
}

function walk(v: number, base: number, step: number, band: number) {
  const next = v * (1 + (Math.random() - 0.5) * 2 * step);
  return Math.min(base * (1 + band), Math.max(base * (1 - band), next));
}

export function tick() {
  usd.USDT = Number(walk(usd.USDT, 1, 0.0002, 0.002).toFixed(5));
  usd.USDC = Number(walk(usd.USDC, 1, 0.0001, 0.001).toFixed(5));
  usd.BTC = Number(walk(usd.BTC, 98_400, 0.0015, 0.08).toFixed(2));
  for (const k of Object.keys(fx)) if (k !== 'USD') fx[k] = Number(walk(fx[k]!, BASE_FX[k]!, 0.0004, 0.02).toFixed(5));
  updatedAt = new Date();
  hub.publish('prices', 'prices.tick', snapshot());
}
