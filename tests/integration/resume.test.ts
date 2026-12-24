// Work that stopped midway (D1 has no rollback) is finished by running it again, and never moves stock, pays or texts
// twice: stock orders, stock takes, held commission, campaigns and the recall trace.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, tx } from "@/server/db";
import { approveStockTake, putStock, recordCounts, startStockTake, takeStock } from "@/server/inventory";
import { actOnStockOrder, createStockOrder } from "@/server/stock-orders";
import { releaseHeld } from "@/server/commission";
import { sendCampaign } from "@/server/marketing";
import { affectedCustomers, traceSummary } from "@/server/hq/batches";
import { quote } from "@/server/pricing";
import { postPosSale } from "@/server/sales";
import { buildWorld, onHand, resetDb } from "./world";

let w: Awaited<ReturnType<typeof buildWorld>>;
const actor = () => ({ type: "USER" as const, id: w.manager.id, name: w.manager.name });
beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
});
afterAll(async () => {
  await new Promise((r) => setTimeout(r, 300));
  await db.$disconnect();
});

describe("a stock order that stopped midway", () => {
  const order = async () => {
    const po = await createStockOrder({ buyerId: w.store.id, sellerId: w.dc.id, kind: "WHOLESALE", lines: [{ variantId: w.oilV.id, qty: 8 }], actor: actor(), submit: true });
    await actOnStockOrder(po.id, "approve", actor());
    return { po, line: await db.stockOrderLine.findFirstOrThrow({ where: { stockOrderId: po.id } }) };
  };

  it("finishes shipping from the stock that already left, and can't be received before", async () => {
    const { po, line } = await order();
    const dcBefore = (await onHand(w.dc.id, w.oilOld.id)) + (await onHand(w.dc.id, w.oilNew.id));
    // The run that stopped: order claimed, line claimed, stock out, nothing written on the line.
    await db.stockOrder.update({ where: { id: po.id }, data: { status: "SHIPPED" } });
    await db.stockOrderLine.update({ where: { id: line.id }, data: { shipped: [] } });
    await takeStock(db, { storeId: w.dc.id, variantId: w.oilV.id, qty: 8, type: "TRANSFER_OUT", stockOrderId: po.id });
    await expect(actOnStockOrder(po.id, "receive", actor())).rejects.toThrow(/did not finish/);

    const done = await actOnStockOrder(po.id, "ship", actor());
    expect(done.shippedAt).not.toBeNull();
    expect((await onHand(w.dc.id, w.oilOld.id)) + (await onHand(w.dc.id, w.oilNew.id))).toBe(dcBefore - 8); // not taken twice
    const shipped = (await db.stockOrderLine.findUniqueOrThrow({ where: { id: line.id } })).shipped as { batchId: string; qty: number }[];
    expect(shipped.reduce((s, b) => s + b.qty, 0)).toBe(8);
    await expect(actOnStockOrder(po.id, "ship", actor())).rejects.toThrow(/Can't ship/);
  });

  it("finishes receiving without booking a batch in twice", async () => {
    await putStock(db, { storeId: w.dc.id, variantId: w.oilV.id, batchId: w.oilOld.id, qty: 5, unitCostCents: 17_000, type: "RECEIVE" }); // two lots to ship from
    const { po, line } = await order();
    await actOnStockOrder(po.id, "ship", actor());
    const [first, second] = (await db.stockOrderLine.findUniqueOrThrow({ where: { id: line.id } })).shipped as { batchId: string; qty: number }[];
    expect(second).toBeDefined(); // two lots, so the run can stop between them
    const before = [await onHand(w.store.id, first.batchId), await onHand(w.store.id, second.batchId)];
    // The run that stopped: order claimed, the first lot booked in.
    await db.stockOrder.update({ where: { id: po.id }, data: { status: "RECEIVED" } });
    await putStock(db, { id: `recv-${po.id}-${line.id}-${first.batchId}`, storeId: w.store.id, variantId: w.oilV.id, batchId: first.batchId, qty: first.qty, unitCostCents: line.unitCostCents, type: "TRANSFER_IN", stockOrderId: po.id });

    const done = await actOnStockOrder(po.id, "receive", actor());
    expect(done.receivedAt).not.toBeNull();
    expect([await onHand(w.store.id, first.batchId), await onHand(w.store.id, second.batchId)]).toEqual([before[0] + first.qty, before[1] + second.qty]);
    expect((await db.stockOrderLine.findUniqueOrThrow({ where: { id: line.id } })).receivedQty).toBe(8);
    expect(await db.supplierInvoice.count({ where: { stockOrderId: po.id } })).toBe(1);
    await expect(actOnStockOrder(po.id, "receive", actor())).rejects.toThrow(/Can't receive/);
  });
});

it("a stock take approved again posts only the lines the first run did not reach", async () => {
  const st = await startStockTake(w.store.id, "coffee-drinks", true, w.manager.id, "ST-RESUME");
  const lines = await db.stockTakeLine.findMany({ where: { stockTakeId: st.id }, orderBy: { id: "asc" } });
  await recordCounts(w.store.id, st.id, lines.map((l) => ({ lineId: l.id, qty: l.expectedQty - 1 })));
  await tx((t) => approveStockTake(t, st.id, w.manager.id));
  const after = await Promise.all(lines.map((l) => onHand(w.store.id, l.batchId)));
  expect(await db.stockMovement.count({ where: { stockTakeId: st.id } })).toBe(lines.length);
  // As if it stopped after moving the first line's stock, before marking it, and never reached the second.
  await db.stockTakeLine.updateMany({ where: { stockTakeId: st.id }, data: { varianceQty: null } });
  await db.stockMovement.deleteMany({ where: { id: `take-${lines[1].id}` } });
  await db.stockLevel.updateMany({ where: { storeId: w.store.id, batchId: lines[1].batchId }, data: { onHand: { increment: 1 } } });

  await tx((t) => approveStockTake(t, st.id, w.manager.id));
  expect(await Promise.all(lines.map((l) => onHand(w.store.id, l.batchId)))).toEqual(after);
  expect(await db.stockMovement.count({ where: { stockTakeId: st.id } })).toBe(lines.length);
  expect(await db.stockTakeLine.count({ where: { stockTakeId: st.id, varianceQty: -1 } })).toBe(lines.length);
  await expect(tx((t) => approveStockTake(t, st.id, w.manager.id))).rejects.toThrow("already closed");
});

it("held commission released twice at once is paid once", async () => {
  const line = { userId: w.budtender.id, name: "Ben", salesCents: 10_000, refundsCents: 0, commissionCents: 500, held: true };
  await db.commissionRun.create({ data: { storeId: w.store.id, month: "2026-01", totalCents: 0, lines: [line], approvedById: w.manager.id } });
  const both = await Promise.allSettled([1, 2].map(() => releaseHeld(w.store.id, "2026-01", w.budtender.id, { ...actor(), id: w.manager.id })));
  expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect((await db.commissionRun.findFirstOrThrow({ where: { month: "2026-01" } })).totalCents).toBe(500);
});

it("a campaign cut off midway carries on after the last member reached", async () => {
  const at = new Date("2026-10-06T10:00:00+02:00"); // a Tuesday morning, inside the send window
  await db.customer.updateMany({ data: { consentSms: true } });
  const members = await db.customer.findMany({ orderBy: { id: "asc" } });
  const c = await db.campaign.create({ data: { name: "Oils", channel: "SMS", segment: "ALL", message: "Hi {{firstName}}, new oils are in store.", status: "SCHEDULED", sentAt: at, scheduledAt: new Date(at.getTime() + 60_000) } });
  await db.messageLog.create({ data: { campaignId: c.id, customerId: members[0].id, to: members[0].phone, channel: "SMS", kind: "MARKETING", status: "SENT", body: "Hi" } });
  await expect(sendCampaign(c.id, actor(), at)).rejects.toThrow(/being sent/); // the first run may still be going
  await db.campaign.update({ where: { id: c.id }, data: { scheduledAt: new Date(at.getTime() - 60_000) } });

  const r = await sendCampaign(c.id, actor(), at);
  expect(r).toMatchObject({ audience: members.length, sent: members.length });
  const got = await db.messageLog.groupBy({ by: ["customerId"], where: { campaignId: c.id }, _count: true });
  expect(got.map((g) => g._count)).toEqual(members.map(() => 1)); // everyone once
  expect(await db.campaign.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({ status: "SENT", sentCount: members.length });
  await expect(sendCampaign(c.id, actor(), at)).rejects.toThrow(/already been sent/);
});

it("the recall trace reaches a member who bought before the item's opening batch existed", async () => {
  const coffee = await db.variant.findUniqueOrThrow({ where: { id: w.coffeeV.id } });
  const bare = await db.variant.create({ data: { productId: coffee.productId, sku: "TRACE-1", name: "Trace", priceCents: 20_000, wholesaleCents: 9_000, costCents: 5_000 } });
  await db.storeVariant.create({ data: { storeId: w.store.id, variantId: bare.id } });
  const price = (await quote({ storeId: w.store.id, channel: "POS", items: [{ variantId: bare.id, qty: 1 }], customerId: w.walkIn.id })).totalCents;
  await postPosSale(
    { id: randomUUID(), number: "TR-1", customerId: w.walkIn.id, lines: [{ variantId: bare.id, qty: 1 }], payments: [{ method: "CASH", amountCents: price }], ageCheck: "ID_SIGHTED", memberScanned: true },
    { storeId: w.store.id, deviceId: w.device.id, staffId: w.budtender.id, staffName: "T" },
  );
  const batch = await db.batch.update({ where: { code: `OPEN-${w.store.code}-TRACE-1` }, data: { packedAt: new Date(Date.now() + 3_600_000) } }); // made after the sale
  expect((await affectedCustomers(batch)).map((c) => c.id)).toEqual([w.walkIn.id]);
  expect(await traceSummary(batch, null)).toMatchObject({ sales: 1, customers: 1, units: 1 });
});
