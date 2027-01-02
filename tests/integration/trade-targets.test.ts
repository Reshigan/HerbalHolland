// Monthly wholesale targets: what counts as a month's sales, which target holds for it, and each account's own.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { accountMonth, channelMonths, setTradeTarget, wholesaleByMonth } from "@/server/trade/targets";
import { buildWorld, resetDb, type World } from "./world";

let w: World;
const hq = { type: "USER" as const, id: "hq-1", name: "HQ Trade" };
const ids: string[] = [];
let n = 0;

const account = async (name: string, approvedAt: string | null) => {
  const a = await db.tradeAccount.create({ data: { number: `TA-T${++n}`, name, legalName: name, email: `${n}@shop.example`, addressLine: "1 Main Rd", city: "Durban", province: "KZN", postalCode: "4001", status: "APPROVED", approvedAt: approvedAt ? new Date(approvedAt) : null } });
  ids.push(a.id);
  return a.id;
};
const order = (tradeAccountId: string, at: string, subtotalCents: number, more: { status?: "CANCELLED" | "SHIPPED"; saleId?: string } = {}) =>
  db.tradeOrder.create({ data: { number: `TO-T${++n}`, tradeAccountId, storeId: w.dc.id, payMethod: "EFT", subtotalCents, vatCents: 0, totalCents: subtotalCents, events: [], status: "PLACED", createdAt: new Date(at), ...more } });
const sale = (tradeAccountId: string, at: string, totalCents: number, vatCents: number, kind: "SALE" | "REFUND" = "SALE") =>
  db.sale.create({ data: { id: `target-sale-${++n}`, number: `S-T${n}`, costCents: 0, storeId: w.store.id, channel: "WHOLESALE", kind, tradeAccountId, subtotalCents: totalCents, totalCents, vatCents, createdAt: new Date(at) } });

beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  const [a, b] = [await account("Shop A", "2026-12-05T08:00:00Z"), await account("Shop B", "2026-12-31T22:30:00Z")]; // B: 1 January in South Africa
  await order(a, "2026-12-10T08:00:00Z", 10_000);
  await order(a, "2026-12-31T21:59:00Z", 20_000); // 23:59 on 31 December
  await order(a, "2026-12-31T22:01:00Z", 40_000); // 00:01 on 1 January
  await order(a, "2027-01-02T08:00:00Z", 99_000, { status: "CANCELLED" });
  const shipped = await sale(b, "2027-01-03T08:00:00Z", 57_500, 7_500);
  await order(b, "2027-01-02T08:00:00Z", 50_000, { status: "SHIPPED", saleId: shipped.id }); // its invoice is not counted again
  await sale(b, "2027-01-04T08:00:00Z", 11_500, 1_500); // from a rep's own stock or a till: no order
  await sale(b, "2027-01-05T08:00:00Z", -11_500, -1_500, "REFUND");
});
afterAll(() => db.$disconnect());

describe("Wholesale targets", () => {
  it("counts a month in South African time: orders once, sales without an order, no cancellations or credits", async () => {
    const rows = await wholesaleByMonth("2026-12", "2027-01");
    const of = (m: string, id: string) => rows.find((r) => r.month === m && r.accountId === id);
    expect(of("2026-12", ids[0])).toMatchObject({ cents: 30_000, orders: 2 });
    expect(of("2027-01", ids[0])).toMatchObject({ cents: 40_000, orders: 1 });
    expect(of("2027-01", ids[1])).toMatchObject({ cents: 60_000, orders: 2 });
    expect(rows).toHaveLength(3);
  });

  it("measures each month against the target that held then, and audits the change", async () => {
    await setTradeTarget(hq, "2026-12", null, { salesCents: 100_000, orders: 5 });
    await setTradeTarget(hq, "2027-01", null, { salesCents: 200_000, newAccounts: 3 });
    await setTradeTarget(hq, "2027-01", null, { salesCents: 250_000, newAccounts: 3 }); // saved again: one row
    expect(await db.tradeTarget.count()).toBe(2);
    const [jan, dec, nov] = await channelMonths("2027-01", 3);
    expect(jan).toMatchObject({ month: "2027-01", salesCents: 100_000, orders: 3, newAccounts: 1, target: { salesCents: 250_000, orders: 0, newAccounts: 3 } });
    expect(dec).toMatchObject({ month: "2026-12", salesCents: 30_000, newAccounts: 1, target: { salesCents: 100_000, orders: 5 } });
    expect(nov).toMatchObject({ salesCents: 0, target: { salesCents: 0 } });
    expect(await db.auditLog.count({ where: { action: "trade.target" } })).toBe(3);
  });

  it("keeps an account's target apart from the channel's, and 0 ends it", async () => {
    await setTradeTarget(hq, "2027-01", ids[0], { salesCents: 80_000 });
    await setTradeTarget(hq, "2027-03", ids[0], { salesCents: 0 });
    expect((await accountMonth(ids, "2027-01")).get(ids[0])).toEqual({ salesCents: 40_000, orders: 1, targetCents: 80_000 });
    expect((await accountMonth(ids, "2027-01")).get(ids[1])).toEqual({ salesCents: 60_000, orders: 2, targetCents: 0 });
    expect([(await accountMonth(ids, "2027-02")).get(ids[0])!.targetCents, (await accountMonth(ids, "2027-03")).get(ids[0])!.targetCents]).toEqual([80_000, 0]);
    expect((await channelMonths("2027-01"))[0].target.salesCents).toBe(250_000);
    expect((await accountMonth([], "2027-01")).size).toBe(0);
  });
});
