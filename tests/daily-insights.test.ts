// The daily report's points: what changed and why from stored figures only, and what needs attention from the same
// figures the report prints, most serious first. Nothing is compared without a full earlier period or on a few sales.
import { expect, it } from "vitest";
import { scopeOf, shiftDay, type StatRow } from "@/lib/daily-analytics";
import { attentionInsights, coverDays, insightLine, leadInsights, movers, storeInsights, type Facts, type ProductStat } from "@/lib/daily-insights";

const day = "2026-12-05"; // a Saturday
const row = (storeId: string, d: string, grossCents: number, sales = 10): StatRow => ({ storeId, day: d, sales, refunds: 0, units: sales * 2, grossCents, vatCents: Math.round((grossCents * 15) / 115), costCents: Math.round(grossCents * 0.4), discountCents: 0, members: sales / 2, cardCents: grossCents, cashCents: 0, otherCents: 0 });
// Two stores trading since October: Bluff steady at R1,000 a day, Hilton R2,000 a day but R1,000 on the day reported.
const days = Array.from({ length: 70 }, (_, i) => shiftDay(day, -i));
const rows = [...days.map((d) => row("b", d, 100_000)), ...days.map((d) => row("h", d, d === day ? 100_000 : 200_000, d === day ? 10 : 20))];
const bluff = scopeOf("b", "Bluff", rows.filter((r) => r.storeId === "b"), day), hilton = scopeOf("h", "Hilton", rows.filter((r) => r.storeId === "h"), day);
const all = scopeOf("all", "All stores", rows, day);
const wholesale = scopeOf("w", "Wholesale", [], day);
const item = (name: string, o: Partial<ProductStat>): ProductStat => ({ id: name, name, category: "CBD", units: 10, cents: 100_000, costCents: 50_000, prevUnits: 10, prevCents: 100_000, dayUnits: 2, dayCents: 20_000, lwUnits: 2, lwCents: 20_000, ...o });
const clear: Facts = {
  products: [item("Calm CBD Oil, 30ml", { cents: 300_000, prevCents: 200_000, dayCents: 10_000, lwCents: 60_000, dayUnits: 1, lwUnits: 6 }), item("Rest CBD Oil, 30ml", { cents: 90_000, prevCents: 120_000 })],
  storeProducts: {},
  categories: [],
  categoryDaily: [],
  stock: { retailValueCents: 0, dcValueCents: 0, lowCover: [], lowCoverCount: 0, out: [], outCount: 0, expiring: [], expiringCents: 0, expiredCents: 0, byStore: [] },
  storeRisks: {},
  online: { placed: 3, placedCents: 120_000, collected: 2, waiting: 4, late: 0, delivering: 0, byStore: {} },
  trade: { orders: 0, ordersCents: 0, waiting: 0, waitingCents: 0, unpaid: 0, unpaidCents: 0, owedCents: 0, overdueCents: 0, overdue60Cents: 0, overdueAccounts: 0, dueSoonCents: 0, transfersOpen: 0, transfersOpenCents: 0, inTransit: 0, inTransitCents: 0, received: 0 },
  exceptions: [],
  alerts: [],
  members: { total: 100, verified: 90, newDay: 3, new7: 20, newPrev7: 14, appMembers: 0, joined: [], bySource: [] },
};
// The same network on a bad day for stock and money: what the busy demo showed with "Nothing needs attention" beside it.
const troubled: Facts = {
  ...clear,
  stock: {
    ...clear.stock,
    lowCover: [{ storeId: "h", store: "Hilton", name: "Calm CBD Oil, 30ml", onHand: 6, sold14: 28 }], lowCoverCount: 400,
    out: [{ storeId: "b", store: "Bluff", name: "Hemp Hand Cream, 75ml", onHand: 0, sold14: 36 }], outCount: 28,
    expiring: [{ store: "Midrand DC", name: "Sunset Kush Minis", units: 10, valueCents: 24_014_700, expires: "2026-12-18", expired: false }], expiringCents: 192_325_400,
  },
  trade: { ...clear.trade, owedCents: 2_000_000, overdueCents: 1_636_300, overdue60Cents: 1_529_100, overdueAccounts: 1 },
  online: { ...clear.online, late: 1 },
  exceptions: [{ storeId: "h", store: "Hilton", refunds: 1, refundCents: -5_000, discountCents: 0, salesCents: 0, cashVarianceCents: -2_000, shifts: 2, shortShifts: 1, alertsNew: 0, alertsOpen: 0, alertCents: 0 }],
  alerts: [{ label: "Cash", newDay: 0, open: 10, cents: 1_384_000 }, { label: "Stock", newDay: 0, open: 5, cents: 391_400 }],
};

it("leads with a short bold point and one or two short sentences, the day first", () => {
  const lead = leadInsights({ day, all, stores: [bluff, hilton], wholesale, facts: clear });
  expect(lead[0]).toEqual({ head: "Sales down 33% on last Saturday", text: "R2,000 from 20 sales, against R3,000 from 30 sales. Most of the drop was at Hilton (−R1,000); Calm CBD Oil, 30ml lost most (−R500 ex VAT)." });
  expect(lead[1].head).toBe("Dec so far: R14,000, down 7% on the same days last month");
  expect(lead[2]).toEqual({ head: "Best seller: Calm CBD Oil, 30ml", text: "10 units for R3,000 ex VAT in 7 days, 83% margin." });
  expect(lead[3]).toEqual({ head: "Biggest movers on the week before", text: "Calm CBD Oil, 30ml rose most (+R1,000). Rest CBD Oil, 30ml fell most (−R300)." });
  expect(insightLine(lead[4])).toBe("50% of sales with a member's card. 3 members joined on the day, 20 in 7 days against 14 the 7 before.");
  expect(insightLine(lead[5])).toBe("3 click and collect orders placed. 2 collected and 4 waiting.");
  // Every point: a lead and at most two sentences.
  for (const l of lead) expect(l.text.split(/\. (?=[A-Z0-9])/).length).toBeLessThanOrEqual(2);
  expect(lead.some((l) => /wholesale/i.test(l.head))).toBe(false); // no wholesale trading, no point
  for (const l of lead) expect(insightLine(l)).not.toMatch(/the other way|moved most and/);
});

it("gives no percentage on a handful of sales or without a full earlier period", () => {
  const young = ["2026-12-24", "2026-12-26", "2026-12-28"].flatMap((d) => [row("b", d, 260_000, 6), row("h", d, 140_000, 4)]);
  const a = scopeOf("all", "All stores", young, "2026-12-28");
  const lead = leadInsights({ day: "2026-12-28", all: a, stores: [], wholesale, facts: { ...clear, products: [] } });
  expect(lead[0]).toEqual({ head: "R4,000 from 10 sales on Mon 28 Dec", text: "Average basket R400." });
  expect(lead[1].head).toBe("Dec so far: R12,000 since trading began on 24 Dec");
  expect(lead.map(insightLine).join(" ")).not.toMatch(/(up|down) \d+%/);
  // Three sales a day: no change for the day, even against a full earlier one; the week and months have enough.
  const few = scopeOf("s", "Raisethorpe", days.map((d) => row("r", d, 50_000, 3)), day);
  expect(few.periods.map((p) => p.changePct)).toEqual([null, 0, 0, -3]); // October has a day more than November
});

it("says what needs attention from the figures it prints, most serious first, and nothing only when all are clear", () => {
  expect(attentionInsights(clear)).toEqual([]);
  const heads = attentionInsights(troubled).map((i) => i.head);
  expect(heads).toEqual([
    "Cash short by R20 at cash-up",
    "15 loss alerts open, R17,754 at risk",
    "28 selling items out of stock",
    "R16,363 overdue on wholesale accounts",
    "1 click and collect order past the pick-up time",
    "400 selling items under 7 days of stock",
    "R1,923,254 of stock expires within 60 days",
  ]);
  // The tills' own points slot in by rank: a shift never cashed up comes before stock.
  const withShift = attentionInsights(troubled, [{ rank: 3, head: "Shifts never cashed up: Bluff (opened Sun 6 Dec)", text: "" }]).map((i) => i.head);
  expect(withShift.indexOf("Shifts never cashed up: Bluff (opened Sun 6 Dec)")).toBe(2);
});

it("gives each store its own reading against the network", () => {
  const notes = storeInsights({ day, store: hilton, all, stores: 2, products: [], exceptions: troubled.exceptions[0], online: { waiting: 2, late: 0 } });
  expect(notes[0]).toMatchObject({ figures: true, head: "Down 50% on last Saturday", text: "R1,000 from 10 sales, against R2,000 from 20 sales." });
  expect(notes.at(-1)).toEqual({ head: "On the day", text: "1 refund (R50); cash-up short by R20; 2 click and collect waiting." });
});

it("ranks movers and works out cover", () => {
  const m = movers([{ cents: 5, prevCents: 1 }, { cents: 1, prevCents: 9 }, { cents: 3, prevCents: 3 }]);
  expect(m.up).toEqual([{ cents: 5, prevCents: 1 }]);
  expect(m.down).toEqual([{ cents: 1, prevCents: 9 }]);
  expect(coverDays(6, 28)).toBe(3);
  expect(coverDays(5, 0)).toBeNull();
});
