// Fills in missing product codes: a block for any new category, then a code for any new variant in its category's
// block (by product name, then the variant's order). Idempotent: rows that already have a code are never touched.
import { db, type Tx } from "@/server/db";
import { nextCategoryStart, nextCodes } from "@/lib/product-codes";

export async function assignProductCodes(t: Tx | typeof db = db) {
  const cats = await t.category.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }], select: { id: true, codeStart: true } });
  const starts = cats.map((c) => c.codeStart);
  for (const c of cats)
    if (c.codeStart == null) {
      c.codeStart = nextCategoryStart(starts);
      starts.push(c.codeStart);
      await t.category.update({ where: { id: c.id }, data: { codeStart: c.codeStart } });
    }
  let assigned = 0;
  for (const c of cats) {
    const missing = await t.variant.findMany({
      where: { code: null, product: { categoryId: c.id } },
      orderBy: [{ product: { name: "asc" } }, { sortOrder: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    if (!missing.length) continue;
    const used = await t.variant.findMany({ where: { code: { not: null }, product: { categoryId: c.id } }, select: { code: true } });
    const codes = nextCodes(c.codeStart!, used.map((u) => u.code), missing.length);
    for (const [i, v] of missing.entries()) await t.variant.update({ where: { id: v.id }, data: { code: codes[i] } });
    assigned += missing.length;
  }
  return assigned;
}
