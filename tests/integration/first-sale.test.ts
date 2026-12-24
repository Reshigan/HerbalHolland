// A store's first sale of an item nobody has booked in yet, and a sale that stopped half-way (D1 has no rollback).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, tx } from "@/server/db";
import { takeStock } from "@/server/inventory";
import { quote } from "@/server/pricing";
import { postPosSale, postSaleTx, undoHalfSale, type PosSaleInput } from "@/server/sales";
import { postLedgerEntry } from "@/server/trade/ledger";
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

describe("a price that changes after the card was charged", () => {
  it("posts the sale at what the card paid and logs the difference; a cash sale is still refused", async () => {
    const stale = price - 1_000;
    const lines = [{ variantId: bare.id, qty: 1, unitPriceCents: stale }];
    await expect(postPosSale({ ...sale(), lines, payments: [{ method: "CASH", amountCents: stale }] }, pos())).rejects.toThrow("don't match");
    const r = await postPosSale({ ...sale(), lines, payments: [{ method: "CARD", amountCents: stale, reference: "APPROVED-1" }] }, pos());
    expect(r.sale.totalCents).toBe(stale);
    expect(await db.auditLog.count({ where: { action: "sale.offline_price", entityId: r.sale.id } })).toBe(1);
  });
});

describe("taking stock", () => {
  it("leaves the count alone when the movement cannot be written, on a client without rollback as on D1", async () => {
    const batch = await db.batch.findUniqueOrThrow({ where: { code: `OPEN-${w.store.code}-NEW-ITEM` } });
    const before = await onHand(w.store.id, batch.id);
    const take = { storeId: w.store.id, variantId: bare.id, qty: 1, type: "SALE" as const, allowNegative: true };
    await db.$executeRawUnsafe(`CREATE TRIGGER stop_movement BEFORE INSERT ON "StockMovement" WHEN NEW.note = 'stops here' BEGIN SELECT RAISE(ABORT, 'stopped'); END`);
    await expect(takeStock(db, { ...take, note: "stops here" })).rejects.toThrow().finally(() => db.$executeRawUnsafe("DROP TRIGGER stop_movement"));
    expect(await onHand(w.store.id, batch.id)).toBe(before);
    await takeStock(db, take);
    expect(await onHand(w.store.id, batch.id)).toBe(before - 1);
    await expect(takeStock(db, { ...take, allowNegative: false })).rejects.toThrow("Only 0 available");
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

  it("writes lines, payment, cost and trade invoice together, so a stop at any of them leaves a sale that can be retried", async () => {
    const account = await db.tradeAccount.create({ data: { number: "TA-HALF", name: "Half Way", legalName: "Half Way (Pty) Ltd", kind: "PHARMACY", email: "half@example.com", addressLine: "1 Long St", city: "Pretoria", province: "GP", postalCode: "0001", status: "APPROVED", terms: "ACCOUNT", dcId: w.dc.id } });
    const q = await quote({ storeId: w.store.id, channel: "WHOLESALE", items: [{ variantId: bare.id, qty: 1 }], tradeAccountId: account.id });
    const [id, createdAt] = [randomUUID(), new Date(Date.now() - 5 * 60_000)];
    const post = () =>
      postSaleTx(db, {
        id, number: "HALF-TRADE", storeId: w.store.id, channel: "WHOLESALE", tradeAccountId: account.id, quote: q, payments: [{ method: "ACCOUNT", amountCents: q.totalCents }],
        pointsRedeemed: 0, redeemNow: true, ageCheck: "NONE", offline: false, createdAt,
        alongside: [postLedgerEntry(db, { accountId: account.id, kind: "INVOICE", cents: q.totalCents, saleId: id, actor: { type: "SYSTEM" } })],
      });
    const written = async () => ({
      lines: await db.saleLine.count({ where: { saleId: id } }), payments: await db.payment.count({ where: { saleId: id } }),
      invoices: await db.tradeLedgerEntry.count({ where: { saleId: id } }), moves: await db.stockMovement.count({ where: { saleId: id } }),
    });
    await db.$executeRawUnsafe(`CREATE TRIGGER stop_invoice BEFORE INSERT ON "TradeLedgerEntry" BEGIN SELECT RAISE(ABORT, 'stopped'); END`);
    await expect(post()).rejects.toThrow().finally(() => db.$executeRawUnsafe("DROP TRIGGER stop_invoice"));
    expect(await written()).toEqual({ lines: 0, payments: 0, invoices: 0, moves: 1 });
    await db.sale.update({ where: { id }, data: { syncedAt: createdAt } });
    expect(await undoHalfSale(id)).toBe(true);
    await post();
    expect(await written()).toEqual({ lines: 1, payments: 1, invoices: 1, moves: 1 });
    expect(await undoHalfSale(id)).toBe(false);
  });

  it("leaves one that may still be posting alone and asks for another try", async () => {
    const { input } = await half(0);
    await expect(postPosSale(input, pos())).rejects.toThrow(/still being saved/);
    expect(await db.sale.count({ where: { id: input.id } })).toBe(1);
  });
});
