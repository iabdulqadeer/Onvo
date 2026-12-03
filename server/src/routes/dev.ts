import type { FastifyInstance } from 'fastify';
import { outbox } from '../adapters/simulator.ts';
import { prisma } from '../db.ts';
import { requireUser } from '../auth/guards.ts';
import { ASSET_CODES, assetInfo } from '../lib/assets.ts';
import { badRequest } from '../lib/errors.ts';
import { parse, z } from '../lib/validate.ts';
import { custodyProvider, simCustody } from '../services/custody.ts';
import { profileOf } from '../services/profiles.ts';
import { createWallet } from '../services/wallets.ts';

/** Simulator-only helpers. Not registered in production. */
export async function devRoutes(app: FastifyInstance) {
  app.get('/outbox', async () => ({ messages: outbox.slice(-20).reverse() }));

  // Pretend coins arrived in one of the profile's wallets from an outside wallet.
  app.post('/deposit', { preHandler: requireUser() }, async (req) => {
    const body = parse(z.object({ asset: z.enum(ASSET_CODES as [string, ...string[]]), amount: z.coerce.number().positive().max(100_000) }), req.body);
    if (custodyProvider() !== simCustody) throw badRequest('Deposits can only be simulated with the simulated custody provider.');
    const profile = await profileOf(req);
    const a = assetInfo(body.asset);
    const w = await createWallet(req.user!, profile, { asset: a.code }, { auto: true });
    const fresh = await prisma.profile.findUniqueOrThrow({ where: { id: profile.id } });
    const txHash = simCustody.simulateDeposit({ accountId: fresh.custodyAccountId!, address: w.address, asset: a.code, amount: String(body.amount) });
    return { txHash, address: w.address, walletId: w.id };
  });
}
