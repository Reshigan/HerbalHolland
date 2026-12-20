import { describe, expect, it } from "vitest";
import { toDateRanges } from "@/lib/ranges";

const span = (r: { from: string; to: string }) => `${r.from}..${r.to}`;

describe("week and month to date", () => {
  it("runs Monday to the day, against the same days last week and last month", () => {
    const p = toDateRanges("2026-12-20"); // a Sunday
    expect(span(p.wtd)).toBe("2026-12-14..2026-12-20");
    expect(span(p.wtdPrev)).toBe("2026-12-07..2026-12-13");
    expect(span(p.mtd)).toBe("2026-12-01..2026-12-20");
    expect(span(p.mtdPrev)).toBe("2026-11-01..2026-11-20");
  });
  it("starts the week on the day itself on a Monday and clamps the prior month's end", () => {
    const p = toDateRanges("2026-03-30"); // a Monday
    expect(span(p.wtd)).toBe("2026-03-30..2026-03-30");
    expect(span(toDateRanges("2026-03-31").mtdPrev)).toBe("2026-02-01..2026-02-28");
  });
});
