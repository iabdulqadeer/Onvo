import type { FastifyInstance } from 'fastify';
import { partnerAdapter } from '../adapters/index.ts';
import { prisma } from '../db.ts';
import { notFound, unauthorized } from '../lib/errors.ts';
import { handlePartnerEvent } from '../services/orders.ts';

export async function webhookRoutes(app: FastifyInstance) {
  // Keep the raw body: signatures are computed over the exact bytes.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    try {
      done(null, { raw: body as string, json: JSON.parse(body as string) });
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  app.post<{ Params: { partner: string }; Body: { raw: string; json: unknown } }>('/partners/:partner', async (req) => {
    const p = await prisma.partner.findUnique({ where: { id: req.params.partner } });
    if (!p) throw notFound('Partner');
    const adapter = partnerAdapter(p);
    if (!adapter.verifyWebhook(req.headers, req.body.raw)) throw unauthorized('Invalid webhook signature.', 'bad_signature');
    return handlePartnerEvent(p.id, adapter.parseWebhook(req.body.json));
  });
}
