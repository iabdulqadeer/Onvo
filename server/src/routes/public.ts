import type { FastifyInstance } from 'fastify';
import { isSimulated } from '../adapters/index.ts';
import { prisma } from '../db.ts';
import { ASSETS, FIAT } from '../lib/assets.ts';
import { COUNTRIES, fiatFor } from '../lib/countries.ts';
import { snapshot } from '../services/pricing.ts';

export async function publicRoutes(app: FastifyInstance) {
  app.get('/meta', async () => {
    const [blocked, partners] = await Promise.all([
      prisma.blockedCountry.findMany(),
      prisma.partner.findMany({ where: { enabled: true }, select: { id: true, name: true }, orderBy: { weight: 'desc' } }),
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
    };
  });

  app.get('/prices', async () => snapshot());
}
