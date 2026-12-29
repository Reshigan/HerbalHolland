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
