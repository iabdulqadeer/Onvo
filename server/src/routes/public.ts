import type { FastifyInstance } from 'fastify';
import { assetRows, custodyState } from '../services/custody.ts';
import { getSetting } from '../services/settings.ts';
import { isSimulated } from '../adapters/index.ts';
import { prisma } from '../db.ts';
import { ASSETS, FIAT } from '../lib/assets.ts';
import { COUNTRIES, fiatFor } from '../lib/countries.ts';
import { snapshot } from '../services/pricing.ts';

export async function publicRoutes(app: FastifyInstance) {
  app.get('/meta', async () => {
    const [blocked, partners, custody, features, swap, rows] = await Promise.all([
      prisma.blockedCountry.findMany(),
      prisma.partner.findMany({ where: { enabled: true }, select: { id: true, name: true }, orderBy: { weight: 'desc' } }),
      custodyState(),
      getSetting('features'),
      getSetting('swap'),
      assetRows(),
    ]);
    const blockedSet = new Set(blocked.map((b) => b.code));
    return {
      assets: ASSETS,
      fiat: FIAT,
      countries: Object.entries(COUNTRIES)
        .filter(([code]) => !blockedSet.has(code))
        .map(([code, name]) => ({ code, name, fiat: fiatFor(code) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      partners,
      simulated: isSimulated,
      // What the admin has switched on: apps hide what is off.
      crypto: {
        custody,
        features: {
          ...features,
          wallets: features.wallets && custody.enabled,
          deposits: features.deposits && custody.enabled,
          withdrawals: features.withdrawals && custody.enabled,
        },
        swap: { feePercent: swap.feePercent, minUsd: swap.minUsd, maxUsd: swap.maxUsd, quoteTtlSeconds: swap.quoteTtlSeconds },
        assets: rows.map((r) => ({
          code: r.code,
          enabled: r.enabled,
          wallets: r.enabled && r.walletsEnabled,
          deposits: r.enabled && r.depositsEnabled,
          withdrawals: r.enabled && r.withdrawalsEnabled,
          swap: r.enabled && r.swapEnabled,
          minWithdrawal: r.minWithdrawal.toString(),
          withdrawalFee: r.withdrawalFee.toString(),
        })),
      },
    };
  });

  app.get('/prices', async () => snapshot());
}
