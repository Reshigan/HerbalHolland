-- Deposits can be made at the bank or into an in-store drop safe (cash-in-transit collects it).
ALTER TABLE "CashDeposit" ADD COLUMN "method" TEXT NOT NULL DEFAULT 'BANK';
