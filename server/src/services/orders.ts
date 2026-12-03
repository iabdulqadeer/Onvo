/**
 * Order lifecycle. Every status change goes through `transition`, which checks
 * the state machine, writes the event log, moves ledger balances and pushes
 * realtime updates to the customer and to staff.
 */
import { chain, partnerAdapter, screening, type PartnerEvent } from '../adapters/index.ts';
import { prisma, type Order, type OrderStatus, type Profile, type Tx } from '../db.ts';
import { assetInfo, isValidAddress } from '../lib/assets.ts';
import { ApiError, badRequest, conflict, forbidden, notFound } from '../lib/errors.ts';
import { D } from '../lib/money.ts';
import { minutes, startOfDay } from '../lib/time.ts';
import { hub } from '../realtime/hub.ts';
import { audit, SYSTEM, type Actor } from './audit.ts';
import { raiseAlert } from './compliance.ts';
import { credit, debit, pushBalances, type Holder } from './ledger.ts';
import { assertActive } from './profiles.ts';
import type { Offer } from './quotes.ts';
import { serializeOrder } from './serialize.ts';
import { toUsd } from './pricing.ts';
import { config } from '../config.ts';

const NEXT: Record<OrderStatus, OrderStatus[]> = {
  CREATED: ['AWAITING_PAYMENT', 'FAILED', 'CANCELLED'],
  AWAITING_PAYMENT: ['PAYMENT_CONFIRMED', 'FAILED', 'CANCELLED', 'NEEDS_REVIEW'],
  PAYMENT_CONFIRMED: ['CRYPTO_SENT', 'PAYOUT_SENT', 'NEEDS_REVIEW', 'FAILED', 'REFUNDED'],
  CRYPTO_SENT: ['COMPLETED', 'NEEDS_REVIEW'],
  PAYOUT_SENT: ['COMPLETED', 'NEEDS_REVIEW'],
  NEEDS_REVIEW: ['PAYMENT_CONFIRMED', 'CRYPTO_SENT', 'PAYOUT_SENT', 'COMPLETED', 'FAILED', 'REFUNDED'],
  COMPLETED: [],
  FAILED: ['REFUNDED'],
  REFUNDED: [],
  CANCELLED: [],
};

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

export const canTransition = (from: OrderStatus, to: OrderStatus) => NEXT[from].includes(to);

export async function publishOrder(orderId: string) {
  const o = await prisma.order.findUnique({ where: { id: orderId }, include: { partner: true, events: { orderBy: { createdAt: 'asc' } } } });
  if (!o) return;
  const data = serializeOrder(o);
  hub.toUser(o.userId, 'order.updated', data);
  hub.toStaff('order.updated', data);
  hub.toStaff('stats.changed', { reason: 'order' });
}

/** Move an order to a new status. Returns false if the move is not allowed from the current status. */
export async function transition(
  orderId: string,
  to: OrderStatus,
  source: string,
  detail: string,
  extra: Partial<Pick<Order, 'txHash' | 'failureReason' | 'partnerOrderId' | 'depositAddress'>> = {},
): Promise<boolean> {
  const done = await prisma.$transaction(async (tx) => {
    const o = await tx.order.findUnique({ where: { id: orderId } });
    if (!o) throw notFound('Order');
    if (!canTransition(o.status, to)) return false;
    // Optimistic lock on the status so concurrent webhooks cannot double-apply.
    const res = await tx.order.updateMany({ where: { id: o.id, status: o.status }, data: { status: to, statusChangedAt: new Date(), ...extra } });
    if (res.count !== 1) return false;
    await tx.orderEvent.create({ data: { orderId, from: o.status, to, source, detail } });
    await applyEffects(tx, o, to);
    return o;
  });
  if (!done) return false;
  await publishOrder(orderId);
  if (done.destinationType === 'inapp') await pushBalances(holderOf(done));
  if (to === 'CRYPTO_SENT' && done.side === 'BUY' && done.destinationType === 'inapp' && extra.txHash) await simulateDelivery(orderId);
  return true;
}

const holderOf = (o: Pick<Order, 'userId' | 'profileId'>): Holder => ({ userId: o.userId, profileId: o.profileId });

/**
 * Simulated custody only: the partner's coins arrive at the customer's wallet
 * address as deposit webhooks, as they would on-chain.
 */
async function simulateDelivery(orderId: string) {
  const { custodyProvider, simCustody } = await import('./custody.ts');
  if (custodyProvider() !== simCustody) return;
  const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { profile: true } });
  if (!o.destinationAddress || !o.txHash || !o.profile.custodyAccountId) return;
  simCustody.simulateDeposit({ accountId: o.profile.custodyAccountId, address: o.destinationAddress, asset: o.asset, amount: o.cryptoAmount.toString(), txHash: o.txHash });
}

/** Ledger and treasury effects of reaching a status. */
async function applyEffects(tx: Tx, o: Order, to: OrderStatus) {
  if (o.side === 'BUY' && to === 'COMPLETED' && o.destinationType === 'inapp') {
    // The deposit webhook may already have credited these coins; never both.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${o.id}))`;
    const delivered = await tx.transfer.findFirst({ where: { orderId: o.id, direction: 'IN', status: 'COMPLETED' } });
    if (!delivered) {
      await credit(tx, holderOf(o), o.asset, o.cryptoAmount, 'order_credit', o.id);
      await tx.treasuryAsset.updateMany({ where: { asset: o.asset }, data: { hot: { increment: o.cryptoAmount } } });
    }
  }
  if (o.side === 'SELL' && o.destinationType === 'inapp' && (to === 'FAILED' || to === 'REFUNDED' || to === 'CANCELLED')) {
    const debited = await tx.ledgerEntry.findFirst({ where: { refId: o.id, kind: 'order_debit' } });
    const reversed = await tx.ledgerEntry.findFirst({ where: { refId: o.id, kind: 'order_reversal' } });
    if (debited && !reversed) await credit(tx, holderOf(o), o.asset, o.cryptoAmount, 'order_reversal', o.id);
  }
}

async function nextOrderId(tx: Tx) {
  const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval(pg_get_serial_sequence('"Order"', 'number'))`;
  return { number: Number(nextval), id: `R-${nextval}` };
}

export interface CreateOrderInput {
  quoteId: string;
  partnerId: string;
  /** Buy: inapp | external. Sell: inapp (from wallet) | own (user sends from own wallet). */
  destination: 'inapp' | 'external' | 'own';
  address?: string;
  payoutAccountId?: string;
  paymentMethod?: string;
}

export async function createOrder(userId: string, profile: Profile, input: CreateOrderInput) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (profile.userId !== userId) throw notFound('Profile');
  assertActive(profile);
  if (user.status === 'FROZEN') throw forbidden('Your account is frozen. Contact support.', 'account_frozen');
  if (!user.emailVerifiedAt) throw forbidden('Verify your email first.', 'email_unverified');

  const quote = await prisma.quote.findUnique({ where: { id: input.quoteId } });
  if (!quote || (quote.userId && quote.userId !== userId)) throw notFound('Quote');
  if (quote.expiresAt < new Date()) throw new ApiError(410, 'quote_expired', 'This price has expired. Refresh the offers.');
  const offer = (quote.offers as unknown as Offer[]).find((o) => o.partnerId === input.partnerId);
  if (!offer) throw badRequest('That partner is not part of this quote.');
  const partner = await prisma.partner.findUnique({ where: { id: offer.partnerId } });
  if (!partner?.enabled) throw conflict('This partner is paused. Pick another offer.', 'partner_paused');

  const a = assetInfo(quote.asset);
  const usdValue = toUsd(Number(quote.fiatAmount), quote.fiatCurrency);
  const usesWallet = input.destination === 'inapp';
  if (usesWallet && user.kycStatus !== 'LEVEL1' && user.kycStatus !== 'LEVEL2') {
    throw forbidden('Verify your identity to use the in-app wallet.', 'kyc_required');
  }

  // Daily limits, in USD.
  const since = startOfDay();
  const today = await prisma.order.aggregate({
    where: { userId, side: quote.side, createdAt: { gte: since }, status: { notIn: ['FAILED', 'CANCELLED', 'REFUNDED'] } },
    _sum: { usdValue: true },
  });
  const limit = quote.side === 'BUY' ? user.limitBuyDaily : user.limitSellDaily;
  if (Number(today._sum.usdValue ?? 0) + usdValue > Number(limit)) {
    throw forbidden(`This order is above your daily ${quote.side === 'BUY' ? 'buy' : 'sell'} limit of ${Number(limit).toLocaleString('en-US')} USD.`, 'limit_exceeded');
  }

  let walletAddress: string | undefined;
  if (quote.side === 'BUY') {
    if (input.destination === 'external') {
      const addr = input.address?.trim() ?? '';
      if (!isValidAddress(a.network, addr)) throw badRequest(`Enter a valid ${a.network} address.`, 'invalid_address');
      const s = await screening.screenAddress(a.network, addr);
      if (s.risk === 'HIGH') {
        await raiseAlert({
          severity: 'HIGH',
          kind: 'Wallet screening',
          title: 'High-risk destination address on a buy',
          description: `${s.reason ?? 'High risk'}. The order was refused before payment.`,
          subject: user.email,
          source: screening.vendor,
          userId,
        });
        throw forbidden('We cannot send to this address. Use another wallet.', 'address_high_risk');
      }
      walletAddress = addr;
    } else {
      // In-app: the partner sends the coins to the customer's own wallet address (made now if needed).
      const { createWallet } = await import('./wallets.ts');
      walletAddress = (await createWallet(user, profile, { asset: a.code }, { auto: true })).address;
    }
  }

  let payoutLabel: string | undefined;
  if (quote.side === 'SELL') {
    const acct = input.payoutAccountId ? await prisma.payoutAccount.findFirst({ where: { id: input.payoutAccountId, userId } }) : null;
    if (!acct) throw badRequest('Choose where to receive the money.', 'payout_required');
    payoutLabel = `${acct.label} · ${acct.detail}`;
  }

  const cryptoAmount = quote.side === 'BUY' ? offer.receive : Number(quote.cryptoAmount);
  const order = await prisma.$transaction(async (tx) => {
    const { id } = await nextOrderId(tx);
    const o = await tx.order.create({
      data: {
        id,
        userId,
        profileId: profile.id,
        side: quote.side,
        fiatCurrency: quote.fiatCurrency,
        fiatAmount: quote.side === 'BUY' ? quote.fiatAmount : D(offer.receive),
        usdValue,
        asset: quote.asset,
        cryptoAmount,
        partnerId: partner.id,
        paymentMethod: input.paymentMethod ?? (quote.side === 'BUY' ? offer.methods[0] ?? 'Card' : 'Bank transfer'),
        destinationType: input.destination,
        destinationAddress: walletAddress,
        payoutAccountId: input.payoutAccountId,
        payoutLabel,
        partnerFee: offer.partnerFee,
        platformFee: offer.platformFee,
        country: quote.country,
      },
    });
    const lockDetail =
      quote.side === 'BUY'
        ? `Quote locked at ${cryptoAmount.toLocaleString('en-US', { minimumFractionDigits: a.decimals })} ${a.coin}`
        : `Quote locked at ${offer.receive.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${quote.fiatCurrency}`;
    await tx.orderEvent.create({ data: { orderId: id, to: 'CREATED', source: 'api', detail: lockDetail } });
    if (quote.side === 'SELL' && usesWallet) await debit(tx, { userId, profileId: profile.id }, quote.asset, cryptoAmount, 'order_debit', id);
    // A quote can only be used once.
    await tx.quote.update({ where: { id: quote.id }, data: { expiresAt: new Date() } });
    return o;
  });

  // Hand over to the partner.
  try {
    const ref = await partnerAdapter(partner).createOrder({
      orderId: order.id,
      side: order.side,
      asset: order.asset,
      fiatCurrency: order.fiatCurrency,
      fiatAmount: Number(order.fiatAmount),
      cryptoAmount,
      walletAddress,
      paymentMethod: order.paymentMethod,
    });
    const detail =
      order.side === 'BUY'
        ? `User sent to ${partner.name} checkout`
        : order.destinationType === 'inapp'
          ? `Sending ${a.coin} from the in-app wallet to ${partner.name}`
          : `Waiting for the user to send ${a.coin} to ${partner.name}`;
    await transition(order.id, 'AWAITING_PAYMENT', 'api', detail, { partnerOrderId: ref.partnerOrderId, depositAddress: ref.depositAddress ?? null });
    if (order.side === 'SELL' && order.destinationType === 'inapp' && ref.depositAddress) {
      const { txHash } = await chain.send({ asset: order.asset, to: ref.depositAddress, amount: cryptoAmount });
      await prisma.treasuryAsset.updateMany({ where: { asset: order.asset }, data: { hot: { decrement: cryptoAmount } } });
      await prisma.order.update({ where: { id: order.id }, data: { txHash } });
      await prisma.orderEvent.create({ data: { orderId: order.id, source: 'system', detail: 'Coins sent from the hot wallet to the partner' } });
      await partnerAdapter(partner).notifyDeposit?.(ref.partnerOrderId, txHash);
      await publishOrder(order.id);
    }
    if (order.side === 'SELL' && order.destinationType === 'inapp') await pushBalances({ userId, profileId: profile.id });
  } catch (err) {
    await transition(order.id, 'FAILED', 'system', `Partner refused the order: ${(err as Error).message}`, { failureReason: 'Partner unavailable' });
    throw new ApiError(502, 'partner_error', 'The partner could not take this order. Try another offer.');
  }
  return getOrder(order.id);
}

export async function getOrder(id: string) {
  const o = await prisma.order.findUnique({ where: { id }, include: { partner: true, events: { orderBy: { createdAt: 'asc' } } } });
  if (!o) throw notFound('Order');
  return serializeOrder(o);
}

/** The user says they sent coins from their own wallet (sell). */
export async function markDepositSent(userId: string, orderId: string) {
  const o = await prisma.order.findFirst({ where: { id: orderId, userId }, include: { partner: true } });
  if (!o) throw notFound('Order');
  if (o.side !== 'SELL' || o.destinationType !== 'own' || o.status !== 'AWAITING_PAYMENT') throw conflict('This order is not waiting for a deposit.');
  await prisma.orderEvent.create({ data: { orderId, source: 'api', detail: 'User says the coins are on their way' } });
  await partnerAdapter(o.partner).notifyDeposit?.(o.partnerOrderId!, '');
  await publishOrder(orderId);
  return getOrder(orderId);
}

export async function cancelOrder(userId: string, orderId: string) {
  const o = await prisma.order.findFirst({ where: { id: orderId, userId } });
  if (!o) throw notFound('Order');
  if (o.status !== 'AWAITING_PAYMENT' || o.side !== 'BUY') throw conflict('This order can no longer be cancelled.');
  await transition(orderId, 'CANCELLED', 'api', 'Cancelled by the user before payment');
  return getOrder(orderId);
}

// ───────────────────────── Partner webhooks ─────────────────────────

export async function handlePartnerEvent(partnerId: string, e: PartnerEvent) {
  await prisma.partner.update({ where: { id: partnerId }, data: { lastWebhookAt: new Date() } });
  hub.toStaff('partner.updated', { id: partnerId, lastWebhookAt: new Date().toISOString() });
  const o = await prisma.order.findFirst({ where: { partnerId, partnerOrderId: e.partnerOrderId }, include: { partner: true } });
  if (!o) return { ignored: true };
  const name = o.partner.name;
  switch (e.type) {
    case 'payment_confirmed':
      await transition(o.id, 'PAYMENT_CONFIRMED', 'webhook', 'Signature valid; confirmed by partner API');
      break;
    case 'payment_failed':
      await transition(o.id, 'FAILED', 'webhook', e.reason, { failureReason: e.reason });
      break;
    case 'crypto_sent':
      await transition(o.id, 'CRYPTO_SENT', 'webhook', `${name} broadcast the transfer`, { txHash: e.txHash });
      chain.watch?.(e.txHash);
      break;
    case 'crypto_received':
      await transition(o.id, 'PAYMENT_CONFIRMED', 'webhook', `${name} received the coins`);
      break;
    case 'payout_sent':
      await transition(o.id, 'PAYOUT_SENT', 'webhook', `${name} sent the payout${o.payoutLabel ? ` to ${o.payoutLabel}` : ''}`);
      break;
    case 'completed':
      await transition(o.id, 'COMPLETED', 'webhook', o.side === 'SELL' ? 'Payout settled' : 'Partner marked the order complete');
      break;
    case 'refunded':
      await transition(o.id, 'REFUNDED', 'webhook', e.reason);
      break;
  }
  return { ok: true };
}

/** The custody provider saw the buy's coins arrive in the customer's wallet. */
export async function completeBuyFromDeposit(orderId: string, txHash: string) {
  const o = await prisma.order.findUnique({ where: { id: orderId } });
  if (!o || o.status === 'COMPLETED') return;
  if (o.status === 'PAYMENT_CONFIRMED' || o.status === 'NEEDS_REVIEW') await transition(o.id, 'CRYPTO_SENT', 'system', 'Coins arrived in the wallet', o.txHash ? {} : { txHash });
  await transition(o.id, 'COMPLETED', 'system', 'Deposit confirmed in the wallet');
}

/**
 * The partner-delivery chain watcher: confirms buys sent to outside wallets.
 * Coins arriving in Onvo wallets come through the custody provider's webhooks.
 */
export function wireChainEvents() {
  chain.onEvent((e) => {
    if (e.type === 'tx_confirmed') handleTxConfirmed(e.txHash).catch((err) => console.error('[chain]', err));
  });
}

/** On-chain confirmation of a buy delivery. */
export async function handleTxConfirmed(txHash: string) {
  const o = await prisma.order.findFirst({ where: { txHash, side: 'BUY', status: { in: ['CRYPTO_SENT', 'NEEDS_REVIEW'] } } });
  if (o) {
    if (o.status === 'NEEDS_REVIEW') await transition(o.id, 'CRYPTO_SENT', 'system', 'Transfer seen on-chain');
    await transition(o.id, 'COMPLETED', 'system', 'Network confirmations reached');
  }
}

// ───────────────────────── Staff actions ─────────────────────────

/** Ask the partner for the latest status and apply it. */
export async function recheckOrder(actor: Actor, orderId: string) {
  const o = await prisma.order.findUnique({ where: { id: orderId }, include: { partner: true } });
  if (!o) throw notFound('Order');
  if (!o.partnerOrderId) throw conflict('This order has no partner reference yet.');
  const s = await partnerAdapter(o.partner).getStatus(o.partnerOrderId);
  await prisma.orderEvent.create({ data: { orderId, source: 'poll', detail: `Partner status: ${s.status.replace('_', ' ')}` } });
  await audit(actor, { category: 'orders', action: 'order.recheck', target: orderId, change: `Partner status: ${s.status}` });
  await publishOrder(orderId);
  return { partnerStatus: s.status, order: await getOrder(orderId) };
}

/** Resolve an order that needs review: move it to where the partner says it is. */
export async function resolveOrder(actor: Actor, orderId: string, note?: string) {
  const o = await prisma.order.findUnique({ where: { id: orderId }, include: { partner: true } });
  if (!o) throw notFound('Order');
  if (o.status !== 'NEEDS_REVIEW') throw conflict('Only orders that need review can be resolved.');
  const s = o.partnerOrderId ? await partnerAdapter(o.partner).getStatus(o.partnerOrderId) : { status: 'processing' as const, txHash: undefined };
  const fresh = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  if (fresh.status !== 'NEEDS_REVIEW') return getOrder(orderId); // a webhook moved it meanwhile
  let to: OrderStatus;
  if (s.status === 'failed') to = 'FAILED';
  else if (s.status === 'refunded') to = 'REFUNDED';
  else if (o.side === 'BUY') to = s.txHash || o.txHash ? 'CRYPTO_SENT' : 'PAYMENT_CONFIRMED';
  else to = s.status === 'completed' ? 'COMPLETED' : 'PAYOUT_SENT';
  const detail = `${actor.name}: ${note?.trim() || 'partner confirmed the transfer'}`;
  await transition(orderId, to, 'admin', detail, s.txHash ? { txHash: s.txHash } : {});
  if (to === 'CRYPTO_SENT' && (s.txHash ?? o.txHash)) chain.watch?.((s.txHash ?? o.txHash)!);
  await audit(actor, {
    category: 'orders',
    action: 'order.resolve',
    target: orderId,
    change: `${STATUS_LABEL.NEEDS_REVIEW} → ${STATUS_LABEL[to]}`,
  });
  return getOrder(orderId);
}

/** Orders with no partner update for a while after payment get flagged. */
export async function flagStuckOrders() {
  const cutoff = new Date(Date.now() - minutes(config.STUCK_AFTER_MINUTES));
  const stuck = await prisma.order.findMany({
    where: { status: 'PAYMENT_CONFIRMED', statusChangedAt: { lt: cutoff } },
    include: { partner: true },
    take: 50,
  });
  for (const o of stuck) {
    const ok = await transition(o.id, 'NEEDS_REVIEW', 'system', `No update for ${config.STUCK_AFTER_MINUTES} minutes`);
    if (ok) {
      await prisma.note.create({
        data: { orderId: o.id, authorName: 'System', body: `Flagged after ${config.STUCK_AFTER_MINUTES} minutes without a partner update.` },
      });
      await audit(SYSTEM, { category: 'orders', action: 'order.flag', target: o.id, change: 'Payment confirmed → Needs review' });
    }
  }
  return stuck.length;
}
