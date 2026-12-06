-- Complimentary override codes: one-time codes owners make on their phone; the till gives a basket away against one.
CREATE TABLE "CompCode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "storeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "usedAt" DATETIME,
    "saleId" TEXT,
    "valueCents" INTEGER
);
CREATE INDEX "CompCode_storeId_code_idx" ON "CompCode"("storeId", "code");
CREATE INDEX "CompCode_storeId_createdAt_idx" ON "CompCode"("storeId", "createdAt");
