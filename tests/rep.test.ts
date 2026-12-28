import { describe, expect, it } from "vitest";
import { repDiscountBps, claimLines, cleanLines, readFix, repIncentive, repPerformance, repPeriods } from "@/lib/rep";

describe("rep app rules", () => {
  it("keeps only a real GPS fix", () => {
    expect(readFix("-29.7784", "30.8369", "12.4")).toEqual({ lat: -29.7784, lng: 30.8369, accM: 12 });
    expect(readFix("", "", "")).toBeNull();
    expect(readFix("0", "0", "5")).toBeNull();
    expect(readFix("91", "30", "5")).toBeNull();
    expect(readFix("-29.7", "30.8", "")).toEqual({ lat: -29.7, lng: 30.8, accM: null });
  });

  it("cleans the quantities on a visit", () => {
    expect(cleanLines([{ variantId: "a", qty: 2 }, { variantId: "a", qty: 5 }, { variantId: "b", qty: 0 }, { variantId: "", qty: 3 }, { variantId: "c", qty: "4.9" }, null])).toEqual([
      { variantId: "a", qty: 5 },
      { variantId: "c", qty: 4 },
    ]);
    expect(cleanLines("nope")).toEqual([]);
  });

  it("adds up day, week and month against the targets, with the incentive", () => {
    const now = new Date("2026-12-30T12:00:00+02:00"); // a Wednesday
    const p = repPeriods(now);
    expect(p.week.toISOString()).toBe(new Date("2026-12-28T00:00:00+02:00").toISOString());
    expect(p.month.toISOString()).toBe(new Date("2026-12-01T00:00:00+02:00").toISOString());
    const at = (s: string) => new Date(`${s}+02:00`);
    const orders = [
      { createdAt: at("2026-12-30T09:00:00"), subtotalCents: 100_000 },
      { createdAt: at("2026-12-28T00:00:00"), subtotalCents: 200_000 },
      { createdAt: at("2026-12-27T23:59:00"), subtotalCents: 400_000 },
      { createdAt: at("2026-11-30T23:59:00"), subtotalCents: 900_000 },
    ];
    const r = repPerformance(orders, { pay: "COMMISSION", dayTargetCents: 200_000, weekTargetCents: 0, monthTargetCents: 700_000, commissionBps: 250, bonusCents: 50_000 }, now);
    expect(r.day).toEqual({ salesCents: 100_000, orders: 1, targetCents: 200_000, pct: 50 });
    expect(r.week).toEqual({ salesCents: 300_000, orders: 2, targetCents: 0, pct: null });
    expect(r.month.salesCents).toBe(700_000);
  });

  it("pays the incentive on what is invoiced and paid, less credits", () => {
    const plan = { pay: "COMMISSION" as const, dayTargetCents: 0, weekTargetCents: 0, monthTargetCents: 500_000, commissionBps: 250, bonusCents: 50_000 };
    const invoices = [
      { exCents: 400_000, creditedExCents: 0, paid: true },
      { exCents: 200_000, creditedExCents: 50_000, paid: true }, // a return came off it
      { exCents: 300_000, creditedExCents: 0, paid: false }, // not paid yet: nothing earned on it
    ];
    const r = repIncentive(invoices, plan);
    expect(r).toEqual({ invoicedCents: 850_000, paidCents: 550_000, awaitingCents: 300_000, commissionCents: 13_750, bonusCents: 50_000, incentiveCents: 63_750 });
    expect(repIncentive(invoices.slice(1), plan).bonusCents).toBe(0); // R1,500 paid: under the target
    expect(repIncentive(invoices, { ...plan, pay: "SALARY" }).commissionCents).toBe(0);
    expect(repIncentive([{ exCents: 100, creditedExCents: 500, paid: true }], plan).paidCents).toBe(0);
    expect(repIncentive([]).incentiveCents).toBe(0);
  });

  it("keeps a rep's discount inside HQ's limit", () => {
    expect([repDiscountBps("5", 5), repDiscountBps("2.5", 5), repDiscountBps("9", 5), repDiscountBps("-1", 5), repDiscountBps("x", 5), repDiscountBps(3, 0)]).toEqual([500, 250, 500, 0, 0, 0]);
  });

  it("limits a claim to what is left on each invoice line", () => {
    const invoiced = [{ id: "a", qty: 12, taken: 4, name: "Balm" }, { id: "b", qty: 6, taken: 6, name: "Oil" }];
    expect(claimLines([{ saleLineId: "a", qty: "8" }, { saleLineId: "b", qty: "" }], invoiced)).toEqual({ lines: [{ saleLineId: "a", qty: 8 }] });
    expect(claimLines([{ saleLineId: "a", qty: 9 }], invoiced)).toEqual({ problem: "Only 8 of Balm can still be claimed" });
    expect(claimLines([{ saleLineId: "b", qty: 1 }], invoiced)).toEqual({ problem: "Oil is already claimed or credited in full" });
    expect(claimLines([{ saleLineId: "x", qty: 1 }], invoiced)).toEqual({ problem: "That item is not on this invoice" });
    expect(claimLines([{ saleLineId: "a", qty: 0 }], invoiced)).toEqual({ problem: "Give the quantity for at least one item" });
  });
});
