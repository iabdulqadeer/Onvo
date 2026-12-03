import type { FastifyInstance } from 'fastify';
import { chain } from '../adapters/index.ts';
import { outbox } from '../adapters/simulator.ts';
import { requireUser } from '../auth/guards.ts';
import { ASSET_CODES, assetInfo } from '../lib/assets.ts';
import { badRequest, forbidden } from '../lib/errors.ts';
import { parse, z } from '../lib/validate.ts';
import { ensureDepositAddress } from '../services/orders.ts';

/** Simulator-only helpers. Not registered in production. */
export async function devRoutes(app: FastifyInstance) {
  app.get('/outbox', async () => ({ messages: outbox.slice(-20).reverse() }));

  // Pretend coins arrived from an outside wallet.
  app.post('/deposit', { preHandler: requireUser() }, async (req) => {
    const body = parse(z.object({ asset: z.enum(ASSET_CODES as [string, ...string[]]), amount: z.coerce.number().positive().max(100_000) }), req.body);
    if (!chain.simulateDeposit) throw badRequest('Deposits can only be simulated with the simulator chain.');
    const user = req.user!;
    if (user.kycStatus !== 'LEVEL1' && user.kycStatus !== 'LEVEL2') throw forbidden('Verify your identity first.', 'kyc_required');
    const a = assetInfo(body.asset);
    const d = await ensureDepositAddress(user.id, a.network);
    const txHash = chain.simulateDeposit(a.network, d.address, a.code, body.amount);
    return { txHash, address: d.address };
  });
}
