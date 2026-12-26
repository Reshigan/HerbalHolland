// The back-office bots: what each prepares or flags, that a second run repeats nothing, the off switch and who may use
// it, and that a failing bot still fails its job in plain sight.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { BOTS, type BotKey } from "@/lib/bots";
import { addDays } from "@/lib/format";
import { buildWorld, resetDb } from "./world";

const who = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("next/cache", async (orig) => ({ ...(await orig<object>()), revalidatePath: () => {} }));
vi.mock("@/server/auth", async (orig) => ({ ...(await orig<object>()), getStaff: async () => who.user }));

import { AUTO_CLOSED, runBot, WAITING } from "@/server/bots";
import { JOBS, runJob } from "@/server/jobs";
import { openingCountOpen } from "@/server/inventory";
import { actOnStockOrder } from "@/server/stock-orders";
import { setBot } from "@/app/hq/bots/actions";

let w: Awaited<ReturnType<typeof buildWorld>>;
let admin: { id: string };
const now = new Date();
const pushes = () => db.messageLog.count({ where: { channel: "PUSH" } });
const rows = (key: BotKey) => db.auditLog.findMany({ where: { action: `bot.${key}` } });

let movements: Awaited<ReturnType<typeof db.stockMovement.findMany>>;
beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  admin = await db.user.create({ data: { name: "Head Office", email: "admin@example.co.za", role: "HQ_ADMIN", passwordHash: "x" } });
  movements = await db.stockMovement.findMany();
  for (const u of [w.manager, admin])
    await db.staffPushSubscription.create({ data: { userId: u.id, endpoint: `https://push.test/${u.id}`, p256dh: "k", auth: "a" } });
});
beforeEach(async () => {
  who.user = admin;
  await db.stockOrderLine.deleteMany();
  for (const t of [db.stockOrder, db.shift, db.order, db.auditLog, db.staffPushEvent, db.jobRun, db.stockMovement] as { deleteMany: () => Promise<unknown> }[]) await t.deleteMany();
  await db.stockMovement.createMany({ data: movements as never });
});
afterAll(async () => {
  await new Promise((r) => setTimeout(r, 300));
  await db.$disconnect();
});

/** Runs a bot twice: the first run tells `people` people and leaves one SYSTEM audit row, the second does nothing. */
async function onceOnly(key: BotKey, people: number) {
  const before = await pushes();
  await runBot(key, now);
  expect(await pushes()).toBe(before + people);
  const did = await rows(key);
  expect(did).toHaveLength(1);
  expect(did[0].actorType).toBe("SYSTEM");
  await runBot(key, now);
  expect(await pushes()).toBe(before + people);
  expect(await rows(key)).toHaveLength(1);
}

const low = () => db.stockLevel.updateMany({ where: { storeId: w.store.id, variantId: w.flowerV.id }, data: { onHand: 1 } });
const stockOrder = (data: object) =>
  db.stockOrder.create({ data: { number: `SO-${Math.random()}`, kind: "WHOLESALE", buyerId: w.store.id, sellerId: w.dc.id, status: "SUBMITTED", ...data } as never });

describe("bots", () => {
  it("reorder: leaves one draft for the store, never sends it", async () => {
    await low();
    await onceOnly("reorder", 1);
    const [o, ...more] = await db.stockOrder.findMany({ include: { lines: true } });
    expect(more).toHaveLength(0);
    expect(o).toMatchObject({ status: "DRAFT", submittedAt: null, createdById: null, buyerId: w.store.id, sellerId: w.dc.id });
    expect(o.lines.map((l) => l.variantId)).toContain(w.flowerV.id);
    expect((await WAITING.reorder(now)).map((x) => x.id)).toEqual([o.id]);
    // Cancelled by a person: not written again this week, but again after it.
    await actOnStockOrder(o.id, "cancel", { type: "USER", id: w.manager.id, name: "M" } as never);
    await runBot("reorder", now);
    expect(await db.stockOrder.count()).toBe(1);
    await runBot("reorder", addDays(now, 8));
    expect(await db.stockOrder.count()).toBe(2);
  });

  it("reorder: two runs at the same moment leave one draft and tell the store once", async () => {
    await low();
    const before = await pushes();
    await Promise.all([runBot("reorder", now), runBot("reorder", now)]);
    expect(await db.stockOrder.count()).toBe(1);
    expect(await rows("reorder")).toHaveLength(1);
    expect(await pushes()).toBe(before + 1);
  });

  it("reorder: skips a store with a person's draft and one that never traded", async () => {
    await low();
    const d = await stockOrder({ status: "DRAFT", createdById: w.manager.id });
    await runBot("reorder", now);
    expect(await db.stockOrder.count()).toBe(1);
    await db.stockOrder.delete({ where: { id: d.id } });
    await db.stockMovement.deleteMany({ where: { storeId: w.store.id } });
    await runBot("reorder", now);
    expect(await db.stockOrder.count()).toBe(0);
  });

  it("cash-up: closes an overnight shift without a count, and flags a till that is over once", async () => {
    const shift = { storeId: w.store.id, deviceId: w.device.id, openedById: w.budtender.id, openingFloatCents: 0 };
    const left = await db.shift.create({ data: { ...shift, openedAt: addDays(now, -2), openingFloatCents: 50_000 } as never });
    const today = await db.shift.create({ data: { ...shift, openedAt: now } as never }); // opened today: left alone
    await db.shift.create({ data: { ...shift, openedAt: addDays(now, -1), closedAt: now, expectedCashCents: 10_000, countedCashCents: 60_000 } as never });
    await db.shift.create({ data: { ...shift, openedAt: addDays(now, -1), closedAt: now, expectedCashCents: 60_000, countedCashCents: 10_000 } as never }); // short: a loss alert, not ours
    expect(await WAITING.cashUp(now)).toHaveLength(2);
    expect(await runBot("cashUp", now)).toMatchObject({ closed: 1, flagged: 1 });
    expect(await db.shift.findUniqueOrThrow({ where: { id: left.id } })).toMatchObject({ closedAt: now, closedById: null, expectedCashCents: 50_000, countedCashCents: null, notes: AUTO_CLOSED });
    expect((await db.shift.findUniqueOrThrow({ where: { id: today.id } })).closedAt).toBeNull();
    expect(await runBot("cashUp", now)).toMatchObject({ closed: 0, flagged: 0 }); // safe to repeat
  });

  it("opening count: chases a store until its count is done", async () => {
    expect(await openingCountOpen(w.store.id)).toBe(false); // its movements have no note
    expect(await WAITING.openingCount(now)).toHaveLength(0);
    await db.stockMovement.updateMany({ where: { storeId: w.store.id, variantId: w.flowerV.id }, data: { note: "Opening count" } });
    await db.stockMovement.deleteMany({ where: { storeId: w.store.id, note: null } });
    expect(await openingCountOpen(w.store.id)).toBe(true);
    await onceOnly("openingCount", 1);
  });

  it("collections: a paid order nobody collected for a day", async () => {
    const o = { customerId: w.walkIn.id, storeId: w.store.id, status: "READY", fulfilment: "COLLECT", paymentStatus: "PAID", subtotalCents: 1, totalCents: 1, vatCents: 0, payMethod: "CARD", events: [] };
    await db.order.create({ data: { ...o, code: "OLD1", collectionCode: "1111", updatedAt: addDays(now, -2) } as never });
    await db.order.create({ data: { ...o, code: "NEW1", collectionCode: "2222" } as never });
    await db.order.create({ data: { ...o, code: "OWE1", collectionCode: "3333", paymentStatus: "UNPAID", updatedAt: addDays(now, -2) } as never });
    expect((await WAITING.collections(now)).map((x) => x.detail)).toEqual([expect.stringContaining("OLD1")]);
    await onceOnly("collections", 1);
  });

  it("stock requests: HQ hears about an unanswered order, the store about a delivery it hasn't checked in", async () => {
    await stockOrder({ submittedAt: addDays(now, -2) });
    await stockOrder({ submittedAt: now });
    await stockOrder({ status: "SHIPPED", submittedAt: addDays(now, -6), shippedAt: addDays(now, -4) });
    expect((await WAITING.stockRequests(now)).map((x) => x.tell).sort()).toEqual(["hq", "store"]);
    await onceOnly("stockRequests", 2);
    expect(await db.stockOrder.count({ where: { status: "SUBMITTED" } })).toBe(2);
  });

  it("the switch: HQ admins only, audited, and an off bot does nothing", async () => {
    await low();
    for (const role of ["HQ_STAFF", "AREA_MANAGER", "MANAGER"]) {
      who.user = { ...admin, role };
      expect((await setBot("reorder", false)).error).toBeTruthy();
    }
    who.user = null;
    expect((await setBot("reorder", false)).error).toBeTruthy();
    expect(await db.auditLog.count({ where: { action: "settings.bots" } })).toBe(0);
    who.user = admin;
    expect((await setBot("lowStock", false)).error).toBeTruthy(); // always on
    expect((await setBot("reorder", false)).ok).toBeTruthy();
    expect(await db.auditLog.findFirst({ where: { action: "settings.bots" } })).toMatchObject({ actorType: "USER", actorId: admin.id });
    expect(await runBot("reorder", now)).toEqual({ off: true });
    expect(await db.stockOrder.count()).toBe(0);
    await setBot("reorder", true);
    await runBot("reorder", now);
    expect(await db.stockOrder.count()).toBe(1);
  });

  it("a failing bot fails its job, by name, and the others still run", async () => {
    const steps = JOBS.morning.bots as Record<string, () => Promise<unknown>>;
    expect(Object.keys(steps)).toEqual(BOTS.map((b) => b.key));
    const real = steps.reorder;
    steps.reorder = async () => { throw new Error("boom"); };
    try {
      expect((await runJob("morning")).failed).toEqual(["bots.reorder"]);
    } finally {
      steps.reorder = real;
    }
    const run = await db.jobRun.findUniqueOrThrow({ where: { job: "morning" } });
    expect(run).toMatchObject({ okAt: null, error: "Failed: bots.reorder" });
    expect(run.result).toMatchObject({ bots: { reorder: { error: "boom" }, cashUp: { flagged: 0 } } });
  });
});
