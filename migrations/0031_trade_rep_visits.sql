-- The rep app (/rep): a sales rep's visits to shops (GPS at arrival and leaving, need, quantities of interest, the
-- order), which rep looks after a trade account and took an order, and each rep's targets and incentive.
-- AlterTable
ALTER TABLE "TradeAccount" ADD COLUMN "repId" TEXT;

-- AlterTable
ALTER TABLE "TradeOrder" ADD COLUMN "repId" TEXT;

-- CreateTable
CREATE TABLE "TradeVisit" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "repId" TEXT NOT NULL,
    "tradeAccountId" TEXT,
    "day" TEXT NOT NULL,
    "storeName" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'RETAILER',
    "contactName" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "addressLine" TEXT,
    "city" TEXT,
    "arrivedAt" DATETIME,
    "arrivedLat" REAL,
    "arrivedLng" REAL,
    "arrivedAccM" INTEGER,
    "leftAt" DATETIME,
    "leftLat" REAL,
    "leftLng" REAL,
    "interest" TEXT,
    "need" TEXT,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "tradeOrderId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TradeVisit_repId_fkey" FOREIGN KEY ("repId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "TradeVisit_tradeAccountId_fkey" FOREIGN KEY ("tradeAccountId") REFERENCES "TradeAccount" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "TradeVisit_tradeOrderId_fkey" FOREIGN KEY ("tradeOrderId") REFERENCES "TradeOrder" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "TradeRepPlan" (
    "repId" TEXT NOT NULL PRIMARY KEY,
    "pay" TEXT NOT NULL DEFAULT 'SALARY',
    "salaryCents" INTEGER NOT NULL DEFAULT 0,
    "dayTargetCents" INTEGER NOT NULL DEFAULT 0,
    "weekTargetCents" INTEGER NOT NULL DEFAULT 0,
    "monthTargetCents" INTEGER NOT NULL DEFAULT 0,
    "commissionBps" INTEGER NOT NULL DEFAULT 0,
    "bonusCents" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "TradeVisit_tradeOrderId_key" ON "TradeVisit"("tradeOrderId");

-- CreateIndex
CREATE INDEX "TradeVisit_repId_day_idx" ON "TradeVisit"("repId", "day");

-- CreateIndex
CREATE INDEX "TradeVisit_tradeAccountId_idx" ON "TradeVisit"("tradeAccountId");

-- CreateIndex
CREATE INDEX "TradeVisit_day_idx" ON "TradeVisit"("day");

-- CreateIndex
CREATE INDEX "TradeAccount_repId_idx" ON "TradeAccount"("repId");

-- CreateIndex
CREATE INDEX "TradeOrder_repId_createdAt_idx" ON "TradeOrder"("repId", "createdAt");

