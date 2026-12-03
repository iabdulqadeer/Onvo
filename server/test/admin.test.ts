import { afterAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { prisma } from '../src/db.ts';
import { api, getApp, loginCustomer, loginStaff, waitFor } from './helpers.ts';

afterAll(async () => {
  await (await getApp()).close();
});

describe('staff sign-in', () => {
  it('requires password and 2FA, and logs failures', async () => {
    const bad = await api('POST', '/admin/v1/auth/login', { body: { email: 'lena@onvo.test', password: 'nope' } });
    expect(bad.status).toBe(401);
    const failed = await prisma.auditLog.findFirst({ where: { action: 'staff.login_failed', target: 'lena@onvo.test' }, orderBy: { id: 'desc' } });
    expect(failed?.change).toBe('Wrong password');
    const token = await loginStaff('lena@onvo.test');
    const me = await api('GET', '/admin/v1/auth/me', { token });
    expect(me.body.staff.role).toBe('OPERATIONS');
    expect(me.body.permissions).toContain('orders.resolve');
    expect(me.body.permissions).not.toContain('withdrawals.approve');
  });

  it('customer tokens cannot reach the admin API', async () => {
    const token = await loginCustomer('a.mensah@example.com');
    const r = await api('GET', '/admin/v1/dashboard', { token });
    expect(r.status).toBe(401);
  });
});

describe('admin operations', () => {
  it('shows the dashboard from live data', async () => {
    const token = await loginStaff('omar@onvo.test');
    const d = await api('GET', '/admin/v1/dashboard?period=30d', { token });
    expect(d.status).toBe(200);
    expect(d.body.kpis.orders).toBeGreaterThan(300);
    expect(d.body.shares.map((s: any) => s.name)).toContain('Transak');
    expect(d.body.attention.pendingWithdrawals).toBeGreaterThanOrEqual(3);
    expect(d.body.float[0].label).toBe('USDT (TRC20)');
  });

  it('enforces role permissions', async () => {
    const support = await loginStaff('omar@onvo.test');
    const r = await api('POST', '/admin/v1/orders/R-20412/resolve', { token: support, body: {} });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('missing_permission');
  });

  it('resolves a stuck order, writes the event log and the audit log', async () => {
    const token = await loginStaff('lena@onvo.test');
    const detail = await api('GET', '/admin/v1/orders/R-20412', { token });
    expect(detail.body.order.status).toBe('NEEDS_REVIEW');
    expect(detail.body.customer.email).toBe('p.reyes@example.com');
    const r = await api('POST', '/admin/v1/orders/R-20412/resolve', { token, body: { note: 'partner confirmed the transfer' } });
    expect(r.status).toBe(200);
    expect(r.body.order.status).toBe('CRYPTO_SENT');
    expect(r.body.order.events.at(-1).detail).toBe('Lena Okafor: partner confirmed the transfer');
    const entry = await prisma.auditLog.findFirst({ where: { action: 'order.resolve', target: 'R-20412' } });
    expect(entry?.change).toBe('Needs review → Crypto sent');
    // The on-chain confirmation completes it and credits Paolo's wallet.
    await waitFor(async () => (await prisma.order.findUnique({ where: { id: 'R-20412' } }))?.status === 'COMPLETED');
  });

  it('keeps the audit log append-only at the database level', async () => {
    await expect(prisma.$executeRawUnsafe(`UPDATE "AuditLog" SET change = 'x'`)).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "AuditLog"`)).rejects.toThrow(/append-only/);
  });

  it('freezes a user, which blocks trading', async () => {
    const token = await loginStaff('ade@onvo.test');
    const r = await api('POST', '/admin/v1/users/s.ivanova/freeze', { token, body: { reason: 'Payout name mismatch' } });
    expect(r.body.user.status).toBe('FROZEN');
    const list = await api('GET', '/admin/v1/users?filter=frozen', { token });
    expect(list.body.users.map((u: any) => u.email)).toContain('s.ivanova@example.com');
    await api('POST', '/admin/v1/users/s.ivanova/unfreeze', { token });
  });

  it('approves and rejects large withdrawals', async () => {
    const rita = await loginStaff('rita@onvo.test');
    const w = await api('GET', '/admin/v1/wallet', { token: rita });
    expect(w.body.pending.length).toBeGreaterThanOrEqual(3);
    const novak = w.body.pending.find((p: any) => p.user.email === 'l.novak@example.com');
    const dube = w.body.pending.find((p: any) => p.user.email === 'm.dube@example.com');
    const ok = await api('POST', `/admin/v1/withdrawals/${novak.id}/approve`, { token: rita });
    // Approval hands the withdrawal to the custody provider, which broadcasts and mines it.
    expect(['PROCESSING', 'SENT']).toContain(ok.body.transfer.status);
    const mined = await waitFor(async () => {
      const t = await prisma.transfer.findUniqueOrThrow({ where: { id: novak.id } });
      return t.status === 'COMPLETED' && t;
    });
    expect(mined.txHash).toBeTruthy();
    expect(mined.providerRequestId).toBeTruthy();
    const twice = await api('POST', `/admin/v1/withdrawals/${novak.id}/approve`, { token: rita });
    expect(twice.status).toBe(409);

    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'm.dube@example.com' } });
    const before = Number((await prisma.balance.findFirstOrThrow({ where: { userId: user.id, asset: 'BTC', profile: { type: 'PERSONAL' } } })).amount);
    const no = await api('POST', `/admin/v1/withdrawals/${dube.id}/reject`, { token: rita, body: { reason: 'High-risk address' } });
    expect(no.body.transfer.status).toBe('REJECTED');
    const after = Number((await prisma.balance.findFirstOrThrow({ where: { userId: user.id, asset: 'BTC', profile: { type: 'PERSONAL' } } })).amount);
    expect(after - before).toBeCloseTo(0.25002, 8);

    // Operations cannot approve withdrawals.
    const lena = await loginStaff('lena@onvo.test');
    const paolo = w.body.pending.find((p: any) => p.user.email === 'p.reyes@example.com');
    const denied = await api('POST', `/admin/v1/withdrawals/${paolo.id}/approve`, { token: lena });
    expect(denied.status).toBe(403);
  });

  it('reconciles wallets against the ledger', async () => {
    const token = await loginStaff('rita@onvo.test');
    const r = await api('POST', '/admin/v1/wallet/reconcile', { token });
    expect(r.body.reconciliation.results[0]).toMatchObject({ k: 'Wallets vs ledger', v: 'Balanced' });
  });

  it('pauses a partner, which removes it from quotes', async () => {
    const token = await loginStaff('lena@onvo.test');
    await api('PATCH', '/admin/v1/partners/banxa', { token, body: { enabled: false } });
    const q = await api('POST', '/v1/quotes', { body: { side: 'BUY', asset: 'USDT_TRC20', fiatCurrency: 'USD', fiatAmount: 200 } });
    expect(q.body.offers.map((o: any) => o.partnerId)).not.toContain('banxa');
    await api('PATCH', '/admin/v1/partners/banxa', { token, body: { enabled: true } });
  });

  it('changes a fee rule and the quote reflects it', async () => {
    const token = await loginStaff('rita@onvo.test');
    const fees = await api('GET', '/admin/v1/fees', { token });
    const base = fees.body.rules.find((r: any) => r.base && r.side === 'BUY');
    await api('PATCH', `/admin/v1/fees/${base.id}`, { token, body: { percent: 1 } });
    const q = await api('POST', '/v1/quotes', { body: { side: 'BUY', asset: 'USDT_TRC20', fiatCurrency: 'USD', fiatAmount: 1000 } });
    expect(q.body.offers[0].platformFee).toBe(10);
    await api('PATCH', `/admin/v1/fees/${base.id}`, { token, body: { percent: 0.5 } });
    const log = await api('GET', '/admin/v1/audit?category=config', { token });
    expect(log.body.entries.some((e: any) => e.action === 'fee.update' && e.change === '0.50% → 1.00%')).toBe(true);
  });

  it('clears a compliance alert only with a case note', async () => {
    const token = await loginStaff('ade@onvo.test');
    const c = await api('GET', '/admin/v1/compliance', { token });
    const alert = c.body.alerts.find((a: any) => a.kind === 'Sanctions');
    const noNote = await api('POST', `/admin/v1/alerts/${alert.id}/clear`, { token, body: { note: '' } });
    expect(noNote.status).toBe(400);
    const ok = await api('POST', `/admin/v1/alerts/${alert.id}/clear`, { token, body: { note: 'DOB differs, confirmed auto-clear' } });
    expect(ok.body.alert.status).toBe('CLEARED');
  });

  it('needs a second admin to change the permission matrix', async () => {
    const admin = await loginStaff('admin@onvo.test');
    const req = await api('POST', '/admin/v1/permissions/changes', { token: admin, body: { role: 'SUPPORT', permission: 'reports.export', grant: true } });
    expect(req.status).toBe(200);
    const self = await api('POST', `/admin/v1/permissions/changes/${req.body.change.id}/approve`, { token: admin });
    expect(self.body.error.code).toBe('second_admin_required');
    // Promote Lena to admin through a role change, then she approves.
    const staff = await api('GET', '/admin/v1/staff', { token: admin });
    const lena = staff.body.staff.find((s: any) => s.email === 'lena@onvo.test');
    await api('PATCH', `/admin/v1/staff/${lena.id}`, { token: admin, body: { role: 'ADMIN' } });
    const lenaToken = await loginStaff('lena@onvo.test');
    const ok = await api('POST', `/admin/v1/permissions/changes/${req.body.change.id}/approve`, { token: lenaToken });
    expect(ok.status).toBe(200);
    const omar = await loginStaff('omar@onvo.test');
    const me = await api('GET', '/admin/v1/auth/me', { token: omar });
    expect(me.body.permissions).toContain('reports.export');
    await api('PATCH', `/admin/v1/staff/${lena.id}`, { token: admin, body: { role: 'OPERATIONS' } });
  });

  it('invites staff who set a password and enrol 2FA at first sign-in', async () => {
    const admin = await loginStaff('admin@onvo.test');
    const inv = await api('POST', '/admin/v1/staff', { token: admin, body: { email: 'new.hire@onvo.test', name: 'New Hire', role: 'SUPPORT' } });
    expect(inv.body.inviteToken).toBeTruthy();
    const accept = await api('POST', '/admin/v1/auth/accept-invite', { body: { token: inv.body.inviteToken, password: 'New-hire-password-1!' } });
    expect(accept.status).toBe(200);
    const login = await api('POST', '/admin/v1/auth/login', { body: { email: 'new.hire@onvo.test', password: 'New-hire-password-1!' } });
    expect(login.body.setup.secret).toBeTruthy();
    const { generateSync } = await import('otplib');
    const done = await api('POST', '/admin/v1/auth/2fa', { body: { mfaToken: login.body.mfaToken, setupSecret: login.body.setup.secret, code: generateSync({ secret: login.body.setup.secret }) } });
    expect(done.body.accessToken).toBeTruthy();
  });

  it('exports CSV and logs the export', async () => {
    const token = await loginStaff('rita@onvo.test');
    const r = await api('GET', '/admin/v1/audit.csv', { token });
    expect(r.headers['content-type']).toContain('text/csv');
    expect(r.raw.split('\n')[0]).toBe('id,time,staff,category,action,target,change,ip');
  });
});

describe('realtime', () => {
  it('pushes order updates to the customer socket and the staff socket', async () => {
    const app = await getApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const port = (app.server.address() as { port: number }).port;
    const userToken = await loginCustomer('a.mensah@example.com');
    const staffToken = await loginStaff('omar@onvo.test');

    const open = (token: string) =>
      new Promise<{ ws: WebSocket; msgs: any[] }>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
        const msgs: any[] = [];
        ws.on('message', (d) => {
          const m = JSON.parse(String(d));
          msgs.push(m);
          if (m.type === 'hello') resolve({ ws, msgs });
        });
        ws.on('error', reject);
      });
    const user = await open(userToken);
    const staff = await open(staffToken);
    expect(user.msgs[0].data.rooms).toContain('user');
    expect(staff.msgs[0].data.rooms).toContain('staff');

    const q = await api('POST', '/v1/quotes', { token: userToken, body: { side: 'BUY', asset: 'USDT_TRC20', fiatCurrency: 'USD', fiatAmount: 60, destination: 'inapp' } });
    const o = await api('POST', '/v1/orders', { token: userToken, body: { quoteId: q.body.id, partnerId: q.body.offers[0].partnerId, destination: 'inapp' } });
    const id = o.body.order.id;
    await waitFor(async () => user.msgs.some((m) => m.type === 'order.updated' && m.data.id === id && m.data.status === 'COMPLETED'));
    await waitFor(async () => staff.msgs.some((m) => m.type === 'order.updated' && m.data.id === id && m.data.status === 'COMPLETED'));
    expect(user.msgs.some((m) => m.type === 'balances.updated')).toBe(true);
    // Customers never receive the staff feed.
    expect(user.msgs.some((m) => m.type === 'audit.created' || m.type === 'stats.changed')).toBe(false);

    const bad = new WebSocket(`ws://127.0.0.1:${port}/ws?token=garbage`);
    const code = await new Promise<number>((r) => bad.on('close', (c) => r(c)));
    expect(code).toBe(4001);
    user.ws.close();
    staff.ws.close();
  });
});

describe('go-live tools', () => {
  it('shows readiness problems, swap exposure and edits partner codes and blocked addresses', async () => {
    const token = await loginStaff('admin@onvo.test');
    const r = await api('GET', '/admin/v1/system/readiness', { token });
    expect(r.status).toBe(200);
    expect(r.body.problems.length).toBeGreaterThan(0);

    const e = await api('GET', '/admin/v1/swaps/exposure', { token });
    expect(e.status).toBe(200);
    expect(e.body.assets.find((a: any) => a.asset === 'USDT_TRC20')).toHaveProperty('coverage');

    const c = await api('PUT', '/admin/v1/partners/moonpay/asset-codes', { token, body: { codes: { USDT_TRC20: 'usdt_trx', BTC: '' } } });
    expect(c.status).toBe(200);
    expect(c.body.assetCodes.BTC).toBe('');
    expect((await api('PUT', '/admin/v1/partners/moonpay/asset-codes', { token, body: { codes: { DOGE: 'doge' } } })).status).toBe(400);

    const b = await api('PUT', '/admin/v1/blocked-addresses', { token, body: { entries: [{ address: 'TBlockedAddress000000000000000001', reason: 'Test list' }] } });
    expect(b.status).toBe(200);
    const comp = await api('GET', '/admin/v1/compliance', { token });
    expect(comp.body.blockedAddresses).toHaveLength(1);
    await api('PUT', '/admin/v1/blocked-addresses', { token, body: { entries: [] } });
    await api('PUT', '/admin/v1/partners/moonpay/asset-codes', { token, body: { codes: {} } });
  });
});
