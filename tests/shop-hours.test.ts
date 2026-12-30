// When a click & collect order will be ready, from the store's hours (SAST).
import { describe, expect, it } from "vitest";
import { collectReady, hoursLine, openState, parseHours, pickupSlots, weekRows } from "@/server/shop/hours";

const hours = parseHours({ mon: ["09:00", "18:00"], tue: ["09:00", "18:00"], sat: ["09:00", "13:00"] });
// 2026-10-05 is a Monday. SAST is UTC+2.
const at = (iso: string) => new Date(`${iso}+02:00`);

describe("collectReady", () => {
  it("is within 2 hours while the store is open for at least that long", () => {
    expect(collectReady(hours, at("2026-10-05T10:00:00"))).toEqual({ soon: true, label: "Usually ready within 2 hours" });
  });
  it("is from the next opening before opening, near closing and after hours", () => {
    expect(collectReady(hours, at("2026-10-05T07:30:00")).label).toBe("Ready today from 09:00");
    expect(collectReady(hours, at("2026-10-05T17:00:00")).label).toBe("Ready today before 18:00");
    expect(collectReady(hours, at("2026-10-05T17:01:00")).label).toBe("Ready tomorrow from 09:00");
    expect(collectReady(hours, at("2026-10-06T21:00:00")).label).toBe("Ready Saturday from 09:00");
    expect(collectReady({}, at("2026-10-05T10:00:00")).label).toBe("Ready when the store reopens");
  });
});

describe("pickupSlots", () => {
  const labels = (iso: string) => pickupSlots(hours, at(iso)).map((s) => s.label);
  it("starts half an hour ahead and ends half an hour before closing, today", () => {
    const today = (iso: string) => labels(iso).filter((l) => l.startsWith("Today"));
    expect(today("2026-10-05T15:10:00")).toEqual(["Today 16:00", "Today 16:30", "Today 17:00", "Today 17:30"]);
    expect(today("2026-10-05T17:00:00")).toEqual(["Today 17:30"]);
    expect(today("2026-10-05T07:00:00")[0]).toBe("Today 09:00");
    expect(pickupSlots(hours, at("2026-10-05T15:10:00"))[0].value).toBe("2026-10-05T14:00:00.000Z");
  });
  it("is hourly on later days", () => {
    expect(labels("2026-10-05T17:30:00").filter((l) => l.startsWith("Tomorrow"))).toEqual(["09", "10", "11", "12", "13", "14", "15", "16", "17"].map((h) => `Tomorrow ${h}:00`));
  });
  it("moves to the next open day late in the day, and skips closed days", () => {
    expect(labels("2026-10-05T17:30:00")[0]).toBe("Tomorrow 09:00");
    expect(labels("2026-10-06T17:30:00").every((l) => !/Wednesday|Thursday|Tomorrow/.test(l))).toBe(true);
  });
  it("offers no time on a date the stores are shut", () => {
    const open = pickupSlots(hours, at("2026-10-05T17:30:00")).map((s) => s.label);
    expect(open[0]).toBe("Tomorrow 09:00");
    const shut = pickupSlots(hours, at("2026-10-05T17:30:00"), 3, ["2026-10-06"]).map((s) => s.label);
    expect(shut.some((l) => l.startsWith("Tomorrow"))).toBe(false);
  });
  it("has none for a store without hours", () => {
    expect(pickupSlots({}, at("2026-10-05T10:00:00"))).toEqual([]);
  });
});

describe("open till late", () => {
  const late = parseHours(Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, ["09:00", "late"]])));
  it("is open from opening to midnight, and never names a closing time", () => {
    expect(openState(late, at("2026-10-05T08:59:00"))).toMatchObject({ open: false, label: "Opens today 09:00" });
    expect(openState(late, at("2026-10-05T09:00:00"))).toMatchObject({ open: true, label: "Open till late" });
    expect(openState(late, at("2026-10-05T23:59:00")).open).toBe(true);
    expect(openState(late, at("2026-10-06T00:00:00")).open).toBe(false);
    expect(weekRows(late).every((r) => r.span === "09:00 till late")).toBe(true);
    expect(hoursLine(late)).toBe("Mon–Sun 09:00 till late");
    expect(hoursLine({ ...late, sun: ["09:00", "13:00"] })).toBe("Mon–Sat 09:00 till late, Sun 09:00–13:00");
  });
  it("promises no collection time once open, only the opening before it", () => {
    expect(collectReady(late, at("2026-10-05T10:00:00"))).toEqual({ soon: false, label: "We'll let you know when it's ready" });
    expect(collectReady(late, at("2026-10-05T07:30:00")).label).toBe("Ready today from 09:00");
  });
  it("accepts only that word", () => {
    expect(parseHours({ mon: ["09:00", "Late"], tue: ["late", "late"], wed: ["09:00", "midnight"] })).toEqual({});
  });
});
