-- Trade (wholesale) sales inside each item's day, so retail and wholesale can be told apart in reports and replenishment.
ALTER TABLE "DailyVariantStat" ADD COLUMN "tradeUnits" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DailyVariantStat" ADD COLUMN "tradeNetCents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DailyVariantStat" ADD COLUMN "tradeCostCents" INTEGER NOT NULL DEFAULT 0;
