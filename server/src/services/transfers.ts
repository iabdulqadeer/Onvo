/**
 * Wallet transfers.
 *
 * Withdrawals go to saved addresses (24-hour lock, 2FA, daily limit,
 * screening, staff approval above a threshold) and are sent through the
 * custody provider as transaction requests. The withdrawal's ID is the
 * request's nonce, so a retry can never send twice. Sends to another Onvo
 * wallet settle in-app, instantly and without a network fee.
 *
 * Deposits arrive as provider webhooks, one per confirmation; a deposit is
 * credited once, when it reaches the chain's confirmation target. Coins a
 * partner delivers for an in-app buy are matched to the order, so the order
 * and the deposit never both credit.
 */
import { screening } from '../adapters/index.ts';
import { prisma, type Prisma, type Profile, type Transfer, type User } from '../db.ts';
import { FINAL_STAGES, type CustodyEvent, type RequestStage } from '../integrations/custody.ts';
import { assetInfo, shortAddress, type AssetInfo, type Network } from '../lib/assets.ts';
import { ApiError, badRequest, conflict, forbidden, notFound } from '../lib/errors.ts';
import { D, fmt } from '../lib/money.ts';
import { hours, startOfDay } from '../lib/time.ts';
import { hub } from '../realtime/hub.ts';
import { audit, SYSTEM, type Actor } from './audit.ts';
import { raiseAlert } from './compliance.ts';
import {
  assetRow,
  custodyProvider,
  ensureCustodyAccount,
  hotWallet,
  providerAssetId,
  requireAssetFeature,
  requireCustody,
  requireFeature,
} from './custody.ts';
import { credit, debit, pushBalances, type Holder } from './ledger.ts';
import { usdPrice } from './pricing.ts';
import { assertActive } from './profiles.ts';
import { serializeTransfer } from './serialize.ts';
import { getSetting } from './settings.ts';
import { requireVerified, walletFor } from './wallets.ts';

export const ADDRESS_LOCK_MS = hours(24);

const holder = (t: Pick<Transfer, 'userId' | 'profileId'>): Holder => ({ userId: t.userId, profileId: t.profileId });

export async function publishTransfer(t: Pick<Transfer, 'id'>) {
  const full = await prisma.transfer.findUniqueOrThrow({ where: { id: t.id }, include: { user: true, addressBook: true } });
  const data = serializeTransfer(full);
  hub.toUser(full.userId, 'transfer.updated', data);
  hub.toStaff('transfer.updated', data);
  hub.toStaff('stats.changed', { reason: 'transfer' });
}

/** Chain of an address book entry, for checking it against an asset. */
function sameChain(entryNetwork: string, a: AssetInfo) {
  return entryNetwork === a.network;
}

export async function addAddress(userId: string, input: { label: string; network: Network; address: string }) {
  const address = input.address.trim();
  // Format check first; the custody provider's validator is authoritative when available.
  const probe = { TRC20: 'USDT_TRC20', ERC20: 'USDT_ERC20', BEP20: 'USDT_BEP20', BTC: 'BTC' }[input.network];
  const p = custodyProvider();
  let valid: boolean;
  try {
    valid = p ? await p.validateAddress(assetInfo(probe), address) : false;
  } catch {
    const { isValidAddress } = await import('../lib/assets.ts');
    valid = isValidAddress(input.network, address);
  }
  if (!valid) throw badRequest(`Enter a valid ${input.network} address.`, 'invalid_address');
  const exists = await prisma.addressBookEntry.findUnique({ where: { userId_network_address: { userId, network: input.network, address } } });
  if (exists) throw conflict('This address is already saved.');
  const entry = await prisma.addressBookEntry.create({
    data: { userId, label: input.label.trim() || 'Wallet', network: input.network, address, unlocksAt: new Date(Date.now() + ADDRESS_LOCK_MS) },
  });
  await audit({ type: 'user', id: userId, name: 'Customer' }, { category: 'wallet', action: 'address.add', target: shortAddress(address), change: `Saved · unlocks in 24 h` });
  return entry;
}

export interface SendInput {
  asset: string;
  addressBookId: string;
  amount: number;
}

interface Prepared {
  a: AssetInfo;
  amount: ReturnType<typeof D>;
  fee: ReturnType<typeof D>;
  usdValue: number;
  entry: { id: string; address: string; label: string };
  internal: { profileId: string; userId: string; walletId: string } | null;
}

/** Checks shared by the fee estimate and the send itself. */
async function prepare(user: User, profile: Profile, input: SendInput): Promise<Prepared> {
  await requireFeature('withdrawals', 'Withdrawals are switched off right now.');
  await requireCustody();
  requireVerified(user, 'send from the wallet');
  assertActive(profile);
  if (user.withdrawalsPausedUntil && user.withdrawalsPausedUntil > new Date()) {
    throw forbidden('Withdrawals are paused for 24 hours after a password or 2FA change.', 'withdrawals_paused');
  }
  const a = assetInfo(input.asset);
  const row = await requireAssetFeature(a.code, 'withdrawalsEnabled');
  const entry = await prisma.addressBookEntry.findFirst({ where: { id: input.addressBookId, userId: user.id } });
  if (!entry) throw notFound('Saved address');
  if (!sameChain(entry.network, a)) throw badRequest(`This address is for ${entry.network}, not ${a.network}.`, 'network_mismatch');
  if (entry.unlocksAt > new Date()) throw forbidden('Sending to a new address unlocks 24 hours after you add it.', 'address_locked');
  if (!(input.amount > 0)) throw badRequest('Enter an amount.');
  const amount = D(input.amount).toDecimalPlaces(8);
  if (amount.lt(row.minWithdrawal)) throw badRequest(`The smallest withdrawal is ${fmt(row.minWithdrawal, a.decimals)} ${a.coin}.`, 'below_minimum');

  // Another Onvo wallet: settle in-app.
  const target = await prisma.wallet.findFirst({ where: { address: entry.address, asset: a.code, NOT: { profileId: profile.id } } });
  const internal = target ? { profileId: target.profileId, userId: target.userId, walletId: target.id } : null;
  const fee = internal ? D(0) : D(row.withdrawalFee);
  return { a, amount, fee, usdValue: Number(amount) * usdPrice(a.coin), entry, internal };
}

/** What a withdrawal will cost, before the customer confirms it. */
export async function estimateSend(user: User, profile: Profile, input: SendInput) {
  const x = await prepare(user, profile, input);
  const bal = await prisma.balance.findUnique({ where: { profileId_asset: { profileId: profile.id, asset: x.a.code } } });
  const available = Number(bal?.amount ?? 0);
  let network: { fee: string; unit: string; paidBy: string } | null = null;
  let warning: string | null = null;
  if (!x.internal) {
    const p = await requireCustody();
    try {
      const s = await getSetting('custody');
      const assetId = await providerAssetId(p, x.a);
      const src = s.withdrawalSource === 'hot_wallet' ? await hotWallet(p, x.a) : { accountId: await ensureCustodyAccount(p, profile), address: (await walletFor(profile.id, x.a.code))?.address ?? '' };
      if (src.address) {
        const q = await p.estimateFee({ accountId: src.accountId, asset: x.a, providerAssetId: assetId, from: src.address, to: x.entry.address, amount: x.amount.toString() });
        network = { fee: q.feeNative.toString(), unit: q.nativeUnit, paidBy: 'Onvo' };
        if (q.error) warning = `The network may refuse this transfer right now (${q.error}). Try again later or contact support.`;
      }
    } catch {
      warning = null; // The estimate is informational; the send itself checks again.
    }
  }
  const total = x.amount.add(x.fee);
  return {
    asset: x.a.code,
    amount: x.amount.toFixed(x.a.decimals),
    fee: x.fee.toFixed(x.a.decimals),
    total: total.toFixed(x.a.decimals),
    receive: x.amount.toFixed(x.a.decimals),
    available: available.toFixed(x.a.decimals),
    enough: total.lte(available),
    internal: !!x.internal,
    network,
    warning,
    to: { label: x.entry.label, address: x.entry.address },
  };
}

/** Validate and create a withdrawal. 2FA is checked by the route before this runs. */
export async function requestSend(user: User, profile: Profile, input: SendInput) {
  const x = await prepare(user, profile, input);
  const { a, amount, fee, usdValue, entry } = x;
  const h: Holder = { userId: user.id, profileId: profile.id };

  const sentToday = await prisma.transfer.aggregate({
    where: { userId: user.id, direction: 'OUT', createdAt: { gte: startOfDay() }, status: { notIn: ['REJECTED', 'FAILED'] } },
    _sum: { usdValue: true },
  });
  if (Number(sentToday._sum.usdValue ?? 0) + usdValue > Number(user.limitWithdrawDaily)) {
    throw forbidden(`This is above your daily withdrawal limit of ${fmt(user.limitWithdrawDaily, 0)} USD.`, 'limit_exceeded');
  }
  const wallet = await walletFor(profile.id, a.code);

  if (x.internal) {
    const out = await prisma.$transaction(async (tx) => {
      const t = await tx.transfer.create({
        data: { userId: user.id, profileId: profile.id, walletId: wallet?.id, direction: 'OUT', asset: a.code, amount, networkFee: 0, usdValue, address: entry.address, addressBookId: entry.id, status: 'COMPLETED', providerStatus: 'internal' },
      });
      await debit(tx, h, a.code, amount, 'withdrawal', t.id);
      const inT = await tx.transfer.create({
        data: { userId: x.internal!.userId, profileId: x.internal!.profileId, walletId: x.internal!.walletId, direction: 'IN', asset: a.code, amount, usdValue, address: entry.address, status: 'COMPLETED', providerStatus: 'internal', txHash: `onvo:${t.id}` },
      });
      await credit(tx, { userId: x.internal!.userId, profileId: x.internal!.profileId }, a.code, amount, 'deposit', inT.id);
      return { t, inT };
    });
    await audit({ type: 'user', id: user.id, name: 'Customer' }, { category: 'wallet', action: 'withdrawal.internal', target: user.email, change: `${fmt(amount, a.decimals)} ${a.coin} to another Onvo wallet` });
    await publishTransfer(out.t);
    await publishTransfer(out.inT);
    await pushBalances(h);
    await pushBalances({ userId: x.internal.userId, profileId: x.internal.profileId });
    return serializeTransfer(await prisma.transfer.findUniqueOrThrow({ where: { id: out.t.id }, include: { addressBook: true } }));
  }

  const risk = await screening.screenAddress(a.network, entry.address);
  const threshold = await getSetting('manualApprovalUsd');
  const status = risk.risk === 'HIGH' ? 'HELD' : usdValue > threshold || risk.risk === 'MEDIUM' ? 'PENDING_APPROVAL' : 'PROCESSING';

  const t = await prisma.$transaction(async (tx) => {
    const t = await tx.transfer.create({
      data: { userId: user.id, profileId: profile.id, walletId: wallet?.id, direction: 'OUT', asset: a.code, amount, networkFee: fee, usdValue, address: entry.address, addressBookId: entry.id, status, risk: risk.risk },
    });
    await debit(tx, h, a.code, amount.add(fee), 'withdrawal', t.id);
    return t;
  });

  if (status === 'HELD') {
    await raiseAlert({
      severity: 'HIGH',
      kind: 'Wallet screening',
      title: 'High-risk withdrawal address',
      description: `${risk.reason ?? 'The destination address is linked to a high-risk service'}. The withdrawal is held until someone decides.`,
      subject: `${fmt(amount, a.decimals)} ${a.coin} · ${user.email}`,
      source: screening.vendor,
      userId: user.id,
      transferId: t.id,
    });
  }
  await pushBalances(h);
  if (status === 'PROCESSING') await dispatch(t.id);
  else await publishTransfer(t);
  return serializeTransfer(await prisma.transfer.findUniqueOrThrow({ where: { id: t.id }, include: { addressBook: true } }));
}

/**
 * Hand a withdrawal to the custody provider. Safe to call again: the transfer
 * ID is the request nonce, and a request already made is never made twice.
 */
export async function dispatch(transferId: string) {
  const t = await prisma.transfer.findUniqueOrThrow({ where: { id: transferId }, include: { profile: true } });
  if (t.status !== 'PROCESSING' || t.providerRequestId) return;
  const p = custodyProvider();
  if (!p) return;
  const a = assetInfo(t.asset);
  try {
    const s = await getSetting('custody');
    const assetId = await providerAssetId(p, a);
    let src: { accountId: string; address: string };
    if (s.withdrawalSource === 'hot_wallet') src = await hotWallet(p, a);
    else {
      const w = await walletFor(t.profileId, a.code);
      if (!w) throw new ApiError(409, 'no_wallet', `There is no ${a.label} wallet to send from.`);
      src = { accountId: await ensureCustodyAccount(p, t.profile), address: w.address };
    }
    const res = await p.send({ accountId: src.accountId, asset: a, providerAssetId: assetId, from: src.address, to: t.address, amount: t.amount.toString(), note: `Onvo withdrawal ${t.id}`, nonce: t.id });
    await prisma.transfer.update({ where: { id: t.id }, data: { providerRequestId: res.requestId, providerStatus: res.stage } });
    await publishTransfer(t);
    if (res.stage !== 'awaiting_approval') await applyRequestStage(res.requestId, res.stage);
  } catch (err) {
    const e = err as { retryable?: boolean; message?: string; code?: string; name?: string };
    const transient = e.retryable || e.name === 'TimeoutError' || e.name === 'TypeError';
    if (transient) {
      // Left as is; the sync job retries with the same nonce.
      await prisma.transfer.update({ where: { id: t.id }, data: { providerStatus: 'dispatch_retry', failedReason: e.message ?? 'Provider unreachable' } });
      return;
    }
    await failTransfer(t.id, `Custody provider refused the withdrawal: ${e.code ? `${e.code}: ` : ''}${e.message ?? String(err)}`);
  }
}

/**
 * A sell paid from the in-app wallet: send the order's coins to the partner's
 * deposit address through the custody provider. The balance was already
 * debited when the order was placed; the transfer only moves the coins.
 */
export async function sendOrderCoins(order: { id: string; userId: string; profileId: string; asset: string; cryptoAmount: Prisma.Decimal | number }, to: string) {
  const existing = await prisma.transfer.findFirst({ where: { orderId: order.id, direction: 'OUT' } });
  if (existing) return existing;
  const a = assetInfo(order.asset);
  const t = await prisma.transfer.create({
    data: {
      userId: order.userId,
      profileId: order.profileId,
      orderId: order.id,
      direction: 'OUT',
      asset: a.code,
      amount: order.cryptoAmount,
      usdValue: Number(order.cryptoAmount) * usdPrice(a.coin),
      address: to,
      status: 'PROCESSING',
    },
  });
  await dispatch(t.id);
  return t;
}

/** Give the coins back and mark the withdrawal failed. */
async function failTransfer(id: string, reason: string, status: 'FAILED' | 'REJECTED' = 'FAILED') {
  const done = await prisma.$transaction(async (tx) => {
    const t = await tx.transfer.findUniqueOrThrow({ where: { id } });
    const res = await tx.transfer.updateMany({ where: { id, status: { in: ['PROCESSING', 'SENT', 'PENDING_APPROVAL', 'HELD'] } }, data: { status, failedReason: reason } });
    if (res.count !== 1) return null;
    // A sell's coins are returned by the order's own reversal, not here.
    if (!t.orderId) await credit(tx, holder(t), t.asset, t.amount.add(t.networkFee), 'withdrawal_reversal', t.id);
    return t;
  });
  if (!done) return;
  if (done.orderId) {
    const { failOrderDelivery } = await import('./orders.ts');
    await failOrderDelivery(done.orderId, reason);
  }
  const a = assetInfo(done.asset);
  await audit(SYSTEM, { category: 'wallet', action: 'withdrawal.fail', target: shortAddress(done.address), change: `${fmt(done.amount, a.decimals)} ${a.coin} returned: ${reason}` });
  await publishTransfer(done);
  await pushBalances(holder(done));
}

/** Apply a stage reported by the provider (webhook or poll). Idempotent. */
export async function applyRequestStage(requestId: string, stage: RequestStage, txHash?: string, reason?: string) {
  const t = await prisma.transfer.findUnique({ where: { providerRequestId: requestId } });
  if (!t) return { ignored: true };
  if (t.status === 'COMPLETED' || t.status === 'FAILED' || t.status === 'REJECTED') return { ok: true, final: true };
  if (stage === 'failed' || stage === 'rejected') {
    await prisma.transfer.update({ where: { id: t.id }, data: { providerStatus: stage, txHash: txHash ?? t.txHash } });
    await failTransfer(t.id, reason ?? (stage === 'rejected' ? 'Rejected by the custody approvers' : 'The network refused the transfer'));
    return { ok: true };
  }
  const status = stage === 'mined' ? 'COMPLETED' : stage === 'broadcast' ? 'SENT' : 'PROCESSING';
  await prisma.transfer.update({ where: { id: t.id }, data: { status, providerStatus: stage, txHash: txHash ?? t.txHash } });
  const hash = txHash ?? t.txHash;
  if (t.orderId && hash && (stage === 'broadcast' || stage === 'mined')) {
    const { orderCoinsSent } = await import('./orders.ts');
    await orderCoinsSent(t.orderId, hash);
  }
  if (stage === 'mined') {
    const s = await getSetting('custody');
    if (s.withdrawalSource === 'hot_wallet') await prisma.treasuryAsset.updateMany({ where: { asset: t.asset }, data: { hot: { decrement: t.amount } } });
  }
  await publishTransfer(t);
  return { ok: true };
}

export async function approveTransfer(actor: Actor & { id: string }, id: string) {
  const t = await prisma.transfer.findUnique({ where: { id }, include: { user: true } });
  if (!t) throw notFound('Withdrawal');
  const res = await prisma.transfer.updateMany({
    where: { id, status: { in: ['PENDING_APPROVAL', 'HELD'] } },
    data: { status: 'PROCESSING', decidedById: actor.id, decidedAt: new Date() },
  });
  if (res.count !== 1) throw conflict('This withdrawal was already decided.');
  const a = assetInfo(t.asset);
  await audit(actor, { category: 'wallet', action: 'withdrawal.approve', target: t.user.email, change: `${fmt(t.amount, a.decimals)} ${a.coin} approved` });
  await dispatch(id);
  await prisma.complianceAlert.updateMany({ where: { transferId: id, status: { in: ['OPEN', 'ESCALATED'] } }, data: { status: 'CLEARED', closedAt: new Date(), caseNote: `Withdrawal approved by ${actor.name}` } });
  return serializeTransfer(await prisma.transfer.findUniqueOrThrow({ where: { id }, include: { user: true, addressBook: true } }));
}

export async function rejectTransfer(actor: Actor & { id: string }, id: string, reason = 'Rejected by staff') {
  const t = await prisma.transfer.findUnique({ where: { id }, include: { user: true } });
  if (!t) throw notFound('Withdrawal');
  await prisma.$transaction(async (tx) => {
    const res = await tx.transfer.updateMany({
      where: { id, status: { in: ['PENDING_APPROVAL', 'HELD'] } },
      data: { status: 'REJECTED', decidedById: actor.id, decidedAt: new Date(), failedReason: reason },
    });
    if (res.count !== 1) throw conflict('This withdrawal was already decided.');
    await credit(tx, holder(t), t.asset, t.amount.add(t.networkFee), 'withdrawal_reversal', t.id);
  });
  const a = assetInfo(t.asset);
  await audit(actor, { category: 'wallet', action: 'withdrawal.reject', target: t.user.email, change: `${fmt(t.amount, a.decimals)} ${a.coin} rejected: ${reason}` });
  await publishTransfer(t);
  await pushBalances(holder(t));
  return serializeTransfer(await prisma.transfer.findUniqueOrThrow({ where: { id }, include: { user: true, addressBook: true } }));
}

// ───────────────────────── Deposits ─────────────────────────

const near = (x: number, y: number) => Math.abs(x - y) <= Math.max(y * 0.02, 1e-8);

/** A deposit gained a confirmation. Credits once, when the target is reached. */
export async function handleDeposit(e: Extract<CustodyEvent, { kind: 'deposit' }>) {
  // Find the wallet: same address, and the asset the provider names (by ID, else by unit).
  const candidates = await prisma.wallet.findMany({ where: { address: { equals: e.address, mode: 'insensitive' } }, include: { profile: true } });
  if (!candidates.length) return { ignored: 'unknown_address' };
  const rows = await prisma.cryptoAsset.findMany({ where: { code: { in: candidates.map((w) => w.asset) } } });
  const wallet =
    candidates.find((w) => {
      const r = rows.find((x) => x.code === w.asset);
      return e.providerAssetId && (r?.providerAssetIdMain === e.providerAssetId || r?.providerAssetIdTest === e.providerAssetId || `sim-${w.asset.toLowerCase()}` === e.providerAssetId);
    }) ?? candidates.find((w) => assetInfo(w.asset).chain.unit === e.unit.toUpperCase());
  if (!wallet) return { ignored: 'unknown_asset' };
  const a = assetInfo(wallet.asset);
  const amount = D(e.amount);
  if (!amount.gt(0)) return { ignored: 'zero' };
  const final = e.confirmations >= e.target;
  const h: Holder = { userId: wallet.userId, profileId: wallet.profileId };

  // Upsert by (direction, tx, address, asset): one row per deposit, whatever the number of webhooks.
  const key = { direction_txHash_address_asset: { direction: 'IN' as const, txHash: e.txHash, address: wallet.address, asset: a.code } };
  const t = await prisma.transfer.upsert({
    where: key,
    create: { userId: wallet.userId, profileId: wallet.profileId, walletId: wallet.id, direction: 'IN', asset: a.code, amount, usdValue: Number(amount) * usdPrice(a.coin), address: wallet.address, status: 'PROCESSING', txHash: e.txHash, confirmations: e.confirmations, providerStatus: `${e.confirmations}/${e.target}` },
    update: { confirmations: e.confirmations, providerStatus: `${e.confirmations}/${e.target}` },
  });
  if (!final) {
    await publishTransfer(t);
    return { ok: true, pending: true };
  }

  const order = await matchBuyOrder(wallet.profileId, wallet.address, a.code, Number(amount), e.txHash);
  const credited = await prisma.$transaction(async (tx) => {
    if (order) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${order.id}))`;
    const res = await tx.transfer.updateMany({ where: { id: t.id, status: { not: 'COMPLETED' } }, data: { status: 'COMPLETED', orderId: order?.id ?? null } });
    if (res.count !== 1) return false;
    // An in-app buy the order already credited: record the deposit, do not credit again.
    const orderCredited = order ? await tx.ledgerEntry.findFirst({ where: { refId: order.id, kind: 'order_credit' } }) : null;
    if (orderCredited) return false;
    await credit(tx, h, a.code, amount, 'deposit', t.id);
    await tx.treasuryAsset.updateMany({ where: { asset: a.code }, data: { hot: { increment: amount } } });
    return true;
  });
  await publishTransfer(t);
  if (credited) await pushBalances(h);
  if (order) {
    const { completeBuyFromDeposit } = await import('./orders.ts');
    await completeBuyFromDeposit(order.id, e.txHash);
  }
  return { ok: true, credited };
}

/** An open in-app buy that this deposit delivers. */
async function matchBuyOrder(profileId: string, address: string, asset: string, amount: number, txHash: string) {
  const byHash = await prisma.order.findFirst({ where: { profileId, side: 'BUY', destinationType: 'inapp', txHash } });
  if (byHash) return byHash;
  const open = await prisma.order.findMany({
    where: { profileId, side: 'BUY', destinationType: 'inapp', asset, destinationAddress: { equals: address, mode: 'insensitive' }, status: { in: ['PAYMENT_CONFIRMED', 'CRYPTO_SENT', 'NEEDS_REVIEW'] } },
    orderBy: { createdAt: 'asc' },
  });
  for (const o of open) {
    const linked = await prisma.transfer.findFirst({ where: { orderId: o.id } });
    if (!linked && near(amount, Number(o.cryptoAmount))) return o;
  }
  return null;
}

// ───────────────────────── Provider events and sync ─────────────────────────

export async function handleCustodyEvent(e: CustodyEvent) {
  if (e.kind === 'request') return applyRequestStage(e.requestId, e.stage, e.txHash, e.reason);
  return handleDeposit(e);
}

/**
 * Catch up on withdrawals whose webhooks were missed: ask the provider for
 * each open request's status, and retry dispatches that hit a network error.
 */
export async function syncOpenWithdrawals() {
  const p = custodyProvider();
  if (!p) return 0;
  const open = await prisma.transfer.findMany({
    where: { direction: 'OUT', status: { in: ['PROCESSING', 'SENT'] }, updatedAt: { lt: new Date(Date.now() - 60_000) } },
    take: 50,
  });
  for (const t of open) {
    try {
      if (!t.providerRequestId) {
        if (t.providerStatus !== 'internal') await dispatch(t.id);
        continue;
      }
      const r = await p.getRequest(t.providerRequestId);
      if (r.stage !== t.providerStatus || FINAL_STAGES.includes(r.stage)) await applyRequestStage(t.providerRequestId, r.stage, r.txHash, r.reason);
      else await prisma.transfer.update({ where: { id: t.id }, data: { updatedAt: new Date() } });
    } catch (err) {
      console.error('[custody sync]', t.id, (err as Error).message);
    }
  }
  return open.length;
}
