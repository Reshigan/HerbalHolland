import { describe, expect, it } from "vitest";
import { compExpiry, compProblem, compQuote, newCompCode } from "@/lib/comp-codes";

describe("comp codes", () => {
  it("six digits, 15 minutes", () => {
    for (let i = 0; i < 50; i++) expect(newCompCode()).toMatch(/^\d{6}$/);
    expect(compExpiry(new Date(0)).getTime()).toBe(15 * 60_000);
  });

  it("refuses offline, tenders, points and medicines", () => {
    const ok = { offline: false, points: 0, payments: 0, lines: [{}] };
    expect(compProblem(ok)).toBeNull();
    expect(compProblem({ ...ok, offline: true })).toContain("connection");
    expect(compProblem({ ...ok, payments: 1 })).toContain("whole basket");
    expect(compProblem({ ...ok, points: 5 })).toContain("whole basket");
    expect(compProblem({ ...ok, lines: [{}, { noEarn: true }] })).toContain("s18A");
  });

  it("zeroes the quote and keeps the value as discount", () => {
    const q = compQuote({
      lines: [{ totalCents: 2700, discountCents: 300, vatCents: 352 }],
      subtotalCents: 3000, discountCents: 300, totalCents: 2700, vatCents: 352,
    });
    expect(q).toMatchObject({ totalCents: 0, vatCents: 0, discountCents: 3000 });
    expect(q.lines[0]).toEqual({ totalCents: 0, discountCents: 3000, vatCents: 0 });
  });
});
