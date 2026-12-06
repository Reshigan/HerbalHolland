import { describe, expect, it } from "vitest";
import { nextCategoryStart, nextCodes } from "@/lib/product-codes";

describe("product codes", () => {
  it("categories get blocks of 1000 in order", () => {
    expect(nextCategoryStart([])).toBe(1000);
    expect(nextCategoryStart([1000, null, 3000])).toBe(4000);
  });
  it("variants continue after the highest code in their block", () => {
    expect(nextCodes(2000, [], 2)).toEqual(["2001", "2002"]);
    expect(nextCodes(2000, ["2001", "2007", "3001", null], 1)).toEqual(["2008"]);
  });
  it("a full block refuses", () => {
    expect(() => nextCodes(1000, ["1998"], 2)).toThrow(/full/);
    expect(nextCodes(1000, ["1998"], 1)).toEqual(["1999"]);
  });
});
