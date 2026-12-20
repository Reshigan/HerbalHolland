import { describe, expect, it } from "vitest";
import { LESSONS, lessonsDue, lessonsFor } from "@/components/pos/lib/lessons";

describe("till lessons", () => {
  it("shows manager lessons to managers only", () => {
    const cashier = lessonsFor("BUDTENDER").map((l) => l.id);
    expect(cashier).not.toContain("refunds");
    expect(cashier).not.toContain("day-end");
    expect(lessonsFor("MANAGER")).toHaveLength(LESSONS.length);
  });

  it("is due until every lesson for the role is read, and not again the day they chose Later", () => {
    const all = lessonsFor("BUDTENDER").map((l) => l.id);
    expect(lessonsDue("BUDTENDER", null, "2026-12-20")).toBe(true);
    expect(lessonsDue("BUDTENDER", { done: all }, "2026-12-20")).toBe(false);
    expect(lessonsDue("MANAGER", { done: all }, "2026-12-20")).toBe(true);
    expect(lessonsDue("BUDTENDER", { done: [], later: "2026-12-20" }, "2026-12-20")).toBe(false);
    expect(lessonsDue("BUDTENDER", { done: [], later: "2026-12-19" }, "2026-12-20")).toBe(true);
  });
});
