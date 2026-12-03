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

## Screenshots

Captured from the running app with the demo data, in [`docs/screenshots`](docs/screenshots):

| Wallet | Swap | Admin dashboard |
| --- | --- | --- |
| ![Wallet](docs/screenshots/desktop-2-wallet.png) | ![Swap](docs/screenshots/desktop-3-swap.png) | ![Admin](docs/screenshots/desktop-4-admin-dashboard.png) |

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

## Crypto wallets, withdrawals and swap (Vaultody)

Every customer has a **personal** profile and can apply for a **business**
profile (an admin approves it under *Admin → Business profiles*). Each profile
has its own balances, history and wallets.

- **Wallets:** in each profile a customer can create one labelled wallet per
  coin and network (for example "Savings" for BTC and "Supplier payments" for
  USDT on TRC20). Each profile is a Vaultody Vault Account. On account-based
  chains, the coin and its tokens share one address.
- **Buying crypto:** when the destination is the in-app wallet, the provider
  delivers to that profile's wallet address. Balances are credited only after
  the deposit webhook reports the final confirmation.
- **Withdrawals:** a customer picks a saved address and gets a live estimate
  (fee, total, what arrives). They confirm with 2FA. Large amounts wait for
  admin approval; custody then moves the withdrawal through broadcast and mined
  to completed. Sending to another Onvo wallet is internal and free.
- **Swap:** prices come from Vaultody's USD market data. Vaultody has no
  exchange endpoint, so a swap is a quoted conversion (20s by default, with a
  fee percentage) settled on Onvo's ledger. The admin sets the fee and the
  limits.

### Admin switches

*Admin → Crypto* (the `integrations.manage` permission, ADMIN role):

- **Integration:**
  - on or off, test or main network, Vault ID, fee priority
  - withdrawal source: the customer's own wallet, or a hot wallet account
  - connection test and asset sync
  - the webhook URL and the recent webhook log
- **Coins and networks:** turn each asset's wallets, deposits, withdrawals and
  swap on or off; set the minimum withdrawal and the fee.
- **Features and swap:** global switches (wallets, deposits, withdrawals, swap,
  business profiles), plus swap fee, limits and quote lifetime.

Changes reach the web and mobile apps straight away over the live connection.
A disabled feature is hidden in the apps, and the API refuses it with
`403 feature_disabled` or `403 asset_disabled`.

### Connecting Vaultody

1. In the Vaultody Dashboard, create a Vault and note its **Vault ID**. Set an
   approval policy for outgoing transactions. Withdrawals wait for that policy
   (an automatic rule for small amounts keeps them moving).
2. Create an API key (*Developers → API Keys*). Put it in the server
   environment as `VAULTODY_API_KEY`, `VAULTODY_API_SECRET` (the base64 secret,
   as shown) and `VAULTODY_PASSPHRASE`. Never put these values in code, the
   database or a chat.
3. Add a webhook endpoint pointing at `https://<your-api>/webhooks/vaultody`.
   *Admin → Crypto* shows the exact URL, built from `PUBLIC_API_URL`. Subscribe
   to these events:
   - `TRANSACTION_REQUEST`, `TRANSACTION_APPROVED`, `TRANSACTION_REJECTED`
   - `TRANSACTION_BROADCASTED`, `OUTGOING_MINED`, `OUTGOING_MINED_WITH_ERRORS`, `OUTGOING_FAILED`
   - `INCOMING_CONFIRMED_COIN_TX`, `INCOMING_CONFIRMED_TOKEN_TX`, `INCOMING_CONFIRMED_INTERNAL_TX`

   Put its Signing Secret in `VAULTODY_WEBHOOK_SECRET`. Each request's
   `X-Signature` is checked, and repeated deliveries are ignored.
4. Restart the API. In *Admin → Crypto*, enter the Vault ID, choose the test
   network first, turn the integration on, and press **Test connection**, then
   **Sync assets**.
5. When you are ready, switch to the main network. Wallets made on the test
   network stay separate and are not reused.

### Request signing (required from 1 January 2027)

From 1 January 2027 Vaultody refuses any API key without a signing key. The
server signs every request with your private key as well as with HMAC.

Each step is one command, run on the API server from `server/`:

1. **Generate the key.** The private key is written readable only by your
   user. The command prints the public key and its fingerprint:

   ```bash
   npm run vaultody:keys -- generate --out /etc/onvo/vaultody-signing.pem
   ```

   It refuses to overwrite an existing key file. Add `--algorithm p-256` for
   an ECDSA key.
2. **Point the API at it and restart.** Set
   `VAULTODY_SIGNING_KEY_FILE=/etc/onvo/vaultody-signing.pem`, or put the PEM
   text in `VAULTODY_SIGNING_KEY`. If the key can't be read, or is not Ed25519
   or P-256, the server refuses to start.
3. **Register the public key.** In the Vaultody Dashboard, open
   *Developers → API Keys*, then the key, then
   *Request signing → Set up signing*. Paste the public key from step 1. It is
   also shown under *Admin → Crypto → Request signing*. Check that the
   fingerprint matches. Then answer the one-time challenge, within 10 minutes:

   ```bash
   npm run vaultody:keys -- prove <apiKeyId> <vk-chal-...>
   ```

   Paste the line it prints and choose *Verify and send for approval*.
4. **Approve.** A Vaultody account owner approves the update in the Vaultody
   mobile app.
5. **Check.** Run `npm run vaultody:keys -- check`, or press
   **Test connection** in *Admin → Crypto*. It lists the keys on the API key,
   confirms that the server's key is there and active, and sends one signed
   request.

Deploy the key before the owner approves it. Until approval, Vaultody ignores
the extra headers, so requests keep working through the switch. To rotate,
add the new key as a second key, switch `VAULTODY_SIGNING_KEY_FILE`, then
remove the old key.

Without keys the API uses a custody simulator outside production. The
simulator sends Vaultody-shaped signed webhooks through the same route, so
every flow works locally. Use the dev deposit button on a wallet to fund it.

Notes:

- Behind an HTTP proxy (such as this repository's cloud sandbox), start Node
  with `NODE_USE_ENV_PROXY=1` so the API can reach Vaultody.

## Going to production

- Set `NODE_ENV=production`, a strong `JWT_SECRET`, `CORS_ORIGINS` and
  `DATABASE_URL`, and run `npm run db:deploy` (never the seed).
- Replace each simulator with a real adapter: implement the interface in
  `server/src/adapters/types.ts` and register it in
  `server/src/adapters/index.ts`. The provider switches are `PARTNER_PROVIDER`,
  `CHAIN_PROVIDER`, `KYC_PROVIDER`, `EMAIL_PROVIDER` and `SCREENING_PROVIDER`.
  The server refuses to start with a provider name it has no adapter for.
- Set the Vaultody keys (see above). In production without them, crypto wallets, deposits, withdrawals and swap stay off.
- The dev-only routes (`/v1/dev/*`) and on-screen email codes are off in production.
- Build the web app with `VITE_API_URL=https://api.example.com npm run build`, and
  the mobile app with `--dart-define=API_URL=https://api.example.com`.

More detail: [`server/README.md`](server/README.md), [`mobile/README.md`](mobile/README.md).
