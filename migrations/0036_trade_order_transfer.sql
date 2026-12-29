-- A collected trade order of 100 g or more is supplied from the DC to the store first: the stock order that does it.
ALTER TABLE "TradeOrder" ADD COLUMN "transferId" TEXT;
-- The stores a sales rep sells for (JSON list of store ids; null = any).
ALTER TABLE "User" ADD COLUMN "repStores" JSONB;
