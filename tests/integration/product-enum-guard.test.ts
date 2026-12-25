import { describe, expect, it } from "vitest";
import { openSqliteFile } from "../../prisma/sqlite-file";

// The check for migrations/0028: a raw write cannot put a value Prisma cannot read into Product.
describe("Product enum guards", () => {
  it("refuses a strain name in the strain type column", () => {
    const sqlite = openSqliteFile();
    try {
      expect(() => sqlite.prepare(`UPDATE "Product" SET "strain" = 'Inzane in the Membrane'`).run()).not.toThrow(); // no rows: nothing to refuse
      expect(() =>
        sqlite.prepare(`INSERT INTO "Product" (id, slug, name, "categoryId", description, "regClass", strain, "updatedAt") VALUES ('g1', 'g1', 'G', 'none', '', 'THC', 'Inzane in the Membrane', '2026-12-25T00:00:00.000+00:00')`).run(),
      ).toThrow(/not allowed/);
    } finally {
      sqlite.close();
    }
  });
});
