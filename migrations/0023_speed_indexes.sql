-- The marketing pages look up the sales a campaign brought in; without this every look read the whole Sale table.
CREATE INDEX "Sale_campaignId_createdAt_idx" ON "Sale"("campaignId", "createdAt");
