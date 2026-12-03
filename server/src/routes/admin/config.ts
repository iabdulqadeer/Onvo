import type { FastifyInstance } from 'fastify';
import { requireStaff, staffActor } from '../../auth/guards.ts';
import { prisma, type FeeRule } from '../../db.ts';
import { COUNTRIES, countryName } from '../../lib/countries.ts';
import { badRequest, conflict, notFound } from '../../lib/errors.ts';
import { parse, z } from '../../lib/validate.ts';
import { hub } from '../../realtime/hub.ts';
import { audit } from '../../services/audit.ts';
import { matchFeeRule, platformFee } from '../../services/fees.ts';
import { successRates } from '../../services/quotes.ts';
import { getSetting, setSetting } from '../../services/settings.ts';
import { livePartnerIds, productionProblems } from '../../adapters/index.ts';
import { config } from '../../config.ts';
import { partnerAssetCodes } from '../../integrations/partners/assets.ts';
import { ASSET_CODES } from '../../lib/assets.ts';
import { snapshot } from '../../services/pricing.ts';

const pct = (v: { toString(): string }) => `${Number(v.toString()).toFixed(2)}%`;

function serializeFee(r: FeeRule) {
  return {
    id: r.id,
    country: r.country,
    countryName: r.country ? countryName(r.country) : 'All countries',
    method: r.method,
    coins: r.coins,
    side: r.side,
    percent: Number(r.percent).toFixed(2),
    minUsd: Number(r.minUsd).toFixed(2),
    base: !r.country && !r.method && !r.coins.length,
  };
}

const feeLabel = (r: Pick<FeeRule, 'country' | 'method' | 'side' | 'coins'>) =>
  [r.country ? countryName(r.country) : 'All countries', r.method ?? 'Any method', r.coins.length ? r.coins.join('/') : 'Any coin', r.side === 'BUY' ? 'Buy' : 'Sell'].join(' · ');

export async function adminConfigRoutes(app: FastifyInstance) {
  const view = { preHandler: requireStaff('orders.view') };
  const edit = { preHandler: requireStaff('config.edit') };

  // ───────── Partners ─────────
  app.get('/partners', view, async () => {
    const [partners, rates, overrides, routing] = await Promise.all([
      prisma.partner.findMany({ orderBy: { weight: 'desc' } }),
      successRates(),
      prisma.countryOverride.findMany({ orderBy: { createdAt: 'asc' } }),
      getSetting('routing'),
    ]);
    const codes: Record<string, Record<string, string>> = {};
    for (const p of partners) codes[p.id] = await partnerAssetCodes(p.id);
    return {
      partners: partners.map((p) => ({
        id: p.id,
        name: p.name,
        via: p.via,
        supportsBuy: p.supportsBuy,
        supportsSell: p.supportsSell,
        methods: p.methods,
        feeRate: Number(p.feeRate),
        weight: p.weight,
        enabled: p.enabled,
        mode: p.mode,
        successRate: rates[p.id] ?? p.baselineSuccess,
        lastWebhookAt: p.lastWebhookAt?.toISOString() ?? null,
        /** simulator | live | unavailable (no integration or no keys) */
        integration: config.PARTNER_PROVIDER === 'simulator' ? 'simulator' : livePartnerIds().includes(p.id) ? 'live' : 'unavailable',
        webhookUrl: `${config.PUBLIC_API_URL.replace(/\/$/, '')}/webhooks/partners/${p.id}`,
        assetCodes: codes[p.id] ?? {},
      })),
      overrides: overrides.map((o) => ({ ...o, countryName: countryName(o.country), createdAt: o.createdAt.toISOString() })),
      routing,
    };
  });

  /** How a partner names each of our assets (MoonPay's codes come from its dashboard). Empty = not offered. */
  app.put<{ Params: { id: string } }>('/partners/:id/asset-codes', edit, async (req) => {
    const p = await prisma.partner.findUnique({ where: { id: req.params.id } });
    if (!p) throw notFound('Partner');
    const { codes } = parse(z.object({ codes: z.record(z.string(), z.string().trim().max(60)) }), req.body);
    const unknown = Object.keys(codes).filter((k) => !ASSET_CODES.includes(k));
    if (unknown.length) throw badRequest(`Unknown assets: ${unknown.join(', ')}`);
    const all = await getSetting('partnerAssets');
    const before = await partnerAssetCodes(p.id);
    await setSetting('partnerAssets', { ...all, [p.id]: codes });
    const changed = Object.keys(codes).filter((k) => (before[k] ?? '') !== codes[k]);
    await audit(staffActor(req), {
      category: 'config',
      action: 'partner.asset_codes',
      target: p.name,
      change: changed.length ? changed.map((k) => `${k}: ${before[k] || '—'} → ${codes[k] || '—'}`).join('; ') : 'No change',
    });
    return { assetCodes: await partnerAssetCodes(p.id) };
  });

  /** What still keeps this deployment from serving real customers. */
  app.get('/system/readiness', view, async () => ({
    production: config.isProd,
    providers: {
      partners: config.PARTNER_PROVIDER,
      chain: config.CHAIN_PROVIDER,
      kyc: config.KYC_PROVIDER,
      email: config.EMAIL_PROVIDER,
      screening: config.SCREENING_PROVIDER,
      custody: config.vaultodyConfigured ? 'vaultody' : 'simulator',
    },
    livePartners: livePartnerIds(),
    prices: snapshot(),
    problems: productionProblems(),
  }));

  app.post('/partners', edit, async (req) => {
    const body = parse(
      z.object({
        id: z.string().regex(/^[a-z0-9-]{2,30}$/, 'Use lowercase letters, digits and dashes.'),
        name: z.string().trim().min(2).max(40),
        via: z.string().trim().max(40).default('Direct API'),
        supportsBuy: z.boolean().default(true),
        supportsSell: z.boolean().default(true),
        methods: z.array(z.string().max(30)).min(1).default(['Card']),
        feeRate: z.coerce.number().min(0).max(0.2).default(0.02),
        weight: z.coerce.number().int().min(0).max(100).default(10),
      }),
      req.body,
    );
    if (await prisma.partner.findUnique({ where: { id: body.id } })) throw conflict('A partner with this id already exists.');
    // New partners start in sandbox and switched off until someone turns them on.
    const p = await prisma.partner.create({ data: { ...body, enabled: false, mode: 'SANDBOX' } });
    await audit(staffActor(req), { category: 'config', action: 'partner.create', target: p.name, change: 'Added in sandbox, routing off' });
    hub.toStaff('partner.updated', { id: p.id });
    return { partner: p };
  });

  app.patch<{ Params: { id: string } }>('/partners/:id', edit, async (req) => {
    const body = parse(
      z.object({
        enabled: z.boolean().optional(),
        weight: z.coerce.number().int().min(0).max(100).optional(),
        mode: z.enum(['LIVE', 'SANDBOX']).optional(),
        methods: z.array(z.string().max(30)).min(1).optional(),
      }),
      req.body,
    );
    const p = await prisma.partner.findUnique({ where: { id: req.params.id } });
    if (!p) throw notFound('Partner');
    const updated = await prisma.partner.update({ where: { id: p.id }, data: body });
    const actor = staffActor(req);
    if (body.enabled != null && body.enabled !== p.enabled) {
      await audit(actor, { category: 'config', action: body.enabled ? 'partner.enable' : 'partner.disable', target: p.name, change: `Routing ${p.enabled ? 'on' : 'off'} → ${body.enabled ? 'on' : 'off'}` });
    }
    if (body.weight != null && body.weight !== p.weight) {
      await audit(actor, { category: 'config', action: 'partner.weight', target: p.name, change: `Weight ${p.weight} → ${body.weight}` });
    }
    if (body.mode && body.mode !== p.mode) {
      await audit(actor, { category: 'config', action: 'partner.mode', target: p.name, change: `${p.mode.toLowerCase()} → ${body.mode.toLowerCase()}` });
    }
    hub.toStaff('partner.updated', { id: p.id });
    return { partner: updated };
  });

  // ───────── Routing ─────────
  app.put('/routing', edit, async (req) => {
    const body = parse(
      z.object({
        rankBy: z.enum(['receive', 'weighted', 'margin']),
        minSuccess: z.coerce.number().min(0).max(100),
        maxMarginGap: z.coerce.number().min(0).max(5),
        stickyPartner: z.boolean(),
      }),
      req.body,
    );
    const before = await getSetting('routing');
    await setSetting('routing', body);
    const changes = (Object.keys(body) as (keyof typeof body)[]).filter((k) => before[k] !== body[k]).map((k) => `${k} ${before[k]} → ${body[k]}`);
    await audit(staffActor(req), { category: 'config', action: 'routing.update', target: 'Routing rules', change: changes.join(', ') || 'No change' });
    hub.toStaff('partner.updated', {});
    return { routing: body };
  });

  app.post('/routing/overrides', edit, async (req) => {
    const body = parse(
      z.object({
        country: z.string().length(2).toUpperCase(),
        kind: z.enum(['prefer_method', 'block', 'only']),
        partnerId: z.string().optional(),
        method: z.string().max(30).optional(),
      }),
      req.body,
    );
    if (!COUNTRIES[body.country]) throw badRequest('Unknown country.');
    let label: string;
    if (body.kind === 'prefer_method') {
      if (!body.method) throw badRequest('Pick a payment method.');
      label = `Prefer partners that offer ${body.method}`;
    } else {
      const p = body.partnerId ? await prisma.partner.findUnique({ where: { id: body.partnerId } }) : null;
      if (!p) throw badRequest('Pick a partner.');
      label = body.kind === 'block' ? `Block ${p.name}` : `${p.name} only`;
    }
    const o = await prisma.countryOverride.create({ data: { ...body, label } });
    await audit(staffActor(req), { category: 'config', action: 'routing.override_add', target: countryName(body.country), change: label });
    hub.toStaff('partner.updated', {});
    return { override: { ...o, countryName: countryName(o.country) } };
  });

  app.delete<{ Params: { id: string } }>('/routing/overrides/:id', edit, async (req) => {
    const o = await prisma.countryOverride.findUnique({ where: { id: req.params.id } });
    if (!o) throw notFound('Override');
    await prisma.countryOverride.delete({ where: { id: o.id } });
    await audit(staffActor(req), { category: 'config', action: 'routing.override_remove', target: countryName(o.country), change: `Removed: ${o.label}` });
    hub.toStaff('partner.updated', {});
    return { ok: true };
  });

  // ───────── Fees ─────────
  app.get('/fees', view, async () => {
    const rules = await prisma.feeRule.findMany({ orderBy: [{ createdAt: 'asc' }] });
    const sorted = [...rules].sort((a, b) => Number(!!a.country) - Number(!!b.country) || Number(!!a.method) - Number(!!b.method));
    return { rules: sorted.map(serializeFee) };
  });

  const feeBody = z.object({
    country: z.string().length(2).toUpperCase().nullable().optional(),
    method: z.string().max(30).nullable().optional(),
    coins: z.array(z.enum(['USDT', 'USDC', 'BTC'])).default([]),
    side: z.enum(['BUY', 'SELL']),
    percent: z.coerce.number().min(0).max(10),
    minUsd: z.coerce.number().min(0).max(100),
  });

  app.post('/fees', edit, async (req) => {
    const body = parse(feeBody, req.body);
    if (body.country && !COUNTRIES[body.country]) throw badRequest('Unknown country.');
    const r = await prisma.feeRule.create({ data: { ...body, country: body.country ?? null, method: body.method || null } });
    await audit(staffActor(req), { category: 'config', action: 'fee.create', target: feeLabel(r), change: `${pct(r.percent)}, min ${Number(r.minUsd).toFixed(2)} USD` });
    hub.toStaff('fees.updated', {});
    return { rule: serializeFee(r) };
  });

  app.patch<{ Params: { id: string } }>('/fees/:id', edit, async (req) => {
    const body = parse(feeBody.partial(), req.body);
    const r = await prisma.feeRule.findUnique({ where: { id: req.params.id } });
    if (!r) throw notFound('Fee rule');
    const updated = await prisma.feeRule.update({ where: { id: r.id }, data: { ...body, method: body.method === '' ? null : body.method } });
    await audit(staffActor(req), {
      category: 'config',
      action: 'fee.update',
      target: feeLabel(r),
      change: `${pct(r.percent)} → ${pct(updated.percent)}${Number(r.minUsd) !== Number(updated.minUsd) ? `, min ${Number(r.minUsd).toFixed(2)} → ${Number(updated.minUsd).toFixed(2)} USD` : ''}`,
    });
    hub.toStaff('fees.updated', {});
    return { rule: serializeFee(updated) };
  });

  app.delete<{ Params: { id: string } }>('/fees/:id', edit, async (req) => {
    const r = await prisma.feeRule.findUnique({ where: { id: req.params.id } });
    if (!r) throw notFound('Fee rule');
    if (!r.country && !r.method && !r.coins.length) throw conflict('The base rule for each direction cannot be deleted. Edit it instead.');
    await prisma.feeRule.delete({ where: { id: r.id } });
    await audit(staffActor(req), { category: 'config', action: 'fee.delete', target: feeLabel(r), change: `Removed ${pct(r.percent)}` });
    hub.toStaff('fees.updated', {});
    return { ok: true };
  });

  /** What a user pays under the current rules, or under an override percentage. */
  app.post('/fees/preview', view, async (req) => {
    const body = parse(
      z.object({
        amountUsd: z.coerce.number().min(0),
        percent: z.coerce.number().min(0).max(10).optional(),
        country: z.string().length(2).optional(),
        method: z.string().optional(),
        coin: z.string().default('USDT'),
        side: z.enum(['BUY', 'SELL']).default('BUY'),
        partnerFeeRate: z.coerce.number().min(0).max(0.2).default(0.019),
      }),
      req.body,
    );
    const rules = await prisma.feeRule.findMany();
    const rule = matchFeeRule(rules, { country: body.country ?? '', method: body.method ?? 'Card', coin: body.coin, side: body.side });
    const effective = body.percent != null ? { percent: body.percent, minUsd: rule?.minUsd ?? 0 } : rule;
    const partnerFee = body.amountUsd * body.partnerFeeRate;
    const pf = platformFee(effective as never, body.amountUsd, 1);
    return {
      rule: rule ? serializeFee(rule) : null,
      partnerFee: partnerFee.toFixed(2),
      platformFee: pf.toFixed(2),
      receives: Math.max(0, body.amountUsd - partnerFee - pf).toFixed(2),
    };
  });
}
