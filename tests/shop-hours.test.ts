// When a click & collect order will be ready, from the store's hours (SAST).
import { describe, expect, it } from "vitest";
import { collectReady, hoursLine, openState, parseHours, weekRows } from "@/server/shop/hours";

const hours = parseHours({ mon: ["09:00", "18:00"], tue: ["09:00", "18:00"], sat: ["09:00", "13:00"] });
// 2026-10-05 is a Monday. SAST is UTC+2.
const at = (iso: string) => new Date(`${iso}+02:00`);

describe("collectReady", () => {
  it("is within 2 hours while the store is open for at least that long", () => {
    expect(collectReady(hours, at("2026-10-05T10:00:00"))).toEqual({ soon: true, label: "Usually ready within 2 hours" });
  });
  it("is from the next opening before opening, near closing and after hours", () => {
    expect(collectReady(hours, at("2026-10-05T07:30:00")).label).toBe("Ready today from 09:00");
    expect(collectReady(hours, at("2026-10-05T17:00:00")).label).toBe("Ready tomorrow from 09:00");
    expect(collectReady(hours, at("2026-10-06T21:00:00")).label).toBe("Ready Saturday from 09:00");
    expect(collectReady({}, at("2026-10-05T10:00:00")).label).toBe("Ready when the store reopens");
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
