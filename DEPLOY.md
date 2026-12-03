# Putting Onvo in front of real customers

This guide takes you from an empty server to a live app. Nothing in production
uses demo data or simulators: the server **refuses to start** until every
provider below is connected, and the admin dashboard lists anything still
missing.

## 1. Accounts and keys you need

Sign up with each provider, finish their business onboarding (each one does
its own compliance review of your company), then collect the keys. Keys go in
`deploy/.env.production` on the server, never in code or chat.

| Provider | What it does | Keys | Webhook to set in their dashboard |
|---|---|---|---|
| **Vaultody** | Wallets, deposits, withdrawals, coin prices | `VAULTODY_API_KEY`, `VAULTODY_API_SECRET`, `VAULTODY_PASSPHRASE`, `VAULTODY_WEBHOOK_SECRET`, signing key file | `https://YOUR_DOMAIN/webhooks/vaultody` |
| **Sumsub** | Identity checks (ID, selfie, liveness, sanctions/PEP) | `SUMSUB_APP_TOKEN`, `SUMSUB_SECRET_KEY`, `SUMSUB_WEBHOOK_SECRET`, `SUMSUB_LEVEL_NAME` | `https://YOUR_DOMAIN/webhooks/kyc/sumsub` (event: applicantReviewed) |
| **Transak** | Buy and sell | `TRANSAK_API_KEY`, `TRANSAK_API_SECRET` | `https://YOUR_DOMAIN/webhooks/partners/transak`. Also ask Transak to whitelist your server's IP |
| **MoonPay** | Buy and sell | `MOONPAY_PUBLISHABLE_KEY`, `MOONPAY_SECRET_KEY`, `MOONPAY_WEBHOOK_KEY` | `https://YOUR_DOMAIN/webhooks/partners/moonpay` |
| **Ramp Network** | Buy | `RAMP_HOST_API_KEY` | None: every checkout carries its own webhook address |
| **SMTP email** (Postmark, SES, Mailgun, Brevo…) | Sign-up codes, alerts | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` | — |

Notes:

- **Your markup** on buys and sells is set in each partner's dashboard (partner
  fee). Their quotes already include it, so Onvo adds no fee on top for live
  partners.
- **Partners without keys are skipped.** You can launch with one partner and
  add the others later. Banxa is listed but not connected yet (see "What is
  not done" below).
- **MoonPay asset codes**: open Admin → Partners → MoonPay → Asset codes and
  check each code against the list in your MoonPay dashboard. Transak and
  Ramp codes come from their public currency lists; check them there too.
- **Vaultody request signing** (required from 1 January 2027): run
  `npm run vaultody:keys -- generate` in `server/`, upload `public.pem` in the
  Vaultody dashboard, prove the challenge with `npm run vaultody:keys -- prove <apiKeyId> <challenge>`,
  then put `private.pem` in `deploy/keys/` on the server.
- **Sandbox first**: set `TRANSAK_ENV=staging`, `MOONPAY_ENV=sandbox`,
  `RAMP_ENV=demo` and Sumsub's sandbox token to test end to end, then switch
  to production keys.

## 2. The server

Any Linux VPS with 2 CPUs, 4 GB RAM and 40 GB disk (Ubuntu 24.04 works well).

1. Point a DNS **A record** for your domain (for example `app.yourcompany.com`)
   at the server's IP address.
2. Open ports **80** and **443**; keep everything else closed (SSH only from
   your IP).
3. Install Docker: `curl -fsSL https://get.docker.com | sh`
4. Get the code and fill in the settings:

```bash
git clone <your repository> onvo
```

```bash
cd onvo/deploy && cp .env.production.example .env.production && nano .env.production
```

5. Start everything. Caddy gets the HTTPS certificate by itself; database
   migrations run automatically.

```bash
docker compose --env-file .env.production up -d --build
```

6. If the server does not come up, the log says exactly which keys are missing:

```bash
docker compose --env-file .env.production logs server
```

7. Create the first admin. It prints a one-time invite code; open
   `https://YOUR_DOMAIN/admin/accept-invite`, enter it, choose a password and
   turn on two-factor sign-in.

```bash
docker compose --env-file .env.production exec server npm run admin:create -- you@yourcompany.com "Your Name"
```

8. In the admin panel: check the dashboard has no "Before you go live" card,
   switch Vaultody to the main network (Crypto → Integration), review fees,
   limits, blocked countries and blocked addresses (Compliance), and fund the
   treasury hot wallet for swaps.

### Updating

```bash
git pull && docker compose --env-file .env.production up -d --build
```

### Backups

The `backup` service writes a compressed database dump to `deploy/backups/`
every 24 hours and keeps 14 days. **Copy these off the server** (for example
with a nightly `rclone` or `rsync` job to object storage). To restore:

```bash
gunzip -c backups/onvo-YYYYMMDD-HHMM.sql.gz | docker compose --env-file .env.production exec -T db psql -U onvo onvo
```

## 3. Mobile apps

Build against your domain and brand:

```bash
flutter build appbundle --release --dart-define=API_URL=https://YOUR_DOMAIN --dart-define=BRAND_NAME=Onvo -PappId=com.yourcompany.onvo
```

```bash
flutter build ipa --release --dart-define=API_URL=https://YOUR_DOMAIN --dart-define=BRAND_NAME=Onvo
```

- **Android signing**: create an upload keystore
  (`keytool -genkey -v -keystore upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload`)
  and write `mobile/android/key.properties` with `storeFile`, `storePassword`,
  `keyAlias`, `keyPassword`. It is git-ignored. Without it, release builds
  are debug-signed and Google Play will refuse them.
- **App ID**: choose it before the first upload (`-PappId=…` on Android, the
  bundle identifier in Xcode on iOS). It cannot change afterwards.
- **iOS**: open `mobile/ios/Runner.xcworkspace` in Xcode on a Mac, pick your
  team, and set the bundle identifier and signing.
- **Icons**: replace the launcher icons in `android/app/src/main/res/mipmap-*`
  and `ios/Runner/Assets.xcassets/AppIcon.appiconset` with your artwork.
- Both stores ask for a privacy policy URL and, for financial apps, proof of
  your licence or registration.

## 4. Before launch: legal and operations

These are not code, and only you can do them:

- The licence or registration a crypto service needs where you operate (for
  example VASP or MSB registration), and agreements with each partner.
- Terms of service and privacy policy (set `TERMS_URL` and `PRIVACY_URL`), and
  `LEGAL_NOTICE` naming your company in the footer.
- Someone watching Compliance alerts and the Orders "Needs review" list every
  day.

## What is not done

- **Banxa**: its API documentation (docs.banxa.com) could not be reached from
  the build environment, so no Banxa integration was written rather than
  guessing its API. Banxa shows as "No keys / integration" and is never quoted.
  Send its API documentation and it can be added the same way as the others.
- **Ramp sells**: Ramp's hosted sell flow asks the customer to send from a
  wallet they connect, which does not fit the in-app wallet, so Ramp is
  offered for buys only.
- **MoonPay sells from the phone app**: MoonPay gives the deposit address only
  in its redirect back to the web page. A customer selling from the in-app
  wallet on the phone lands on the web order page once, signs in, and the sale
  continues from there.
- None of the live integrations has been run against a real partner account
  yet: they are built and tested against each provider's published API
  documentation. Run a small sandbox order with each partner before launch.
