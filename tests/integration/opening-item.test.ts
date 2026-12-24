// The opening count on the till: a store loads an item the catalogue doesn't have, and a count that arrives twice adds
// its stock once.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { addDays } from "@/lib/format";
import { db } from "@/server/db";
import { buildWorld, resetDb } from "./world";

const who = vi.hoisted(() => ({ device: null as unknown, pos: null as unknown }));
vi.mock("@/server/auth", async (orig) => ({ ...(await orig<object>()), getDevice: async () => who.device, getPosStaff: async () => who.pos }));

import { POST as addItem } from "@/app/api/pos/stock/opening/item/route";
import { POST as count } from "@/app/api/pos/stock/opening/route";
import { OPENING_NOTE, takeStock } from "@/server/inventory";

let w: Awaited<ReturnType<typeof buildWorld>>;
let other: { id: string };
const send = async (route: typeof addItem, body: object) => {
  const res = await route(new Request("http://localhost/api/pos/stock/opening", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), undefined);
  return { status: res.status, body: await res.json() };
};
const tray = { name: "metal rolling tray", variant: "large", category: "accessories", priceCents: 12000 };
const onList = (storeId: string, variantId: string) => db.storeVariant.count({ where: { storeId, variantId } });

beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  await db.category.create({ data: { slug: "accessories", name: "Accessories", icon: "Package" } });
  const { id: _id, code: _code, slug: _slug, ...like } = (await db.store.findUniqueOrThrow({ where: { id: w.store.id } })) as Record<string, unknown>;
  other = await db.store.create({ data: { ...like, code: "TST02", slug: "test-store-two" } as never });
  const user = { ...w.budtender, storeId: w.store.id };
  who.device = { ...w.device, storeId: w.store.id };
  who.pos = { user, device: who.device };
  const hq = await db.user.create({ data: { name: "Head Office", email: "admin@example.co.za", role: "HQ_ADMIN", passwordHash: "x" } });
  await db.staffPushSubscription.create({ data: { userId: hq.id, endpoint: "https://push.test/hq", p256dh: "k", auth: "a" } });
});
beforeEach(async () => {
  await db.stockMovement.deleteMany(); // nothing moved: the opening count is open
  await db.stockLevel.deleteMany();
});
afterAll(async () => {
  await new Promise((r) => setTimeout(r, 300));
  await db.$disconnect();
});

describe("a new item during the opening count", () => {
  let trayId = "";

  it("shows the tidied item without saving it", async () => {
    const r = await send(addItem, tray);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: "Metal Rolling Tray", variant: "Large", errors: [], exact: null, newSize: false });
    expect(await db.product.count({ where: { name: "Metal Rolling Tray" } })).toBe(0);
  });

  it("saves it once when tapped twice, on this store's list only, and tells HQ", async () => {
    const [a, b] = await Promise.all([send(addItem, { ...tray, confirm: true }), send(addItem, { ...tray, confirm: true })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(a.body.variantId).toBe(b.body.variantId);
    trayId = a.body.variantId;
    const again = await send(addItem, { ...tray, confirm: true });
    expect(again.body).toEqual({ variantId: trayId, created: false });

    const [p, ...more] = await db.product.findMany({ where: { name: "Metal Rolling Tray" }, include: { variants: true } });
    expect(more).toHaveLength(0);
    expect(p).toMatchObject({ slug: "metal-rolling-tray", status: "ACTIVE", regClass: "ACCESSORY" });
    expect(p.usage).toContain("Wipe clean");
    expect(p.variants).toHaveLength(1);
    expect(p.variants[0]).toMatchObject({ priceCents: 12000, costCents: 7200, grams: null });
    expect(p.variants[0].code).toBeTruthy();
    expect(await onList(w.store.id, trayId)).toBe(1);
    expect(await onList(other.id, trayId)).toBe(0);

    const rows = await db.auditLog.findMany({ where: { entityId: { in: [p.id, trayId] } } });
    expect(rows.map((x) => x.action).sort()).toEqual(["product.create", "variant.create"]);
    expect(rows.every((x) => x.storeId === w.store.id && x.actorId === w.budtender.id)).toBe(true);
    await vi.waitFor(async () => expect(await db.messageLog.count({ where: { channel: "PUSH" } })).toBe(1));
  });

  it("adds a new size to the same product", async () => {
    const small = { ...tray, variant: "small", priceCents: 9000 };
    expect((await send(addItem, small)).body.newSize).toBe(true);
    expect((await send(addItem, { ...small, confirm: true })).body.created).toBe(true);
    const all = await db.product.findMany({ where: { name: "Metal Rolling Tray" }, include: { variants: true } });
    expect(all).toHaveLength(1);
    expect(all[0].variants).toHaveLength(2);
  });

  it("uses the item the catalogue already has", async () => {
    who.device = { ...w.device, storeId: other.id };
    who.pos = { user: { ...w.budtender, storeId: other.id }, device: who.device };
    try {
      expect((await send(addItem, tray)).body.exact).toMatchObject({ variantId: trayId, usable: true });
      expect((await send(addItem, { variantId: trayId })).body).toEqual({ variantId: trayId, created: false });
      expect(await onList(other.id, trayId)).toBe(1);
    } finally {
      who.device = { ...w.device, storeId: w.store.id };
      who.pos = { user: { ...w.budtender, storeId: w.store.id }, device: who.device };
    }
  });

  it("sends a switched-off item to HQ", async () => {
    await db.variant.update({ where: { id: trayId }, data: { active: false } });
    expect((await send(addItem, tray)).body.exact).toMatchObject({ usable: false });
    for (const body of [{ ...tray, confirm: true }, { variantId: trayId }]) expect(await send(addItem, body)).toMatchObject({ status: 409, body: { code: "ASK_HQ" } });
    await db.variant.update({ where: { id: trayId }, data: { active: true } });
  });

  it.each(["Pain Relief Tray", "CBD Rolling Tray"])("refuses %s, also when the preview is skipped", async (name) => {
    expect((await send(addItem, { ...tray, name })).body.errors.length).toBeGreaterThan(0);
    expect(await send(addItem, { ...tray, name, confirm: true })).toMatchObject({ status: 422, body: { code: "CHECK_ITEM" } });
    expect(await db.product.count({ where: { name } })).toBe(0);
  });

  it("stays possible after a sale, and closes 60 days after the first movement", async () => {
    await db.stockMovement.create({ data: { storeId: w.store.id, variantId: trayId, batchId: (await db.batch.findFirstOrThrow()).id, qty: -1, type: "SALE", unitCostCents: 1 } });
    expect((await send(addItem, tray)).status).toBe(200);
    await db.stockMovement.updateMany({ data: { createdAt: addDays(new Date(), -61) } });
    expect(await send(addItem, { ...tray, name: "Other Rolling Tray", confirm: true })).toMatchObject({ status: 409, body: { code: "OPENING_CLOSED" } });
  });
});

describe("the opening count itself", () => {
  const stock = async (variantId: string) => (await db.stockLevel.aggregate({ where: { storeId: w.store.id, variantId }, _sum: { onHand: true } }))._sum.onHand ?? 0;

  it("adds the stock once when the same count arrives twice at the same moment", async () => {
    const body = { lines: [{ variantId: w.oilV.id, qty: 7 }] };
    const both = await Promise.all([send(count, body), send(count, body)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await stock(w.oilV.id)).toBe(7);
    expect(await db.stockMovement.count({ where: { variantId: w.oilV.id } })).toBe(1);
  });

  it("skips a line counted earlier under another movement id", async () => {
    const batch = await db.batch.findFirstOrThrow({ where: { variantId: w.flowerV.id } });
    await db.stockMovement.create({ data: { storeId: w.store.id, variantId: w.flowerV.id, batchId: batch.id, qty: 3, type: "RECEIVE", reason: "CORRECTION", unitCostCents: 1, note: OPENING_NOTE } });
    const r = await send(count, { lines: [{ variantId: w.flowerV.id, qty: 3 }, { variantId: w.coffeeV.id, qty: 2 }] });
    expect(r.body).toEqual({ counted: 1, skipped: 1 });
    expect([await stock(w.flowerV.id), await stock(w.coffeeV.id)]).toEqual([0, 2]); // the first line's level is not touched
  });

  it("counts an item sold before its count to the number on the shelf, and every item once", async () => {
    const [a, b, c] = [w.oilV.id, w.flowerV.id, w.coffeeV.id];
    const one = (variantId: string, qty: number) => ({ lines: [{ variantId, qty }] });
    expect((await send(count, one(a, 4))).status).toBe(200);
    await takeStock(db, { storeId: w.store.id, variantId: b, qty: 2, type: "SALE", allowNegative: true });
    expect(await stock(b)).toBe(-2);
    expect((await send(count, { lines: [...one(b, 10).lines, ...one(c, 3).lines] })).body).toEqual({ counted: 2, skipped: 0 });
    expect([await stock(a), await stock(b), await stock(c)]).toEqual([4, 10, 3]);
    expect(await db.stockLevel.count({ where: { onHand: { lt: 0 } } })).toBe(0);
    for (const variantId of [a, b, c]) expect((await db.stockMovement.aggregate({ where: { variantId }, _sum: { qty: true } }))._sum.qty).toBe(await stock(variantId));
    expect(await send(count, one(a, 9))).toMatchObject({ status: 409, body: { code: "ALREADY_COUNTED" } });
    expect(await stock(a)).toBe(4);
  });

  it("closes an item that was received, not the others", async () => {
    const batch = await db.batch.findFirstOrThrow({ where: { variantId: w.oilV.id } });
    await db.stockMovement.create({ data: { storeId: w.store.id, variantId: w.oilV.id, batchId: batch.id, qty: 5, type: "RECEIVE", unitCostCents: 1 } });
    const r = await send(count, { lines: [{ variantId: w.oilV.id, qty: 5 }, { variantId: w.coffeeV.id, qty: 0 }] });
    expect(r.body).toEqual({ counted: 1, skipped: 1 });
  });

  it("saves a deal with a new item, and refuses one that saves nothing", async () => {
    const pipe = { name: "glass pipe", variant: "small", category: "accessories", priceCents: 5000 };
    const bad = await send(addItem, { ...pipe, dealQty: 2, dealCents: 10000 });
    expect(bad.body.errors.join(" ")).toMatch(/must cost less/);
    const half = await send(addItem, { ...pipe, dealQty: 2 });
    expect(half.body.errors.join(" ")).toMatch(/both/);
    const ok = await send(addItem, { ...pipe, dealQty: 2, dealCents: 9000, confirm: true });
    expect(ok.body.created).toBe(true);
    const v = await db.variant.findUniqueOrThrow({ where: { id: ok.body.variantId } });
    const promo = await db.promotion.findFirstOrThrow({ where: { kind: "MULTIBUY", value: 9000, buyQty: 2 } });
    expect(promo.productIds).toEqual([v.productId]);
    expect(promo.active).toBe(true);
  });
});
