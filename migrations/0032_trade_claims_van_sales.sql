-- The rep app: a sale on the spot from the rep's own stock (the visit keeps its invoice), and trade claims (goods
-- returned, damaged or lost in transit) that HQ approves into a credit.
-- AlterTable
ALTER TABLE "TradeVisit" ADD COLUMN "saleId" TEXT;

-- CreateTable
CREATE TABLE "TradeClaim" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "tradeAccountId" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "repId" TEXT,
    "kind" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "note" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "restocked" BOOLEAN,
    "decisionNote" TEXT,
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    "creditSaleId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "TradeClaim_creditSaleId_key" ON "TradeClaim"("creditSaleId");

-- CreateIndex
CREATE INDEX "TradeClaim_status_createdAt_idx" ON "TradeClaim"("status", "createdAt");

-- CreateIndex
CREATE INDEX "TradeClaim_tradeAccountId_idx" ON "TradeClaim"("tradeAccountId");

-- CreateIndex
CREATE INDEX "TradeClaim_saleId_idx" ON "TradeClaim"("saleId");

-- CreateIndex
CREATE INDEX "TradeClaim_repId_idx" ON "TradeClaim"("repId");

-- CreateIndex
CREATE UNIQUE INDEX "TradeVisit_saleId_key" ON "TradeVisit"("saleId");

