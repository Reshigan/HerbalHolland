import { describe, expect, it } from "vitest";
import { applyPromotions, type PromoInput } from "@/lib/promotions";
import { resolvePrice, type PriceListRule } from "@/lib/pricing-rules";

// Gram deals at the till: "1g for R30, 5g for R100" on a 1g variant priced at R30.
describe("gram deals", () => {
  const base = { code: null, categoryIds: [] as string[], productIds: [] as string[], minSpendCents: 0 };
  const fiveFor100: PromoInput = { ...base, id: "g5", name: "5g for R100", kind: "MULTIBUY", value: 10000, buyQty: 5, productIds: ["hemp-flower"] };
  const grams = (qty: number, noPromo?: boolean) => [{ key: "g", productId: "hemp-flower", categoryId: "flower", qty, unitPriceCents: 3000, noPromo }];

  it("multibuy: 1g R30, 5g R100, 6g R130, 10g R200", () => {
    expect(applyPromotions(grams(1), [fiveFor100]).totalCents).toBe(3000);
    expect(applyPromotions(grams(5), [fiveFor100]).totalCents).toBe(10000);
    expect(applyPromotions(grams(6), [fiveFor100]).totalCents).toBe(13000);
    expect(applyPromotions(grams(10), [fiveFor100]).totalCents).toBe(20000);
  });

  it("three deals on one strain: the customer pays the cheapest combination", () => {
    const deal = (id: string, buyQty: number, value: number): PromoInput => ({ ...fiveFor100, id, name: `${buyQty}g`, buyQty, value });
    const deals = [deal("g5", 5, 12000), deal("g10", 10, 22000), deal("g4", 4, 10000)];
    const total = (qty: number) => applyPromotions([{ ...grams(qty)[0], unitPriceCents: 4500 }], deals).totalCents;
    expect([1, 3, 4, 5, 6, 8, 9, 10, 12, 14, 20].map(total)).toEqual([4500, 13500, 10000, 12000, 16500, 20000, 22000, 22000, 30000, 32000, 44000]);
  });

  it("two deals on one strain: the bigger pack wins, whatever order they load in", () => {
    const tenFor175: PromoInput = { ...fiveFor100, id: "g10", name: "10g for R175", value: 17500, buyQty: 10 };
    for (const deals of [[fiveFor100, tenFor175], [tenFor175, fiveFor100]]) {
      expect(applyPromotions(grams(5), deals).totalCents).toBe(10000);
      expect(applyPromotions(grams(10), deals).totalCents).toBe(17500);
      expect(applyPromotions(grams(15), deals).totalCents).toBe(27500);
      expect(applyPromotions(grams(16), deals).totalCents).toBe(30500);
    }
  });

  it("prompts the counter to complete the deal at 4g", () => {
    const r = applyPromotions(grams(4), [fiveFor100]);
    expect(r.totalCents).toBe(12000);
    expect(r.suggestions[0].message).toContain("Add 1 more");
  });

  it("other products don't unlock it", () => {
    const other = [{ key: "o", productId: "other", categoryId: "flower", qty: 5, unitPriceCents: 3000 }];
    expect(applyPromotions(other, [fiveFor100]).discountCents).toBe(0);
  });

  it("one strain, one size: two sizes or two strains never mix into a group", () => {
    const line = (key: string, productId: string, qty: number, unitPriceCents = 3000) => ({ key, productId, categoryId: "flower", qty, unitPriceCents });
    const p = fiveFor100.productIds[0];
    // 3 of one size + 2 of another size of the same product: no group.
    expect(applyPromotions([line("a", p, 3), line("b", p, 2, 6000)], [fiveFor100]).discountCents).toBe(0);
    // Two strains named on one deal: 3 + 2 is no group, 5 of one is.
    const two = { ...fiveFor100, productIds: [p, "other"] };
    expect(applyPromotions([line("a", p, 3), line("o", "other", 2)], [two]).discountCents).toBe(0);
    expect(applyPromotions([line("a", p, 5), line("o", "other", 2)], [two]).discountCents).toBe(5000);
  });

  it("medicines (s18A) never get the deal", () => {
    expect(applyPromotions(grams(5, true), [fiveFor100]).totalCents).toBe(15000);
  });

  it("price-list quantity break: R20/g from 5g", () => {
    const at = new Date("2026-12-06T10:00:00+02:00");
    const list: PriceListRule = {
      id: "l", name: "Gram deal", kind: "ZONE", tiers: [], storeIds: [], regionIds: [], active: true, priority: 0, createdAt: at,
      items: [{ variantId: "v1g", priceCents: 2000, minQty: 5 }],
    };
    const ctx = { channel: "POS" as const, member: false, at };
    const v = { variantId: "v1g", rrpCents: 3000 };
    expect(resolvePrice({ ...v, qty: 1 }, [list], ctx).unitCents).toBe(3000);
    expect(resolvePrice({ ...v, qty: 5 }, [list], ctx)).toMatchObject({ unitCents: 2000, rule: "Gram deal (5+)" });
    expect(resolvePrice({ ...v, qty: 5, incentives: false }, [list], ctx).unitCents).toBe(3000);
  });
});
