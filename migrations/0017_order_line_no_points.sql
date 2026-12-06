-- Order lines remember when a deal price or the margin floor kept them from earning points.
ALTER TABLE "OrderLine" ADD COLUMN "noPoints" BOOLEAN NOT NULL DEFAULT false;
