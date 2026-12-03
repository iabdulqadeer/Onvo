/**
 * Market reference prices in USD. With Vaultody connected, coin prices come
 * from its asset list (refreshed every minute) and fiat rates from a public
 * reference-rate feed (FX_RATES_URL, hourly). Outside production a gentle
 * random walk stands in when no feed is connected; in production there is no
 * stand-in: quotes and swaps are refused until real prices have arrived.
 */
import { config } from '../config.ts';
import { ApiError } from '../lib/errors.ts';
import { hub } from '../realtime/hub.ts';
import type { Coin } from '../lib/assets.ts';

const BASE_USD: Record<Coin, number> = { USDT: 1, USDC: 1, BTC: 98_400, ETH: 3_450, TRX: 0.25, BNB: 690 };
const usd: Record<Coin, number> = { ...BASE_USD };
/** Where coin prices come from right now: `simulated` or `vaultody`. */
let source = config.isProd ? 'none' : 'simulated';
let liveAt = 0;
let fxSource = config.isProd ? 'none' : 'simulated';
let fxAt = 0;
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
  return { usd: { ...usd }, fx: { ...fx }, source, fxSource, updatedAt: updatedAt.toISOString() };
}

/** In production: refuse to price anything on stale or missing market data. */
export function assertFreshPrices() {
  if (!config.isProd) return;
  if (Date.now() - liveAt > 10 * 60_000) throw new ApiError(503, 'prices_unavailable', 'Prices are not available right now. Try again in a few minutes.');
  if (Date.now() - fxAt > 12 * 3600_000) throw new ApiError(503, 'prices_unavailable', 'Exchange rates are not available right now. Try again in a few minutes.');
}

/** Reference fiat rates per USD from FX_RATES_URL (open.er-api.com format: { result, rates }). */
export async function refreshFxRates() {
  if (!config.FX_RATES_URL) return false;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(config.FX_RATES_URL, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { result?: string; rates?: Record<string, number> };
    if (body.result && body.result !== 'success') throw new Error(`result ${body.result}`);
    let n = 0;
    for (const k of Object.keys(BASE_FX)) {
      const r = body.rates?.[k];
      if (typeof r === 'number' && Number.isFinite(r) && r > 0) {
        fx[k] = r;
        n++;
      }
    }
    if (n !== Object.keys(BASE_FX).length) throw new Error('some currencies are missing from the feed');
    fxSource = new URL(config.FX_RATES_URL).hostname;
    fxAt = Date.now();
    updatedAt = new Date();
    hub.publish('prices', 'prices.tick', snapshot());
    return true;
  } catch (err) {
    console.error('[pricing] fx rates:', (err as Error).message);
    return false;
  } finally {
    clearTimeout(t);
  }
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
  // Production never invents prices: only the feeds move them.
  if (config.isProd) return;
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
  if (Date.now() - fxAt > 2 * 3600_000) {
    fxSource = 'simulated';
    for (const k of Object.keys(fx)) if (k !== 'USD') fx[k] = Number(walk(fx[k]!, BASE_FX[k]!, 0.0004, 0.02).toFixed(5));
  }
  updatedAt = new Date();
  hub.publish('prices', 'prices.tick', snapshot());
}
