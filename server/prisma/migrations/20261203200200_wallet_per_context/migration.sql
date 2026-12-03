-- A wallet is unique per profile, asset and custody context, so switching
-- network type or Vault gives customers fresh addresses.
DROP INDEX "Wallet_profileId_asset_key";
CREATE UNIQUE INDEX "Wallet_profileId_asset_provider_key" ON "Wallet"("profileId", "asset", "provider");
UPDATE "Wallet" SET "provider" = 'simulator:test:default' WHERE "provider" = 'simulator';
