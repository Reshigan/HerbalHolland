// An expired lot is never sold while fresh stock exists, and the shop does not count it as available.
import { beforeAll, expect, it } from "vitest";
import { db } from "@/server/db";
import { availability, availKey, takeStock } from "@/server/inventory";
import { buildWorld, resetDb } from "./world";

let w: Awaited<ReturnType<typeof buildWorld>>;
beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
});

it("skips the expired lot and leaves it out of what the shop can sell", async () => {
  const [storeId, variantId] = [w.store.id, w.coffeeV.id];
  await db.stockMovement.deleteMany({ where: { variantId } });
  await db.stockLevel.deleteMany({ where: { variantId } });
  const lot = async (code: string, expiresAt: Date, onHand: number) => {
    const b = await db.batch.create({ data: { code, variantId, supplier: "Test", packedAt: new Date("2026-01-01"), expiresAt } });
    await db.stockLevel.create({ data: { storeId, variantId, batchId: b.id, onHand, unitCostCents: 100 } });
    return b.id;
  };
  const old = await lot("EXP-OLD", new Date("2026-06-01"), 5);
  const good = await lot("EXP-GOOD", new Date("2099-01-01"), 3);
  expect((await availability([storeId], [variantId])).get(availKey(storeId, variantId))?.onHand).toBe(3);
  const took = await takeStock(db, { storeId, variantId, qty: 2, type: "SALE", allowNegative: true });
  expect(took.map((a) => a.batchId)).toEqual([good]);
  expect((await db.stockLevel.findFirstOrThrow({ where: { batchId: old } })).onHand).toBe(5);
  await expect(takeStock(db, { storeId, variantId, qty: 2, type: "SALE" })).rejects.toThrow("Only 1 available");
});
