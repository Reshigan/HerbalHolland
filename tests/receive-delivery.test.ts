import { describe, expect, it } from "vitest";
import { autoBatchCode, checkDelivery, parseLines } from "@/lib/receive-delivery";

const line = { variantId: "v1", qty: "12", cost: "85.50", batch: "", expires: "" };

describe("checkDelivery", () => {
  it("accepts a good delivery and fills a stable batch code", () => {
    const r = checkDelivery({ supplier: "Green Farm", ref: "INV 1042", lines: [line, { ...line, variantId: "v2", batch: "lot-7", expires: "2027-06-30" }] }, "2027-01-01");
    expect("lines" in r && r.lines).toEqual([
      { variantId: "v1", qty: 12, unitCostCents: 8550, batch: "GREENFARM-INV1042-1", expiresAt: null },
      { variantId: "v2", qty: 12, unitCostCents: 8550, batch: "LOT-7", expiresAt: new Date("2027-06-30T23:59:59+02:00") }, // sells through its last day
    ]);
    expect(autoBatchCode("Green Farm", "INV 1042", 0)).toBe("GREENFARM-INV1042-1");
  });
  it("refuses missing supplier, ref, lines and bad values", () => {
    expect(checkDelivery({ supplier: " ", ref: "x", lines: [line] })).toMatchObject({ field: "supplier" });
    expect(checkDelivery({ supplier: "A", ref: "", lines: [line] })).toMatchObject({ field: "ref" });
    expect(checkDelivery({ supplier: "A", ref: "1", lines: [] })).toMatchObject({ field: "lines" });
    for (const bad of [{ qty: "0" }, { qty: "1.5" }, { cost: "" }, { cost: "-3" }, { variantId: "" }, { batch: "a b" }, { expires: "30/06/2027" }])
      expect(checkDelivery({ supplier: "A", ref: "1", lines: [{ ...line, ...bad }] })).toHaveProperty("error");
    expect(checkDelivery({ supplier: "A", ref: "1", lines: [{ ...line, batch: "X1" }, { ...line, batch: "x1" }] })).toHaveProperty("error");
  });
  it("takes an expiry of today, refuses one that has passed", () => {
    const on = (expires: string) => checkDelivery({ supplier: "S", ref: "R", lines: [{ ...line, expires }] }, "2027-03-10");
    expect(on("2027-03-10")).toMatchObject({ lines: [{ expiresAt: new Date("2027-03-10T21:59:59Z") }] });
    expect(on("2027-03-09")).toMatchObject({ error: expect.stringContaining("passed") });
  });
  it("parses form JSON defensively", () => {
    expect(parseLines("nope")).toEqual([]);
    expect(parseLines('[{"variantId":"v","qty":2}]')).toEqual([{ variantId: "v", qty: "2", cost: "", batch: "", expires: "" }]);
  });
});
