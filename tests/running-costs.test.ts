import { describe, expect, it } from "vitest";
import { scopeOf, type StatRow } from "@/lib/daily-analytics";
import { costInsight, runningCosts, storeCostInsights, type CostRow } from "@/lib/running-costs";

const sale = (storeId: string, day: string, cents: number, cost: number): StatRow => ({ storeId, day, sales: 1, refunds: 0, units: 1, grossCents: cents, vatCents: 0, costCents: cost, discountCents: 0, members: 0, cardCents: cents, cashCents: 0, otherCents: 0 });
const bill = (id: string, day: string, netCents: number, repeats = true, storeId = "hil"): CostRow => ({ id, storeId, day, category: "RENT", netCents, repeats });
const stores = [{ id: "hil", name: "Hillcrest" }, { id: "hlt", name: "Hilton" }];
const run = (day: string, rows: CostRow[], sales: StatRow[]) => runningCosts({ day, rows, stores, cash: sales.map((s) => ({ storeId: s.storeId, day: s.day, inCents: s.cardCents, stockCents: s.costCents })), scopes: [scopeOf("hil", "Hillcrest", sales.filter((s) => s.storeId === "hil"), day)], all: scopeOf("all", "All stores", sales, day) });

describe("running costs", () => {
  it("is nothing without a monthly bill", () => {
    expect(run("2027-01-10", [bill("x", "2027-01-05", 500, false)], [])).toBeNull();
  });

  it("before the first bill falls due: the need a day, and no cost counted", () => {
    const c = run("2026-12-30", [bill("rent", "2027-01-01", 3_100_000)], [sale("hil", "2026-12-30", 100_000, 50_000)])!;
    expect(c.total).toMatchObject({ monthlyCents: 3_100_000, starts: "2027-01-01", costCents: 0, needCents: 200_000, dayCents: 100_000 });
    expect(c.missing).toEqual(["Hilton"]);
    expect(costInsight(c, "2026-12-30").head).toBe("Fixed costs of R31,000 a month start on 1 Jan");
  });

  it("spreads a bill over the month and adds one-off expenses in full", () => {
    const c = run("2027-01-10", [bill("rent", "2027-01-01", 3_100_000), bill("tap", "2027-01-04", 20_000, false), bill("late", "2027-01-11", 9_000, false)], [sale("hil", "2027-01-10", 100_000, 50_000)])!;
    expect(c.stores[0]).toMatchObject({ costCents: 1_020_000, profitCents: 50_000, resultCents: -970_000, starts: null });
    // Cash: R1,000 in, R500 of it for stock; ten days of R1,000 fixed costs have gone by, and R30,500 is left to cover at 50% in 21 days.
    expect(c.stores[0].cash).toEqual({ dayInCents: 100_000, dayLeftCents: 50_000, inCents: 100_000, stockCents: 50_000, leftCents: 50_000, coveredPct: 1, aheadCents: -950_000, restNeedCents: 290_476 });
    expect(c.cashDaily.at(-1)).toEqual({ day: "2027-01-10", leftCents: 50_000, fixedCents: 1_000_000 });
    expect(costInsight(c, "2027-01-10").head).toBe("Cash has covered 1% of the month's fixed costs, R9,500 behind the pace");
    expect(storeCostInsights(c, "2027-01-10").map((p) => p.head)).toEqual(["Hillcrest: cash has covered 1% of the month's fixed costs, R9,500 behind the pace"]);
  });

  it("counts a bill once when the next month's copy is booked before the report runs", () => {
    // The report for 31 January goes out on 1 February, after the nightly bot moved the flag to February's copy.
    const c = run("2027-01-31", [bill("rent", "2027-01-01", 3_100_000, false), bill("bill_01_rent_2027-02", "2027-02-01", 3_100_000)], [])!;
    expect(c.total).toMatchObject({ costCents: 3_100_000, monthlyCents: 3_100_000, starts: null, needCents: null });
  });

  it("leaves the cash of a store without bills out of the total", () => {
    const c = run("2027-01-10", [bill("rent", "2027-01-01", 3_100_000)], [sale("hil", "2027-01-10", 100_000, 50_000), sale("hlt", "2027-01-10", 9_000_000, 1_000_000)])!;
    expect(c.total.cash).toMatchObject({ inCents: 100_000, leftCents: 50_000, coveredPct: 1 });
    expect(c.total).toMatchObject({ profitCents: 50_000, dayCents: 100_000 });
    expect(c.cashDaily.at(-1)!.leftCents).toBe(50_000);
  });
});
