import type { FastifyInstance } from 'fastify';
import { profileOf } from '../services/profiles.ts';
import { optionalUser, requireUser } from '../auth/guards.ts';
import { prisma } from '../db.ts';
import { ASSET_CODES, FIAT } from '../lib/assets.ts';
import { notFound } from '../lib/errors.ts';
import { parse, z } from '../lib/validate.ts';
import { orderCustomerStatus } from '../services/activity.ts';
import { cancelOrder, createOrder, getOrder, markDepositSent, partnerReturn, resumeCheckout } from '../services/orders.ts';
import { buildQuote } from '../services/quotes.ts';
import { serializeOrder } from '../services/serialize.ts';

const quoteBody = z.object({
  side: z.enum(['BUY', 'SELL']),
  asset: z.enum(ASSET_CODES as [string, ...string[]]),
  fiatCurrency: z.enum(FIAT),
  fiatAmount: z.coerce.number().positive().optional(),
  cryptoAmount: z.coerce.number().positive().optional(),
  country: z.string().length(2).toUpperCase().optional(),
  method: z.string().max(40).optional(),
  destination: z.enum(['inapp', 'external']).default('inapp'),
});

export function withCustomerStatus(o: ReturnType<typeof serializeOrder>) {
  return { ...o, customerStatus: orderCustomerStatus(o) };
}

export async function tradeRoutes(app: FastifyInstance) {
  // Quotes are public so the website can show live prices before sign-in.
  app.post('/quotes', { preHandler: optionalUser, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const body = parse(quoteBody, req.body);
    const country = req.user?.country ?? body.country ?? 'US';
    return buildQuote({ ...body, country, userId: req.user?.id });
  });

  app.post('/orders', { preHandler: requireUser() }, async (req) => {
    const body = parse(
      z.object({
        quoteId: z.string(),
        partnerId: z.string(),
        destination: z.enum(['inapp', 'external', 'own']),
        address: z.string().max(120).optional(),
        payoutAccountId: z.string().optional(),
        paymentMethod: z.string().max(40).optional(),
      }),
      req.body,
    );
    return { order: withCustomerStatus(await createOrder(req.user!.id, await profileOf(req), { ...body, userIp: req.ip })) };
  });

  app.get('/orders', { preHandler: requireUser({ verified: false }) }, async (req) => {
    const profile = await profileOf(req);
    const rows = await prisma.order.findMany({ where: { userId: req.user!.id, profileId: profile.id }, include: { partner: true }, orderBy: { createdAt: 'desc' }, take: 50 });
    return { orders: rows.map((o) => withCustomerStatus(serializeOrder(o))) };
  });

  app.get<{ Params: { id: string } }>('/orders/:id', { preHandler: requireUser({ verified: false }) }, async (req) => {
    const owns = await prisma.order.findFirst({ where: { id: req.params.id, userId: req.user!.id }, select: { id: true } });
    if (!owns) throw notFound('Order');
    return { order: withCustomerStatus(await getOrder(req.params.id)) };
  });

  app.post<{ Params: { id: string } }>('/orders/:id/cancel', { preHandler: requireUser() }, async (req) => ({
    order: withCustomerStatus(await cancelOrder(req.user!.id, req.params.id)),
  }));

  app.post<{ Params: { id: string } }>('/orders/:id/checkout', { preHandler: requireUser() }, async (req) => resumeCheckout(req.user!.id, req.params.id, req.ip));

  /** Back from the partner's checkout: the query is what the partner appended to the return URL. */
  app.post<{ Params: { id: string } }>('/orders/:id/partner-return', { preHandler: requireUser({ verified: false }) }, async (req) => {
    const query = parse(z.record(z.string(), z.string().max(300)).default({}), req.body ?? {});
    return { order: withCustomerStatus(await partnerReturn(req.user!.id, req.params.id, query)) };
  });

  app.post<{ Params: { id: string } }>('/orders/:id/deposit-sent', { preHandler: requireUser() }, async (req) => ({
    order: withCustomerStatus(await markDepositSent(req.user!.id, req.params.id)),
  }));
}
