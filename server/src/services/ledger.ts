import { prisma, type Tx } from '../db.ts';
import { ApiError } from '../lib/errors.ts';
import { D, type Dec } from '../lib/money.ts';
import { hub } from '../realtime/hub.ts';

/** Add to a user's balance. Writes a ledger entry and updates the balance row in the same transaction. */
export async function credit(db: Tx, userId: string, asset: string, amount: Dec | number, kind: string, refId?: string) {
  const amt = D(amount);
  await db.ledgerEntry.create({ data: { userId, asset, amount: amt, kind, refId } });
  await db.balance.upsert({
    where: { userId_asset: { userId, asset } },
    create: { userId, asset, amount: amt },
    update: { amount: { increment: amt } },
  });
}

/** Take from a user's balance; fails without changing anything if funds are short. */
export async function debit(db: Tx, userId: string, asset: string, amount: Dec | number, kind: string, refId?: string) {
  const amt = D(amount);
  const res = await db.balance.updateMany({
    where: { userId, asset, amount: { gte: amt } },
    data: { amount: { decrement: amt } },
  });
  if (res.count !== 1) throw new ApiError(400, 'insufficient_funds', 'Not enough balance for this amount.');
  await db.ledgerEntry.create({ data: { userId, asset, amount: amt.neg(), kind, refId } });
}

export async function balancesOf(userId: string, db: Tx = prisma) {
  const rows = await db.balance.findMany({ where: { userId } });
  return Object.fromEntries(rows.map((r) => [r.asset, r.amount]));
}

export async function pushBalances(userId: string) {
  const rows = await prisma.balance.findMany({ where: { userId } });
  hub.toUser(userId, 'balances.updated', Object.fromEntries(rows.map((r) => [r.asset, r.amount.toString()])));
}
