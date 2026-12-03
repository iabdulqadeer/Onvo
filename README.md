# [BRAND]: crypto on/off-ramp

| Folder    | What                                                                  | Stack                                          |
| --------- | --------------------------------------------------------------------- | ---------------------------------------------- |
| `server/` | API, realtime feed, background jobs, simulator for third parties      | Node, Fastify, Prisma, PostgreSQL, WebSocket   |
| `web/`    | Customer site (`/`) and the admin panel (`/admin/*`)                  | Vite, React, TypeScript                        |
| `mobile/` | Customer mobile app                                                   | Flutter                                        |

Everything runs against the real API. Orders, balances, compliance alerts,
withdrawals, staff changes and the audit log update live in every open web,
admin and mobile client over a WebSocket.

Third parties (payment partners, blockchain, KYC, email, address screening)
sit behind adapters in `server/src/adapters/`. This build ships with a
**simulator** for each one, so the whole product works end to end on a laptop
without accounts or keys: partners take payment and send coins, deposits
confirm on a fake chain, KYC approves, email codes are printed to the server log.

## Run it locally

You need Node 22+, PostgreSQL 16 and (for mobile) Flutter.

```bash
# 1. Database
createuser -P onvo        # password: onvo
createdb -O onvo onvo
```

```bash
# 2. API on http://localhost:4000
cd server
cp .env.example .env      # set JWT_SECRET to a long random string
npm install
npm run db:deploy         # apply migrations
npm run db:seed           # demo data (wipes the database)
npm run dev
```

```bash
# 3. Web on http://localhost:5173 (customer site and /admin)
cd web
npm install
npm run dev
```

```bash
# 4. Mobile (see mobile/README.md for devices and emulators)
cd mobile
flutter run --dart-define=API_URL=http://localhost:4000
```

### Demo accounts (from the seed)

| Who                    | Email                                   | Password           |
| ---------------------- | --------------------------------------- | ------------------ |
| Customer (2FA on)      | `a.mensah@example.com`, `p.reyes@example.com` | `Onvo-demo-2026!`  |
| Staff, Operations      | `lena@onvo.test`                        | `Onvo-admin-2026!` |
| Staff, Compliance      | `ade@onvo.test`                         | `Onvo-admin-2026!` |
| Staff, Finance         | `rita@onvo.test`                        | `Onvo-admin-2026!` |
| Staff, Support         | `omar@onvo.test`                        | `Onvo-admin-2026!` |
| Staff, Admin           | `admin@onvo.test`                       | `Onvo-admin-2026!` |

Every seeded account has 2FA. Print the current code with:

```bash
cd server && npm run totp -- a.mensah@example.com
```

New sign-ups get their email code on screen in demo mode (and in the server log).

### Simulator tricks

- Buy amounts ending in `.66` are declined by the card issuer.
- Buy amounts ending in `.13` stall after payment, so they show up as "stuck" in
  the admin panel after `STUCK_AFTER_MINUTES`. Use **Re-check with partner** there.
- Sign up with an email containing `+reject` to fail KYC.
- Customer wallet → **Demo: receive coins** fakes an incoming deposit.
- A demo customer places an order every `SIM_BACKGROUND_ORDERS_SECONDS` so the
  admin dashboard moves. Set it to `0` to turn that off.

## Tests

```bash
cd server && npm test          # API integration tests (uses database onvo_test)
cd web && npx tsc -b && npm run build
cd mobile && flutter analyze && flutter test
```

With the API running, `LIVE_API=http://localhost:4000 flutter test test/live_api_test.dart`
checks the mobile app's API layer against the real server: 2FA sign-in, a buy
and the live socket updates through to completion.

## Going to production

- Set `NODE_ENV=production`, a strong `JWT_SECRET`, `CORS_ORIGINS` and
  `DATABASE_URL`, and run `npm run db:deploy` (never the seed).
- Replace each simulator with a real adapter: implement the interface in
  `server/src/adapters/types.ts` and register it in
  `server/src/adapters/index.ts`. The provider switches are `PARTNER_PROVIDER`,
  `CHAIN_PROVIDER`, `KYC_PROVIDER`, `EMAIL_PROVIDER` and `SCREENING_PROVIDER`.
  The server refuses to start with a provider name it has no adapter for.
- The dev-only routes (`/v1/dev/*`) and on-screen email codes are off in production.
- Build the web app with `VITE_API_URL=https://api.example.com npm run build`, and
  the mobile app with `--dart-define=API_URL=https://api.example.com`.

More detail: [`server/README.md`](server/README.md), [`mobile/README.md`](mobile/README.md).
