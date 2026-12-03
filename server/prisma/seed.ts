/**
 * Seeds a database with the sample data from the design, as real records:
 * staff, customers, partners, fees, orders with event logs, wallet balances
 * (through the ledger), withdrawals, compliance alerts and audit entries.
 *
 *   npm run db:seed        wipe and reseed
 */
import { PrismaPg } from '@prisma/adapter-pg';
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
import { PrismaClient, type OrderStatus, type Prisma } from '../generated/prisma/client.ts';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

export const SEED = {
  staffPassword: 'Onvo-admin-2026!',
  customerPassword: 'Onvo-demo-2026!',
  /** TOTP secrets for seeded accounts; `npm run totp -- <email>` prints the current code. */
  totp: {
    'admin@onvo.test': 'KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU',
    'lena@onvo.test': 'NRSW4YJPN5VGKZTPNRSW4YJPN5VGKZTP',
    'ade@onvo.test': 'MFSGKL3LOVWWC4TBMFSGKL3LOVWWC4TB',
    'rita@onvo.test': 'OJUXIYJPMJQW4ZDBOJUXIYJPMJQW4ZDB',
    'omar@onvo.test': 'N5WWC4RPNBQWIZDBN5WWC4RPNBQWIZDB',
    'a.mensah@example.com': 'MFWWC4TBNVSW443BNBWWC4TBNVSW443B',
    'p.reyes@example.com': 'OBZGK6LFOMXHAYLPOBZGK6LFOMXHAYLP',
  } as Record<string, string>,
};

const now = Date.now();
const MIN = 60_000;
const H = 60 * MIN;
const DAY = 24 * H;
const at = (msAgo: number) => new Date(now - msAgo);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');

// Deterministic pseudo-random numbers so every seed looks the same.
let rng = 42;
const rand = () => ((rng = (rng * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]!;

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BECH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function addr(network: string, seed: string) {
  const d = createHash('sha256').update(`${network}:${seed}`).digest();
  const enc = (alpha: string, n: number) => Array.from({ length: n }, (_, i) => alpha[d[i % d.length]! % alpha.length]).join('');
  if (network === 'TRC20') return 'T' + enc(B58, 33);
  if (network === 'BTC') return 'bc1q' + enc(BECH, 38);
  return '0x' + d.toString('hex').slice(0, 40);
}

const FX: Record<string, number> = { USD: 1, EUR: 0.92, GBP: 0.79, NGN: 1550, BRL: 5.4, PHP: 58.2, ZAR: 18.2, GHS: 15.5 };
const BTC_USD = 98_400;

async function wipe() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  // TRUNCATE skips the audit log's row-level immutability trigger, which is fine for a reseed.
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

async function main() {
  // Demo data never goes near real customers: production uses `npm run admin:create` instead.
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed (and wipe) a production database. Use npm run admin:create to add the first admin.');
  await wipe();
  const staffHash = await bcrypt.hash(SEED.staffPassword, 10);
  const customerHash = await bcrypt.hash(SEED.customerPassword, 10);

  // ───────── Roles and permissions ─────────
  const MATRIX: Record<string, string[]> = {
    'orders.view': ['SUPPORT', 'OPERATIONS', 'COMPLIANCE', 'FINANCE', 'ADMIN'],
    'orders.resolve': ['OPERATIONS', 'ADMIN'],
    'users.freeze': ['COMPLIANCE', 'ADMIN'],
    'compliance.clear': ['COMPLIANCE', 'ADMIN'],
    'withdrawals.approve': ['FINANCE', 'ADMIN'],
    'config.edit': ['OPERATIONS', 'FINANCE', 'ADMIN'],
    'staff.manage': ['ADMIN'],
    'reports.export': ['OPERATIONS', 'COMPLIANCE', 'FINANCE', 'ADMIN'],
    'integrations.manage': ['ADMIN'],
    'business.review': ['COMPLIANCE', 'ADMIN'],
  };
  await prisma.rolePermission.createMany({
    data: Object.entries(MATRIX).flatMap(([permission, roles]) => roles.map((role) => ({ role: role as never, permission }))),
  });

  // ───────── Staff ─────────
  const staffRows = [
    { name: 'Admin', email: 'admin@onvo.test', role: 'ADMIN', method: 'Authenticator', last: 1 * DAY },
    { name: 'Lena Okafor', email: 'lena@onvo.test', role: 'OPERATIONS', method: 'Authenticator', last: 0 },
    { name: 'Ade Kumar', email: 'ade@onvo.test', role: 'COMPLIANCE', method: 'Security key', last: 5 * MIN },
    { name: 'Rita Banda', email: 'rita@onvo.test', role: 'FINANCE', method: 'Security key', last: 1 * H },
    { name: 'Omar Haddad', email: 'omar@onvo.test', role: 'SUPPORT', method: 'Authenticator', last: 1 * DAY },
  ] as const;
  const staff: Record<string, string> = {};
  for (const s of staffRows) {
    const row = await prisma.staff.create({
      data: {
        name: s.name,
        email: s.email,
        role: s.role,
        status: 'ACTIVE',
        passwordHash: staffHash,
        totpSecret: SEED.totp[s.email],
        twoFactorMethod: s.method,
        lastActiveAt: at(s.last),
        createdAt: at(200 * DAY),
      },
    });
    staff[s.name] = row.id;
  }
  await prisma.staff.create({
    data: { name: 'Sam Petrov', email: 'sam@onvo.test', role: 'SUPPORT', status: 'INVITED', inviteTokenHash: hash('seed-invite-sam'), createdAt: at(1 * DAY) },
  });

  // ───────── Partners, routing, fees ─────────
  await prisma.partner.createMany({
    data: [
      { id: 'transak', name: 'Transak', via: 'Direct API', methods: ['Card', 'Apple Pay', 'Google Pay', 'Bank transfer'], feeRate: 0.0192, weight: 40, baselineSuccess: 96, lastWebhookAt: at(12_000) },
      { id: 'moonpay', name: 'MoonPay', via: 'Via Onramper', methods: ['Card', 'Apple Pay', 'PayPal'], feeRate: 0.0222, weight: 30, baselineSuccess: 94, lastWebhookAt: at(40_000) },
      { id: 'banxa', name: 'Banxa', via: 'Via Onramper', methods: ['Card', 'Bank transfer', 'PIX'], feeRate: 0.0248, weight: 20, baselineSuccess: 91, lastWebhookAt: at(2 * MIN) },
      { id: 'ramp', name: 'Ramp', via: 'Via Onramper', supportsSell: false, methods: ['Card', 'Open banking'], feeRate: 0.0256, weight: 10, baselineSuccess: 78, enabled: false, mode: 'SANDBOX', lastWebhookAt: at(1 * H) },
    ],
  });
  await prisma.countryOverride.createMany({
    data: [
      { country: 'BR', kind: 'prefer_method', method: 'PIX', label: 'Prefer partners that offer PIX' },
      { country: 'GB', kind: 'block', partnerId: 'ramp', label: 'Block Ramp' },
      { country: 'NG', kind: 'only', partnerId: 'transak', label: 'Transak only' },
    ],
  });
  await prisma.feeRule.createMany({
    data: [
      { side: 'BUY', percent: 0.5, minUsd: 1, createdAt: at(300 * DAY) },
      { side: 'SELL', percent: 0.5, minUsd: 1, createdAt: at(300 * DAY + 1) },
      { side: 'BUY', method: 'Bank transfer', coins: ['USDT', 'USDC'], percent: 0.3, minUsd: 1, createdAt: at(200 * DAY) },
      { side: 'BUY', country: 'DE', method: 'Card', percent: 0.6, minUsd: 1.5, createdAt: at(100 * DAY) },
      { side: 'SELL', country: 'NG', coins: ['USDT'], percent: 0.4, minUsd: 0.5, createdAt: at(90 * DAY) },
      { side: 'BUY', country: 'BR', method: 'PIX', percent: 0.4, minUsd: 0.5, createdAt: at(80 * DAY) },
    ],
  });
  await prisma.setting.createMany({
    data: [
      { key: 'routing', value: { rankBy: 'receive', minSuccess: 85, maxMarginGap: 0.5, stickyPartner: true } },
      { key: 'manualApprovalUsd', value: 5000 },
      { key: 'quoteTtlSeconds', value: 60 },
    ],
  });
  await prisma.blockedCountry.createMany({
    data: [
      { code: 'PK', name: 'Pakistan' },
      { code: 'KP', name: 'North Korea' },
      { code: 'IR', name: 'Iran' },
      { code: 'SY', name: 'Syria' },
      { code: 'CU', name: 'Cuba' },
    ],
  });
  await prisma.treasuryAsset.createMany({
    data: [
      { asset: 'USDT_TRC20', label: 'USDT (TRC20)', hot: 38_200, cold: 412_000, dailyLimit: 50_000, sortOrder: 1 },
      { asset: 'USDT_ERC20', label: 'USDT (ERC20)', hot: 12_400, cold: 96_000, dailyLimit: 20_000, sortOrder: 2 },
      { asset: 'USDC_ERC20', label: 'USDC (ERC20)', hot: 9_450, cold: 140_000, dailyLimit: 50_000, sortOrder: 3 },
      { asset: 'BTC', label: 'BTC', hot: 0.84, cold: 11.2, dailyLimit: 1.5, sortOrder: 4 },
    ],
  });

  // ───────── Customers ─────────
  type Kyc = 'LEVEL2' | 'LEVEL1' | 'PENDING' | 'NOT_STARTED' | 'REJECTED';
  const customers: { name: string; email: string; country: string; kyc: Kyc; tf: boolean; frozen: boolean; joined: number }[] = [
    { name: 'Paolo Reyes', email: 'p.reyes@example.com', country: 'PH', kyc: 'LEVEL2', tf: true, frozen: false, joined: 270 },
    { name: 'Amara Mensah', email: 'a.mensah@example.com', country: 'GH', kyc: 'LEVEL2', tf: true, frozen: false, joined: 180 },
    { name: 'Lukas Novak', email: 'l.novak@example.com', country: 'CZ', kyc: 'LEVEL1', tf: true, frozen: false, joined: 330 },
    { name: 'Julia Ortiz', email: 'j.ortiz@example.com', country: 'ES', kyc: 'PENDING', tf: false, frozen: false, joined: 2 },
    { name: 'Kai Chen', email: 'k.chen@example.com', country: 'GB', kyc: 'NOT_STARTED', tf: false, frozen: false, joined: 25 },
    { name: 'Mandla Dube', email: 'm.dube@example.com', country: 'ZA', kyc: 'LEVEL2', tf: true, frozen: true, joined: 300 },
    { name: 'Sofia Ivanova', email: 's.ivanova@example.com', country: 'BG', kyc: 'PENDING', tf: true, frozen: false, joined: 1 },
    { name: 'Tomas Silva', email: 't.silva@example.com', country: 'BR', kyc: 'REJECTED', tf: false, frozen: false, joined: 50 },
  ];
  // Extra verified customers so the dashboard has a realistic month of traffic.
  const first = ['Jonas', 'Mia', 'Felix', 'Emma', 'Oliver', 'Grace', 'Chidi', 'Ngozi', 'Tunde', 'Ana', 'Bruno', 'Camila', 'Rafael', 'Maria', 'Jose', 'Liza', 'Noah', 'Hannah'];
  const last = ['Schmidt', 'Weber', 'Brown', 'Taylor', 'Okeke', 'Adeyemi', 'Souza', 'Costa', 'Lima', 'Santos', 'Cruz', 'Garcia', 'Müller', 'Wilson'];
  const extraCountries = ['DE', 'DE', 'DE', 'GB', 'GB', 'GB', 'NG', 'NG', 'NG', 'BR', 'BR', 'PH', 'PH', 'KE', 'FR', 'NL'];
  for (let i = 0; i < 28; i++) {
    const f = first[i % first.length]!;
    const l = last[(i * 5) % last.length]!;
    customers.push({
      name: `${f} ${l}`,
      email: `${f[0]!.toLowerCase()}.${l.toLowerCase().replace('ü', 'u')}${i}@example.com`,
      country: extraCountries[i % extraCountries.length]!,
      kyc: 'LEVEL2',
      tf: rand() > 0.3,
      frozen: false,
      joined: 40 + Math.floor(rand() * 300),
    });
  }

  const users: Record<string, string> = {};
  /** Personal profile id by user id. */
  const profiles: Record<string, string> = {};
  for (const c of customers) {
    const u = await prisma.user.create({
      data: {
        email: c.email,
        name: c.name,
        country: c.country,
        passwordHash: customerHash,
        emailVerifiedAt: at(c.joined * DAY),
        totpEnabled: c.tf,
        totpSecret: c.tf ? (SEED.totp[c.email] ?? 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ') : null,
        faceIdEnabled: c.email === 'a.mensah@example.com',
        kycStatus: c.kyc,
        kycVendor: c.kyc === 'NOT_STARTED' ? null : 'Simulated KYC',
        kycDocument: c.kyc === 'LEVEL2' || c.kyc === 'LEVEL1' ? 'Passport' : null,
        kycReviewedAt: c.kyc === 'LEVEL2' || c.kyc === 'LEVEL1' || c.kyc === 'REJECTED' ? at((c.joined - 1) * DAY) : null,
        status: c.frozen ? 'FROZEN' : 'ACTIVE',
        createdAt: at(c.joined * DAY),
      },
    });
    users[c.email] = u.id;
    const pr = await prisma.profile.create({ data: { userId: u.id, type: 'PERSONAL', name: c.name, createdAt: at(c.joined * DAY) } });
    profiles[u.id] = pr.id;
    if (c.kyc !== 'NOT_STARTED') {
      await prisma.kycCheck.create({
        data: {
          userId: u.id,
          vendor: 'Simulated KYC',
          reference: `kyc_seed_${u.id}`,
          status: c.kyc,
          document: c.kyc === 'LEVEL2' || c.kyc === 'LEVEL1' ? 'Passport' : null,
          reason: c.kyc === 'REJECTED' ? 'Document photo unreadable' : null,
          createdAt: at(c.joined * DAY),
          completedAt: c.kyc === 'PENDING' ? null : at((c.joined - 1) * DAY),
        },
      });
    }
  }
  const U = (email: string) => users[email]!;
  const P = (email: string) => profiles[U(email)]!;

  // Paolo's devices, from the design.
  await prisma.session.createMany({
    data: [
      { userId: U('p.reyes@example.com'), refreshHash: hash('seed-paolo-1'), deviceName: 'iPhone 15 · app', ip: '203.0.113.88', location: 'Manila', lastSeenAt: at(30_000), expiresAt: at(-30 * DAY) },
      { userId: U('p.reyes@example.com'), refreshHash: hash('seed-paolo-2'), deviceName: 'Chrome on Windows', ip: '203.0.113.90', location: 'Manila', lastSeenAt: at(2 * DAY), expiresAt: at(-28 * DAY) },
    ],
  });

  // ───────── Ledger helpers ─────────
  async function credit(userId: string, asset: string, amount: number, kind: string, refId: string | null, when: Date, profileId = profiles[userId]!) {
    await prisma.ledgerEntry.create({ data: { userId, profileId, asset, amount, kind, refId, createdAt: when } });
    await prisma.balance.upsert({ where: { profileId_asset: { profileId, asset } }, create: { userId, profileId, asset, amount }, update: { amount: { increment: amount } } });
  }
  async function debit(userId: string, asset: string, amount: number, kind: string, refId: string | null, when: Date, profileId = profiles[userId]!) {
    await prisma.ledgerEntry.create({ data: { userId, profileId, asset, amount: -amount, kind, refId, createdAt: when } });
    await prisma.balance.upsert({ where: { profileId_asset: { profileId, asset } }, create: { userId, profileId, asset, amount: -amount }, update: { amount: { decrement: amount } } });
  }
  async function deposit(email: string, asset: string, amount: number, when: Date) {
    const network = asset === 'BTC' ? 'BTC' : asset.split('_')[1]!;
    const t = await prisma.transfer.create({
      data: { userId: U(email), profileId: P(email), direction: 'IN', asset, amount, usdValue: asset === 'BTC' ? amount * BTC_USD : amount, address: addr(network, `ext:${email}:${when.getTime()}`), status: 'COMPLETED', txHash: hash(`dep:${email}:${when.getTime()}`), createdAt: when },
    });
    await credit(U(email), asset, amount, 'deposit', t.id, when);
  }

  // Wallets for wallet users, in the simulated custody provider's test Vault.
  const CTX = 'simulator:test:default';
  const WALLET_CHAIN: Record<string, [string, string, string]> = {
    USDT_TRC20: ['TRC20', 'tron', 'nile'],
    USDT_ERC20: ['ERC20', 'ethereum', 'sepolia'],
    USDC_ERC20: ['ERC20', 'ethereum', 'sepolia'],
    BTC: ['BTC', 'bitcoin', 'testnet'],
    TRX: ['TRC20', 'tron', 'nile'],
  };
  async function wallets(userId: string, profileId: string, list: [string, string][], when: Date) {
    await prisma.profile.update({ where: { id: profileId }, data: { custodyAccountId: `sim-va-${hash(profileId).slice(0, 16)}`, custodyProvider: CTX } });
    for (const [asset, label] of list) {
      const [network, blockchain, chainNet] = WALLET_CHAIN[asset]!;
      // Personal wallets keep the address the orders below were delivered to.
      const seed = profileId === profiles[userId] ? `user:${userId}` : `profile:${profileId}`;
      await prisma.wallet.create({ data: { userId, profileId, asset, label, address: addr(network, seed), provider: CTX, blockchain, network: chainNet, createdAt: when } });
    }
  }
  await wallets(U('a.mensah@example.com'), P('a.mensah@example.com'), [['USDT_TRC20', 'Everyday USDT'], ['USDT_ERC20', 'USDT on Ethereum'], ['BTC', 'Savings']], at(170 * DAY));
  await wallets(U('p.reyes@example.com'), P('p.reyes@example.com'), [['USDT_TRC20', 'Spending'], ['USDC_ERC20', 'USDC'], ['BTC', 'Long term']], at(260 * DAY));
  await wallets(U('l.novak@example.com'), P('l.novak@example.com'), [['USDT_TRC20', 'Main']], at(300 * DAY));
  await wallets(U('m.dube@example.com'), P('m.dube@example.com'), [['BTC', 'Bitcoin']], at(290 * DAY));

  // Business profiles: Amara's is approved and funded; Paolo's waits for review.
  const amaraBiz = await prisma.profile.create({
    data: {
      userId: U('a.mensah@example.com'),
      type: 'BUSINESS',
      name: 'Mensah Trading Ltd',
      businessName: 'Mensah Trading Ltd',
      registrationNumber: 'CS123456789',
      businessCountry: 'GH',
      businessType: 'Import and export',
      website: 'https://mensah-trading.example.com',
      status: 'ACTIVE',
      reviewNote: 'Registration checked against the company registry.',
      reviewedAt: at(60 * DAY),
      createdAt: at(62 * DAY),
    },
  });
  await wallets(U('a.mensah@example.com'), amaraBiz.id, [['USDT_TRC20', 'Supplier payments'], ['TRX', 'Gas']], at(59 * DAY));
  await prisma.profile.create({
    data: {
      userId: U('p.reyes@example.com'),
      type: 'BUSINESS',
      name: 'Reyes Design Studio',
      businessName: 'Reyes Design Studio',
      registrationNumber: 'PH-2024-88231',
      businessCountry: 'PH',
      businessType: 'Design agency',
      status: 'PENDING_REVIEW',
      createdAt: at(3 * H),
    },
  });

  // ───────── Orders ─────────
  interface OrderSeed {
    num: number;
    email: string;
    side: 'BUY' | 'SELL';
    fiat: string;
    fiatAmount: number;
    asset: string;
    partner: string;
    status: OrderStatus;
    ago: number;
    dest?: 'inapp' | 'external' | 'own';
    method?: string;
    payout?: string;
    events?: { t: number; from?: OrderStatus; to?: OrderStatus; src: string; detail: string }[];
    txHash?: string;
    cryptoAmount?: number;
  }
  const FEE: Record<string, number> = { transak: 0.0192, moonpay: 0.0222, banxa: 0.0248, ramp: 0.0256 };

  async function makeOrder(o: OrderSeed) {
    const usd = o.fiatAmount / FX[o.fiat]!;
    const coinUsd = o.asset === 'BTC' ? BTC_USD : 1;
    const dp = o.asset === 'BTC' ? 5 : 2;
    let partnerFee: number;
    let platformFee: number;
    let cryptoAmount: number;
    let fiatAmount = o.fiatAmount;
    if (o.side === 'BUY') {
      partnerFee = o.fiatAmount * FEE[o.partner]!;
      platformFee = Math.max(o.fiatAmount * 0.005, FX[o.fiat]!);
      cryptoAmount = o.cryptoAmount ?? Number(((o.fiatAmount - partnerFee - platformFee) / FX[o.fiat]! / coinUsd).toFixed(dp));
    } else {
      cryptoAmount = o.cryptoAmount ?? o.fiatAmount;
      const gross = cryptoAmount * coinUsd * FX[o.fiat]!;
      partnerFee = gross * 0.018;
      platformFee = Math.max(gross * 0.005, FX[o.fiat]!);
      fiatAmount = Number((gross - partnerFee - platformFee).toFixed(2));
    }
    const created = at(o.ago);
    const id = `R-${o.num}`;
    const dest = o.dest ?? (o.side === 'BUY' ? 'external' : 'inapp');
    const network = o.asset === 'BTC' ? 'BTC' : o.asset.split('_')[1]!;
    const delivered = ['CRYPTO_SENT', 'COMPLETED'].includes(o.status) || (o.status === 'NEEDS_REVIEW' && !!o.txHash);
    await prisma.order.create({
      data: {
        id,
        number: o.num,
        userId: U(o.email), profileId: P(o.email),
        side: o.side,
        status: o.status,
        fiatCurrency: o.fiat,
        fiatAmount,
        usdValue: o.side === 'BUY' ? usd : cryptoAmount * coinUsd,
        asset: o.asset,
        cryptoAmount,
        partnerId: o.partner,
        partnerOrderId: `${o.partner.slice(0, 2).toUpperCase()}-${hash(id).slice(0, 12)}`,
        paymentMethod: o.method ?? (o.side === 'BUY' ? 'Card' : 'Bank transfer'),
        destinationType: dest,
        destinationAddress: o.side === 'BUY' ? addr(network, dest === 'inapp' ? `user:${U(o.email)}` : `ext:${o.email}`) : null,
        payoutLabel: o.side === 'SELL' ? (o.payout ?? 'Bank transfer · EUR account ···· 4410') : null,
        partnerFee,
        platformFee,
        txHash: o.txHash ?? (o.side === 'BUY' && delivered ? hash(`tx:${id}`) : null),
        country: customers.find((c) => c.email === o.email)!.country,
        failureReason: o.status === 'FAILED' ? 'Card payment declined by issuer' : null,
        statusChangedAt: at(Math.max(0, o.ago - (o.events?.at(-1)?.t ?? 2 * MIN))),
        createdAt: created,
        updatedAt: created,
      },
    });
    const ev =
      o.events ??
      defaultEvents(o.side, o.status, o.partner, cryptoAmount, o.asset, fiatAmount, o.fiat);
    for (const e of ev) {
      await prisma.orderEvent.create({ data: { orderId: id, from: e.from, to: e.to, source: e.src, detail: e.detail, createdAt: new Date(created.getTime() + e.t) } });
    }
    // Ledger effects for in-app wallet orders.
    if (o.side === 'BUY' && dest === 'inapp' && o.status === 'COMPLETED') await credit(U(o.email), o.asset, cryptoAmount, 'order_credit', id, created);
    if (o.side === 'SELL' && dest === 'inapp') {
      await debit(U(o.email), o.asset, cryptoAmount, 'order_debit', id, created);
      if (o.status === 'REFUNDED' || o.status === 'FAILED') await credit(U(o.email), o.asset, cryptoAmount, 'order_reversal', id, created);
    }
    return id;
  }

  type Ev = { t: number; from?: OrderStatus; to?: OrderStatus; src: string; detail: string };
  function defaultEvents(side: 'BUY' | 'SELL', status: OrderStatus, partner: string, crypto: number, asset: string, fiat: number, cur: string): Ev[] {
    const name = partner[0]!.toUpperCase() + partner.slice(1).replace('pay', 'Pay');
    const coin = asset.split('_')[0];
    const lock = side === 'BUY' ? `Quote locked at ${crypto.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${coin}` : `Quote locked at ${fiat.toLocaleString('en-US', { minimumFractionDigits: 2 })} ${cur}`;
    const e: Ev[] = [{ t: 0, to: 'CREATED', src: 'api', detail: lock }];
    e.push({ t: 38_000, from: 'CREATED', to: 'AWAITING_PAYMENT', src: 'api', detail: side === 'BUY' ? `User sent to ${name} checkout` : `Sending ${coin} from the in-app wallet to ${name}` });
    if (status === 'AWAITING_PAYMENT') return e;
    if (status === 'FAILED') return [...e, { t: 3 * MIN, from: 'AWAITING_PAYMENT', to: 'FAILED', src: 'webhook', detail: 'Card payment declined by issuer' }];
    e.push({ t: 3 * MIN, from: 'AWAITING_PAYMENT', to: 'PAYMENT_CONFIRMED', src: 'webhook', detail: side === 'BUY' ? 'Signature valid; confirmed by partner API' : `${name} received the coins` });
    if (status === 'REFUNDED') return [...e, { t: 9 * MIN, from: 'PAYMENT_CONFIRMED', to: 'REFUNDED', src: 'webhook', detail: 'Payout bank rejected the transfer; coins returned' }];
    if (side === 'BUY') {
      e.push({ t: 5 * MIN, from: 'PAYMENT_CONFIRMED', to: 'CRYPTO_SENT', src: 'webhook', detail: `${name} broadcast the transfer` });
      if (status === 'COMPLETED') e.push({ t: 7 * MIN, from: 'CRYPTO_SENT', to: 'COMPLETED', src: 'system', detail: 'Network confirmations reached' });
    } else {
      e.push({ t: 6 * MIN, from: 'PAYMENT_CONFIRMED', to: 'PAYOUT_SENT', src: 'webhook', detail: `${name} sent the payout` });
      if (status === 'COMPLETED') e.push({ t: 30 * MIN, from: 'PAYOUT_SENT', to: 'COMPLETED', src: 'webhook', detail: 'Payout settled' });
    }
    return e;
  }

  // A month of history across demo customers.
  const extra = customers.slice(8);
  const used = new Set([18744, 19302, 19876, 20401, 20404, 20409, 20412, 20415, 20416, 20417, 20391, 20377, 20352, 20311]);
  const FIATS: Record<string, string> = { DE: 'EUR', FR: 'EUR', NL: 'EUR', GB: 'GBP', NG: 'NGN', BR: 'BRL', PH: 'PHP', KE: 'USD' };
  let num = 18000;
  const historyCount = 420;
  for (let i = 0; i < historyCount; i++) {
    do num++;
    while (used.has(num));
    // Older orders first; the last ~70 fall on today.
    const ago = i > historyCount - 70 ? Math.floor(rand() * 10 * H) + 40 * MIN : Math.floor((1 - i / historyCount) * 30 * DAY) + DAY;
    const c = pick(extra);
    const fiat = FIATS[c.country] ?? 'USD';
    const side = rand() < 0.72 ? 'BUY' : 'SELL';
    const usd = pick([50, 80, 100, 150, 200, 250, 300, 400, 500, 750, 1000, 1500, 2500]);
    const asset = pick(['USDT_TRC20', 'USDT_TRC20', 'USDT_TRC20', 'USDT_ERC20', 'USDC_ERC20', 'USDT_BEP20']);
    const partner = c.country === 'NG' ? 'transak' : pick(['transak', 'transak', 'transak', 'transak', 'moonpay', 'moonpay', 'moonpay', 'banxa', 'banxa']);
    const r = rand();
    const status: OrderStatus = r < 0.9 ? 'COMPLETED' : r < 0.96 ? 'FAILED' : 'REFUNDED';
    if (side === 'SELL') {
      await deposit(c.email, asset, usd, at(ago + 2 * H));
      await makeOrder({ num, email: c.email, side, fiat, fiatAmount: 0, cryptoAmount: usd, asset, partner: partner === 'ramp' ? 'transak' : partner, status, ago });
    } else {
      await makeOrder({ num, email: c.email, side, fiat, fiatAmount: Math.round(usd * FX[fiat]!), asset, partner, status: status === 'REFUNDED' ? 'COMPLETED' : status, ago });
    }
  }

  // Design orders.
  const paolo = 'p.reyes@example.com';
  await makeOrder({ num: 18744, email: paolo, side: 'BUY', fiat: 'USD', fiatAmount: 500, asset: 'USDT_TRC20', partner: 'transak', status: 'COMPLETED', ago: 36 * DAY, dest: 'inapp' });
  await makeOrder({ num: 19302, email: paolo, side: 'BUY', fiat: 'USD', fiatAmount: 1000, asset: 'USDT_TRC20', partner: 'banxa', status: 'COMPLETED', ago: 24 * DAY, dest: 'inapp' });
  await makeOrder({ num: 19876, email: paolo, side: 'SELL', fiat: 'USD', fiatAmount: 0, cryptoAmount: 600, asset: 'USDT_TRC20', partner: 'moonpay', status: 'COMPLETED', ago: 11 * DAY, payout: 'Bank transfer · USD account ···· 2208' });
  await makeOrder({ num: 20401, email: 's.ivanova@example.com', side: 'BUY', fiat: 'EUR', fiatAmount: 150, asset: 'USDT_TRC20', partner: 'transak', status: 'COMPLETED', ago: 35 * MIN });
  await deposit('m.dube@example.com', 'USDC_ERC20', 300, at(3 * H));
  await makeOrder({ num: 20404, email: 'm.dube@example.com', side: 'SELL', fiat: 'ZAR', fiatAmount: 0, cryptoAmount: 300, asset: 'USDC_ERC20', partner: 'moonpay', status: 'REFUNDED', ago: 31 * MIN, payout: 'Bank transfer · ZAR account ···· 0912' });
  await makeOrder({ num: 20409, email: 'k.chen@example.com', side: 'BUY', fiat: 'GBP', fiatAmount: 80, asset: 'USDT_TRC20', partner: 'ramp', status: 'FAILED', ago: 22 * MIN });
  await makeOrder({
    num: 20412,
    email: paolo,
    side: 'BUY',
    fiat: 'USD',
    fiatAmount: 2000,
    asset: 'USDT_TRC20',
    partner: 'transak',
    status: 'NEEDS_REVIEW',
    ago: 32 * MIN,
    dest: 'inapp',
    cryptoAmount: 1951.6,
    events: [
      { t: 0, to: 'CREATED', src: 'api', detail: 'Quote locked at 1,951.60 USDT' },
      { t: 38_000, from: 'CREATED', to: 'AWAITING_PAYMENT', src: 'api', detail: 'User sent to Transak checkout' },
      { t: 3 * MIN + 21_000, from: 'AWAITING_PAYMENT', to: 'PAYMENT_CONFIRMED', src: 'webhook', detail: 'Signature valid; confirmed by partner API' },
      { t: 13 * MIN + 21_000, src: 'poll', detail: 'Partner status: processing' },
      { t: 18 * MIN + 21_000, from: 'PAYMENT_CONFIRMED', to: 'NEEDS_REVIEW', src: 'system', detail: 'No update for 15 minutes' },
    ],
  });
  await prisma.note.create({ data: { orderId: 'R-20412', authorName: 'System', body: 'Flagged after 15 minutes without a partner update.', createdAt: at(14 * MIN) } });
  await makeOrder({ num: 20415, email: 'j.ortiz@example.com', side: 'BUY', fiat: 'EUR', fiatAmount: 250, asset: 'USDT_TRC20', partner: 'banxa', status: 'AWAITING_PAYMENT', ago: 4 * MIN });
  await deposit('l.novak@example.com', 'USDT_TRC20', 12_000, at(5 * DAY));
  await makeOrder({ num: 20416, email: 'l.novak@example.com', side: 'SELL', fiat: 'EUR', fiatAmount: 0, cryptoAmount: 1200, asset: 'USDT_TRC20', partner: 'moonpay', status: 'COMPLETED', ago: 40 * MIN, payout: 'Bank transfer · EUR account ···· 7302' });

  // Amara: the mobile demo account.
  const amara = 'a.mensah@example.com';
  await deposit(amara, 'USDT_TRC20', 1000, at(40 * DAY));
  await deposit(amara, 'USDC_ERC20', 200, at(5 * DAY));
  await makeOrder({ num: 20090, email: amara, side: 'BUY', fiat: 'USD', fiatAmount: 55, asset: 'BTC', partner: 'transak', status: 'COMPLETED', ago: 8 * DAY, dest: 'inapp', cryptoAmount: 0.00052 });
  await makeOrder({ num: 20012, email: amara, side: 'BUY', fiat: 'USD', fiatAmount: 300, asset: 'USDT_TRC20', partner: 'moonpay', status: 'FAILED', ago: 12 * DAY, dest: 'inapp' });
  await makeOrder({ num: 20388, email: amara, side: 'SELL', fiat: 'EUR', fiatAmount: 0, cryptoAmount: 500, asset: 'USDT_TRC20', partner: 'transak', status: 'COMPLETED', ago: 1 * DAY, payout: 'Bank transfer · EUR account ···· 4410' });
  await makeOrder({
    num: 20417,
    email: amara,
    side: 'BUY',
    fiat: 'USD',
    fiatAmount: 500,
    asset: 'USDT_TRC20',
    partner: 'transak',
    status: 'CRYPTO_SENT',
    ago: 3 * MIN,
    dest: 'inapp',
    cryptoAmount: 487.9,
  });
  // Payout accounts, saved addresses.
  await prisma.payoutAccount.createMany({
    data: [
      { userId: U(amara), method: 'bank', label: 'Bank transfer', detail: 'EUR account ···· 4410', currency: 'EUR' },
      { userId: U(amara), method: 'card', label: 'Visa debit card', detail: 'Card ···· 7731', currency: 'EUR' },
      { userId: U(paolo), method: 'bank', label: 'Bank transfer', detail: 'USD account ···· 2208', currency: 'USD' },
    ],
  });
  const book = async (email: string, label: string, network: string, ago: number, seed?: string, lockedFor?: number) =>
    prisma.addressBookEntry.create({
      data: {
        userId: U(email),
        label,
        network,
        address: addr(network, seed ?? `book:${email}:${label}`),
        createdAt: at(ago),
        unlocksAt: lockedFor ? at(-lockedFor) : at(ago - DAY),
      },
    });
  const ledgerAddr = await book(amara, 'My Ledger', 'TRC20', 90 * DAY);
  await book(amara, 'Exchange account', 'TRC20', 14 * DAY);
  await book(amara, 'Friend', 'TRC20', 6 * H, undefined, 18 * H);
  await book(paolo, 'Hardware wallet', 'TRC20', 120 * DAY);
  await book(paolo, 'Exchange deposit', 'BTC', 60 * DAY);
  const paoloUsdc = await book(paolo, 'Ledger (ERC20)', 'ERC20', 40 * DAY);
  const novakBook = await book('l.novak@example.com', 'Exchange account', 'TRC20', 30 * DAY);
  const dubeBook = await book('m.dube@example.com', 'Cold wallet', 'BTC', 30 * DAY);

  // Amara sent 100 USDT to her Ledger.
  const sent = await prisma.transfer.create({
    data: { userId: U(amara), profileId: P(amara), direction: 'OUT', asset: 'USDT_TRC20', amount: 100, networkFee: 1, usdValue: 100, address: ledgerAddr.address, addressBookId: ledgerAddr.id, status: 'COMPLETED', txHash: hash('amara-send'), createdAt: at(15 * DAY) },
  });
  await debit(U(amara), 'USDT_TRC20', 101, 'withdrawal', sent.id, at(15 * DAY));

  // Mensah Trading's float: customer payments in, one swap to TRX for gas.
  {
    const biz = (await prisma.profile.findUniqueOrThrow({ where: { userId_type: { userId: U(amara), type: 'BUSINESS' } } })).id;
    const bizAddr = (await prisma.wallet.findFirstOrThrow({ where: { profileId: biz, asset: 'USDT_TRC20' } })).address;
    for (const [amount, ago] of [[8200, 40 * DAY], [5350, 9 * DAY]] as const) {
      const t = await prisma.transfer.create({
        data: { userId: U(amara), profileId: biz, direction: 'IN', asset: 'USDT_TRC20', amount, usdValue: amount, address: bizAddr, status: 'COMPLETED', txHash: hash(`biz:${ago}`), confirmations: 19, createdAt: at(ago) },
      });
      await credit(U(amara), 'USDT_TRC20', amount, 'deposit', t.id, at(ago), biz);
    }
    const sw = await prisma.swap.create({
      data: { userId: U(amara), profileId: biz, fromAsset: 'USDT_TRC20', toAsset: 'TRX', fromAmount: 50, toAmount: 199.0, rate: 3.98, feePercent: 0.5, feeAmount: 0.25, usdValue: 50, status: 'COMPLETED', priceSource: 'simulated', expiresAt: at(5 * DAY - 20_000), executedAt: at(5 * DAY), createdAt: at(5 * DAY) },
    });
    await debit(U(amara), 'USDT_TRC20', 50, 'swap_out', sw.id, at(5 * DAY), biz);
    await credit(U(amara), 'TRX', 199, 'swap_in', sw.id, at(5 * DAY), biz);
  }

  // Paolo's balances.
  await deposit(paolo, 'BTC', 0.012, at(50 * DAY));
  await deposit(paolo, 'USDC_ERC20', 5000, at(2 * DAY));

  // ───────── Withdrawals waiting for approval ─────────
  async function pendingWithdrawal(email: string, asset: string, amount: number, entry: { id: string; address: string }, risk: 'LOW' | 'MEDIUM', ago: number) {
    const fee = asset === 'BTC' ? 0.00002 : asset.endsWith('ERC20') ? 4.5 : 1;
    const t = await prisma.transfer.create({
      data: { userId: U(email), profileId: P(email), direction: 'OUT', asset, amount, networkFee: fee, usdValue: asset === 'BTC' ? amount * BTC_USD : amount, address: entry.address, addressBookId: entry.id, status: 'PENDING_APPROVAL', risk, createdAt: at(ago) },
    });
    await debit(U(email), asset, amount + fee, 'withdrawal', t.id, at(ago));
    return t;
  }
  await pendingWithdrawal('l.novak@example.com', 'USDT_TRC20', 8500, novakBook, 'LOW', 12 * MIN);
  await deposit('m.dube@example.com', 'BTC', 0.4, at(10 * DAY));
  const dubeW = await pendingWithdrawal('m.dube@example.com', 'BTC', 0.25, dubeBook, 'MEDIUM', 26 * MIN);
  await pendingWithdrawal(paolo, 'USDC_ERC20', 4995, paoloUsdc, 'LOW', 41 * MIN);

  // ───────── Compliance ─────────
  const alerts: Prisma.ComplianceAlertCreateManyInput[] = [
    { severity: 'HIGH', kind: 'Wallet screening', title: 'High-risk withdrawal address', subject: 'R-20391 · m.dube@example.com', source: 'Simulated screening', description: 'The destination address is linked to a high-risk service. The withdrawal is held until someone decides.', userId: U('m.dube@example.com'), transferId: dubeW.id, createdAt: at(26 * MIN) },
    { severity: 'MEDIUM', kind: 'Travel Rule', title: 'Reply pending from receiving exchange', subject: 'R-20377 · l.novak@example.com', source: 'Travel Rule provider (simulated)', description: 'We sent sender details to the receiving exchange. No reply yet, so the transfer has not been released.', userId: U('l.novak@example.com'), assigneeId: staff['Ade Kumar'], createdAt: at(1 * H) },
    { severity: 'MEDIUM', kind: 'Unusual activity', title: 'Five sells in one hour, new device', subject: 'k.chen@example.com', source: 'Internal rule', description: 'Several sells from a device first seen today. Check the device and the payout account before clearing.', userId: U('k.chen@example.com'), createdAt: at(2 * H) },
    { severity: 'LOW', kind: 'KYC', title: 'Name on payout account does not match', subject: 's.ivanova@example.com', source: 'Partner report', description: 'The bank account name differs from the verified identity. Ask the user for proof of ownership.', userId: U('s.ivanova@example.com'), assigneeId: staff['Ade Kumar'], createdAt: at(3 * H) },
    { severity: 'LOW', kind: 'Sanctions', title: 'Possible name match, auto-cleared', subject: 't.silva@example.com', source: 'Simulated KYC', description: 'Matched on name only; date of birth and country differ. Confirm the auto-clear.', userId: U('t.silva@example.com'), createdAt: at(5 * H) },
  ];
  await prisma.$executeRaw`SELECT setval(pg_get_serial_sequence('"ComplianceAlert"', 'number'), 1180)`;
  await prisma.complianceAlert.create({ data: { severity: 'LOW', kind: 'Sign-up', title: 'Sign-up from blocked country', subject: 'Stopped at registration', source: 'Internal rule', description: 'Stopped at registration.', status: 'CLEARED', caseNote: 'Blocked as expected.', closedAt: at(DAY), createdAt: at(DAY + H) } });
  for (const a of alerts) await prisma.complianceAlert.create({ data: a as Prisma.ComplianceAlertUncheckedCreateInput });
  await prisma.travelRuleMessage.createMany({
    data: [
      { ref: 'R-20377', direction: 'outgoing', counterparty: 'To another exchange', status: 'waiting', createdAt: at(1 * H) },
      { ref: 'R-20352', direction: 'incoming', counterparty: 'From another exchange', status: 'accepted', createdAt: at(4 * H) },
      { ref: 'R-20311', direction: 'outgoing', counterparty: 'To a private wallet', status: 'not_required', createdAt: at(9 * H) },
    ],
  });

  // ───────── Reconciliation and audit ─────────
  const six = new Date();
  six.setUTCHours(6, 0, 0, 0);
  await prisma.reconciliation.create({
    data: {
      ranAt: six.getTime() < now ? six : at(DAY),
      ranBy: 'System',
      results: [
        { k: 'Wallets vs ledger', v: 'Balanced', tone: 'success' },
        { k: 'Partner reports vs orders', v: '1 gap', tone: 'warn' },
        { k: 'Unmatched deposits', v: 'None', tone: 'success' },
      ],
    },
  });
  const auditRows: { ago: number; who: string; cat: string; action: string; target: string; change: string; ip: string }[] = [
    { ago: DAY + 6 * H, who: 'Admin', cat: 'access', action: 'staff.invite', target: 'sam@onvo.test', change: 'Role: Support', ip: '203.0.113.10' },
    { ago: DAY + 5 * H, who: 'Ade Kumar', cat: 'compliance', action: 'alert.clear', target: 'Alert A-1180', change: 'Open → Cleared', ip: '203.0.113.40' },
    { ago: 5 * H + 36 * MIN, who: 'Unknown', cat: 'access', action: 'staff.login_failed', target: 'lena@onvo.test', change: 'Wrong password', ip: '198.51.100.7' },
    { ago: 5 * H + 33 * MIN, who: 'Lena Okafor', cat: 'access', action: 'staff.login', target: 'Admin panel', change: '2FA passed', ip: '203.0.113.24' },
    { ago: 2 * H + 49 * MIN, who: 'Rita Banda', cat: 'config', action: 'fee.update', target: 'Germany · Card · Any coin · Buy', change: '0.50% → 0.60%', ip: '203.0.113.31' },
    { ago: 1 * H + 32 * MIN, who: 'Lena Okafor', cat: 'config', action: 'partner.disable', target: 'Ramp', change: 'Routing on → off', ip: '203.0.113.24' },
    { ago: 44 * MIN, who: 'Ade Kumar', cat: 'compliance', action: 'user.freeze', target: 'm.dube@example.com', change: 'Active → Frozen', ip: '203.0.113.40' },
    { ago: 22 * MIN, who: 'Rita Banda', cat: 'wallet', action: 'wallet.threshold', target: 'Manual approval amount', change: '10000 → 5000 USD', ip: '203.0.113.31' },
  ];
  for (const r of auditRows) {
    await prisma.auditLog.create({
      data: { at: at(r.ago), actorType: r.who === 'Unknown' ? 'staff' : 'staff', actorId: staff[r.who] ?? null, actorName: r.who, category: r.cat, action: r.action, target: r.target, change: r.change, ip: r.ip },
    });
  }

  await prisma.$executeRaw`SELECT setval(pg_get_serial_sequence('"Order"', 'number'), 20417)`;

  const counts = { users: await prisma.user.count(), orders: await prisma.order.count(), staff: await prisma.staff.count() };
  console.log(`Seeded ${counts.users} customers, ${counts.orders} orders, ${counts.staff} staff.`);
  console.log(`Staff sign-in: lena@onvo.test (Operations), ade@onvo.test (Compliance), rita@onvo.test (Finance), omar@onvo.test (Support), admin@onvo.test (Admin) · password ${SEED.staffPassword}`);
  console.log(`Customer sign-in: a.mensah@example.com or p.reyes@example.com · password ${SEED.customerPassword}`);
  console.log('2FA codes: npm run totp -- <email>');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
