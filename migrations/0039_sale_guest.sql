-- A customer who doesn't want to join: the name (and phone, if given) taken at the till, kept on the sale only.
ALTER TABLE "Sale" ADD COLUMN "guestName" TEXT;
ALTER TABLE "Sale" ADD COLUMN "guestPhone" TEXT;
