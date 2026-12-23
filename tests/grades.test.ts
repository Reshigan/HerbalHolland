import { describe, expect, it } from "vitest";
import { gradeOf, gradeRank } from "@/lib/grades";

describe("flower grades", () => {
  it("sorts Greenhouse, Indoor, Exotics, HH Craft, then the other lines", () => {
    const lines = ["HOUSE", "HH_CRAFT", null, "INDOOR", "EXOTICS", "GREENHOUSE"];
    expect([...lines].sort((a, b) => gradeRank(a) - gradeRank(b)).slice(0, 4)).toEqual(["GREENHOUSE", "INDOOR", "EXOTICS", "HH_CRAFT"]);
  });
  it("names a grade and leaves the other lines alone", () => {
    expect(gradeOf("HH_CRAFT")?.name).toBe("HH Craft");
    expect(gradeOf("HERITAGE")).toBeNull();
  });
});
