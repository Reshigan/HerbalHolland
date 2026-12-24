import { describe, expect, it } from "vitest";
import { screenCopy } from "@/lib/compliance";
import { CATEGORY_RULES, checkNewItem, classFor, draftDescription, gramsOf, skuFor, tidyName, tidyVariant, usageFor, type KnownItem } from "@/lib/new-item";

const item = (name: string, variant: string, category: string, priceCents: number, extra: Partial<KnownItem> = {}): KnownItem => ({ productId: name, variantId: `${name}/${variant}`, name, variant, category, priceCents, productStatus: "ACTIVE", active: true, ...extra });
const known = [
  item("Banana Haze", "Indoor 1g", "flower", 12000),
  item("Durban Poison", "Indoor 1g", "flower", 9000),
  item("Blockberry", "Greenhouse 1g", "flower", 6000),
  item("RQS Grinder", "Silver", "accessories", 25000),
  item("Fruit Chews", "200mg", "edibles", 15000),
];
const check = (name: string, variant: string, category: string, priceCents = 10000) => checkNewItem({ name, variant, category, priceCents }, known, new Set());

describe("new stock item", () => {
  it("tidies names and sizes to house style", () => {
    expect(tidyName("  rqs   ROLLING tray ")).toBe("RQS Rolling Tray");
    expect(tidyName("iCanGrow")).toBe("iCanGrow");
    expect(tidyName("lemon haze preroll", "pre-rolls")).toBe("Lemon Haze Pre-roll");
    expect(tidyVariant("100 MG")).toBe("100mg");
    expect(tidyVariant("indoor 1 gram")).toBe("Indoor 1g");
    expect(tidyVariant("single", "pre-rolls")).toBe("1 pre-roll");
    expect(gramsOf("Indoor 3.5g", "flower")).toBe(3.5);
    expect(gramsOf("100mg", "edibles")).toBeNull();
  });
  it("builds a unique SKU inside the limit", () => {
    const sku = skuFor("Lemon Haze Pre-roll", "1 pre-roll", "pre-rolls", new Set());
    expect(sku).toBe("PRE-LEMON-HAZE-1");
    const long = skuFor("An Extremely Long Product Name For A Tray", "Large", "accessories", new Set());
    expect(long).toMatch(/^[A-Z0-9-]{3,32}$/);
    expect(skuFor("Lemon Haze Pre-roll", "1 pre-roll", "pre-rolls", new Set([sku]))).toBe("PRE-LEMON-HAZE-1-2");
  });
  it("accepts a consistent item without complaint", () => {
    const r = check("wedding cake", "indoor 1g", "flower");
    expect([r.errors, r.warnings, r.exact, r.similar]).toEqual([[], [], null, []]);
    expect(r.name).toBe("Wedding Cake");
  });
  it("reads back a strain word it does not know, and catches a slip in one it does", () => {
    expect(check("grape otonia", "1 pre-roll", "pre-rolls", 5000).warnings).toContain("Check the spelling of “otonia”: it is a new word for us");
    expect(check("sour deisel", "greenhouse 1g", "flower").warnings).toContain("Did you mean “diesel” instead of “deisel”?");
    expect(check("grape octane", "1 pre-roll", "pre-rolls", 5000).warnings).toEqual([]);
    expect(check("glass ashtray", "Large", "accessories").warnings.join()).not.toContain("spelling");
  });
  it("finds the same item, a new size and a near miss", () => {
    expect(check("BANANA  haze", "Indoor 1 G", "flower").exact?.name).toBe("Banana Haze");
    expect(check("banana haze", "Greenhouse 1g", "flower").sameProduct?.name).toBe("Banana Haze");
    const typo = check("Bananna Haze", "Indoor 1g", "flower");
    expect(typo.similar[0].label).toContain("Banana Haze");
    expect(typo.warnings.join()).toContain("banana");
  });
  it("questions the wrong category and an odd price, and refuses claims and CBD", () => {
    expect(check("Gold Grinder", "Small", "flower").warnings.join()).toContain("accessories");
    expect(check("Wedding Cake", "Indoor 1g", "flower", 1000000).warnings.join()).toContain("Check the price");
    expect(check("Banana Haze", "Small", "accessories").errors.join()).toContain("already listed");
    expect(check("Anxiety Cure", "Single", "edibles").errors.length).toBeGreaterThan(0);
    expect(check("Sleepy CBD Oil", "Bottle", "wellness").errors.join()).toContain("HQ");
    expect(check("Wedding Cake", "Small", "flower").errors.join()).toContain("weight");
    expect(check("x", "", "nowhere").errors).toHaveLength(1);
  });
  it("classes a battery on its own as an accessory", () => {
    expect(classFor("510 Battery", "vapes")).toBe("ACCESSORY");
    expect(classFor("710 Battery + Cartridge", "vapes")).toBe("THC");
  });
  it("writes only copy that passes our own screening", () => {
    for (const c of Object.keys(CATEGORY_RULES)) for (const n of ["Plain Item", "Spare Battery"]) expect(screenCopy([draftDescription(n, "Pack", c), ...usageFor(n, c)].join(" "))).toEqual([]);
  });
});
