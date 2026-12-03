import type { FastifyInstance } from 'fastify';
import { kyc, partnerAdapter } from '../adapters/index.ts';
import { prisma } from '../db.ts';
import { notFound, unauthorized } from '../lib/errors.ts';
import { handlePartnerEvent } from '../services/orders.ts';
import { custodyProvider } from '../services/custody.ts';
import { handleCustodyEvent } from '../services/transfers.ts';
import { hub } from '../realtime/hub.ts';

export async function webhookRoutes(app: FastifyInstance) {
  // Keep the raw body: signatures are computed over the exact bytes.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    try {
      done(null, { raw: body as string, json: JSON.parse(body as string) });
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  app.post<{ Params: { partner: string }; Querystring: Record<string, string | undefined>; Body: { raw: string; json: unknown } }>('/partners/:partner', async (req, reply) => {
    const p = await prisma.partner.findUnique({ where: { id: req.params.partner } });
    if (!p) throw notFound('Partner');
    const adapter = partnerAdapter(p);
    if (adapter.receiveWebhook) {
      // Live partners: signature first, then the partner's API is asked for the order.
      let events;
      try {
        events = await adapter.receiveWebhook({ headers: req.headers, rawBody: req.body.raw, query: req.query });
      } catch (err) {
        req.log.error({ err, partner: p.id }, 'partner webhook: could not read the order back');
        return reply.status(500).send({ error: { code: 'internal', message: 'Could not confirm the order with the partner.' } });
      }
      if (!events) throw unauthorized('Invalid webhook signature.', 'bad_signature');
      for (const e of events) await handlePartnerEvent(p.id, e);
      if (!events.length) await prisma.partner.update({ where: { id: p.id }, data: { lastWebhookAt: new Date() } });
      return { ok: true };
    }
    if (!adapter.verifyWebhook(req.headers, req.body.raw)) throw unauthorized('Invalid webhook signature.', 'bad_signature');
    return handlePartnerEvent(p.id, adapter.parseWebhook(req.body.json));
  });

  /** Identity checks: Sumsub's applicantReviewed (digest-signed). */
  app.post<{ Body: { raw: string; json: unknown } }>('/kyc/sumsub', async (req) => {
    if (!kyc.handleWebhook || kyc.vendor !== 'Sumsub') throw notFound('KYC provider');
    const r = await kyc.handleWebhook(req.headers, req.body.raw);
    if (!r.ok) throw unauthorized('Invalid webhook signature.', 'bad_signature');
    return { ok: true };
  });

  /**
   * Vaultody callbacks (and the simulator, which sends the same shape).
   * Each event is stored once by its idempotency key; a repeat delivery is
   * acknowledged without being applied again. A failure answers 500 so the
   * provider retries.
   */
  app.post<{ Body: { raw: string; json: unknown } }>('/vaultody', async (req, reply) => {
    const p = custodyProvider();
    if (!p) throw notFound('Custody provider');
    if (!p.verifyWebhook(req.headers, req.body.raw)) throw unauthorized('Invalid webhook signature.', 'bad_signature');
    const { key, event, parsed } = p.parseWebhook(req.body.json);
    const existing = await prisma.webhookEvent.findUnique({ where: { key } });
    if (existing?.processedAt) return { ok: true, duplicate: true };
    const row = existing ?? (await prisma.webhookEvent.create({ data: { provider: p.id, key, event, payload: req.body.json as object } }).catch(() => null));
    if (!row) return { ok: true, duplicate: true }; // a concurrent delivery stored it first
    try {
      if (parsed) await handleCustodyEvent(parsed);
      await prisma.webhookEvent.update({ where: { id: row.id }, data: { processedAt: new Date(), error: null } });
      hub.toStaff('custody.webhook', { event, at: new Date().toISOString() });
      return { ok: true };
    } catch (err) {
      await prisma.webhookEvent.update({ where: { id: row.id }, data: { error: (err as Error).message.slice(0, 500) } });
      req.log.error({ err, event }, 'custody webhook failed');
      return reply.status(500).send({ error: { code: 'internal', message: 'Could not process the event.' } });
    }
  });
}
