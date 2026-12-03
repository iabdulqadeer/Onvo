ALTER TABLE "Transfer" ADD COLUMN "orderId" TEXT;
CREATE INDEX "Transfer_orderId_idx" ON "Transfer"("orderId");
