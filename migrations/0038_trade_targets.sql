-- Monthly wholesale targets set by HQ: for the whole channel (no account) or for one trade account.
CREATE TABLE "TradeTarget" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "month" TEXT NOT NULL,
    "tradeAccountId" TEXT,
    "salesCents" INTEGER NOT NULL DEFAULT 0,
    "orders" INTEGER NOT NULL DEFAULT 0,
    "newAccounts" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TradeTarget_tradeAccountId_fkey" FOREIGN KEY ("tradeAccountId") REFERENCES "TradeAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "TradeTarget_tradeAccountId_month_idx" ON "TradeTarget"("tradeAccountId", "month");
