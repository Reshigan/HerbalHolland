-- A product row written straight to the database (a stock take, a price update) must not hold a value Prisma cannot
-- read: one such value makes every listing that includes the product fail to load. On 2026-12-25 a strain name was
-- written into Product.strain (INDICA | SATIVA | HYBRID | CBD) and the dispensary and Specials stopped loading.
CREATE TRIGGER "Product_enums_insert" BEFORE INSERT ON "Product"
WHEN (NEW."strain" IS NOT NULL AND NEW."strain" NOT IN ('INDICA', 'SATIVA', 'HYBRID', 'CBD'))
  OR NEW."status" NOT IN ('ACTIVE', 'DRAFT', 'ARCHIVED')
  OR NEW."regClass" NOT IN ('THC', 'CBD', 'CBD_FOOD', 'CBD_TOPICAL', 'HEMP', 'SUPPLEMENT', 'ACCESSORY', 'APPAREL', 'GROW')
BEGIN
  SELECT RAISE(ABORT, 'Product: strain, status or regClass holds a value that is not allowed');
END;

CREATE TRIGGER "Product_enums_update" BEFORE UPDATE OF "strain", "status", "regClass" ON "Product"
WHEN (NEW."strain" IS NOT NULL AND NEW."strain" NOT IN ('INDICA', 'SATIVA', 'HYBRID', 'CBD'))
  OR NEW."status" NOT IN ('ACTIVE', 'DRAFT', 'ARCHIVED')
  OR NEW."regClass" NOT IN ('THC', 'CBD', 'CBD_FOOD', 'CBD_TOPICAL', 'HEMP', 'SUPPLEMENT', 'ACCESSORY', 'APPAREL', 'GROW')
BEGIN
  SELECT RAISE(ABORT, 'Product: strain, status or regClass holds a value that is not allowed');
END;
