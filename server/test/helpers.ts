import type { FastifyInstance } from 'fastify';
import { generateSync } from 'otplib';
import { buildApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { hub, type RealtimeMessage } from '../src/realtime/hub.ts';

export const STAFF_PW = 'Onvo-admin-2026!';
export const CUSTOMER_PW = 'Onvo-demo-2026!';

let app: FastifyInstance | undefined;
export async function getApp() {
  app ??= await buildApp({ logger: false });
  await app.ready();
  return app;
}

export async function api<T = any>(method: string, url: string, opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const a = await getApp();
  const res = await a.inject({
    method: method as 'GET',
    url,
    headers: { ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}), ...(opts.body ? { 'content-type': 'application/json' } : {}), ...opts.headers },
    payload: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  let json: any;
  try {
    json = res.json();
  } catch {
    json = res.body;
  }
  return { status: res.statusCode, body: json as T, raw: res.body, headers: res.headers };
}

export async function totpFor(email: string) {
  const row = (await prisma.staff.findUnique({ where: { email } })) ?? (await prisma.user.findUnique({ where: { email } }));
  return generateSync({ secret: row!.totpSecret! });
}

export async function loginCustomer(email: string, password = CUSTOMER_PW) {
  const r1 = await api('POST', '/v1/auth/login', { body: { email, password } });
  if (r1.status !== 200) throw new Error(`login failed: ${r1.raw}`);
  if (!r1.body.mfaRequired) return r1.body.accessToken as string;
  const r2 = await api('POST', '/v1/auth/login/2fa', { body: { mfaToken: r1.body.mfaToken, code: await totpFor(email) } });
  if (r2.status !== 200) throw new Error(`2fa failed: ${r2.raw}`);
  return r2.body.accessToken as string;
}

export async function loginStaff(email: string) {
  const r1 = await api('POST', '/admin/v1/auth/login', { body: { email, password: STAFF_PW } });
  if (r1.status !== 200) throw new Error(`staff login failed: ${r1.raw}`);
  const r2 = await api('POST', '/admin/v1/auth/2fa', { body: { mfaToken: r1.body.mfaToken, code: await totpFor(email) } });
  if (r2.status !== 200) throw new Error(`staff 2fa failed: ${r2.raw}`);
  return r2.body.accessToken as string;
}

export async function waitFor<T>(fn: () => Promise<T | undefined | null | false>, timeout = 8000, step = 40): Promise<T> {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, step));
  }
}

/** Collect realtime messages published to a room. */
export function record(room: string) {
  const msgs: RealtimeMessage[] = [];
  const stop = hub.subscribe((r, m) => {
    if (r === room) msgs.push(m);
  });
  return { msgs, stop };
}
