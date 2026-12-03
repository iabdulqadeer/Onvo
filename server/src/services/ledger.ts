import { prisma, type Tx } from '../db.ts';
import { ApiError } from '../lib/errors.ts';
import { D, type Dec } from '../lib/money.ts';
import { hub } from '../realtime/hub.ts';

/** Who holds a balance: a profile (personal or business) of a user. */
export interface Holder {
  userId: string;
  profileId: string;
}

/** Add to a profile's balance. Writes a ledger entry and updates the balance row in the same transaction. */
export async function credit(db: Tx, h: Holder, asset: string, amount: Dec | number, kind: string, refId?: string) {
  const amt = D(amount);
  await db.ledgerEntry.create({ data: { userId: h.userId, profileId: h.profileId, asset, amount: amt, kind, refId } });
  await db.balance.upsert({
    where: { profileId_asset: { profileId: h.profileId, asset } },
    create: { userId: h.userId, profileId: h.profileId, asset, amount: amt },
    update: { amount: { increment: amt } },
  });
}

/** Take from a profile's balance; fails without changing anything if funds are short. */
export async function debit(db: Tx, h: Holder, asset: string, amount: Dec | number, kind: string, refId?: string) {
  const amt = D(amount);
  const res = await db.balance.updateMany({
    where: { profileId: h.profileId, asset, amount: { gte: amt } },
    data: { amount: { decrement: amt } },
  });
  if (res.count !== 1) throw new ApiError(400, 'insufficient_funds', 'Not enough balance for this amount.');
  await db.ledgerEntry.create({ data: { userId: h.userId, profileId: h.profileId, asset, amount: amt.neg(), kind, refId } });
}

export async function balancesOf(profileId: string, db: Tx = prisma) {
  const rows = await db.balance.findMany({ where: { profileId } });
  return Object.fromEntries(rows.map((r) => [r.asset, r.amount]));
}

/** Tell the customer's open apps that a profile's balances changed. */
export async function pushBalances(h: Holder) {
  const rows = await prisma.balance.findMany({ where: { profileId: h.profileId } });
  hub.toUser(h.userId, 'balances.updated', { profileId: h.profileId, balances: Object.fromEntries(rows.map((r) => [r.asset, r.amount.toString()])) });
}
