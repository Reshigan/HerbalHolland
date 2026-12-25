import { expect, it } from "vitest";
import { dailyReportText, insights, type DailyReport } from "@/lib/daily-report";

const members = { day: "d", total: 10, verified: 8, newCount: 2, joined: [], bySource: [] };
const store = { name: "Hillcrest", sales: 10, totalCents: 500_000, memberSales: 3, refunds: 0, lastWeekCents: 400_000, tillSeen: true, shiftOpenSince: null, outOfStock: 5, ranged: 100 };
const base: DailyReport = { day: "Thu 24 Dec 2026", stores: [store], top: [{ name: "OG Kush, 1g", qty: 40, totalCents: 180_000 }], appMembers: 7, orders: 0, ordersWaiting: 0, members };

it("reads a trading day", () => {
  const r = dailyReportText(base);
  expect(r.subject).toBe("Herbal Holland daily report, Thu 24 Dec 2026: R5,000.00 in 10 sales, +2 members");
  expect(r.points.join("\n")).toMatch(/25% up on the same day last week/);
  expect(r.points.join("\n")).toMatch(/only 3 of 10 sales had a member's card/);
  expect(r.points.join("\n")).toMatch(/7 members opened the app and nobody ordered/);
  expect(r.text).toContain("Hillcrest: R5,000.00 in 10 sales, average R500.00, 3 with a member's card");
  expect(r.text).toContain("Members: 10");
});

it("says when a shop traded outside the till and never cashed up", () => {
  const p = insights({ ...base, top: [], stores: [{ ...store, sales: 0, totalCents: 0, memberSales: 0, shiftOpenSince: "Sun 6 Dec 2026" }] });
  expect(p[0]).toMatch(/till was online but no sale went through it/);
  expect(p[1]).toMatch(/opened on Sun 6 Dec 2026 was never cashed up/);
  expect(dailyReportText({ ...base, stores: [{ ...store, sales: 0, totalCents: 0 }] }).subject).toContain("no sales recorded");
});
