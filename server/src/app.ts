import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyError } from 'fastify';
import { setWebhookSink } from './adapters/simulator.ts';
import { isSimulated } from './adapters/index.ts';
import { config } from './config.ts';
import { prisma } from './db.ts';
import { ApiError } from './lib/errors.ts';
import { socketRoutes } from './realtime/socket.ts';
import { adminAuthRoutes } from './routes/admin/auth.ts';
import { adminComplianceRoutes } from './routes/admin/compliance.ts';
import { adminCustodyRoutes } from './routes/admin/custody.ts';
import { adminConfigRoutes } from './routes/admin/config.ts';
import { adminOpsRoutes } from './routes/admin/ops.ts';
import { adminStaffRoutes } from './routes/admin/staff.ts';
import { adminWalletRoutes } from './routes/admin/wallet.ts';
import { authRoutes } from './routes/auth.ts';
import { devRoutes } from './routes/dev.ts';
import { meRoutes } from './routes/me.ts';
import { publicRoutes } from './routes/public.ts';
import { tradeRoutes } from './routes/trade.ts';
import { walletRoutes } from './routes/wallet.ts';
import { webhookRoutes } from './routes/webhooks.ts';
import { ensureAssetRows, ensureTreasuryRows } from './services/custody.ts';
import { wireKycEvents } from './services/kyc.ts';
import { ensureDefaultPermissions } from './services/permissions.ts';

/**
 * Live mode: the partners this build integrates get a row on first start
 * (switched on only when their keys are set). Existing rows are left alone.
 */
async function ensurePartnerRows() {
  if (config.PARTNER_PROVIDER !== 'live') return;
  const { livePartnerIds } = await import('./adapters/index.ts');
  const ready = new Set(livePartnerIds());
  const rows = [
    { id: 'transak', name: 'Transak', via: 'Direct API', supportsSell: true, methods: ['Card', 'Apple Pay', 'Google Pay', 'Bank transfer'], weight: 40 },
    { id: 'moonpay', name: 'MoonPay', via: 'Direct API', supportsSell: true, methods: ['Card', 'Apple Pay', 'Google Pay', 'Bank transfer'], weight: 30 },
    { id: 'ramp', name: 'Ramp', via: 'Direct API', supportsSell: false, methods: ['Card', 'Apple Pay', 'Google Pay', 'Bank transfer'], weight: 20 },
    { id: 'banxa', name: 'Banxa', via: 'Not connected yet', supportsSell: true, methods: ['Card', 'Bank transfer'], weight: 10 },
  ];
  for (const r of rows) {
    await prisma.partner.upsert({
      where: { id: r.id },
      create: { ...r, feeRate: 0, baselineSuccess: 95, enabled: ready.has(r.id), mode: 'LIVE' },
      update: {},
    });
  }
}
import { wireChainEvents } from './services/orders.ts';

let wired = false;

export async function buildApp(opts: { logger?: boolean } = {}) {
  const app = Fastify({
    logger: opts.logger ?? (config.NODE_ENV === 'development' ? { level: 'info', transport: undefined } : config.NODE_ENV !== 'test'),
    trustProxy: true,
    bodyLimit: 256 * 1024,
  });

  await app.register(cors, {
    origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin) || (!config.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))),
    credentials: false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  });
  await app.register(rateLimit, { global: true, max: config.NODE_ENV === 'test' ? 10_000 : 300, timeWindow: '1 minute' });
  await app.register(websocket);

  app.setErrorHandler((err: FastifyError | ApiError, req, reply) => {
    if (err instanceof ApiError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if ((err as FastifyError).statusCode === 429) {
      return reply.status(429).send({ error: { code: 'rate_limited', message: 'Too many attempts. Wait a minute and try again.' } });
    }
    if ((err as FastifyError).validation || (err as FastifyError).statusCode === 400) {
      return reply.status(400).send({ error: { code: 'bad_request', message: err.message } });
    }
    req.log.error(err);
    return reply.status(500).send({ error: { code: 'internal', message: 'Something went wrong on our side. Try again.' } });
  });

  app.get('/health', async () => {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, simulated: isSimulated };
  });

  await app.register(socketRoutes);
  await app.register(publicRoutes, { prefix: '/v1' });
  await app.register(authRoutes, { prefix: '/v1/auth' });
  await app.register(meRoutes, { prefix: '/v1/me' });
  await app.register(tradeRoutes, { prefix: '/v1' });
  await app.register(walletRoutes, { prefix: '/v1' });
  await app.register(webhookRoutes, { prefix: '/webhooks' });
  if (!config.isProd && isSimulated) await app.register(devRoutes, { prefix: '/v1/dev' });

  await app.register(adminAuthRoutes, { prefix: '/admin/v1/auth' });
  await app.register(adminOpsRoutes, { prefix: '/admin/v1' });
  await app.register(adminConfigRoutes, { prefix: '/admin/v1' });
  await app.register(adminWalletRoutes, { prefix: '/admin/v1' });
  await app.register(adminComplianceRoutes, { prefix: '/admin/v1' });
  await app.register(adminStaffRoutes, { prefix: '/admin/v1' });
  await app.register(adminCustodyRoutes, { prefix: '/admin/v1' });

  // Simulated partner webhooks are delivered in-process, through the real webhook route and signature check.
  setWebhookSink(async (path, headers, body) => {
    const res = await app.inject({ method: 'POST', url: path, headers, payload: body });
    if (res.statusCode >= 400) app.log.warn({ path, status: res.statusCode, body: res.body }, 'simulated webhook rejected');
  });
  // Rows that newer releases expect: per-asset switches, treasury rows, new permissions.
  await ensureAssetRows();
  await ensureTreasuryRows();
  await ensureDefaultPermissions();
  await ensurePartnerRows();
  if (!wired) {
    wireChainEvents();
    wireKycEvents();
    wired = true;
  }
  return app;
}
