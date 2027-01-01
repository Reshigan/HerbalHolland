import { describe, expect, it } from "vitest";
import { applyGuarded, onMultiDeal, floorUnitCents, type PromoInput } from "@/lib/promotions";

// Rewards never stack on a deal, and never take a line below the HQ margin floor.
describe("loyalty guards", () => {
  const base = { code: null, categoryIds: [] as string[], productIds: [] as string[], minSpendCents: 0 };
  const fiveFor100: PromoInput = { ...base, id: "g5", name: "5g for R100", kind: "MULTIBUY", value: 10000, buyQty: 5, productIds: ["hemp-flower"] };
  // Cheap flower: R8 cost (ex VAT), R30 walk-in; a Harvest member's 10% saving makes it R27.
  const line = (qty: number, extra: object = {}) => ({ key: "g", productId: "hemp-flower", categoryId: "flower", qty, unitPriceCents: 2700, altUnitCents: 3000, ...extra });
  const opts = { noStack: true, earnPer100: 5 };

  it("a strain on a multi-buy has no member price to show", () => {
    expect(onMultiDeal([fiveFor100], { productId: "hemp-flower", categoryId: "flower" })).toBe(true);
    expect(onMultiDeal([fiveFor100], { productId: "other", categoryId: "flower" })).toBe(false);
  });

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

  it("1g of a strain on a deal: walk-in price, no tier saving, still earns", () => {
    const g = applyGuarded([line(1)], [fiveFor100], null, opts);
    expect(g.units[0]).toBe(3000);
    expect(g.reason[0]).toBeUndefined();
  });

  it("a product on no deal keeps the tier saving next to one that is", () => {
    const g = applyGuarded([line(1), line(1, { key: "o", productId: "other" })], [fiveFor100], null, opts);
    expect(g.units).toEqual([3000, 2700]);
  });

  it("a quantity-break price counts as a special", () => {
    const g = applyGuarded([line(5, { unitPriceCents: 2000, altUnitCents: 2000, qtyBreak: true })], [], null, opts);
    expect(g.r.totalCents).toBe(10000);
    expect(g.reason[0]).toBe("special");
  });

  it("a deal smaller than the member's own saving is left out: the member price stands, with points", () => {
    const fivePct: PromoInput = { ...base, id: "p5", name: "5% off flower", kind: "PERCENT", value: 5, productIds: ["hemp-flower"] };
    const g = applyGuarded([line(1)], [fivePct], null, opts); // walk-in R30 less 5% = R28.50; the member's own price is R27
    expect(g.r.totalCents).toBe(2700);
    expect(g.reason[0]).toBeUndefined();
    // …and a deal that beats the member price still wins
    expect(applyGuarded([line(5)], [fiveFor100], null, opts).r.totalCents).toBe(10000);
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
    const g = applyGuarded([line(1, { unitPriceCents: 1920, altUnitCents: 2000, floorCents: floor })], [], null, opts);
    expect(g.units[0]).toBe(1920);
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

// The paid units of a unit deal are part of the deal: no member saving on them, no points.
import { applyGuarded as guard } from "@/lib/promotions";
import { resolvePrice as price } from "@/lib/pricing-rules";
describe("deals and sales never stack with the member price", () => {
  const promo = (o: object) => ({ id: "p", name: "Deal", code: null, minSpendCents: 0, productIds: ["a"], categoryIds: [], rewardProductIds: [], rewardCategoryIds: [], value: 0, ...o }) as never;
  it("buy 2 get 1 free: the two paid units are at the walk-in price and earn nothing", () => {
    const g = guard([{ key: "v", productId: "a", categoryId: "c", qty: 3, unitPriceCents: 9000, altUnitCents: 10000 }], [promo({ kind: "BUY_X_GET_Y", buyQty: 2, getQty: 1, rewardPercent: 100 })], null, { noStack: true, earnPer100: 5 });
    expect(g.units[0]).toBe(10000);
    expect(g.reason[0]).toBe("special");
    expect(g.r.totalCents).toBe(20000);
  });
  it("a dated sale price list: member pays the sale price, or their own price when lower", () => {
    const list = (p: number) => [{ id: "l", name: "Sale", kind: "ZONE", priority: 1, createdAt: new Date(0), active: true, startsAt: null, endsAt: new Date(Date.now() + 864e5), storeIds: [], regionIds: [], channels: [], adjustPct: null, items: [{ variantId: "v", priceCents: p, minQty: 1 }] }] as never;
    const ctx = { storeId: "s", regionId: null, channel: "ONLINE", member: true, tier: "SEED", tierPct: 10, at: new Date() } as never;
    const deep = price({ variantId: "v", rrpCents: 10000, qty: 1 }, list(8000), ctx);
    expect([deep.unitCents, deep.onSale]).toEqual([8000, true]);
    const shallow = price({ variantId: "v", rrpCents: 10000, qty: 1 }, list(9500), ctx);
    expect([shallow.unitCents, shallow.onSale]).toEqual([9000, false]);
  });
});
