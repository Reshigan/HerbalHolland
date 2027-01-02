import { describe, expect, it } from "vitest";
import { readGuest } from "@/lib/guest";
import { checkCompliance, DEFAULT_COMPLIANCE } from "@/lib/compliance";

describe("a customer who doesn't want to join", () => {
  it("needs a name; the phone is optional but must be a number", () => {
    expect(readGuest("  Thandi   M ", "")).toEqual({ guest: { name: "Thandi M", phone: null } });
    expect(readGuest("Thandi", "082 123 4567")).toEqual({ guest: { name: "Thandi", phone: "+27821234567" } });
    expect(readGuest("Thandi", "(021) 555-1234")).toEqual({ guest: { name: "Thandi", phone: "0215551234" } });
    expect(readGuest("", "")).toHaveProperty("nameError");
    expect(readGuest("Thandi", "12")).toHaveProperty("phoneError");
  });

  const oil = { name: "Oil", regClass: "CBD" as const, qty: 1 };
  const sale = { items: [oil], channel: "POS" as const, customer: null, ageCheckedAtCounter: true };
  it("may buy at the till once named, never online, and only while HQ allows it", () => {
    expect(checkCompliance(sale).blocks[0]).toMatch(/^Who is buying/);
    expect(checkCompliance({ ...sale, guest: true, memberScanned: false }).ok).toBe(true);
    expect(checkCompliance({ ...sale, guest: true, channel: "COLLECT" }).blocks[0]).toMatch(/^Members only/);
    expect(checkCompliance({ ...sale, guest: true, settings: { ...DEFAULT_COMPLIANCE, guestSales: false } }).blocks[0]).toMatch(/^Members only/);
  });
  it("still has their ID checked and can't buy patient medicines", () => {
    expect(checkCompliance({ ...sale, guest: true, ageCheckedAtCounter: false }).blocks).toEqual(["Age verification required (18+)"]);
    const thc = checkCompliance({ ...sale, guest: true, items: [{ name: "Flower", regClass: "THC", qty: 1, grams: 1 }], storeLicences: ["THC"], staffCanDispense: true });
    expect(thc.blocks).toEqual(["A valid SAHPRA patient authorisation must be on file for this member"]);
  });
});
