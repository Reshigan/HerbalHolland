import { describe, expect, it } from "vitest";
import { parseInt10, parseNum } from "@/server/hq/form";
import { rangeFromParams } from "@/lib/format";
import { zarCompact } from "@/lib/money";
import { typedQty } from "@/lib/cn";

describe("numbers as people type them", () => {
  it.each([["7.5", 7.5], ["7,5", 7.5], ["-7,5", -7.5], ["−7,5", -7.5], ["0,123", 0.123], [".5", 0.5], ["1 500", 1500], ["1,500", 1500], ["12 500,50", 12500.5], ["1,234,567", 1234567], ["25", 25], ["0", 0]])("%s is %s", (raw, n) => expect(parseNum(raw)).toBe(n));
  it.each(["", "5 0", "1,5,0", "abc", "1.5.2", "2%"])("%s is not a number", (raw) => expect(parseNum(raw)).toBeNull());
  it("refuses a part of a whole number rather than dropping the comma", () => expect([parseInt10("2,5"), parseInt10("2.5"), parseInt10("25")]).toEqual([null, null, 25]));
  it("keeps the point in a quantity, so it is refused, not read as ten times more", () => expect([typedQty("1.5", 6), typedQty("1a2", 6)]).toEqual(["1.5", "12"]));
  it("puts the minus before the rand", () => expect([zarCompact(-6_743_679), zarCompact(-250_000_000)]).toEqual(["-R67.4k", "-R2.50m"]));
});

describe("a date range from the address bar", () => {
  it("swaps the wrong way round and ignores days that don't exist", () => {
    expect(rangeFromParams({ from: "2026-12-31", to: "2026-12-01" })).toMatchObject({ from: "2026-12-01", to: "2026-12-31", days: 31 });
    expect(rangeFromParams({ from: "2026-13-45", to: "2026-13-46" }, 1, new Date("2027-01-01T10:00:00Z"))).toMatchObject({ from: "2027-01-01", to: "2027-01-01" });
  });
});
