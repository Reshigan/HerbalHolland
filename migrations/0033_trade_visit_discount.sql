-- A sales rep's discretionary discount on a visit's order (basis points off the trade price).
-- AlterTable
ALTER TABLE "TradeVisit" ADD COLUMN "discountBps" INTEGER NOT NULL DEFAULT 0;
