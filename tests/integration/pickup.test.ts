// Order online, pick a time, pay at the store: which times are accepted, no online payment without a live gateway,
// and what the till takes as proof at the counter (the member's own card only while the order is unpaid).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { SYSTEM } from "@/server/audit";
import { advanceOrder, placeOrder } from "@/server/orders";
import { parseHours, pickupSlots } from "@/server/shop/hours";
import { POST } from "@/app/api/pos/orders/[id]/route";
import { buildWorld, resetDb, type World } from "./world";

const till = vi.hoisted(() => ({ device: null as unknown, pos: null as unknown }));
vi.mock("@/server/auth", async (real) => ({
  ...(await real<typeof import("@/server/auth")>()),
  getDevice: async () => till.device,
  getPosStaff: async () => till.pos,
}));

const HOURS = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, ["09:00", "18:00"]]));
let w: World;
let n = 0;
const member = () => {
  n++;
  return db.customer.create({
    data: { memberNo: `HH66${String(n).padStart(5, "0")}`, phone: `+2782660${String(n).padStart(4, "0")}`, email: `pickup.${n}@example.co.za`, firstName: `Pat ${n}`, referralCode: `PUP${n}X`, ageCheck: "ID_NUMBER", ageVerifiedAt: new Date() },
  });
};
const order = (customerId: string, over: Partial<Parameters<typeof placeOrder>[0]> = {}) =>
  placeOrder({ customerId, fulfilment: "COLLECT", storeId: w.store.id, items: [{ variantId: w.coffeeV.id, qty: 1 }], payMethod: "IN_STORE", ...over });
const handover = (id: string, code: string) =>
  POST(new Request(`http://localhost/api/pos/orders/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: "COMPLETED", code, check: true }) }), { params: Promise.resolve({ id }) });

beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  await db.store.update({ where: { id: w.store.id }, data: { hours: HOURS } });
  till.device = w.device;
  till.pos = { device: w.device, user: w.manager };
  await db.shift.create({ data: { storeId: w.store.id, deviceId: w.device.id, openedById: w.manager.id, openingFloatCents: 0 } });
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => db.$disconnect());

describe("pick-up time", () => {
  it("is saved when it is one of the store's times, and refused when it is not", async () => {
    const c = await member();
    const slot = pickupSlots(parseHours(HOURS))[0].value;
    expect((await order(c.id, { pickupAt: slot })).pickupAt?.toISOString()).toBe(slot);
    await expect(order(c.id, { pickupAt: new Date(Date.now() - 3_600_000).toISOString() })).rejects.toThrow("That pick-up time has passed");
  });
});

describe("paying online", () => {
  it("is refused in production without live gateway keys, while pay in store still works", async () => {
    const c = await member();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEMO_MODE", "false");
    vi.stubEnv("ONLINE_GATEWAY", "YOCO");
    vi.stubEnv("YOCO_SECRET_KEY", "sk_test_integration_only");
    await expect(order(c.id, { payMethod: "ONLINE" })).rejects.toThrow("Online payment isn't open yet");
    expect((await order(c.id)).paymentStatus).not.toBe("PAID");
  });
});

describe("the member's card at the counter", () => {
  it("opens their own unpaid order, never another member's or a paid one", async () => {
    const [c, other] = [await member(), await member()];
    const o = await order(c.id);
    await advanceOrder(o.id, "PICKING", SYSTEM);
    await advanceOrder(o.id, "READY", SYSTEM);
    expect((await handover(o.id, other.memberNo)).status).toBe(422);
    expect((await handover(o.id, c.memberNo)).status).toBe(200);
    await db.order.update({ where: { id: o.id }, data: { paymentStatus: "PAID" } });
    expect((await handover(o.id, c.memberNo)).status).toBe(422);
    const { collectionCode } = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect((await handover(o.id, collectionCode!)).status).toBe(200);
  });
});

describe("after ordering", () => {
  it("an order placed yesterday for pick-up today counts toward today's limit", async () => {
    const { gramsSince } = await import("@/server/compliance");
    const c = await member();
    const v = await db.variant.update({ where: { id: w.coffeeV.id }, data: { grams: 2 }, include: { product: true } });
    const o = await order(c.id);
    const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    await db.order.update({ where: { id: o.id }, data: { createdAt: new Date(today.getTime() - 3_600_000), pickupAt: new Date(today.getTime() + 3_600_000) } });
    expect(await gramsSince(c.id, [v.product.regClass], today)).toBe(2);
    await db.order.update({ where: { id: o.id }, data: { pickupAt: null } });
    expect(await gramsSince(c.id, [v.product.regClass], today)).toBe(0);
  });

  it("the member can cancel an unpaid order that is still waiting", async () => {
    const c = await member();
    const o = await order(c.id);
    const done = await advanceOrder(o.id, "CANCELLED", { type: "CUSTOMER", id: c.id, name: c.firstName }, { note: "Cancelled by the member in the app" });
    expect(done.status).toBe("CANCELLED");
  });
});
