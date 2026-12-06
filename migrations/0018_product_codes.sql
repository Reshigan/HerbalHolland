-- Product codes: each category owns a block of 1,000 numbers; each variant gets a short code in its category's block.
ALTER TABLE "Category" ADD COLUMN "codeStart" INTEGER;
ALTER TABLE "Variant" ADD COLUMN "code" TEXT;
CREATE UNIQUE INDEX "Variant_code_key" ON "Variant"("code");

UPDATE "Category" SET "codeStart" = 1000 * (1 + (SELECT COUNT(*) FROM "Category" c2
  WHERE c2."sortOrder" < "Category"."sortOrder" OR (c2."sortOrder" = "Category"."sortOrder" AND c2.id < "Category".id)));

UPDATE "Variant" SET "code" = (
  SELECT CAST(r.n AS TEXT) FROM (
    SELECT v.id, c."codeStart" + ROW_NUMBER() OVER (PARTITION BY c.id ORDER BY p.name, v."sortOrder", v.id) AS n
    FROM "Variant" v JOIN "Product" p ON p.id = v."productId" JOIN "Category" c ON c.id = p."categoryId"
  ) r WHERE r.id = "Variant".id);
