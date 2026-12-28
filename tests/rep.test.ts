import { describe, expect, it } from "vitest";
import { cleanLines, readFix, repPerformance, repPeriods } from "@/lib/rep";

describe("rep app rules", () => {
  it("keeps only a real GPS fix", () => {
    expect(readFix("-29.7784", "30.8369", "12.4")).toEqual({ lat: -29.7784, lng: 30.8369, accM: 12 });
    expect(readFix("", "", "")).toBeNull();
    expect(readFix("0", "0", "5")).toBeNull();
    expect(readFix("91", "30", "5")).toBeNull();
    expect(readFix("-29.7", "30.8", "")).toEqual({ lat: -29.7, lng: 30.8, accM: null });
  });

  it("cleans the quantities on a visit", () => {
    expect(cleanLines([{ variantId: "a", qty: 2 }, { variantId: "a", qty: 5 }, { variantId: "b", qty: 0 }, { variantId: "", qty: 3 }, { variantId: "c", qty: "4.9" }, null])).toEqual([
      { variantId: "a", qty: 5 },
      { variantId: "c", qty: 4 },
    ]);
    expect(cleanLines("nope")).toEqual([]);
  });

  it("adds up day, week and month against the targets, with the incentive", () => {
    const now = new Date("2026-12-30T12:00:00+02:00"); // a Wednesday
    const p = repPeriods(now);
    expect(p.week.toISOString()).toBe(new Date("2026-12-28T00:00:00+02:00").toISOString());
    expect(p.month.toISOString()).toBe(new Date("2026-12-01T00:00:00+02:00").toISOString());
    const at = (s: string) => new Date(`${s}+02:00`);
    const orders = [
      { createdAt: at("2026-12-30T09:00:00"), subtotalCents: 100_000 },
      { createdAt: at("2026-12-28T00:00:00"), subtotalCents: 200_000 },
      { createdAt: at("2026-12-27T23:59:00"), subtotalCents: 400_000 },
      { createdAt: at("2026-11-30T23:59:00"), subtotalCents: 900_000 },
    ];
    const r = repPerformance(orders, { pay: "COMMISSION", dayTargetCents: 200_000, weekTargetCents: 0, monthTargetCents: 700_000, commissionBps: 250, bonusCents: 50_000 }, now);
    expect(r.day).toEqual({ salesCents: 100_000, orders: 1, targetCents: 200_000, pct: 50 });
    expect(r.week).toEqual({ salesCents: 300_000, orders: 2, targetCents: 0, pct: null });
    expect(r.month.salesCents).toBe(700_000);
    expect(r.commissionCents).toBe(17_500);
    expect(r.bonusCents).toBe(50_000);
    expect(repPerformance(orders, { pay: "SALARY", dayTargetCents: 0, weekTargetCents: 0, monthTargetCents: 700_001, commissionBps: 250, bonusCents: 50_000 }, now).incentiveCents).toBe(0);
    expect(repPerformance(orders, undefined, now).incentiveCents).toBe(0);
  });
});
