import type { Tone } from '../components/ui';

export function num(v: string | number, dp = 2) {
  const n = typeof v === 'number' ? v : Number(v);
  return n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
}

export function int(v: string | number) {
  return Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function ago(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return 'Never';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 45) return s < 10 ? 'Now' : `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'Yesterday';
  return `${d} days ago`;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export function dayTime(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const y = new Date(now.getTime() - 86_400_000);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (sameDay(d, now)) return `Today ${time}`;
  if (sameDay(d, y)) return `Yesterday ${time}`;
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}

export function shortDate(iso: string) {
  const d = new Date(iso);
  return sameDay(d, new Date()) ? 'Today' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function clock(iso: string) {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function monthYear(iso: string) {
  return new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}

export const short = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

export type OrderStatus =
  | 'CREATED'
  | 'AWAITING_PAYMENT'
  | 'PAYMENT_CONFIRMED'
  | 'CRYPTO_SENT'
  | 'PAYOUT_SENT'
  | 'COMPLETED'
  | 'NEEDS_REVIEW'
  | 'FAILED'
  | 'REFUNDED'
  | 'CANCELLED';

export const STATUS_LABEL: Record<OrderStatus, string> = {
  CREATED: 'Created',
  AWAITING_PAYMENT: 'Awaiting payment',
  PAYMENT_CONFIRMED: 'Payment confirmed',
  CRYPTO_SENT: 'Crypto sent',
  PAYOUT_SENT: 'Payout sent',
  COMPLETED: 'Completed',
  NEEDS_REVIEW: 'Needs review',
  FAILED: 'Failed',
  REFUNDED: 'Refunded',
  CANCELLED: 'Cancelled',
};

export const STATUS_TONE: Record<OrderStatus, Tone> = {
  CREATED: 'neutral',
  AWAITING_PAYMENT: 'neutral',
  PAYMENT_CONFIRMED: 'info',
  CRYPTO_SENT: 'info',
  PAYOUT_SENT: 'info',
  COMPLETED: 'success',
  NEEDS_REVIEW: 'warn',
  FAILED: 'danger',
  REFUNDED: 'purple',
  CANCELLED: 'neutral',
};

export function changeLabel(from: OrderStatus | null, to: OrderStatus | null) {
  if (!to) return 'No change';
  if (!from) return 'Order created';
  return `${STATUS_LABEL[from]} → ${STATUS_LABEL[to]}`;
}

export const KYC_TONE: Record<string, Tone> = {
  'Level 2': 'success',
  'Level 1': 'info',
  'Pending review': 'warn',
  'Not started': 'neutral',
  Rejected: 'danger',
};

export const initials = (name: string, email = '') =>
  (name.trim() ? name.trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('') : email.slice(0, 2)).toUpperCase();

/** A crypto amount string with thousands separators, keeping its decimals ("13500.00" → "13,500.00"). */
export function amt(s: string | number) {
  const [i = '0', d] = String(s).split('.');
  const neg = i.startsWith('-');
  const int = Number(i.replace('-', '')).toLocaleString('en-US');
  return `${neg ? '−' : ''}${int}${d ? `.${d}` : ''}`;
}
