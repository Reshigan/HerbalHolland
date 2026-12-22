// A store's first sale of an item nobody has booked in yet, and a sale that stopped half-way (D1 has no rollback).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, tx } from "@/server/db";
import { takeStock } from "@/server/inventory";
import { quote } from "@/server/pricing";
import { postPosSale, type PosSaleInput } from "@/server/sales";
import { buildWorld, onHand, resetDb } from "./world";

let w: Awaited<ReturnType<typeof buildWorld>>;
let bare: { id: string };
let seq = 0;
let price = 0; // what the member pays for it, from the server's own quote
const pos = () => ({ storeId: w.store.id, deviceId: w.device.id, staffId: w.budtender.id, staffName: "T" });
const sale = (): PosSaleInput => ({
  id: randomUUID(), number: `FS-${++seq}`, customerId: w.walkIn.id, lines: [{ variantId: bare.id, qty: 1 }],
  payments: [{ method: "CASH", amountCents: price }], ageCheck: "ID_SIGHTED",
});

beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  const c = await db.variant.findUniqueOrThrow({ where: { id: w.coffeeV.id } });
  bare = await db.variant.create({ data: { productId: c.productId, sku: "NEW-ITEM", name: "New", priceCents: 20_000, wholesaleCents: 9_000, costCents: 5_000 } });
  await db.storeVariant.create({ data: { storeId: w.store.id, variantId: bare.id } });
  price = (await quote({ storeId: w.store.id, channel: "POS", items: [{ variantId: bare.id, qty: 1 }], customerId: w.walkIn.id })).totalCents;
});
afterAll(async () => {
  await new Promise((r) => setTimeout(r, 300));
  await db.$disconnect();
});

describe("first sale of an item with no batch", () => {
  it("posts, opening a batch for the store and leaving the count at minus what was sold", async () => {
    const r = await postPosSale(sale(), pos());
    expect(r.duplicate).toBe(false);
    const batch = await db.batch.findUniqueOrThrow({ where: { code: `OPEN-${w.store.code}-NEW-ITEM` } });
    expect(batch).toMatchObject({ variantId: bare.id, supplier: "Opening stock", status: "RELEASED" });
    expect(await onHand(w.store.id, batch.id)).toBe(-1);
    await postPosSale(sale(), pos());
    expect(await onHand(w.store.id, batch.id)).toBe(-2);
    expect(await db.batch.count({ where: { variantId: bare.id } })).toBe(1);
  });

  it("still refuses without allowNegative, and never sells from a recalled opening batch", async () => {
    await expect(tx((t) => takeStock(t, { storeId: w.dc.id, variantId: bare.id, qty: 1, type: "SALE" }))).rejects.toThrow("Only 0 available");
    await db.batch.updateMany({ where: { variantId: bare.id }, data: { status: "RECALLED" } });
    await expect(postPosSale(sale(), pos())).rejects.toThrow("No batch on record for this item");
    await db.batch.updateMany({ where: { variantId: bare.id }, data: { status: "RELEASED" } });
  });
});

describe("retrying a sale that stopped half-way", () => {
  const half = async (age: number) => {
    const input = sale();
    const createdAt = new Date(Date.now() - age);
    const batch = await db.batch.findUniqueOrThrow({ where: { code: `OPEN-${w.store.code}-NEW-ITEM` } });
    await db.sale.create({ data: { id: input.id, number: input.number, storeId: w.store.id, channel: "POS", staffId: w.budtender.id, subtotalCents: price, totalCents: price, vatCents: 0, costCents: 0, createdAt, syncedAt: createdAt } });
    await tx((t) => takeStock(t, { storeId: w.store.id, variantId: bare.id, qty: 1, type: "SALE", allowNegative: true, saleId: input.id, at: createdAt }));
    return { input, batch };
  };

  it("takes the half sale back and posts it once, with its lines, payment and stock", async () => {
    const { input, batch } = await half(5 * 60_000);
    const before = await onHand(w.store.id, batch.id); // the half sale's unit is already off
    const r = await postPosSale(input, pos());
    expect(r).toMatchObject({ duplicate: false, sale: { number: input.number } });
    expect(await db.saleLine.count({ where: { saleId: input.id } })).toBe(1);
    expect(await db.payment.count({ where: { saleId: input.id } })).toBe(1);
    expect(await db.stockMovement.count({ where: { saleId: input.id } })).toBe(1);
    expect(await onHand(w.store.id, batch.id)).toBe(before);
    expect((await postPosSale(input, pos())).duplicate).toBe(true);
  });

  it("leaves one that may still be posting alone and asks for another try", async () => {
    const { input } = await half(0);
    await expect(postPosSale(input, pos())).rejects.toThrow(/still being saved/);
    expect(await db.sale.count({ where: { id: input.id } })).toBe(1);
  });
});
