// Selling at the till to a customer who doesn't want to join: named on the sale, nowhere else.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "@/server/db";
import { evaluateBasket } from "@/server/compliance";
import { affectedGuests } from "@/server/hq/batches";
import { eraseMember, memberExport } from "@/server/popia";
import { salesHistory, receipt } from "@/server/pos/receipts";
import { quote } from "@/server/pricing";
import { postPosSale, refundSale, type PosSaleInput } from "@/server/sales";
import { getSettings, saveSetting } from "@/server/settings";
import { SaleBody } from "@/server/pos/schemas";
import { buildWorld, resetDb } from "./world";

const PHONE = "+27825550199";
let w: Awaited<ReturnType<typeof buildWorld>>;
let price = 0;
let seq = 0;
const pos = () => ({ storeId: w.store.id, deviceId: w.device.id, staffId: w.budtender.id, staffName: "T" });
const sale = (x: Partial<PosSaleInput> = {}): PosSaleInput => ({
  id: randomUUID(), number: `GS-${++seq}`, guest: { name: "Thandi Mokoena", phone: PHONE }, lines: [{ variantId: w.coffeeV.id, qty: 1 }],
  payments: [{ method: "CASH", amountCents: price }], ageCheck: "ID_SIGHTED", memberScanned: false, ...x,
});

beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  price = (await quote({ storeId: w.store.id, channel: "POS", items: [{ variantId: w.coffeeV.id, qty: 1 }] })).totalCents;
});
afterAll(async () => {
  await new Promise((r) => setTimeout(r, 300));
  await db.$disconnect();
});

it("posts with the name and number, and no member, points or contact list entry", async () => {
  const members = await db.customer.count();
  const r = await postPosSale(sale(), pos());
  expect(r.sale).toMatchObject({ customerId: null, guestName: "Thandi Mokoena", guestPhone: PHONE, pointsEarned: 0 });
  expect(await db.customer.count()).toBe(members);
  expect((await receipt(r.sale.id, w.store.id)).guest).toEqual({ name: "Thandi Mokoena", phone: PHONE });
  for (const q of ["082 555 0199", "Thandi"]) expect((await salesHistory(w.store.id, { q })).sales[0]).toMatchObject({ number: r.sale.number, customer: "Thandi Mokoena" });
});

it("refuses a sale with nobody named, and every non-member once HQ switches it off", async () => {
  await expect(postPosSale(sale({ guest: null }), pos())).rejects.toThrow("Who is buying");
  const { compliance } = await getSettings();
  await saveSetting("compliance", { ...compliance, guestSales: false });
  await expect(postPosSale(sale(), pos())).rejects.toThrow("Members only");
  await saveSetting("compliance", compliance);
});

it("is never both a member and a non-member", async () => {
  const body = { id: randomUUID(), number: "AB-A00001", lines: [{ variantId: "v", qty: 1 }], payments: [], guest: { name: "Thandi", phone: "junk" } };
  expect(SaleBody.parse(body).guest).toEqual({ name: "Thandi", phone: null }); // an odd number never blocks a paid sale
  expect(SaleBody.safeParse({ ...body, customerId: "c" }).success).toBe(false);
});

it("counts the same number's licensed grams against the daily limit under adult use", async () => {
  const { compliance } = await getSettings();
  await saveSetting("compliance", { ...compliance, thcMode: "ADULT_USE", dailyLimitGrams: 5 });
  const product = await db.product.findUniqueOrThrow({ where: { id: w.coffeeV.productId } });
  const s = await db.sale.findFirstOrThrow({ where: { guestPhone: PHONE } });
  await db.product.update({ where: { id: product.id }, data: { regClass: "THC" } });
  await db.variant.update({ where: { id: w.coffeeV.id }, data: { grams: 3 } });
  const ask = (phone: string | null) => evaluateBasket({ items: [{ name: "Flower", regClass: "THC", grams: 3, qty: 1 }], channel: "POS", guest: { name: "T", phone }, storeLicences: ["THC"], ageCheckedAtCounter: true });
  expect(s.customerId).toBeNull();
  expect((await ask(PHONE)).blocks[0]).toMatch(/^Daily limit/);
  expect((await ask("+27825550100")).ok).toBe(true);
  await db.product.update({ where: { id: product.id }, data: { regClass: product.regClass } });
  await saveSetting("compliance", compliance);
});

it("is on the recall list, keeps the name on a refund, and goes when a member with that number is erased", async () => {
  const s = await db.sale.findFirstOrThrow({ where: { guestPhone: PHONE }, include: { lines: true } });
  const { batchId } = (s.lines[0].allocations as { batchId: string }[])[0];
  expect(await affectedGuests(await db.batch.findUniqueOrThrow({ where: { id: batchId } }))).toEqual([PHONE]);
  await refundSale({ id: randomUUID(), number: `GR-${++seq}`, saleId: s.id, lines: [{ saleLineId: s.lines[0].id, qty: 1, restock: true }], method: "CASH", reason: "Changed mind", staffId: w.manager.id, staffName: "M", deviceId: w.device.id });
  expect(await db.sale.count({ where: { guestPhone: PHONE, guestName: "Thandi Mokoena" } })).toBe(2);
  await db.customer.update({ where: { id: w.walkIn.id }, data: { phone: PHONE } });
  expect((await memberExport(w.walkIn.id) as unknown as { purchasesWithoutCard: unknown[] }).purchasesWithoutCard).toHaveLength(2);
  await eraseMember(w.walkIn.id, { type: "USER", id: w.manager.id, name: "M" }, "Asked");
  expect(await db.sale.count({ where: { OR: [{ guestPhone: PHONE }, { guestName: { not: null } }] } })).toBe(0);
});
