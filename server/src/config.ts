import 'dotenv/config';
import { z } from 'zod';
import { loadSigningKey, type SigningKey } from './integrations/vaultody/keypair.ts';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  /** Comma-separated list of allowed browser origins. */
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  /** Used to sign simulated partner webhooks; real partners each have their own secret. */
  WEBHOOK_SECRET: z.string().default('dev-webhook-secret'),
  /** Public URL of this API, used as the target for simulated partner webhooks. */
  PUBLIC_API_URL: z.string().default('http://localhost:4000'),

  /** Adapters. `simulator` is built in; other values need the matching adapter module and keys. */
  PARTNER_PROVIDER: z.string().default('simulator'),
  CHAIN_PROVIDER: z.string().default('simulator'),
  KYC_PROVIDER: z.string().default('simulator'),
  EMAIL_PROVIDER: z.string().default('console'),
  SCREENING_PROVIDER: z.string().default('simulator'),

  /**
   * Vaultody (custody: wallets, deposits, withdrawals, prices). Create the key in
   * the Vaultody Dashboard under Developers → API Keys. Without a key the
   * built-in custody simulator is used outside production.
   */
  VAULTODY_API_KEY: z.string().default(''),
  /** Base64 API secret, exactly as the Dashboard shows it. */
  VAULTODY_API_SECRET: z.string().default(''),
  VAULTODY_PASSPHRASE: z.string().default(''),
  /** Signing Secret of the webhook endpoint (Dashboard → Developers → Webhooks), for the X-Signature check. */
  VAULTODY_WEBHOOK_SECRET: z.string().default(''),
  VAULTODY_BASE_URL: z.string().default('https://rest.vaultody.com'),
  /**
   * Request-signing private key (Ed25519 or P-256, PEM), required by Vaultody from
   * 1 January 2027. Give the PEM text (literal \n allowed) or a path to private.pem.
   */
  VAULTODY_SIGNING_KEY: z.string().default(''),
  VAULTODY_SIGNING_KEY_FILE: z.string().default(''),

  /** Public URL of the customer web app: KYC and checkout pages return here. */
  PUBLIC_WEB_URL: z.string().default('http://localhost:5173'),

  /** Email (EMAIL_PROVIDER=smtp). Any SMTP service: Postmark, SES, Mailgun, Brevo, your own server. */
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  /** Sender, e.g. "Onvo <no-reply@onvo.app>". The domain needs SPF and DKIM set up. */
  EMAIL_FROM: z.string().default(''),

  /** Sumsub identity checks (KYC_PROVIDER=sumsub). Dashboard → Dev space → App tokens. */
  SUMSUB_APP_TOKEN: z.string().default(''),
  SUMSUB_SECRET_KEY: z.string().default(''),
  /** Secret key of the webhook in Dev space → Webhooks (digest check). */
  SUMSUB_WEBHOOK_SECRET: z.string().default(''),
  SUMSUB_LEVEL_NAME: z.string().default('id-and-liveness'),
  SUMSUB_BASE_URL: z.string().default('https://api.sumsub.com'),

  /** Payment partners (PARTNER_PROVIDER=live). A partner with no keys is left out of quotes. */
  /** production | staging */
  TRANSAK_ENV: z.enum(['production', 'staging']).default('staging'),
  TRANSAK_API_KEY: z.string().default(''),
  TRANSAK_API_SECRET: z.string().default(''),
  /** production | sandbox */
  MOONPAY_ENV: z.enum(['production', 'sandbox']).default('sandbox'),
  MOONPAY_PUBLISHABLE_KEY: z.string().default(''),
  MOONPAY_SECRET_KEY: z.string().default(''),
  MOONPAY_WEBHOOK_KEY: z.string().default(''),
  /** production | demo (demo uses Ramp's test webhook key and app). */
  RAMP_ENV: z.enum(['production', 'demo']).default('demo'),
  RAMP_HOST_API_KEY: z.string().default(''),
  /** Shown in Ramp's checkout. */
  RAMP_LOGO_URL: z.string().default(''),
  /** Reference fiat rates per USD, refreshed hourly. Any feed in the open.er-api.com format; empty = none. */
  FX_RATES_URL: z.string().default('https://open.er-api.com/v6/latest/USD'),
  /** Seconds to wait for each partner's quote before leaving it out. */
  PARTNER_QUOTE_TIMEOUT_MS: z.coerce.number().default(6000),

  /** Simulator timings in milliseconds. */
  SIM_PAYMENT_DELAY_MS: z.coerce.number().default(4000),
  SIM_CHAIN_DELAY_MS: z.coerce.number().default(5000),
  SIM_KYC_DELAY_MS: z.coerce.number().default(6000),
  /** 0..1: share of simulated partner payments that are declined. */
  SIM_FAILURE_RATE: z.coerce.number().min(0).max(1).default(0),
  /** Return email codes in API responses (never in production). */
  EXPOSE_DEV_CODES: bool,
  /** Minutes without a partner update after payment before an order needs review. */
  STUCK_AFTER_MINUTES: z.coerce.number().default(15),
  /** Sign-in, sign-up and code attempts per IP per minute. */
  AUTH_RATE_LIMIT: z.coerce.number().default(10),
  DISABLE_JOBS: bool,
  /** Seconds between simulated customer orders from demo accounts (0 = off). Makes the admin feed move. */
  SIM_BACKGROUND_ORDERS_SECONDS: z.coerce.number().default(0),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment:', z.prettifyError(parsed.error));
  process.exit(1);
}

let vaultodySigningKey: SigningKey | null = null;
try {
  vaultodySigningKey = loadSigningKey(parsed.data);
} catch (err) {
  console.error('Invalid environment:', (err as Error).message);
  process.exit(1);
}

export const config = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  exposeDevCodes: parsed.data.NODE_ENV !== 'production' && (parsed.data.EXPOSE_DEV_CODES || parsed.data.EMAIL_PROVIDER === 'console'),
  vaultodySigningKey,
  vaultodyConfigured: Boolean(parsed.data.VAULTODY_API_KEY && parsed.data.VAULTODY_API_SECRET && parsed.data.VAULTODY_PASSPHRASE),
  corsOrigins: parsed.data.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
};
export type Config = typeof config;
