-- Profiles (personal / business), labelled wallets, swaps, per-asset switches
-- and provider webhooks. Existing data moves to each user's personal profile.

CREATE TYPE "ProfileType" AS ENUM ('PERSONAL', 'BUSINESS');
CREATE TYPE "ProfileStatus" AS ENUM ('ACTIVE', 'PENDING_REVIEW', 'REJECTED');
CREATE TYPE "SwapStatus" AS ENUM ('QUOTED', 'COMPLETED', 'EXPIRED');

CREATE TABLE "Profile" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "ProfileType" NOT NULL,
    "name" TEXT NOT NULL,
    "businessName" TEXT,
    "registrationNumber" TEXT,
    "businessCountry" TEXT,
    "businessType" TEXT,
    "website" TEXT,
    "status" "ProfileStatus" NOT NULL DEFAULT 'ACTIVE',
    "reviewNote" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "custodyAccountId" TEXT,
    "custodyProvider" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Profile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Profile_userId_type_key" ON "Profile"("userId", "type");
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every existing customer gets a personal profile.
INSERT INTO "Profile" ("id", "userId", "type", "name", "updatedAt")
SELECT 'pr_' || replace(gen_random_uuid()::text, '-', ''), u."id", 'PERSONAL', CASE WHEN u."name" = '' THEN 'Personal' ELSE u."name" END, CURRENT_TIMESTAMP
FROM "User" u;

-- Balances, ledger, transfers and orders belong to a profile.
ALTER TABLE "Balance" ADD COLUMN "profileId" TEXT;
ALTER TABLE "LedgerEntry" ADD COLUMN "profileId" TEXT;
ALTER TABLE "Transfer" ADD COLUMN "profileId" TEXT,
    ADD COLUMN "walletId" TEXT,
    ADD COLUMN "providerRequestId" TEXT,
    ADD COLUMN "providerStatus" TEXT,
    ADD COLUMN "failedReason" TEXT,
    ADD COLUMN "confirmations" INTEGER;
ALTER TABLE "Order" ADD COLUMN "profileId" TEXT;

UPDATE "Balance" b SET "profileId" = p."id" FROM "Profile" p WHERE p."userId" = b."userId" AND p."type" = 'PERSONAL';
UPDATE "LedgerEntry" l SET "profileId" = p."id" FROM "Profile" p WHERE p."userId" = l."userId" AND p."type" = 'PERSONAL';
UPDATE "Transfer" t SET "profileId" = p."id" FROM "Profile" p WHERE p."userId" = t."userId" AND p."type" = 'PERSONAL';
UPDATE "Order" o SET "profileId" = p."id" FROM "Profile" p WHERE p."userId" = o."userId" AND p."type" = 'PERSONAL';

ALTER TABLE "Balance" ALTER COLUMN "profileId" SET NOT NULL;
ALTER TABLE "LedgerEntry" ALTER COLUMN "profileId" SET NOT NULL;
ALTER TABLE "Transfer" ALTER COLUMN "profileId" SET NOT NULL;
ALTER TABLE "Order" ALTER COLUMN "profileId" SET NOT NULL;

ALTER TABLE "Balance" DROP CONSTRAINT "Balance_pkey", ADD CONSTRAINT "Balance_pkey" PRIMARY KEY ("profileId", "asset");
CREATE INDEX "Balance_userId_idx" ON "Balance"("userId");
CREATE INDEX "LedgerEntry_profileId_asset_idx" ON "LedgerEntry"("profileId", "asset");
CREATE UNIQUE INDEX "Transfer_providerRequestId_key" ON "Transfer"("providerRequestId");
CREATE INDEX "Transfer_profileId_createdAt_idx" ON "Transfer"("profileId", "createdAt");
CREATE UNIQUE INDEX "Transfer_direction_txHash_address_asset_key" ON "Transfer"("direction", "txHash", "address", "asset");

-- Labelled wallets replace the per-network deposit addresses.
CREATE TABLE "Wallet" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "asset" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "blockchain" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Wallet_address_idx" ON "Wallet"("address");
CREATE UNIQUE INDEX "Wallet_profileId_asset_key" ON "Wallet"("profileId", "asset");

INSERT INTO "Wallet" ("id", "profileId", "userId", "asset", "label", "address", "provider", "blockchain", "network", "createdAt", "updatedAt")
SELECT 'wl_' || replace(gen_random_uuid()::text, '-', ''), p."id", d."userId",
       CASE WHEN d."network" = 'BTC' THEN 'BTC' ELSE 'USDT_' || d."network" END,
       CASE WHEN d."network" = 'BTC' THEN 'Bitcoin' ELSE 'USDT ' || d."network" END,
       d."address", 'simulator',
       CASE d."network" WHEN 'TRC20' THEN 'tron' WHEN 'ERC20' THEN 'ethereum' WHEN 'BEP20' THEN 'binance-smart-chain' ELSE 'bitcoin' END,
       'testnet', d."createdAt", CURRENT_TIMESTAMP
FROM "DepositAddress" d JOIN "Profile" p ON p."userId" = d."userId" AND p."type" = 'PERSONAL';

ALTER TABLE "DepositAddress" DROP CONSTRAINT "DepositAddress_userId_fkey";
DROP TABLE "DepositAddress";

CREATE TABLE "CryptoAsset" (
    "code" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "walletsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "depositsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "withdrawalsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "swapEnabled" BOOLEAN NOT NULL DEFAULT true,
    "minWithdrawal" DECIMAL(30,8) NOT NULL DEFAULT 0,
    "withdrawalFee" DECIMAL(30,8) NOT NULL,
    "providerAssetIdMain" TEXT,
    "providerAssetIdTest" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CryptoAsset_pkey" PRIMARY KEY ("code")
);

CREATE TABLE "Swap" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "fromAsset" TEXT NOT NULL,
    "toAsset" TEXT NOT NULL,
    "fromAmount" DECIMAL(30,8) NOT NULL,
    "toAmount" DECIMAL(30,8) NOT NULL,
    "rate" DECIMAL(30,12) NOT NULL,
    "feePercent" DECIMAL(10,4) NOT NULL,
    "feeAmount" DECIMAL(30,8) NOT NULL,
    "usdValue" DECIMAL(30,8) NOT NULL,
    "status" "SwapStatus" NOT NULL DEFAULT 'QUOTED',
    "priceSource" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "executedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Swap_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Swap_profileId_createdAt_idx" ON "Swap"("profileId", "createdAt");
CREATE INDEX "Swap_status_createdAt_idx" ON "Swap"("status", "createdAt");

CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "error" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WebhookEvent_key_key" ON "WebhookEvent"("key");
CREATE INDEX "WebhookEvent_provider_receivedAt_idx" ON "WebhookEvent"("provider", "receivedAt");

ALTER TABLE "Balance" ADD CONSTRAINT "Balance_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
