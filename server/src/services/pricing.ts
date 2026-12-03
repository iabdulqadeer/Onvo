/**
 * Market reference prices in USD. With Vaultody connected, coin prices come
 * from its asset list (refreshed every minute); otherwise a gentle random walk
 * keeps the numbers moving. Fiat rates are reference rates.
 */
import { hub } from '../realtime/hub.ts';
import type { Coin } from '../lib/assets.ts';

const BASE_USD: Record<Coin, number> = { USDT: 1, USDC: 1, BTC: 98_400, ETH: 3_450, TRX: 0.25, BNB: 690 };
const usd: Record<Coin, number> = { ...BASE_USD };
/** Where coin prices come from right now: `simulated` or `vaultody`. */
let source = 'simulated';
let liveAt = 0;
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
  return { usd: { ...usd }, fx: { ...fx }, source, updatedAt: updatedAt.toISOString() };
}

export function priceSource() {
  return source;
}

/** Feed live coin prices (USD) from the custody provider. */
export function setLivePrices(prices: Partial<Record<Coin, number>>, from: string) {
  let any = false;
  for (const [coin, p] of Object.entries(prices)) {
    if (p && Number.isFinite(p) && p > 0) {
      usd[coin as Coin] = p;
      any = true;
    }
  }
  if (any) {
    source = from;
    liveAt = Date.now();
    updatedAt = new Date();
    hub.publish('prices', 'prices.tick', snapshot());
  }
}

function walk(v: number, base: number, step: number, band: number) {
  const next = v * (1 + (Math.random() - 0.5) * 2 * step);
  return Math.min(base * (1 + band), Math.max(base * (1 - band), next));
}

export function tick() {
  // Live prices stay as fetched for up to five minutes; the walk resumes if the feed stops.
  if (Date.now() - liveAt > 5 * 60_000) {
    source = 'simulated';
    usd.USDT = Number(walk(usd.USDT, 1, 0.0002, 0.002).toFixed(5));
    usd.USDC = Number(walk(usd.USDC, 1, 0.0001, 0.001).toFixed(5));
    usd.BTC = Number(walk(usd.BTC, BASE_USD.BTC, 0.0015, 0.08).toFixed(2));
    usd.ETH = Number(walk(usd.ETH, BASE_USD.ETH, 0.0018, 0.1).toFixed(2));
    usd.TRX = Number(walk(usd.TRX, BASE_USD.TRX, 0.002, 0.1).toFixed(5));
    usd.BNB = Number(walk(usd.BNB, BASE_USD.BNB, 0.0018, 0.1).toFixed(2));
  }
  for (const k of Object.keys(fx)) if (k !== 'USD') fx[k] = Number(walk(fx[k]!, BASE_FX[k]!, 0.0004, 0.02).toFixed(5));
  updatedAt = new Date();
  hub.publish('prices', 'prices.tick', snapshot());
}
