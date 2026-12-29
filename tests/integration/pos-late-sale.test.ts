// An offline sale that reaches the server after its shift was cashed up: its cash would be in no cash-up, so it goes
// to the shift open on the till now and loss prevention is told.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { quote } from "@/server/pricing";
import { runLossRules } from "@/server/loss";
import { buildWorld, resetDb } from "./world";

const who = vi.hoisted(() => ({ device: null as unknown, pos: null as unknown }));
vi.mock("@/server/auth", async (orig) => ({ ...(await orig<object>()), getDevice: async () => who.device, getPosStaff: async () => who.pos }));

import { POST } from "@/app/api/pos/sales/route";

let w: Awaited<ReturnType<typeof buildWorld>>;
beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  who.device = { ...w.device, storeId: w.store.id };
  who.pos = { user: { ...w.manager, storeId: w.store.id }, device: who.device };
});
afterAll(async () => {
  await new Promise((r) => setTimeout(r, 300));
  await db.$disconnect();
});

it("moves a sale rung up on a cashed-up shift to the open one, and raises an alert", async () => {
  const closed = await db.shift.create({ data: { storeId: w.store.id, deviceId: w.device.id, openedById: w.manager.id, openingFloatCents: 50_000, closedAt: new Date(), closedById: w.manager.id, expectedCashCents: 50_000, countedCashCents: 50_000 } });
  const open = await db.shift.create({ data: { storeId: w.store.id, deviceId: w.device.id, openedById: w.manager.id, openingFloatCents: 50_000 } });
  const customer = await db.customer.create({ data: { memberNo: "HH7900001", phone: "+27827900001", firstName: "Late", referralCode: "LATE1X", ageCheck: "ID_NUMBER", ageVerifiedAt: new Date() } });
  const lines = [{ variantId: w.coffeeV.id, qty: 1 }];
  const due = (await quote({ storeId: w.store.id, channel: "POS", items: lines, customerId: customer.id })).totalCents;
  const body = { id: randomUUID(), number: "TST01-A900001", offline: true, createdAt: new Date(Date.now() - 60_000).toISOString(), shiftId: closed.id, customerId: customer.id, lines, payments: [{ method: "CASH", amountCents: due, tenderedCents: due, changeCents: 0 }], ageCheck: "ID_SIGHTED" };
  const res = await POST(new Request("http://localhost/api/pos/sales", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), undefined);
  expect(res.status).toBe(201);
  expect((await db.sale.findUniqueOrThrow({ where: { id: body.id } })).shiftId).toBe(open.id);
  expect(await db.auditLog.count({ where: { action: "sale.after_cash_up", entityId: body.id } })).toBe(1);
  await runLossRules();
  expect(await db.alert.findFirst({ where: { rule: "OFFLINE_VARIANCE", title: { contains: "after its shift was cashed up" } } })).toBeTruthy();
});
