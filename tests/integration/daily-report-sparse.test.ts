// The daily report on a network in its first week (tests/integration/sparse-network.ts): pages stay full without
// inventing comparisons, small stores share a page, empty sections drop out, and members count the report day.
import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "@/server/db";
import { buildSparseNetwork, SPARSE_NOW } from "./sparse-network";
import { resetDb } from "./world";
import { buildDailyReport } from "@/server/membership-digest";

let r: Awaited<ReturnType<typeof buildDailyReport>>;
beforeAll(async () => {
  await resetDb();
  await buildSparseNetwork();
  r = await buildDailyReport(SPARSE_NOW);
});
afterAll(() => db.$disconnect());

it("prints the pages a young network can fill, and no others", () => {
  const titles = [...r.reportHtml.matchAll(/<div class="ti">([^<]+)<\/div>/g)].map((m) => m[1]);
  // No store has two weeks of trading, so they share one page; no wholesale, so no wholesale page; little stock risk
  // and few exceptions, so stock, exceptions and members share the last page.
  expect(titles).toEqual(["The day", "The network", "Items", "Stores", "Stock, exceptions and members"]);
  expect(r.doc.stores).toEqual([]);
  expect(r.doc.shared.map((s) => s.name)).toEqual(["Bluff", "Hillcrest", "Raisethorpe"]);
  expect(r.doc.idle).toEqual([{ name: "Hilton", ever: false }]);
  expect(r.reportHtml).toContain("No sales yet");
});

it("draws the days that exist and compares nothing without an earlier period", () => {
  expect(r.reportHtml).toContain("Retail sales each day, since 24 Dec");
  expect(r.reportHtml).not.toContain("last 35 days");
  expect(r.reportHtml).not.toContain("7-day average"); // five days are too few to average over seven
  expect(r.reportHtml).not.toMatch(/no full earlier period|On 7 days before|Rising most|Nov 2026/);
  expect(r.doc.all.periods.every((p) => p.changePct === null)).toBe(true);
  // Small samples: a share is a count, never a percentage swing off a few sales.
  const lead = r.doc.lead.map((i) => `${i.head}. ${i.text}`).join("\n");
  expect(lead).not.toMatch(/\d+% (on|up|down)|(up|down) \d+%/);
  expect(r.doc.lead[0].head).toMatch(/^R[\d,]+ from 10 sales on Mon 28 Dec$/);
  expect(r.doc.lead[1].head).toMatch(/^Dec so far: R[\d,]+ since trading began on 24 Dec$/);
});

it("says what needs attention from the same figures it prints", () => {
  const heads = r.doc.attention.map((i) => i.head);
  expect(heads[0]).toBe("Cash short by R20 at cash-up");
  expect(heads.some((h) => h.startsWith("Till online, no sales: Hilton"))).toBe(true);
  expect(heads).toContain("2 selling items out of stock"); // Calm oil at Bluff and the balm at Hillcrest
  expect(r.reportHtml).not.toContain("Nothing needs attention");
});

it("counts the members who joined on the report day (SAST), the same in the subject, the text and the pages", () => {
  // Joined 02:00 and 14:00 on the 28th; the one who joined at 01:00 on the 29th is inside the last 24 hours but not the day.
  expect(r.doc.facts.members.newDay).toBe(2);
  expect(r.members.newCount).toBe(2);
  expect(r.subject).toMatch(/, \+2 members$/);
  expect(r.text).toContain("Joined on the day: 2");
  expect(r.reportHtml).toMatch(/Joined on the day<\/div><div class="big">2</);
});

it("sets the stores' monthly bills against what they earn, once there are any", async () => {
  expect(r.doc.costs).toBeNull();
  const stores = await db.store.findMany({ where: { name: { in: ["Hillcrest", "Hilton"] } }, orderBy: { name: "asc" } });
  const bills = [["RENT", 1_000_000, 1_200_000], ["SALARIES", 800_000, 600_000], ["UTILITIES", 200_000, 200_000]] as const;
  for (const [category, ...amounts] of bills)
    for (const [i, s] of stores.entries()) await db.expense.create({ data: { storeId: s.id, date: new Date("2027-01-01T12:00:00+02:00"), category, description: category, amountCents: amounts[i], repeats: true } });
  const before = await buildDailyReport(SPARSE_NOW);
  expect(before.doc.costs).toMatchObject({ missing: ["Bluff", "Raisethorpe"], total: { monthlyCents: 4_000_000, starts: "2027-01-01", costCents: 0 } });
  expect(before.doc.lead[2].head).toBe("Fixed costs of R40,000 a month start on 1 Jan");
  expect(before.reportHtml).toContain('<div class="ti">Cash and fixed costs</div>');
  expect(before.emailHtml(null)).toContain("Sales a day needed");
  expect(before.text).toContain("Hillcrest: R20");
  const hil = stores.find((s) => s.name === "Hillcrest")!.id;
  await db.dailyStoreStat.create({ data: { storeId: hil, date: new Date("2027-01-02T00:00:00Z"), channel: "POS", sales: 3, units: 4, grossCents: 150_000, costCents: 60_000, cardCents: 90_000, cashCents: 50_000, loyaltyCents: 10_000 } });
  const running = await buildDailyReport(new Date("2027-01-03T05:00:00+02:00")); // the report for 2 January
  expect(running.doc.costs!.total).toMatchObject({ starts: null, costCents: Math.round((4_000_000 * 2) / 31) });
  // Points are not cash: R1,400 came in, and R800 is left after the stock.
  expect(running.doc.costs!.stores.find((s) => s.storeId === hil)!.cash).toMatchObject({ dayInCents: 140_000, inCents: 140_000, leftCents: 80_000, coveredPct: 4 });
  expect(running.emailHtml(null)).toContain("Hillcrest: cash has covered 4%");
  if (process.env.REPORT_OUT) {
    const { writeFileSync } = await import("node:fs");
    for (const [k, x] of Object.entries({ before, running })) { writeFileSync(`${process.env.REPORT_OUT}/${k}.html`, x.reportHtml); writeFileSync(`${process.env.REPORT_OUT}/${k}-mail.html`, x.emailHtml(null)); }
  }
});
