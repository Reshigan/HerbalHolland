// The Team app (/team): a phone paired to a store is a PHONE device that never opens a shift, sells, refunds, takes a
// payment or hands an order over; staff sign in on it with their till PIN; its pushes reach the store's own people who
// turned them on, once, minus what they switched off, and never the managers' back-office phones; the lookup shows the
// prices and stock the till would; and counts made on the phone land in the open stock take, blind counts kept blind.
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
const hdrs = new Headers();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => hdrs,
}));
vi.mock("next/cache", async (real) => ({ ...(await real<typeof import("next/cache")>()), revalidatePath: () => undefined }));
vi.mock("next/navigation", async (real) => ({
  ...(await real<typeof import("next/navigation")>()),
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

import { db } from "@/server/db";
import { COOKIE, hashSecret } from "@/server/auth";
import { createPairCode, pairTill, pairWithCode, pinSignIn } from "@/server/pos/session";
import { placeOrder } from "@/server/orders";
import { startStockTake } from "@/server/inventory";
import { notifyNewOrders, saveStaffSubscription } from "@/server/staff-push";
import { teamNews, teamOrders, teamPrices, teamStockTakes } from "@/server/team-push";
import { openTake, teamItem, teamSession, teamToday } from "@/server/team";
import { moveOrder, saveTeamCounts, setTeamNotify, unpairPhone } from "@/app/team/actions";
import { POST as shiftPOST } from "@/app/api/pos/shift/route";
import { POST as salesPOST } from "@/app/api/pos/sales/route";
import { POST as refundsPOST } from "@/app/api/pos/refunds/route";
import { POST as orderPOST } from "@/app/api/pos/orders/[id]/route";
import { POST as collectPOST } from "@/app/api/pos/trade/orders/[id]/collect/route";
import { POST as pushPOST } from "@/app/api/team/push/route";
import { buildWorld, resetDb, type World } from "./world";

let w: World;
let phone: { id: string };
const ORIGIN = "http://localhost";
const post = (path: string, body: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, host: "localhost" }, body: JSON.stringify(body) });
const sub = (n: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: "p".repeat(40), auth: "a".repeat(16) } });
const pushesTo = (userId: string) => db.messageLog.findMany({ where: { channel: "PUSH", to: `user:${userId}` }, select: { body: true } });

beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  const pin = await hashSecret("1357");
  await db.user.updateMany({ where: { id: { in: [w.manager.id, w.budtender.id] } }, data: { pinHash: pin } });
  hdrs.set("origin", ORIGIN);
  hdrs.set("host", "localhost");
  // Paired by the manager, as /team/pair does: the phone gets the device cookie.
  const { device } = await pairTill({ storeId: w.store.id, name: "Ben", actor: { type: "USER", id: w.manager.id, name: w.manager.name }, previous: null, kind: "PHONE" });
  phone = device;
});

describe("pairing and PIN sign-in", () => {
  it("pairs a staff phone as a PHONE, never a till letter", async () => {
    const d = await db.device.findUniqueOrThrow({ where: { id: phone.id } });
    expect(d).toMatchObject({ kind: "PHONE", name: "Phone · Ben", prefix: "PH1", storeId: w.store.id });
    expect(jar.has(COOKIE.phone)).toBe(true);
    expect(jar.has(COOKIE.device)).toBe(false); // a till on the same phone keeps its own pairing
    expect(await teamSession()).toBeNull(); // nobody signed in yet
  });

  it("signs in with the till PIN, same rules: a wrong PIN is refused and counted", async () => {
    const device = await db.device.findUniqueOrThrow({ where: { id: phone.id }, include: { store: true } });
    await expect(pinSignIn(device, w.budtender.id, "0000")).rejects.toThrow("PIN isn't right");
    expect((await db.user.findUniqueOrThrow({ where: { id: w.budtender.id } })).pinFails).toBe(1);
    await pinSignIn(device, w.budtender.id, "1357");
    const t = await teamSession();
    expect(t?.user.id).toBe(w.budtender.id);
    expect(t?.manager).toBe(false);
  });

  it("a till's pairing never opens the Team app", async () => {
    await db.device.update({ where: { id: w.device.id }, data: { tokenHash: (await import("@/server/crypto")).sha256("till-cookie") } });
    const saved = jar.get(COOKIE.phone)!;
    jar.set(COOKIE.phone, "till-cookie");
    expect(await teamSession()).toBeNull();
    jar.set(COOKIE.phone, saved);
  });
});

describe("a phone never trades", () => {
  it("refuses a shift, a sale, a refund, a handover and a trade collection with PHONE_DEVICE", async () => {
    const order = await placeOrder({ customerId: w.walkIn.id, fulfilment: "COLLECT", storeId: w.store.id, items: [{ variantId: w.coffeeV.id, qty: 1 }], payMethod: "IN_STORE" });
    const ctx = { params: Promise.resolve({ id: order.id }) };
    // Even with the phone's own tokens presented as a till's, the till's routes refuse it.
    jar.set(COOKIE.device, jar.get(COOKIE.phone)!);
    jar.set(COOKIE.pos, jar.get(COOKIE.team)!);
    const answers = await Promise.all([
      shiftPOST(post("/api/pos/shift", { action: "open", floatCents: 10_000 }), undefined),
      salesPOST(post("/api/pos/sales", {}), undefined),
      refundsPOST(post("/api/pos/refunds", {}), undefined),
      orderPOST(post(`/api/pos/orders/${order.id}`, { to: "COMPLETED", code: order.collectionCode, idChecked: true }), ctx),
      orderPOST(post(`/api/pos/orders/${order.id}`, { to: "CANCELLED", note: "test" }), ctx),
      collectPOST(post("/api/pos/trade/orders/x/collect", {}), { params: Promise.resolve({ id: "x" }) }),
    ]);
    for (const r of answers) {
      // Refunds check for a manager first: a member advisor is refused either way, never allowed through.
      expect(r.status).toBe(403);
      const b = (await r.json()) as { code?: string };
      expect(["PHONE_DEVICE", "MANAGER_ONLY"]).toContain(b.code);
    }
    expect(await db.shift.count({ where: { deviceId: phone.id } })).toBe(0);
    // Every till endpoint refuses a phone, packing included: the Team app packs through its own action.
    const pick = await orderPOST(post(`/api/pos/orders/${order.id}`, { to: "PICKING" }), ctx);
    expect(pick.status).toBe(403);
    expect(await moveOrder("online", order.id, "PICKING")).toMatchObject({ ok: expect.any(String) });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("PICKING");
    // And ready, through the same action; nothing further.
    expect(await moveOrder("online", order.id, "READY")).toMatchObject({ ok: expect.stringContaining("ready") });
    expect(await moveOrder("online", order.id, "COMPLETED" as never)).toMatchObject({ error: expect.any(String) });
    expect((await db.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe("READY");
  });
});

describe("notifications", () => {
  beforeEach(async () => {
    await db.messageLog.deleteMany({});
    await db.staffPushEvent.deleteMany({});
  });

  it("go to the store's people with a Team subscription, once, and never to the managers' back-office phones", async () => {
    // The member advisor turns notifications on in the app; the manager only has the back office's.
    const r = await pushPOST(post("/api/team/push", { old: null, sub: sub("ben") }), undefined);
    expect([200, 503]).toContain(r.status); // 503 without VAPID keys: saved directly below instead
    await saveStaffSubscription(w.budtender.id, sub("ben"), "test", "TEAM");
    await saveStaffSubscription(w.manager.id, sub("mia-office"), "test", "OFFICE");
    await placeOrder({ customerId: w.patient.id, fulfilment: "COLLECT", storeId: w.store.id, items: [{ variantId: w.coffeeV.id, qty: 1 }], payMethod: "IN_STORE" });

    expect((await teamOrders()).pushed).toBeGreaterThan(0);
    expect((await teamOrders()).pushed).toBe(0); // the next poll sends nothing twice
    const ben = await pushesTo(w.budtender.id);
    expect(ben.some((m) => m.body.startsWith("New click & collect order"))).toBe(true);
    expect(ben.every((m) => !m.body.includes("+2782"))).toBe(true); // no phone numbers, first name only
    expect(await pushesTo(w.manager.id)).toHaveLength(0); // Team pushes never reach the office subscription

    await notifyNewOrders(); // the managers' own push is unchanged: the manager, not the advisor
    const office = await db.messageLog.findMany({ where: { channel: "PUSH", body: { startsWith: "New online order" } }, select: { to: true } });
    expect(office.map((m) => m.to)).toEqual([`user:${w.manager.id}`]);
  });

  it("leave out what a person switched off", async () => {
    expect(await setTeamNotify("stocktake", false)).toMatchObject({ ok: "Off" });
    expect((await db.user.findUniqueOrThrow({ where: { id: w.budtender.id } })).notify).toEqual(["stocktake"]);
    await startStockTake(w.store.id, "FULL", true, w.manager.id, "ST-90001");
    expect((await teamStockTakes()).pushed).toBe(0);
    await setTeamNotify("stocktake", true);
    expect((await teamStockTakes()).pushed).toBe(1);
    expect(await setTeamNotify("nonsense", false)).toMatchObject({ error: expect.any(String) });
  });

  it("batch price changes into one push per run, only for items the store sells, and HQ news addressed to the store", async () => {
    const audit = (variantId: string, before: number, after: number) =>
      db.auditLog.create({ data: { actorType: "USER", action: "variant.price", entity: "Variant", entityId: variantId, data: { sku: "x", before: { rrp: before, wholesale: 1, cost: 1 }, after: { rrp: after, wholesale: 1, cost: 1 } } } });
    await audit(w.coffeeV.id, 22_900, 24_900);
    await audit(w.oilV.id, 59_500, 61_000);
    await db.auditLog.create({ data: { actorType: "USER", action: "variant.price", entity: "Variant", entityId: w.flowerV.id, data: { sku: "x", before: { rrp: 65_000, wholesale: 1, cost: 1 }, after: { rrp: 65_000, wholesale: 2, cost: 1 } } } }); // cost only
    expect((await teamPrices()).pushed).toBe(1);
    expect((await teamPrices()).pushed).toBe(0);
    const [p] = await pushesTo(w.budtender.id);
    expect(p.body).toMatch(/^2 price changes/);
    expect(p.body).not.toContain("Test Haze");

    await db.announcement.create({ data: { title: "New shelf labels", body: "x", kind: "NEWS", audience: "ALL" } });
    await db.announcement.create({ data: { title: "Elsewhere only", body: "x", kind: "NEWS", audience: "region:ZZZ" } });
    expect((await teamNews()).pushed).toBe(1);

    const today = await teamToday(w.store.id);
    expect(today.prices.map((x) => x.variantId).sort()).toEqual([w.coffeeV.id, w.oilV.id].sort());
    expect(today.news.map((n) => n.title)).toEqual(["New shelf labels"]);
  });
});

describe("lookup and price check", () => {
  it("shows the walk-in and member price (none on a medicine), stock here, and the product's facts", async () => {
    const coffee = await teamItem(w.store.id, w.coffeeV.id);
    expect(coffee).toMatchObject({ priceCents: 22_900, ranged: true, noIncentives: false, product: { name: "Test CBD Coffee", category: "Coffee & drinks", ingredients: "Arabica coffee, hemp flower" } });
    expect(coffee!.memberCents).toBeLessThan(22_900);
    expect(coffee!.here.onHand).toBe(12);
    const oil = await teamItem(w.store.id, w.oilV.id);
    expect(oil).toMatchObject({ memberCents: null, noIncentives: true, deals: [] });
    expect(await teamItem(w.store.id, "nope")).toBeNull();
  });
});

describe("counting a stock take on the phone", () => {
  it("saves counts through the back office's code, keeps a blind count blind, and refuses another store's take", async () => {
    const take = await openTake(w.store.id);
    expect(take?.blind).toBe(true);
    expect(take!.lines.every((l) => l.expected === null)).toBe(true);
    const line = take!.lines[0];
    expect(await saveTeamCounts(take!.id, [{ lineId: line.id, qty: 7 }])).toMatchObject({ ok: "Saved 1 count" });
    expect((await db.stockTakeLine.findUniqueOrThrow({ where: { id: line.id } })).countedQty).toBe(7);
    expect(await saveTeamCounts(take!.id, [{ lineId: line.id, qty: -1 }])).toMatchObject({ error: expect.any(String) });
    expect(await db.auditLog.count({ where: { action: "stocktake.count", entityId: take!.id } })).toBe(1);

    const other = await db.store.create({ data: { code: "TST02", slug: "tst02", name: "Other", companyId: w.owner.id, regionId: w.region.id, suburb: "x", city: "x", province: "GP", postalCode: "0001", addressLine: "x" } });
    const theirs = await db.stockTake.create({ data: { number: "ST-90002", storeId: other.id, scope: "FULL" } });
    expect(await saveTeamCounts(theirs.id, [{ lineId: line.id, qty: 1 }])).toMatchObject({ error: "Stock take not found" });

    // Two open at once: the newest by default, the one asked for by id, never another store's.
    const second = await db.stockTake.create({ data: { number: "ST-90003", storeId: w.store.id, scope: "CYCLE", createdAt: new Date(Date.now() + 60_000) } });
    expect(await openTake(w.store.id)).toMatchObject({ id: second.id, others: [{ id: take!.id }] });
    expect(await openTake(w.store.id, take!.id)).toMatchObject({ id: take!.id, others: [{ id: second.id }] });
    expect((await openTake(w.store.id, theirs.id))!.id).toBe(second.id);
  });
});

describe("one-time pairing codes", () => {
  const by = () => ({ type: "USER" as const, id: w.manager.id, name: w.manager.name });
  it("pairs one phone, once, to the manager's store, kept only as a hash", async () => {
    const keep = [jar.get(COOKIE.phone)!, jar.get(COOKIE.team)!];
    const code = await createPairCode("PHONE", w.store.id, "Thandi", by());
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(await db.staffPushEvent.count({ where: { key: { contains: code } } })).toBe(0); // kept as a hash
    await expect(pairWithCode("PHONE", "AAAA-AAAA", null)).rejects.toThrow("isn't right");
    const { device } = await pairWithCode("PHONE", code.toLowerCase().replace("-", " "), null);
    expect(device).toMatchObject({ kind: "PHONE", name: "Phone · Thandi", storeId: w.store.id });
    await expect(pairWithCode("PHONE", code, null)).rejects.toThrow("expired");
    const old = await createPairCode("PHONE", w.store.id, "Late", by());
    await db.staffPushEvent.updateMany({ where: { key: { startsWith: "phone-code:" } }, data: { sentAt: new Date(Date.now() - 31 * 60_000) } });
    await expect(pairWithCode("PHONE", old, null)).rejects.toThrow("expired");
    // A till's code makes a till and never a phone; a phone's never makes a till.
    const till = await createPairCode("TILL", w.store.id, "Counter 9", by());
    const sipho = await createPairCode("PHONE", w.store.id, "Sipho", by());
    await expect(pairWithCode("PHONE", till, null)).rejects.toThrow("isn't right");
    await expect(pairWithCode("TILL", sipho, null)).rejects.toThrow("isn't right");
    const before = jar.get(COOKIE.device);
    const counter = (await pairWithCode("TILL", till, null)).device;
    expect(counter).toMatchObject({ kind: "TILL", name: "Counter 9", storeId: w.store.id });
    await db.device.update({ where: { id: counter.id }, data: { active: false } });
    if (before) jar.set(COOKIE.device, before);
    jar.set(COOKIE.phone, keep[0]);
    jar.set(COOKIE.team, keep[1]);
    // The code screen ended this phone's sign-in: sign Ben back in for what follows.
    await pinSignIn(await db.device.findUniqueOrThrow({ where: { id: phone.id }, include: { store: true } }), w.budtender.id, "1357");
  });
});

describe("unpairing", () => {
  it("is for managers only, and then the phone goes back to pairing", async () => {
    expect(await unpairPhone()).toMatchObject({ error: expect.stringContaining("manager") });
    const device = await db.device.findUniqueOrThrow({ where: { id: phone.id }, include: { store: true } });
    await pinSignIn(device, w.manager.id, "1357");
    await expect(unpairPhone()).rejects.toThrow("REDIRECT /team/pair");
    expect((await db.device.findUniqueOrThrow({ where: { id: phone.id } })).active).toBe(false);
    expect(await teamSession()).toBeNull();
  });
});
