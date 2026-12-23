// A ranged item that was never booked in at a store goes on a new stock take at 0, and counting it puts its first
// stock on hand as a receipt at HQ cost (the till's opening count does the same), not as a stock-take find.
import { afterAll, beforeAll, expect, it } from "vitest";
import { db, tx } from "@/server/db";
import { approveStockTake, recordCounts, startStockTake } from "@/server/inventory";
import { buildWorld, onHand, resetDb } from "./world";

let w: Awaited<ReturnType<typeof buildWorld>>;
beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
});
afterAll(() => db.$disconnect());

it("counts a ranged item with no lot onto the shelf", async () => {
  const roll = await db.variant.create({ data: { productId: w.flowerV.productId, sku: "FLW-T-PR", name: "Pre-roll", priceCents: 9_000, wholesaleCents: 5_000, costCents: 3_000 } });
  const madeToOrder = await db.variant.create({ data: { productId: w.flowerV.productId, sku: "FLW-T-TEE", name: "Tee", priceCents: 9_000, wholesaleCents: 5_000, costCents: 3_000, podSku: "P1" } });
  await db.storeVariant.createMany({ data: [roll, madeToOrder].map((v) => ({ storeId: w.store.id, variantId: v.id })) });

  const st = await startStockTake(w.store.id, "flower", true, w.manager.id, "ST-90001");
  const lines = await db.stockTakeLine.findMany({ where: { stockTakeId: st.id } });
  expect(lines.some((l) => l.variantId === madeToOrder.id)).toBe(false);
  const line = lines.find((l) => l.variantId === roll.id)!;
  expect(line).toMatchObject({ expectedQty: 0, unitCostCents: 3_000 });
  const batch = await db.batch.findUniqueOrThrow({ where: { id: line.batchId } });
  expect(batch).toMatchObject({ code: `OPEN-${w.store.code}-FLW-T-PR`, status: "RELEASED" });
  expect(await db.stockLevel.count({ where: { variantId: roll.id } })).toBe(0); // nothing moves until it is approved

  await recordCounts(w.store.id, st.id, [{ lineId: line.id, qty: 20 }]);
  expect(await tx((t) => approveStockTake(t, st.id, w.manager.id))).toBe(20 * 3_000);
  expect(await onHand(w.store.id, line.batchId)).toBe(20);
  const moves = await db.stockMovement.findMany({ where: { variantId: roll.id } });
  expect(moves).toHaveLength(1);
  expect(moves[0]).toMatchObject({ type: "RECEIVE", reason: "CORRECTION", qty: 20, unitCostCents: 3_000, stockTakeId: st.id });

  // Its stock is set now: the next count is an ordinary variance.
  const again = await startStockTake(w.store.id, "flower", true, w.manager.id, "ST-90002");
  const l2 = await db.stockTakeLine.findFirstOrThrow({ where: { stockTakeId: again.id, variantId: roll.id } });
  expect(l2.expectedQty).toBe(20);
  await recordCounts(w.store.id, again.id, [{ lineId: l2.id, qty: 21 }]);
  await tx((t) => approveStockTake(t, again.id, w.manager.id));
  expect(await db.stockMovement.count({ where: { variantId: roll.id, type: "COUNT", reason: "FOUND", qty: 1 } })).toBe(1);
});
