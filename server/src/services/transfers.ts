/**
 * In-app wallet transfers: sends to saved addresses (with the 24-hour lock,
 * 2FA, limits, screening and manual approval above a threshold) and incoming
 * deposits.
 */
import { chain, screening, type ChainEvent } from '../adapters/index.ts';
import { prisma, type Transfer } from '../db.ts';
import { assetInfo, isValidAddress, shortAddress, type Network } from '../lib/assets.ts';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.ts';
import { D, fmt } from '../lib/money.ts';
import { hours, startOfDay } from '../lib/time.ts';
import { hub } from '../realtime/hub.ts';
import { audit, type Actor } from './audit.ts';
import { raiseAlert } from './compliance.ts';
import { credit, debit, pushBalances } from './ledger.ts';
import { handleTxConfirmed } from './orders.ts';
import { usdPrice } from './pricing.ts';
import { serializeTransfer } from './serialize.ts';
import { getSetting } from './settings.ts';

export const ADDRESS_LOCK_MS = hours(24);

async function publishTransfer(t: Transfer) {
  const full = await prisma.transfer.findUniqueOrThrow({ where: { id: t.id }, include: { user: true, addressBook: true } });
  const data = serializeTransfer(full);
  hub.toUser(t.userId, 'transfer.updated', data);
  hub.toStaff('transfer.updated', data);
  hub.toStaff('stats.changed', { reason: 'transfer' });
}

export async function addAddress(userId: string, input: { label: string; network: Network; address: string }) {
  const address = input.address.trim();
  if (!isValidAddress(input.network, address)) throw badRequest(`Enter a valid ${input.network} address.`, 'invalid_address');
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

/** Validate and create a send. 2FA is checked by the route before this runs. */
export async function requestSend(userId: string, input: SendInput) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.status === 'FROZEN') throw forbidden('Your account is frozen. Contact support.', 'account_frozen');
  if (user.kycStatus !== 'LEVEL1' && user.kycStatus !== 'LEVEL2') throw forbidden('Verify your identity to send from the wallet.', 'kyc_required');
  if (user.withdrawalsPausedUntil && user.withdrawalsPausedUntil > new Date()) {
    throw forbidden('Withdrawals are paused for 24 hours after a password or 2FA change.', 'withdrawals_paused');
  }
  const a = assetInfo(input.asset);
  const entry = await prisma.addressBookEntry.findFirst({ where: { id: input.addressBookId, userId } });
  if (!entry) throw notFound('Saved address');
  if (entry.network !== a.network) throw badRequest(`This address is for ${entry.network}, not ${a.network}.`, 'network_mismatch');
  if (entry.unlocksAt > new Date()) throw forbidden('Sending to a new address unlocks 24 hours after you add it.', 'address_locked');
  if (!(input.amount > 0)) throw badRequest('Enter an amount.');

  const amount = D(input.amount).toDecimalPlaces(a.decimals);
  const fee = D(a.networkFee);
  const usdValue = Number(amount) * usdPrice(a.coin);

  const sentToday = await prisma.transfer.aggregate({
    where: { userId, direction: 'OUT', createdAt: { gte: startOfDay() }, status: { notIn: ['REJECTED', 'FAILED'] } },
    _sum: { usdValue: true },
  });
  if (Number(sentToday._sum.usdValue ?? 0) + usdValue > Number(user.limitWithdrawDaily)) {
    throw forbidden(`This is above your daily withdrawal limit of ${fmt(user.limitWithdrawDaily, 0)} USD.`, 'limit_exceeded');
  }

  const risk = await screening.screenAddress(a.network, entry.address);
  const threshold = await getSetting('manualApprovalUsd');
  const status = risk.risk === 'HIGH' ? 'HELD' : usdValue > threshold || risk.risk === 'MEDIUM' ? 'PENDING_APPROVAL' : 'PROCESSING';

  const t = await prisma.$transaction(async (tx) => {
    const t = await tx.transfer.create({
      data: {
        userId,
        direction: 'OUT',
        asset: a.code,
        amount,
        networkFee: fee,
        usdValue,
        address: entry.address,
        addressBookId: entry.id,
        status,
        risk: risk.risk,
      },
    });
    await debit(tx, userId, a.code, amount.add(fee), 'withdrawal', t.id);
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
      userId,
      transferId: t.id,
    });
  }
  if (status === 'PROCESSING') await broadcast(t.id);
  else await publishTransfer(t);
  await pushBalances(userId);
  return serializeTransfer(await prisma.transfer.findUniqueOrThrow({ where: { id: t.id }, include: { addressBook: true } }));
}

async function broadcast(transferId: string) {
  const t = await prisma.transfer.findUniqueOrThrow({ where: { id: transferId } });
  const { txHash } = await chain.send({ asset: t.asset, to: t.address, amount: Number(t.amount) });
  const updated = await prisma.transfer.update({ where: { id: t.id }, data: { status: 'SENT', txHash } });
  await prisma.treasuryAsset.updateMany({ where: { asset: t.asset }, data: { hot: { decrement: t.amount } } });
  await publishTransfer(updated);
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
  await broadcast(id);
  await prisma.complianceAlert.updateMany({ where: { transferId: id, status: { in: ['OPEN', 'ESCALATED'] } }, data: { status: 'CLEARED', closedAt: new Date(), caseNote: `Withdrawal approved by ${actor.name}` } });
  return serializeTransfer(await prisma.transfer.findUniqueOrThrow({ where: { id }, include: { user: true, addressBook: true } }));
}

export async function rejectTransfer(actor: Actor & { id: string }, id: string, reason = 'Rejected by staff') {
  const t = await prisma.transfer.findUnique({ where: { id }, include: { user: true } });
  if (!t) throw notFound('Withdrawal');
  await prisma.$transaction(async (tx) => {
    const res = await tx.transfer.updateMany({
      where: { id, status: { in: ['PENDING_APPROVAL', 'HELD'] } },
      data: { status: 'REJECTED', decidedById: actor.id, decidedAt: new Date() },
    });
    if (res.count !== 1) throw conflict('This withdrawal was already decided.');
    await credit(tx, t.userId, t.asset, t.amount.add(t.networkFee), 'withdrawal_reversal', t.id);
  });
  const a = assetInfo(t.asset);
  await audit(actor, { category: 'wallet', action: 'withdrawal.reject', target: t.user.email, change: `${fmt(t.amount, a.decimals)} ${a.coin} rejected: ${reason}` });
  await publishTransfer(await prisma.transfer.findUniqueOrThrow({ where: { id } }));
  await pushBalances(t.userId);
  return serializeTransfer(await prisma.transfer.findUniqueOrThrow({ where: { id }, include: { user: true, addressBook: true } }));
}

// ───────────────────────── Chain events ─────────────────────────

export async function handleChainEvent(e: ChainEvent) {
  if (e.type === 'tx_confirmed') {
    const t = await prisma.transfer.findFirst({ where: { txHash: e.txHash, status: 'SENT' } });
    if (t) {
      const updated = await prisma.transfer.update({ where: { id: t.id }, data: { status: 'COMPLETED' } });
      await publishTransfer(updated);
    }
    await handleTxConfirmed(e.txHash);
    return;
  }
  // Incoming deposit to a user's address.
  const dep = await prisma.depositAddress.findUnique({ where: { address: e.address } });
  if (!dep) return;
  const a = assetInfo(e.asset);
  const t = await prisma.$transaction(async (tx) => {
    const t = await tx.transfer.create({
      data: {
        userId: dep.userId,
        direction: 'IN',
        asset: e.asset,
        amount: e.amount,
        usdValue: e.amount * usdPrice(a.coin),
        address: e.from,
        status: 'COMPLETED',
        txHash: e.txHash,
      },
    });
    await credit(tx, dep.userId, e.asset, e.amount, 'deposit', t.id);
    await tx.treasuryAsset.updateMany({ where: { asset: e.asset }, data: { hot: { increment: e.amount } } });
    return t;
  });
  await publishTransfer(t);
  await pushBalances(dep.userId);
}

export function wireChainEvents() {
  chain.onEvent((e) => {
    handleChainEvent(e).catch((err) => console.error('[chain]', err));
  });
}
