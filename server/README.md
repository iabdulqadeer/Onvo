# API server

Fastify + Prisma (PostgreSQL). Customer API under `/v1`, admin API under
`/admin/v1`, live feed at `GET /ws?token=<access token>`.

```bash
npm run dev          # watch mode
npm start            # run once
npm run typecheck
npm test             # integration tests against the onvo_test database
npm run db:migrate   # create a migration after editing prisma/schema.prisma
npm run db:deploy    # apply migrations
npm run db:seed      # demo data; wipes every table (refused in production)
npm run totp -- <email>   # current 2FA code for a seeded account
```

Settings are read from `.env`; see `.env.example` for every option.

## How it fits together

- `src/routes/`: HTTP endpoints. `auth.ts`, `me.ts`, `trade.ts`, `wallet.ts`,
  `public.ts`, `webhooks.ts` for customers; `admin/*` for staff.
- `src/services/`: the business rules. `orders.ts` holds the order state
  machine (every change is an optimistic-locked transition with an event log and
  ledger effects); `transfers.ts` withdrawals and deposits; `ledger.ts`
  balances; `quotes.ts`, `fees.ts` and `settings.ts` pricing and routing;
  `compliance.ts`, `kyc.ts`, `audit.ts`, `permissions.ts`.
- `src/adapters/`: interfaces to payment partners, the blockchain, KYC, email
  and address screening, plus the built-in simulator. Partner webhooks go
  through the same HMAC signature check whether they come from a real partner
  or the simulator.
- `src/realtime/`: an in-process hub with rooms per user, for staff and for
  prices. Customers get `order.updated`, `transfer.updated`,
  `balances.updated`, `user.updated` and `payout.updated`; staff get those plus
  `stats.changed`, `alert.*`, `staff.updated`, `permissions.changed`, `audit.created`
  and partner updates. Every socket gets `prices.tick`.
- `src/jobs.ts`: price ticks, stuck-order flagging, unpaid-order expiry and
  resuming in-flight orders after a restart.

## Security model

- Passwords: bcrypt, at least 12 characters with a number and a symbol.
- Access tokens last 15 minutes; refresh tokens rotate on every use and are
  stored hashed. Staff sessions end after 30 minutes idle.
- Staff must use 2FA (TOTP) on every sign-in. Customers need 2FA to send from
  the wallet; password or 2FA changes pause withdrawals for 24 hours.
- New withdrawal addresses unlock after 24 hours. Withdrawals above the manual
  approval amount, or to medium-risk addresses, wait for Finance; high-risk ones
  are held and raise a compliance alert.
- Staff permissions are a role × permission matrix. Changing it needs a second
  admin to approve.
- The audit log is append-only: a database trigger rejects UPDATE and DELETE.
- Auth endpoints are rate limited (`AUTH_RATE_LIMIT` per minute).
