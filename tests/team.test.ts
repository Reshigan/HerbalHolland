import { describe, expect, it } from "vitest";
import { lateToPack, notifyOff, setNotify, wants } from "@/lib/team";

describe("Team notification choices", () => {
  it("start all on and ignore anything unknown or malformed", () => {
    expect(notifyOff(null)).toEqual([]);
    expect(notifyOff("not json")).toEqual([]);
    expect(notifyOff(["prices", "prices", "bogus", 3])).toEqual(["prices"]);
    expect(notifyOff('["news"]')).toEqual(["news"]);
    expect(wants(null, "orders")).toBe(true);
  });
  it("switch one category off and back on, in a stable order", () => {
    const off = setNotify(setNotify(null, "news", false), "orders", false);
    expect(off).toEqual(["orders", "news"]);
    expect(wants(off, "news")).toBe(false);
    expect(setNotify(off, "news", true)).toEqual(["orders"]);
  });
});

describe("late to pack", () => {
  const now = new Date("2026-12-29T12:00:00Z");
  it("is two hours after placing, or the pickup time, and only while not ready", () => {
    expect(lateToPack({ status: "PLACED", createdAt: new Date("2026-12-29T09:30:00Z") }, now)).toBe(true);
    expect(lateToPack({ status: "PICKING", createdAt: new Date("2026-12-29T10:30:00Z") }, now)).toBe(false);
    expect(lateToPack({ status: "PLACED", createdAt: new Date("2026-12-29T08:00:00Z"), pickupAt: new Date("2026-12-29T15:00:00Z") }, now)).toBe(false);
    expect(lateToPack({ status: "READY", createdAt: new Date("2026-12-29T01:00:00Z") }, now)).toBe(false);
  });
});
