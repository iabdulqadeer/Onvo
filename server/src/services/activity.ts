import { prisma, type Order, type Swap, type Transfer } from '../db.ts';
import { assetInfo } from '../lib/assets.ts';

export type Tone = 'pending' | 'sent' | 'done' | 'failed';

export function orderCustomerStatus(o: Pick<Order, 'side' | 'status' | 'payoutLabel'>): { label: string; tone: Tone } {
  const buy = o.side === 'BUY';
  switch (o.status) {
    case 'CREATED':
    case 'AWAITING_PAYMENT':
      return { label: buy ? 'Waiting for payment' : 'Waiting for coins', tone: 'pending' };
    case 'PAYMENT_CONFIRMED':
      return { label: buy ? 'Payment confirmed' : 'Coins received', tone: 'sent' };
    case 'CRYPTO_SENT':
      return { label: 'Coins on the way', tone: 'sent' };
    case 'PAYOUT_SENT':
      return { label: 'Payout sent', tone: 'sent' };
    case 'NEEDS_REVIEW':
      return { label: 'Being checked', tone: 'sent' };
    case 'COMPLETED':
      return { label: buy ? 'Completed' : o.payoutLabel?.toLowerCase().includes('card') ? 'Paid to card' : 'Paid to bank', tone: 'done' };
    case 'FAILED':
      return { label: buy ? 'Payment declined' : 'Failed', tone: 'failed' };
    case 'REFUNDED':
      return { label: 'Refunded', tone: 'failed' };
    case 'CANCELLED':
      return { label: 'Cancelled', tone: 'failed' };
  }
}

export function transferCustomerStatus(t: Pick<Transfer, 'status' | 'direction'>): { label: string; tone: Tone } {
  switch (t.status) {
    case 'PENDING_APPROVAL':
    case 'HELD':
      return { label: 'Being checked', tone: 'pending' };
    case 'PROCESSING':
      return { label: 'Sending', tone: 'sent' };
    case 'SENT':
      return { label: 'On the way', tone: 'sent' };
    case 'COMPLETED':
      return { label: 'Completed', tone: 'done' };
    case 'REJECTED':
      return { label: 'Rejected', tone: 'failed' };
    case 'FAILED':
      return { label: 'Failed', tone: 'failed' };
  }
}

export interface ActivityItem {
  id: string;
  ref: 'order' | 'transfer' | 'swap';
  kind: 'buy' | 'sell' | 'transfer' | 'swap';
  direction: 'in' | 'out';
  title: string;
  status: string;
  tone: Tone;
  coin: string;
  network: string;
  amount: string;
  signedAmount: string;
  fiat: string;
  at: string;
}

const fmtN = (n: number, dp: number) => n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });

export function orderItem(o: Order): ActivityItem {
  const a = assetInfo(o.asset);
  const st = orderCustomerStatus(o);
  const amt = Number(o.cryptoAmount);
  const counted = o.side === 'BUY' ? (st.tone === 'failed' ? 0 : amt) : amt;
  return {
    id: o.id,
    ref: 'order',
    kind: o.side === 'BUY' ? 'buy' : 'sell',
    direction: o.side === 'BUY' ? 'in' : 'out',
    title: `${o.side === 'BUY' ? 'Bought' : 'Sold'} ${a.coin}`,
    status: st.label,
    tone: st.tone,
    coin: a.coin,
    network: a.network,
    amount: fmtN(counted, a.decimals),
    signedAmount: counted === 0 ? fmtN(0, a.decimals) : `${o.side === 'BUY' ? '+' : '−'}${fmtN(counted, a.decimals)}`,
    fiat: `${fmtN(Number(o.fiatAmount), 2)} ${o.fiatCurrency}`,
    at: o.createdAt.toISOString(),
  };
}

export function transferItem(t: Transfer & { addressBook?: { label: string } | null }): ActivityItem {
  const a = assetInfo(t.asset);
  const st = transferCustomerStatus(t);
  const amt = Number(t.amount);
  const incoming = t.direction === 'IN';
  return {
    id: t.id,
    ref: 'transfer',
    kind: 'transfer',
    direction: incoming ? 'in' : 'out',
    title: `${incoming ? 'Received' : 'Sent'} ${a.coin}`,
    status: st.label,
    tone: st.tone,
    coin: a.coin,
    network: a.network,
    amount: fmtN(amt, a.decimals),
    signedAmount: `${incoming ? '+' : '−'}${fmtN(amt, a.decimals)}`,
    fiat: incoming
      ? t.providerStatus === 'internal'
        ? 'From another Onvo wallet'
        : t.orderId
          ? `Delivered for order ${t.orderId}`
          : t.status === 'PROCESSING' && t.providerStatus
            ? `${t.providerStatus} confirmations`
            : 'Deposit to your wallet'
      : t.addressBook
        ? `To ${t.addressBook.label}`
        : 'To saved address',
    at: t.createdAt.toISOString(),
  };
}

export function swapItem(s: Swap): ActivityItem {
  const from = assetInfo(s.fromAsset);
  const to = assetInfo(s.toAsset);
  return {
    id: s.id,
    ref: 'swap',
    kind: 'swap',
    direction: 'in',
    title: `Swapped ${from.coin} → ${to.coin}`,
    status: 'Completed',
    tone: 'done',
    coin: to.coin,
    network: to.network,
    amount: fmtN(Number(s.toAmount), to.decimals),
    signedAmount: `+${fmtN(Number(s.toAmount), to.decimals)}`,
    fiat: `−${fmtN(Number(s.fromAmount), from.decimals)} ${from.coin} (${from.network})`,
    at: (s.executedAt ?? s.createdAt).toISOString(),
  };
}

export type ActivityFilter = 'all' | 'buys' | 'sells' | 'transfers' | 'swaps';

/** A profile's history: orders, transfers and swaps, newest first. */
export async function activity(profileId: string, filter: ActivityFilter, before?: Date, limit = 30) {
  const dateWhere = before ? { createdAt: { lt: before } } : {};
  const [orders, transfers, swaps] = await Promise.all([
    filter === 'transfers' || filter === 'swaps'
      ? []
      : prisma.order.findMany({
          where: { profileId, ...dateWhere, ...(filter === 'buys' ? { side: 'BUY' as const } : filter === 'sells' ? { side: 'SELL' as const } : {}) },
          orderBy: { createdAt: 'desc' },
          take: limit,
        }),
    filter === 'all' || filter === 'transfers'
      ? prisma.transfer.findMany({ where: { profileId, ...dateWhere }, include: { addressBook: true }, orderBy: { createdAt: 'desc' }, take: limit })
      : [],
    filter === 'all' || filter === 'swaps'
      ? prisma.swap.findMany({ where: { profileId, status: 'COMPLETED', ...dateWhere }, orderBy: { createdAt: 'desc' }, take: limit })
      : [],
  ]);
  const items = [...orders.map(orderItem), ...transfers.map(transferItem), ...swaps.map(swapItem)].sort((x, y) => y.at.localeCompare(x.at)).slice(0, limit);
  return { items, nextBefore: items.length === limit ? items[items.length - 1]!.at : null };
}
