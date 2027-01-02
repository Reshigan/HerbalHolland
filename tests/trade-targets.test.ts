import { describe, expect, it } from "vitest";
import { isMonth, monthBounds, shiftMonth, targetFor, targetPace } from "@/lib/trade-targets";

describe("Monthly wholesale targets", () => {
  it("steps months over a year's end and bounds them in South African time", () => {
    expect([shiftMonth("2027-01", -1), shiftMonth("2026-12", 1), shiftMonth("2027-01", -13)]).toEqual(["2026-12", "2027-01", "2025-12"]);
    expect(monthBounds("2026-12").start.toISOString()).toBe("2026-11-30T22:00:00.000Z");
    expect(monthBounds("2026-12").end.toISOString()).toBe("2026-12-31T22:00:00.000Z");
    expect([isMonth("2027-01"), isMonth("2027-13"), isMonth("2027-1"), isMonth(undefined)]).toEqual([true, false, false, false]);
  });

  it("holds a target until a later month has its own, and never before it was set", () => {
    const rows = [{ month: "2027-03", v: 3 }, { month: "2027-01", v: 1 }];
    expect(["2026-12", "2027-01", "2027-02", "2027-03", "2027-09"].map((m) => targetFor(rows, m)?.v ?? null)).toEqual([null, 1, 1, 3, 3]);
  });

  it("says where the month should be today and what each day left must bring", () => {
    const now = new Date("2027-01-10T23:30:00+02:00");
    const p = targetPace(50_000, 310_000, "2027-01", now);
    expect(p).toMatchObject({ pct: 16, dueCents: 100_000, leftCents: 260_000, daysLeft: 22, perDayCents: 11_819, state: "behind" });
    expect(targetPace(100_000, 310_000, "2027-01", now).state).toBe("ahead");
    expect(targetPace(310_000, 310_000, "2027-01", now)).toMatchObject({ state: "reached", perDayCents: 0 });
    expect(targetPace(1, 0, "2027-01", now)).toMatchObject({ state: "none", pct: null });
  });

  it("closes a past month and has the last day count as a day left", () => {
    expect(targetPace(1, 310_000, "2027-01", new Date("2027-02-01T00:10:00+02:00"))).toMatchObject({ state: "missed", daysLeft: 0, perDayCents: 0, dueCents: 310_000 });
    expect(targetPace(0, 310_000, "2027-01", new Date("2027-01-31T12:00:00+02:00"))).toMatchObject({ state: "behind", daysLeft: 1, perDayCents: 310_000 });
    expect(targetPace(0, 310_000, "2027-02", new Date("2027-01-31T12:00:00+02:00"))).toMatchObject({ daysLeft: 28, dueCents: 0, state: "ahead" });
  });
});
