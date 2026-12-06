import { describe, expect, it } from "vitest";
import { applyGuarded, floorUnitCents, type PromoInput } from "@/lib/promotions";

// Rewards never stack on a deal, and never take a line below the HQ margin floor.
describe("loyalty guards", () => {
  const base = { code: null, categoryIds: [] as string[], productIds: [] as string[], minSpendCents: 0 };
  const fiveFor100: PromoInput = { ...base, id: "g5", name: "5g for R100", kind: "MULTIBUY", value: 10000, buyQty: 5, productIds: ["hemp-flower"] };
  // Cheap flower: R8 cost (ex VAT), R30 walk-in; a Harvest member's 10% saving makes it R27.
  const line = (qty: number, extra: object = {}) => ({ key: "g", productId: "hemp-flower", categoryId: "flower", qty, unitPriceCents: 2700, altUnitCents: 3000, ...extra });
  const opts = { noStack: true, earnPer100: 5 };

  it("floor price: R8 cost at 40% margin is R15.34 incl. VAT", () => {
    expect(floorUnitCents(800, 40)).toBe(1534);
    expect(floorUnitCents(800, 0)).toBe(0);
    expect(floorUnitCents(0, 40)).toBe(0);
  });

  it("5g for R100: walk-in price into the deal, no tier saving, no points", () => {
    const g = applyGuarded([line(5)], [fiveFor100], null, opts);
    expect(g.units[0]).toBe(3000);
    expect(g.r.totalCents).toBe(10000);
    expect(g.reason[0]).toBe("special");
  });

  it("1g off the deal keeps the tier saving and earns", () => {
    const g = applyGuarded([line(1)], [fiveFor100], null, opts);
    expect(g.units[0]).toBe(2700);
    expect(g.reason[0]).toBeUndefined();
  });

  it("a quantity-break price counts as a special", () => {
    const g = applyGuarded([line(5, { unitPriceCents: 2000, altUnitCents: 2000, qtyBreak: true })], [], null, opts);
    expect(g.r.totalCents).toBe(10000);
    expect(g.reason[0]).toBe("special");
  });

  it("stacking allowed when HQ switches it off", () => {
    const g = applyGuarded([line(5)], [fiveFor100], null, { ...opts, noStack: false });
    expect(g.reason[0]).toBeUndefined();
  });

  it("floor clamps the tier saving", () => {
    // R10 cost needs R19.17 at 40%; a 10% saving off R20 would give R18.
    const g = applyGuarded([line(1, { unitPriceCents: 1800, altUnitCents: 2000, floorCents: floorUnitCents(1000, 40) })], [], null, opts);
    expect(g.units[0]).toBe(1917);
    expect(g.reason[0]).toBe("floor"); // and the points would push it under, so none
  });

  it("floor blocks points but keeps a saving that fits", () => {
    const floor = floorUnitCents(1000, 40); // 1917
    const g = applyGuarded([line(1, { unitPriceCents: 1950, altUnitCents: 2000, floorCents: floor })], [], null, opts);
    expect(g.units[0]).toBe(1950);
    expect(g.reason[0]).toBe("floor");
  });

  it("cheap flower at R27 clears a 40% floor and earns", () => {
    const g = applyGuarded([line(1, { floorCents: floorUnitCents(800, 40) })], [], null, opts);
    expect(g.units[0]).toBe(2700);
    expect(g.reason[0]).toBeUndefined();
  });

  it("medicines are left to s18A (no reason, no repricing)", () => {
    const g = applyGuarded([line(5, { noPromo: true })], [fiveFor100], null, opts);
    expect(g.reason[0]).toBeUndefined();
    expect(g.r.totalCents).toBe(13500);
  });

  it("fixed units (offline till sale) are never repriced, earn still decided", () => {
    const g = applyGuarded([line(5)], [fiveFor100], null, { ...opts, fixed: true });
    expect(g.units[0]).toBe(2700);
    expect(g.reason[0]).toBe("special");
  });
});
