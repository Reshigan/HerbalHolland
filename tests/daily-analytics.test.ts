// The daily report's comparatives: each period against the one before it, and no change shown without a full earlier period.
import { expect, it } from "vitest";
import { scopeOf, shiftDay, trendInsights, type StatRow } from "@/lib/daily-analytics";

const row = (day: string, grossCents: number, sales = 10): StatRow => ({ storeId: "s", day, sales, refunds: 0, units: sales * 2, grossCents, vatCents: Math.round((grossCents * 15) / 115), costCents: Math.round(grossCents * 0.4), discountCents: 0, members: sales / 2, cardCents: grossCents, cashCents: 0, otherCents: 0 });

it("sets the day, the week, the month so far and the last month against the period before", () => {
  const day = "2026-12-28";
  // R1,000 a day from 1 Oct, R2,000 a day in the last 7 days.
  const rows = Array.from({ length: 89 }, (_, i) => shiftDay(day, -i)).filter((d) => d >= "2026-10-01").map((d) => row(d, d > "2026-12-21" ? 200_000 : 100_000));
  const s = scopeOf("s", "Hillcrest", rows, day);
  const p = Object.fromEntries(s.periods.map((x) => [x.key, x]));
  expect(p.day).toMatchObject({ changePct: 100, cur: { cents: 200_000, basketCents: 20_000, unitsPerSale: 2, memberPct: 50 }, prev: { cents: 100_000 } });
  expect(p.week).toMatchObject({ changePct: 100, cur: { cents: 1_400_000 }, prev: { cents: 700_000 } });
  expect(p.mtd).toMatchObject({ label: "Dec so far", against: "1 Nov to 28 Nov", cur: { cents: 3_500_000 }, prev: { cents: 2_800_000 }, changePct: 25 });
  expect(p.month).toMatchObject({ label: "Nov 2026", against: "Oct 2026", cur: { cents: 3_000_000 }, prev: { cents: 3_100_000 }, changePct: -3 });
  expect(p.month.cur.marginPct).toBe(54); // (net - cost) / net, net = gross less 15% VAT
  expect(s.months.map((m) => m.label)).toEqual(["Oct", "Nov", "Dec"]);
  expect(s.months[2]).toMatchObject({ cents: 3_500_000, partial: true });
  expect(s.daily).toHaveLength(35);
  expect(s.daily[34]).toMatchObject({ day, cents: 200_000, avg7: 200_000 });
  expect(trendInsights(s, [s])[0]).toBe("Hillcrest: the last 7 days are up 100% on the 7 days before (R14,000 against R7,000).");
});

it("shows no change against a period the store was not trading for the whole of", () => {
  const day = "2026-12-28";
  const rows = Array.from({ length: 40 }, (_, i) => row(shiftDay(day, -i), 100_000)); // trading from 19 Nov
  const p = Object.fromEntries(scopeOf("s", "Hilton", rows, day).periods.map((x) => [x.key, x]));
  expect(p.week.changePct).toBe(0);
  expect(p.mtd.changePct).toBeNull();
  expect(p.month.changePct).toBeNull();
});
