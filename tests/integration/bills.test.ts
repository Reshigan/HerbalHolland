// Monthly store bills booked by the nightly job, and petty cash from the till in the store's and HQ's financials.
import { beforeAll, describe, expect, it } from "vitest";

import { db } from "@/server/db";
import { bookRepeatingBills, nextDue } from "@/server/bills";
import { expensesFor, profitAndLoss } from "@/server/finance";
import { processLedgerQueue } from "@/server/ledger/core";
import { cashMovement } from "@/server/pos/shift";
import type { PosStaff } from "@/server/pos/http";
import { dayKey } from "@/lib/format";
import { buildWorld, resetDb, type World } from "./world";

let w: World;
const noon = (day: string) => new Date(`${day}T12:00:00+02:00`);
const bill = (day: string, description: string) =>
  db.expense.create({ data: { storeId: w.store.id, date: noon(day), category: "RENT", description, supplier: "Landlord", amountCents: 115_000, vatCents: 15_000, repeats: true } });
const booked = async (description: string) =>
  (await db.expense.findMany({ where: { description }, orderBy: { date: "asc" } })).map((e) => [dayKey(e.date), e.repeats] as const);

beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
});

describe("repeating bills", () => {
  it("keeps the day of the month, clamped to a shorter month", () => {
    expect(nextDue("2026-01-31")).toBe("2026-02-28");
    expect(nextDue("2026-02-28", 31)).toBe("2026-03-31");
    expect(nextDue("2026-12-05")).toBe("2027-01-05");
  });

  it("catches up missed months once, moves the flag to the latest and posts each to the ledger", async () => {
    await bill("2026-01-31", "Shop rent");
    // 02:00 SAST on the day it falls due is still the day before in UTC.
    const night = new Date("2026-03-31T02:00:00+02:00");
    expect(await bookRepeatingBills(new Date("2026-02-27T02:00:00+02:00"))).toEqual({ booked: 0, failed: 0 });
    const runs = await Promise.all([bookRepeatingBills(night), bookRepeatingBills(night)]);
    expect(runs.map((r) => r.failed)).toEqual([0, 0]);
    expect(await bookRepeatingBills(night)).toEqual({ booked: 0, failed: 0 });
    expect(await booked("Shop rent")).toEqual([["2026-01-31", false], ["2026-02-28", false], ["2026-03-31", true]]);

    await processLedgerQueue();
    const copies = await db.expense.findMany({ where: { description: "Shop rent", id: { startsWith: "bill_" } } });
    for (const e of copies) {
      expect(e).toMatchObject({ category: "RENT", supplier: "Landlord", amountCents: 115_000, vatCents: 15_000, paidFromCash: false });
      expect(await db.journal.count({ where: { source: "expense", sourceId: e.id } })).toBe(1);
      expect(await db.auditLog.count({ where: { action: "expense.repeat", entityId: e.id } })).toBe(1);
    }

    // A run a month later carries on from the 31st; removing the latest stops the bill.
    expect(await bookRepeatingBills(noon("2026-04-30"))).toEqual({ booked: 1, failed: 0 });
    await db.expense.deleteMany({ where: { description: "Shop rent", repeats: true } });
    expect(await bookRepeatingBills(noon("2026-08-31"))).toEqual({ booked: 0, failed: 0 });
  });
});

it("petty cash posts once and counts in the store's and HQ's running costs", async () => {
  const shift = await db.shift.create({ data: { storeId: w.store.id, deviceId: w.device.id, openedById: w.manager.id, openingFloatCents: 50_000 } });
  const pos = {
    user: await db.user.findUniqueOrThrow({ where: { id: w.manager.id } }),
    device: await db.device.findUniqueOrThrow({ where: { id: w.device.id }, include: { store: true } }),
  } as unknown as PosStaff;
  const { expenseId } = await cashMovement(pos, shift.id, "PAID_OUT", 4_500, "Prepaid electricity", "ELECTRICITY");
  await processLedgerQueue();
  await processLedgerQueue();
  expect(await db.journal.count({ where: { source: "expense", sourceId: expenseId! } })).toBe(1);

  const e = await db.expense.findUniqueOrThrow({ where: { id: expenseId! } });
  const day = { start: new Date(e.date.getTime() - 1000), end: new Date(e.date.getTime() + 1000) } as Parameters<typeof expensesFor>[1];
  expect(await expensesFor([w.store.id], day)).toEqual([{ category: "ELECTRICITY", amountCents: 4_500, vatCents: 0 }]);
  expect((await profitAndLoss([w.store.id], day)).expenses).toEqual([expect.objectContaining({ category: "ELECTRICITY", exVatCents: 4_500 })]);
});
