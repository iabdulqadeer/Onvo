import { createPublicKey } from 'node:crypto';
/**
 * Admin: the Vaultody integration, per-asset switches, feature switches, swap
 * settings, swaps and business profile reviews.
 */
import type { FastifyInstance } from 'fastify';
import { requireStaff, staffActor } from '../../auth/guards.ts';
import { config } from '../../config.ts';
import { prisma } from '../../db.ts';
import { ASSETS, assetInfo } from '../../lib/assets.ts';
import { badRequest, notFound } from '../../lib/errors.ts';
import { D } from '../../lib/money.ts';
import { parse, z } from '../../lib/validate.ts';
import { hub } from '../../realtime/hub.ts';
import { audit } from '../../services/audit.ts';
import { assetRows, custodyProvider, custodyState, hotWalletAddresses, syncAssets } from '../../services/custody.ts';
import { priceSource, usdPrice } from '../../services/pricing.ts';
import { reviewBusinessProfile, serializeProfile } from '../../services/profiles.ts';
import { getSetting, setSetting, type CustodySettings, type FeatureSettings, type SwapSettings } from '../../services/settings.ts';
import { serializeSwap } from '../../services/swap.ts';

function serializeAsset(r: Awaited<ReturnType<typeof assetRows>>[number]) {
  const a = assetInfo(r.code);
  return {
    code: r.code,
    coin: a.coin,
    network: a.network,
    label: a.label,
    name: a.name,
    tradable: a.tradable,
    blockchain: a.chain.blockchain,
    enabled: r.enabled,
    walletsEnabled: r.walletsEnabled,
    depositsEnabled: r.depositsEnabled,
    withdrawalsEnabled: r.withdrawalsEnabled,
    swapEnabled: r.swapEnabled,
    minWithdrawal: r.minWithdrawal.toFixed(a.decimals),
    withdrawalFee: r.withdrawalFee.toFixed(a.decimals),
    providerAssetIdMain: r.providerAssetIdMain,
    providerAssetIdTest: r.providerAssetIdTest,
    usd: usdPrice(a.coin),
  };
}

const onOff = (b: boolean) => (b ? 'on' : 'off');

/** Lists what changed between two flat objects, for the audit log. */
function diff(before: object, after: object) {
  const b = before as Record<string, unknown>;
  return Object.entries(after)
    .filter(([k, v]) => b[k] !== v)
    .map(([k, v]) => `${k}: ${typeof v === 'boolean' ? onOff(v) : String(v || '—')}`)
    .join(', ');
}

export async function adminCustodyRoutes(app: FastifyInstance) {
  const view = { preHandler: requireStaff('orders.view') };
  const manage = { preHandler: requireStaff('integrations.manage') };
  const review = { preHandler: requireStaff('business.review') };

  // ───────── Integration ─────────

  app.get('/integrations/vaultody', view, async (req) => {
    const [settings, state, last, failed, counts, hot] = await Promise.all([
      getSetting('custody'),
      custodyState(),
      prisma.webhookEvent.findFirst({ where: { provider: { in: ['vaultody', 'simulator'] } }, orderBy: { receivedAt: 'desc' } }),
      prisma.webhookEvent.count({ where: { error: { not: null }, processedAt: null } }),
      prisma.wallet.groupBy({ by: ['provider'], _count: { _all: true } }),
      hotWalletAddresses(),
    ]);
    const base = config.PUBLIC_API_URL || `${req.protocol}://${req.host}`;
    return {
      settings,
      state,
      configured: config.vaultodyConfigured,
      // Which secrets are set (never their values).
      secrets: {
        apiKey: !!config.VAULTODY_API_KEY,
        apiSecret: !!config.VAULTODY_API_SECRET,
        passphrase: !!config.VAULTODY_PASSPHRASE,
        webhookSecret: !!config.VAULTODY_WEBHOOK_SECRET,
        signingKey: !!config.vaultodySigningKey,
      },
      // The public half only: safe to show, and what goes in the Dashboard.
      signingKey: config.vaultodySigningKey
        ? {
            algorithm: config.vaultodySigningKey.algorithm,
            fingerprint: config.vaultodySigningKey.fingerprint,
            publicKeyPem: createPublicKey(config.vaultodySigningKey.privateKey).export({ type: 'spki', format: 'pem' }).toString(),
          }
        : null,
      signingRequiredFrom: '2027-01-01',
      baseUrl: config.VAULTODY_BASE_URL,
      webhookUrl: `${base.replace(/\/$/, '')}/webhooks/vaultody`,
      webhookEvents: [
        'TRANSACTION_REQUEST',
        'TRANSACTION_APPROVED',
        'TRANSACTION_REJECTED',
        'TRANSACTION_BROADCASTED',
        'OUTGOING_MINED',
        'OUTGOING_MINED_WITH_ERRORS',
        'OUTGOING_FAILED',
        'INCOMING_CONFIRMED_COIN_TX',
        'INCOMING_CONFIRMED_TOKEN_TX',
        'INCOMING_CONFIRMED_INTERNAL_TX',
      ],
      lastWebhook: last ? { event: last.event, provider: last.provider, at: last.receivedAt.toISOString(), error: last.error } : null,
      failedWebhooks: failed,
      wallets: counts.map((c) => ({ context: c.provider, count: c._count._all })),
      hotWallet: hot,
      priceSource: priceSource(),
    };
  });

  app.put('/integrations/vaultody', manage, async (req) => {
    const body = parse(
      z.object({
        enabled: z.boolean(),
        networkType: z.enum(['test', 'main']),
        vaultId: z.string().trim().max(64).regex(/^[A-Za-z0-9-]*$/, 'Use the Vault ID from the Vaultody dashboard.'),
        feePriority: z.enum(['slow', 'standard', 'fast']),
        tronFeeOptimization: z.boolean(),
        withdrawalSource: z.enum(['user_wallet', 'hot_wallet']),
        hotAccountId: z.string().trim().max(64).regex(/^[A-Za-z0-9-]*$/),
      }),
      req.body,
    ) as CustodySettings;
    const before = await getSetting('custody');
    await setSetting('custody', body);
    const change = diff(before, body);
    if (change) await audit(staffActor(req), { category: 'config', action: 'integration.vaultody', target: 'Vaultody', change });
    hub.toStaff('integration.updated', { provider: 'vaultody' });
    hub.broadcast('features.updated', {});
    return { settings: body, state: await custodyState() };
  });

  /** Checks the keys by listing Vaults. */
  app.post('/integrations/vaultody/test', manage, async () => {
    const p = custodyProvider();
    if (!p) return { status: { ok: false, message: 'No custody provider: set the Vaultody keys in the server environment.' } };
    try {
      return { status: await p.status(), provider: p.id, live: p.live };
    } catch (err) {
      return { status: { ok: false, message: (err as Error).message } };
    }
  });

  /** Fetches provider asset IDs and USD prices for the catalog. */
  app.post('/integrations/vaultody/sync', manage, async (req) => {
    const p = custodyProvider();
    if (!p) throw badRequest('No custody provider is set up.');
    const found = await syncAssets(p);
    await audit(staffActor(req), { category: 'config', action: 'integration.sync', target: 'Vaultody', change: `${found.length} of ${ASSETS.length} assets found` });
    const missing = ASSETS.filter((a) => !found.some((f) => f.code === a.code)).map((a) => a.label);
    return { found: found.length, missing, assets: (await assetRows()).map(serializeAsset), priceSource: priceSource() };
  });

  app.get('/integrations/vaultody/webhooks', view, async () => {
    const rows = await prisma.webhookEvent.findMany({ orderBy: { receivedAt: 'desc' }, take: 50 });
    return {
      events: rows.map((r) => ({ id: r.id, provider: r.provider, event: r.event, at: r.receivedAt.toISOString(), processed: !!r.processedAt, error: r.error })),
    };
  });

  // ───────── Crypto assets ─────────

  app.get('/crypto-assets', view, async () => ({ assets: (await assetRows()).map(serializeAsset) }));

  app.patch<{ Params: { code: string } }>('/crypto-assets/:code', manage, async (req) => {
    if (!ASSETS.some((a) => a.code === req.params.code)) throw notFound('Asset');
    const body = parse(
      z.object({
        enabled: z.boolean().optional(),
        walletsEnabled: z.boolean().optional(),
        depositsEnabled: z.boolean().optional(),
        withdrawalsEnabled: z.boolean().optional(),
        swapEnabled: z.boolean().optional(),
        minWithdrawal: z.coerce.number().min(0).max(1_000_000).optional(),
        withdrawalFee: z.coerce.number().min(0).max(1_000_000).optional(),
      }),
      req.body,
    );
    const rows = await assetRows();
    const before = rows.find((r) => r.code === req.params.code)!;
    const r = await prisma.cryptoAsset.update({
      where: { code: req.params.code },
      data: {
        ...body,
        minWithdrawal: body.minWithdrawal === undefined ? undefined : D(body.minWithdrawal),
        withdrawalFee: body.withdrawalFee === undefined ? undefined : D(body.withdrawalFee),
      },
    });
    const data = serializeAsset(r);
    const change = diff(serializeAsset(before), data);
    if (change) await audit(staffActor(req), { category: 'config', action: 'crypto.asset', target: data.label, change });
    hub.toStaff('crypto.updated', data);
    hub.broadcast('features.updated', {});
    return { asset: data };
  });

  // ───────── Features and swap ─────────

  app.get('/features', view, async () => ({ features: await getSetting('features'), swap: await getSetting('swap') }));

  app.put('/features', manage, async (req) => {
    const body = parse(
      z.object({ wallets: z.boolean(), deposits: z.boolean(), withdrawals: z.boolean(), swap: z.boolean(), businessProfiles: z.boolean() }),
      req.body,
    ) as FeatureSettings;
    const before = await getSetting('features');
    await setSetting('features', body);
    const change = diff(before, body);
    if (change) await audit(staffActor(req), { category: 'config', action: 'features', target: 'Crypto features', change });
    hub.broadcast('features.updated', {});
    return { features: body };
  });

  app.put('/swap-settings', manage, async (req) => {
    const body = parse(
      z
        .object({
          feePercent: z.coerce.number().min(0).max(10),
          minUsd: z.coerce.number().min(0).max(100_000),
          maxUsd: z.coerce.number().min(1).max(10_000_000),
          quoteTtlSeconds: z.coerce.number().int().min(5).max(300),
        })
        .refine((v) => v.maxUsd > v.minUsd, 'The largest swap must be more than the smallest.'),
      req.body,
    ) as SwapSettings;
    const before = await getSetting('swap');
    await setSetting('swap', body);
    const change = diff(before, body);
    if (change) await audit(staffActor(req), { category: 'config', action: 'swap.settings', target: 'Swap', change });
    hub.broadcast('features.updated', {});
    return { swap: body };
  });

  app.get('/swaps', view, async () => {
    const rows = await prisma.swap.findMany({ where: { status: 'COMPLETED' }, include: { user: true }, orderBy: { createdAt: 'desc' }, take: 100 });
    const since = new Date(Date.now() - 24 * 3600_000);
    const day = rows.filter((r) => r.createdAt >= since);
    return {
      swaps: rows.map((r) => ({ ...serializeSwap(r), user: { id: r.user.id, name: r.user.name, email: r.user.email } })),
      last24h: {
        count: day.length,
        usd: day.reduce((n, r) => n + Number(r.usdValue), 0).toFixed(2),
        feesUsd: day.reduce((n, r) => n + Number(r.feeAmount) * usdPrice(assetInfo(r.fromAsset).coin), 0).toFixed(2),
      },
    };
  });

  /**
   * Swap exposure: swaps settle against the treasury, so each one leaves the
   * platform longer in the coin it received and shorter in the coin it paid.
   * Per asset: what customers hold, what the treasury holds, and the net swap
   * flow, so staff can rebalance (buy or move coins) before a coin runs short.
   */
  app.get('/swaps/exposure', view, async () => {
    const since7 = new Date(Date.now() - 7 * 24 * 3600_000);
    const [balances, treasury, swaps] = await Promise.all([
      prisma.balance.groupBy({ by: ['asset'], _sum: { amount: true } }),
      prisma.treasuryAsset.findMany({ orderBy: { sortOrder: 'asc' } }),
      prisma.swap.findMany({ where: { status: 'COMPLETED', executedAt: { gte: since7 } }, select: { fromAsset: true, toAsset: true, fromAmount: true, toAmount: true } }),
    ]);
    const flow: Record<string, number> = {};
    for (const s of swaps) {
      flow[s.fromAsset] = (flow[s.fromAsset] ?? 0) + Number(s.fromAmount);
      flow[s.toAsset] = (flow[s.toAsset] ?? 0) - Number(s.toAmount);
    }
    const rows = treasury.map((t) => {
      const a = assetInfo(t.asset);
      const owed = Number(balances.find((b) => b.asset === t.asset)?._sum.amount ?? 0);
      const held = Number(t.hot) + Number(t.cold);
      const net7d = flow[t.asset] ?? 0;
      const px = usdPrice(a.coin);
      return {
        asset: t.asset,
        label: a.label,
        customersHold: owed.toFixed(a.decimals),
        treasuryHolds: held.toFixed(a.decimals),
        hot: Number(t.hot).toFixed(a.decimals),
        coverage: owed > 0 ? Number((held / owed).toFixed(3)) : null,
        swapNet7d: net7d.toFixed(a.decimals),
        swapNet7dUsd: (net7d * px).toFixed(2),
        surplusUsd: ((held - owed) * px).toFixed(2),
        short: held < owed,
      };
    });
    return { assets: rows, priceSource: priceSource(), swaps7d: swaps.length };
  });

  // ───────── Business profiles ─────────

  app.get('/business-profiles', view, async (req) => {
    const q = parse(z.object({ status: z.enum(['PENDING_REVIEW', 'ACTIVE', 'REJECTED', 'all']).default('all') }), req.query);
    const rows = await prisma.profile.findMany({
      where: { type: 'BUSINESS', ...(q.status === 'all' ? {} : { status: q.status }) },
      include: { user: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return {
      profiles: rows.map((p) => ({ ...serializeProfile(p), reviewedAt: p.reviewedAt?.toISOString() ?? null, user: { id: p.user.id, name: p.user.name, email: p.user.email, kycStatus: p.user.kycStatus } })),
      pending: rows.filter((p) => p.status === 'PENDING_REVIEW').length,
    };
  });

  app.post<{ Params: { id: string } }>('/business-profiles/:id/approve', review, async (req) => {
    const { note } = parse(z.object({ note: z.string().max(500).optional() }), req.body ?? {});
    return { profile: await reviewBusinessProfile(staffActor(req), req.params.id, true, note) };
  });

  app.post<{ Params: { id: string } }>('/business-profiles/:id/reject', review, async (req) => {
    const { note } = parse(z.object({ note: z.string().min(3).max(500) }), req.body ?? {});
    return { profile: await reviewBusinessProfile(staffActor(req), req.params.id, false, note) };
  });
}
