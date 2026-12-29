// The daily report's sentences: what changed and why, from stored figures only, most useful first.
import { expect, it } from "vitest";
import { scopeOf, shiftDay, type StatRow } from "@/lib/daily-analytics";
import { coverDays, leadInsights, movers, storeInsights, type Facts, type ProductStat } from "@/lib/daily-insights";

const day = "2026-12-05"; // a Saturday
const row = (storeId: string, d: string, grossCents: number, sales = 10): StatRow => ({ storeId, day: d, sales, refunds: 0, units: sales * 2, grossCents, vatCents: Math.round((grossCents * 15) / 115), costCents: Math.round(grossCents * 0.4), discountCents: 0, members: sales / 2, cardCents: grossCents, cashCents: 0, otherCents: 0 });
// Two stores trading since October: Bluff steady at R1,000 a day, Hilton R2,000 a day but R1,000 on the day reported.
const days = Array.from({ length: 70 }, (_, i) => shiftDay(day, -i));
const rows = [...days.map((d) => row("b", d, 100_000)), ...days.map((d) => row("h", d, d === day ? 100_000 : 200_000, d === day ? 5 : 10))];
const bluff = scopeOf("b", "Bluff", rows.filter((r) => r.storeId === "b"), day), hilton = scopeOf("h", "Hilton", rows.filter((r) => r.storeId === "h"), day);
const all = scopeOf("all", "All stores", rows, day);
const wholesale = scopeOf("w", "Wholesale", [], day);
const item = (name: string, o: Partial<ProductStat>): ProductStat => ({ id: name, name, category: "CBD", units: 10, cents: 100_000, costCents: 50_000, prevUnits: 10, prevCents: 100_000, dayUnits: 2, dayCents: 20_000, lwUnits: 2, lwCents: 20_000, ...o });
const facts: Facts = {
  products: [item("Calm CBD Oil, 30ml", { cents: 300_000, prevCents: 200_000, dayCents: 10_000, lwCents: 60_000, dayUnits: 1, lwUnits: 6 }), item("Rest CBD Oil, 30ml", { cents: 90_000, prevCents: 120_000 })],
  storeProducts: {},
  categories: [],
  stock: { retailValueCents: 0, dcValueCents: 0, lowCover: [{ storeId: "h", store: "Hilton", name: "Calm CBD Oil, 30ml", onHand: 6, sold14: 28 }], lowCoverCount: 1, out: [], outCount: 0, expiring: [], expiringCents: 50_000, expiredCents: 0, byStore: [] },
  storeRisks: {},
  online: { placed: 3, placedCents: 120_000, collected: 2, waiting: 4, late: 1, delivering: 0, byStore: {} },
  trade: { orders: 0, ordersCents: 0, waiting: 0, waitingCents: 0, unpaid: 0, unpaidCents: 0, owedCents: 0, overdueCents: 0, overdue60Cents: 0, overdueAccounts: 0, dueSoonCents: 0, transfersOpen: 0, transfersOpenCents: 0, inTransit: 0, inTransitCents: 0, received: 0 },
  exceptions: [{ storeId: "h", store: "Hilton", refunds: 1, refundCents: -5_000, discountCents: 0, salesCents: 0, cashVarianceCents: -2_000, shifts: 1, shortShifts: 1, alertsNew: 0, alertsOpen: 0, alertCents: 0 }],
  alerts: [],
  members: { total: 100, verified: 90, newDay: 3, new7: 20, newPrev7: 14, appMembers: 0, joined: [], bySource: [] },
};

it("leads with the day against the same weekday, the store that moved it and the item", () => {
  const lead = leadInsights({ day, all, stores: [bluff, hilton], wholesale, facts });
  expect(lead[0]).toBe(
    "Retail sales on Sat 5 Dec were R2,000, down 33% on Sat 28 Nov (−R1,000). It came from fewer sales: 15 sales at R133 on average, against 20 at R150. Hilton (−R1,000) accounts for 100% of the drop; by item, Calm CBD Oil, 30ml (−R500 ex VAT, 1 sold against 6) moved most.",
  );
  expect(lead[1]).toBe("Dec so far stands at R14,000, down 7% on 1 Nov to 5 Nov (R15,000); the last 7 days are down 5% on the 7 before. Gross margin was 54% on the day (54% a week earlier) and 54% for the month, R6,574 gross profit ex VAT.");
  expect(lead[2]).toBe("Best seller over 7 days: Calm CBD Oil, 30ml, 10 units for R3,000 ex VAT at 83% margin. Biggest riser Calm CBD Oil, 30ml (+R1,000, +50%); biggest faller Rest CBD Oil, 30ml (−R300, −25%).");
  expect(lead[3]).toBe("50% of sales had a member's card; 3 members joined (20 in 7 days against 14 the week before). Click and collect: 3 placed for R1,200, 2 collected, 4 waiting, 1 past the pick-up time.");
  expect(lead.find((l) => l.includes("under 7 days"))).toBe("1 item at stores has under 7 days of stock at the current rate, led by Calm CBD Oil, 30ml at Hilton (6 left, selling 2 a day); R500 expires within 60 days.");
  expect(lead.at(-1)).toBe("Exceptions: 1 refund for R50; cash-ups short by R20 in total (1 shift short).");
  expect(lead.some((l) => /wholesale/i.test(l))).toBe(false); // no wholesale trading, no sentence
  expect(lead.length).toBeLessThanOrEqual(8);
});

it("gives each store its own reading against the network", () => {
  const notes = storeInsights({ day, store: hilton, all, products: [], exceptions: facts.exceptions[0], online: { waiting: 2, late: 0 } });
  expect(notes[0]).toBe("Sat 5 Dec: R1,000, down 50% on the same day last week (−R1,000). It came from fewer sales: 5 sales at R200 on average, against 10 at R200.");
  expect(notes.at(-1)).toBe("On the day: 1 refund (R50); cash-ups short by R20; 2 click and collect orders waiting.");
});

it("ranks movers and works out cover", () => {
  const m = movers([{ cents: 5, prevCents: 1 }, { cents: 1, prevCents: 9 }, { cents: 3, prevCents: 3 }]);
  expect(m.up).toEqual([{ cents: 5, prevCents: 1 }]);
  expect(m.down).toEqual([{ cents: 1, prevCents: 9 }]);
  expect(coverDays(6, 28)).toBe(3);
  expect(coverDays(5, 0)).toBeNull();
});
