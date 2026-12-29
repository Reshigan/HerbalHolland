// A sale the till can't cover from stock in date: the shortfall goes on a lot in date (or the opening batch), never on
// an expired lot still holding stock that is waiting to be destroyed.
import { afterAll, beforeAll, expect, it } from "vitest";
import { db, tx } from "@/server/db";
import { takeStock } from "@/server/inventory";
import { buildWorld, onHand, resetDb } from "./world";

let w: Awaited<ReturnType<typeof buildWorld>>;
beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
});
afterAll(() => db.$disconnect());

it("leaves an expired lot's stock alone and books the shortfall on the opening batch", async () => {
  const v = await db.variant.create({ data: { productId: w.oilV.productId, sku: "WEL-T-EXP", name: "Old oil", priceCents: 9_000, wholesaleCents: 5_000, costCents: 3_000 } });
  const old = await db.batch.create({ data: { variantId: v.id, code: "EXP-1", supplier: "Test Farm", packedAt: new Date(Date.now() - 400 * 864e5), expiresAt: new Date(Date.now() - 864e5) } });
  await db.stockLevel.create({ data: { storeId: w.store.id, variantId: v.id, batchId: old.id, onHand: 5, unitCostCents: 5_000 } });

  const al = await tx((t) => takeStock(t, { storeId: w.store.id, variantId: v.id, qty: 2, type: "SALE", allowNegative: true }));
  expect(await onHand(w.store.id, old.id)).toBe(5); // still there, to be destroyed
  const opening = await db.batch.findUniqueOrThrow({ where: { code: `OPEN-${w.store.code}-WEL-T-EXP` } });
  expect(al).toEqual([expect.objectContaining({ batchId: opening.id, qty: 2 })]);
  expect(await onHand(w.store.id, opening.id)).toBe(-2);

  // The next short sale finds the same opening lot.
  await tx((t) => takeStock(t, { storeId: w.store.id, variantId: v.id, qty: 1, type: "SALE", allowNegative: true }));
  expect(await onHand(w.store.id, opening.id)).toBe(-3);
  expect(await onHand(w.store.id, old.id)).toBe(5);
});
