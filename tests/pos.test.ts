import { describe, expect, it } from "vitest";
import { cashRounding } from "@/lib/money";
import { priceBasket, redeemableCents, livePromotions, type PricingData } from "@/components/pos/lib/pricing";
import {
  classifyBlock, countCash, DENOMINATIONS, denomLabel, dropIndex, maskPhone, maxRedeemable, memberNoFrom, orderSla, parseOrderQr, pickupSla, parseRands, quickCash, receiptNumber,
  offlineMember, rsvpTicketFrom, uuid, fmtWait,
} from "@/components/pos/lib/rules";
import { checkCompliance, DEFAULT_COMPLIANCE } from "@/lib/compliance";
import { receiptBytes, servedBy } from "@/components/pos/lib/receipt";
import { zReportBytes } from "@/components/pos/lib/print-z";
import type { BootPromotion, ReceiptDTO, ZReport } from "@/server/pos/types";

const promo = (p: Partial<BootPromotion> & Pick<BootPromotion, "id" | "kind" | "value">): BootPromotion => ({
  name: p.id,
  description: null,
  code: null,
  categoryIds: [],
  productIds: [],
  minSpendCents: 0,
  startsAt: "2026-01-01T00:00:00Z",
  endsAt: "2027-01-01T00:00:00Z",
  days: [],
  startMinute: null,
  endMinute: null,
  ...p,
});

const data = (over: Partial<PricingData> = {}): PricingData => ({
  storeId: "s1",
  regionId: "r1",
  vatRegistered: true,
  compliance: DEFAULT_COMPLIANCE,
  earnPer100: 5,
  tierSavingsPct: { SEED: 3, SPROUT: 5, BLOOM: 7, HARVEST: 10 },
  variants: {
    // A CBD supplement (Schedule 0): no promotions, member prices, markdowns or points by default (s18A).
    oil: { id: "oil", productId: "p-oil", categoryId: "wellness", regClass: "CBD", rrpCents: 59500, shelfCents: null, markdownPct: 20 },
    // CBD skin care may be promoted.
    balm: { id: "balm", productId: "p-balm", categoryId: "skin-care", regClass: "CBD_TOPICAL", rrpCents: 38500, shelfCents: null, markdownPct: 0 },
    cream: { id: "cream", productId: "p-cream", categoryId: "skin-care", regClass: "CBD_TOPICAL", rrpCents: 39500, shelfCents: null, markdownPct: 0 },
    flower: { id: "flower", productId: "p-flower", categoryId: "flower", regClass: "THC", rrpCents: 62000, shelfCents: null, markdownPct: 0 },
    grinder: { id: "grinder", productId: "p-grinder", categoryId: "accessories", regClass: "ACCESSORY", rrpCents: 35000, shelfCents: 32900, markdownPct: 0 },
    tray: { id: "tray", productId: "p-tray", categoryId: "accessories", regClass: "ACCESSORY", rrpCents: 28000, shelfCents: null, markdownPct: 20 },
  },
  promotions: [],
  priceLists: [],
  ...over,
});

const AT = new Date("2026-09-27T10:00:00+02:00"); // a Sunday morning, SAST

describe("till pricing (offline price book)", () => {
  it("uses the franchisee's shelf price and near-expiry markdowns", () => {
    const q = priceBasket(data(), [{ variantId: "grinder", qty: 1 }, { variantId: "tray", qty: 1 }], { at: AT });
    expect(q.lines[0].unitPriceCents).toBe(32900);
    expect(q.lines[1].unitPriceCents).toBe(22400);
    expect(q.lines[1].priceRule).toBe("Near-expiry −20%");
    expect(q.totalCents).toBe(32900 + 22400);
    expect(q.vatCents).toBe(Math.round((32900 * 15) / 115) + Math.round((22400 * 15) / 115));
  });

  it("applies multi-buys and never discounts medicines (s18A): licensed, or CBD supplements by default", () => {
    const d = data({
      promotions: [
        promo({ id: "skin2", kind: "MULTIBUY", value: 65000, buyQty: 2, categoryIds: ["skin-care", "wellness"] }),
        promo({ id: "all10", kind: "PERCENT", value: 10 }),
      ],
    });
    const q = priceBasket(d, [{ variantId: "oil", qty: 1 }, { variantId: "balm", qty: 1 }, { variantId: "cream", qty: 1 }, { variantId: "flower", qty: 1 }], { at: AT });
    const line = (id: string) => q.lines.find((l) => l.variantId === id)!;
    for (const medicine of ["flower", "oil"]) {
      expect(line(medicine).discountCents, medicine).toBe(0);
      expect(line(medicine).noEarn, medicine).toBe(true);
    }
    // The CBD oil neither joins the multi-buy (it's in a qualifying category) nor gets its near-expiry markdown.
    expect(line("oil").unitPriceCents).toBe(59500);
    expect(q.discountCents).toBe(38500 + 39500 - 65000);
    expect(q.applied.map((a) => a.id)).toEqual(["skin2"]);
    // Points never pay for a special: the multi-buy lines are out, and so are the medicines.
    expect(redeemableCents(q)).toBe(0);
  });

  it("never applies a welcome gift (first purchase only) or My Deals offline", () => {
    const gift = promo({ id: "gift", kind: "BUY_X_GET_Y", value: 0, getQty: 1, rewardPercent: 100, rewardProductIds: ["p-tray"], firstPurchaseOnly: true });
    const d = data({ promotions: [gift] });
    expect(livePromotions([gift], AT)).toHaveLength(0);
    const q = priceBasket(d, [{ variantId: "balm", qty: 1 }, { variantId: "tray", qty: 1 }], { at: AT, member: true, tier: "SEED" });
    expect(q.discountCents).toBe(0);
    expect(q.suggestions).toHaveLength(0);
    expect(q.offerCents).toBe(0);
    expect(q.lines.every((l) => l.offerCents === 0 && l.offerName === null)).toBe(true);
  });

  it("skips promotions outside their happy-hour window and date range", () => {
    const happy = promo({ id: "hh", kind: "PERCENT", value: 10, days: [1, 2, 3, 4, 5], startMinute: 16 * 60, endMinute: 18 * 60 });
    const expired = promo({ id: "old", kind: "PERCENT", value: 50, endsAt: "2026-09-01T00:00:00Z" });
    expect(livePromotions([happy, expired], AT)).toHaveLength(0);
    expect(livePromotions([happy], new Date("2026-09-28T16:30:00+02:00")).map((p) => p.id)).toEqual(["hh"]);
    expect(priceBasket(data({ promotions: [happy, expired] }), [{ variantId: "balm", qty: 1 }], { at: AT }).discountCents).toBe(0);
  });

  it("gives members their instant tier price (or a better member deal), never on medicines", () => {
    const member = {
      id: "m",
      name: "Rewards member price",
      kind: "MEMBER" as const,
      channel: null,
      tiers: ["BLOOM" as const, "HARVEST" as const],
      storeIds: [],
      regionIds: [],
      adjustPct: -5,
      startsAt: null,
      endsAt: null,
      active: true,
      priority: 0,
      items: [],
      createdAt: "2026-01-01T00:00:00Z",
    };
    const d = data({ priceLists: [member] });
    const items = [{ variantId: "balm", qty: 1 }, { variantId: "flower", qty: 1 }];
    const walkIn = priceBasket(d, items, { at: AT });
    const bloom = priceBasket(d, items, { at: AT, member: true, tier: "BLOOM" });
    const seed = priceBasket(d, items, { at: AT, member: true, tier: "SEED" });
    expect(walkIn.lines[0].unitPriceCents).toBe(38500);
    // Seed: 3% off instantly (the −5% member list is Bloom/Harvest only).
    expect(seed.lines[0].unitPriceCents).toBe(37345);
    expect(seed.lines[0].priceRule).toBe("Seed Rewards −3%");
    // Bloom: 7% tier price beats the −5% member list.
    expect(bloom.lines[0].unitPriceCents).toBe(35805);
    expect(bloom.lines[0].priceRule).toBe("Bloom Rewards −7%");
    expect(bloom.memberSavingsCents).toBe(38500 - 35805);
    expect(bloom.lines[1].unitPriceCents).toBe(62000);
    expect(bloom.lines[1].memberSavingsCents).toBe(0);
    expect(bloom.joinSavingsCents).toBe(0);
    // Walk-ins see what joining at Seed would save on this basket (not on the medicine).
    expect(walkIn.memberSavingsCents).toBe(0);
    expect(walkIn.joinSavingsCents).toBe(38500 - 37345);
    expect(bloom.pointsEstimate).toBeGreaterThan(0);
    expect(walkIn.pointsEstimate).toBe(0);
  });

  it("gives CBD supplements no member price, deal, markdown or points (s18A), until HQ clears them", () => {
    const member = {
      id: "m", name: "Rewards deal", kind: "MEMBER" as const, channel: null, tiers: [], storeIds: [], regionIds: [], adjustPct: null, startsAt: null, endsAt: null, active: true, priority: 0,
      items: [{ variantId: "oil", priceCents: 49900, minQty: 1 }], createdAt: "2026-01-01T00:00:00Z",
    };
    const d = data({ priceLists: [member], promotions: [promo({ id: "oil10", kind: "PERCENT", value: 10, productIds: ["p-oil"] }), promo({ id: "x2", kind: "MULTIPLIER", value: 200 })] });
    const items = [{ variantId: "oil", qty: 1 }];
    const harvest = priceBasket(d, items, { at: AT, member: true, tier: "HARVEST" });
    expect(harvest.lines[0]).toMatchObject({ unitPriceCents: 59500, priceRule: null, discountCents: 0, memberSavingsCents: 0, noEarn: true });
    expect(harvest.pointsEstimate).toBe(0);
    expect(priceBasket(d, items, { at: AT }).joinSavingsCents).toBe(0); // nothing to promise a walk-in either
    // Counsel clears CBD supplements: HQ unticks them and the member deal, the 10% and points apply again.
    const cleared = priceBasket({ ...d, compliance: { ...DEFAULT_COMPLIANCE, noIncentives: [] } }, items, { at: AT, member: true, tier: "HARVEST" });
    expect(cleared.lines[0].unitPriceCents).toBeLessThan(59500);
    expect(cleared.lines[0].noEarn).toBe(false);
    // The 10% deal now prices the line: no tier saving on top, but a deal price still earns points.
    expect(cleared.lines[0].noPoints).toBe("special");
    expect(cleared.pointsEstimate).toBeGreaterThan(0);
  });

  it("reports invalid promo codes and charges no VAT for non-VAT vendors", () => {
    const q = priceBasket(data({ vatRegistered: false }), [{ variantId: "balm", qty: 1 }], { at: AT, code: "NOPE" });
    expect(q.codeError).toBeTruthy();
    expect(q.vatCents).toBe(0);
  });
});

describe("till rules", () => {
  it("numbers receipts per device", () => {
    expect(receiptNumber("PTA01", "B", 42)).toBe("PTA01-B00042");
    expect(receiptNumber("CPT02", "A", 123456)).toBe("CPT02-A123456");
  });

  it("counts a cash drawer by denomination", () => {
    expect(DENOMINATIONS[0]).toBe(20000);
    expect(DENOMINATIONS.at(-1)).toBe(10);
    expect(countCash({ "20000": 2, "5000": 1, "500": 3, "10": 4, bogus: 9 } as Record<string, number>)).toBe(40000 + 5000 + 1500 + 40);
    expect(countCash({ "1000": -2 })).toBe(0);
    expect(denomLabel(20000)).toBe("R200");
    expect(denomLabel(50)).toBe("50c");
  });

  it("suggests likely cash tendered", () => {
    expect(quickCash(38500)).toEqual([38500, 39000, 40000, 50000]);
    expect(quickCash(10000)).toEqual([10000, 20000, 50000]);
    expect(quickCash(0)).toEqual([]);
    // No coin under 10c is in use: R113.93 is paid in cash as R113.90, and the 3c shows as rounding.
    expect(quickCash(11_393).slice(0, 2)).toEqual([11_390, 12_000]);
    expect(cashRounding({ method: "CASH", amountCents: 11_393, tenderedCents: 12_000, changeCents: 610 })).toBe(3);
    expect(cashRounding({ method: "CASH", amountCents: 11_393, tenderedCents: 11_390, changeCents: 0 })).toBe(3);
    expect(cashRounding({ method: "CASH", amountCents: 11_393, tenderedCents: 10_000, changeCents: 0 })).toBe(0);
    expect(cashRounding({ method: "CASH", amountCents: -11_393, tenderedCents: -11_390, changeCents: null })).toBe(-3);
    expect(quickCash(5)[0]).toBe(0);
    expect(cashRounding({ method: "CARD", amountCents: 11_393, tenderedCents: null, changeCents: null })).toBe(0);
  });

  it("classifies every compliance block the engine produces", () => {
    const flower = { name: "Sunset Kush · 3.5g", regClass: "THC" as const, grams: 3.5, qty: 1 };
    const a = checkCompliance({ items: [flower], channel: "POS", customer: null, storeLicences: ["THC"], staffCanDispense: false });
    expect(a.blocks.map(classifyBlock)).toEqual(["MEMBER", "AGE", "PATIENT", "DISPENSER"]);
    const b = checkCompliance({ items: [{ ...flower, qty: 20 }], channel: "POS", customer: { ageVerified: true, patient: { active: true, remainingGrams: 10 } }, storeLicences: ["THC"], staffCanDispense: true });
    expect(b.blocks.map(classifyBlock)).toEqual(["QUANTITY"]);
    const c = checkCompliance({ items: [flower], channel: "POS", customer: { ageVerified: true, age: 17 }, storeLicences: [] });
    expect(c.blocks.map(classifyBlock)).toEqual(["LICENCE", "UNDERAGE", "PATIENT"]);
    expect(classifyBlock("Daily limit is 30g per member (…)")).toBe("DAILY_LIMIT");
    expect(classifyBlock("Something new")).toBe("OTHER");
  });

  it("takes a member from their card while offline, to be checked on sync", () => {
    const m = offlineMember("HH0123456");
    expect(m).toMatchObject({ id: "", memberNo: "HH0123456", offline: true, ageVerified: false, patient: null, points: 0 });
    expect(checkCompliance({ items: [{ name: "Oil", regClass: "CBD", qty: 1 }], channel: "POS", customer: { ageVerified: m.ageVerified } }).blocks.map(classifyBlock)).toEqual(["AGE"]);
  });

  it("times online orders against the ready SLA", () => {
    const placed = new Date("2026-09-27T10:00:00Z");
    expect(orderSla(placed, null, new Date("2026-09-27T10:04:00Z"))).toEqual({ minutes: 4, state: "ok" });
    expect(orderSla(placed, null, new Date("2026-09-27T10:11:00Z")).state).toBe("warn");
    expect(orderSla(placed, null, new Date("2026-09-27T10:16:00Z")).state).toBe("late");
    expect(orderSla(placed, "2026-09-27T10:09:00Z", new Date("2026-09-27T12:00:00Z"))).toEqual({ minutes: 9, state: "ok" });
  });

  it("times a scheduled pick-up against its chosen time, late only once that has passed", () => {
    const pickup = "2026-09-27T14:00:00Z";
    expect(pickupSla(pickup, new Date("2026-09-27T10:16:00Z"))).toEqual({ minutes: 224, state: "ok" });
    expect(pickupSla(pickup, new Date("2026-09-27T13:40:00Z")).state).toBe("warn");
    expect(pickupSla(pickup, new Date("2026-09-27T14:00:00Z")).state).toBe("warn");
    expect(pickupSla(pickup, new Date("2026-09-27T14:05:00Z"))).toEqual({ minutes: -5, state: "late" });
  });

  it("caps points redemption", () => {
    expect(maxRedeemable({ balance: 5000, eligibleCents: 30000, dueCents: 45000, minRedeem: 20 })).toBe(3000);
    expect(maxRedeemable({ balance: 120, eligibleCents: 30000, dueCents: 45000, minRedeem: 20 })).toBe(120);
    expect(maxRedeemable({ balance: 19, eligibleCents: 30000, dueCents: 45000, minRedeem: 20 })).toBe(0);
    expect(maxRedeemable({ balance: 500, eligibleCents: 0, dueCents: 45000, minRedeem: 20 })).toBe(0);
    expect(maxRedeemable({ balance: 5000, eligibleCents: 30050, dueCents: 20099, minRedeem: 20 })).toBe(2009);
  });

  it("reads order collection QR codes", () => {
    expect(parseOrderQr("HHORDER:TC9D34:122801")).toEqual({ orderCode: "TC9D34", collectionCode: "122801" });
    expect(parseOrderQr(" hhorder:tc9d34:122801 ")).toEqual({ orderCode: "TC9D34", collectionCode: "122801" });
    expect(parseOrderQr("HHORDER:TC9D34")).toBeNull();
    expect(parseOrderQr("HHORDER:TC9D34:12AB01")).toBeNull();
    expect(parseOrderQr("HH0012345")).toBeNull();
    expect(memberNoFrom("HHORDER:HH00123:1234567")).toBeNull();
  });

  it("reads event ticket QR codes (HHRSVP:{code}) apart from member cards", () => {
    expect(rsvpTicketFrom("HHRSVP:K7Q2M9XA")).toBe("HHRSVP:K7Q2M9XA");
    expect(rsvpTicketFrom(" hhrsvp:k7q2m9xa ")).toBe("HHRSVP:K7Q2M9XA");
    expect(rsvpTicketFrom("HHRSVP:")).toBeNull();
    expect(rsvpTicketFrom("K7Q2M9XA")).toBeNull();
    expect(rsvpTicketFrom("HHORDER:TC9D34:122801")).toBeNull();
    expect(memberNoFrom("HHRSVP:HH234567")).toBeNull();
  });

  it("indexes the drops that still govern the till's variants", () => {
    const at = new Date("2026-09-27T10:00:00Z");
    const live = { id: "d1", variantIds: ["hat", "pin"], endsAt: "2026-10-02T00:00:00Z" };
    const upcoming = { id: "d2", variantIds: ["hoodie"], endsAt: null };
    const ended = { id: "d3", variantIds: ["tee"], endsAt: "2026-09-20T00:00:00Z" };
    const idx = dropIndex([live, upcoming, ended], at);
    expect([...idx.keys()].sort()).toEqual(["hat", "hoodie", "pin"]);
    expect(idx.get("pin")?.id).toBe("d1");
    expect(dropIndex(undefined, at).size).toBe(0);
  });

  it("masks phones, reads member QR codes and parses rand amounts", () => {
    expect(maskPhone("+27825551234")).toBe("082 ••• 1234");
    expect(memberNoFrom("HH0012345")).toBe("HH0012345");
    expect(memberNoFrom("hh://member/hh0100002?x=1")).toBe("HH0100002");
    expect(memberNoFrom("6001234000433")).toBeNull();
    // The card, Apple and Google passes all encode the bare member number: the till must read it back unchanged.
    const issued = `HH${String(100000 + 42).padStart(7, "0")}`;
    expect(memberNoFrom(issued)).toBe(issued);
    expect(memberNoFrom(` ${issued.toLowerCase()}\n`)).toBe(issued);
    expect(parseRands("R 1 234,50")).toBe(123450);
    expect(parseRands("385")).toBe(38500);
    expect(parseRands("12.345")).toBeNull();
    expect(parseRands("abc")).toBeNull();
  });

  it("generates v4 UUIDs for idempotent sale ids", () => {
    const id = uuid();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuid()).not.toBe(id);
  });
});

describe("till waits and offline members", () => {
  it("formats how long an order waited", () => {
    expect(fmtWait("2026-10-04T12:00:00Z", "2026-10-04T12:25:00Z")).toBe("25m");
    expect(fmtWait("2026-10-04T09:39:00Z", "2026-10-04T14:09:00Z")).toBe("4h 30m");
    expect(fmtWait("2026-10-01T10:00:00Z", "2026-10-03T13:00:00Z")).toBe("2d 3h");
  });
  it("takes a member by mobile offline, masked on screen", () => {
    const m = offlineMember("+27821234567");
    expect(m.offline).toBe(true);
    expect(m.memberNo).toBe("+27821234567");
    expect(m.lastName).toBe("082 ••• 4567");
    expect(offlineMember("HH0100002").lastName).toBe("HH0100002");
  });
});

describe("till receipts: who sold it, and where refunds went", () => {
  const text = (b: Uint8Array) => new TextDecoder("latin1").decode(b);
  const store = { code: "PTA01", name: "Hatfield", legalName: "Hatfield Herbal (Pty) Ltd", vatNumber: null, addressLine: "12 Burnett Street", suburb: "Hatfield", city: "Pretoria", postalCode: "0083", phone: null, licenceRef: null, receiptFooter: null };
  const sale = (over: Partial<ReceiptDTO> = {}): ReceiptDTO => ({
    id: "s1", number: "PTA01-B00042", kind: "SALE", channel: "POS", title: "Invoice", createdAt: "2026-10-04T12:03:00+02:00", offline: false, refundOf: null, staff: "Mia Manager", customer: null,
    lines: [{ id: "l1", variantId: "v1", name: "Test Haze", variantName: "3.5g", sku: "FLW", qty: 1, unitPriceCents: 65000, discountCents: 0, offerCents: 0, totalCents: 65000, vatCents: 0, refundedQty: 0 }],
    subtotalCents: 65000, discountCents: 0, offerCents: 0, offers: [], memberSavingsCents: 0, totalCents: 65000, vatCents: 0, pointsEarned: 0, pointsRedeemed: 0,
    payments: [{ method: "CARD", amountCents: 65000, tenderedCents: null, changeCents: null, provider: null, reference: null, cardBrand: null, cardLast4: "0005" }],
    promoCode: null, invoiceEmail: null, buyer: null, note: null, refunds: [], invoiceUrl: null, ...over,
  });

  it("names the seller and the dispenser when a dispenser completed someone else's sale", () => {
    expect(servedBy({ staff: "Mia Manager" })).toBe("Served by Mia Manager");
    expect(servedBy({ staff: "Mia Manager", soldBy: "Ben Budtender" })).toBe("Sold by Ben Budtender · dispensed by Mia Manager");
    expect(servedBy({ staff: "Mia Manager", soldBy: "Mia Manager" })).toBe("Served by Mia Manager");
    expect(text(receiptBytes(sale({ soldBy: "Ben Budtender" }), { cols: 48, store, devicePrefix: "B", cut: false }))).toContain("Sold by Ben Budtender - dispensed by Mia Manager\nTill B\n");
    expect(text(receiptBytes(sale(), { cols: 48, store, devicePrefix: "B", cut: false }))).toContain("Served by Mia Manager - till B");
  });

  it("prints a refund back to how they paid as a line per tender, and the Z-report's refunds by tender", () => {
    const credit = sale({
      kind: "REFUND", title: "Refund", refundOf: { id: "s0", number: "PTA01-B00041" }, totalCents: -39000,
      payments: [
        { method: "CASH", amountCents: -10000, tenderedCents: null, changeCents: null, provider: null, reference: null, cardBrand: null, cardLast4: null },
        { method: "CARD", amountCents: -29000, tenderedCents: null, changeCents: null, provider: null, reference: null, cardBrand: null, cardLast4: "0005" },
      ],
    });
    const t = text(receiptBytes(credit, { cols: 48, store, devicePrefix: "B", cut: false }));
    expect(t).toMatch(/Cash +-R100\.00/);
    expect(t).toMatch(/Card \*\*\*\* 0005 +-R290\.00/);
    const z = {
      shiftId: "s1", closed: true, store: { code: "PTA01", name: "Hatfield", legalName: store.legalName, vatNumber: null }, device: null, openedAt: "2026-10-04T08:00:00+02:00", closedAt: "2026-10-04T18:00:00+02:00", openedBy: "Mia", closedBy: "Mia",
      sales: { count: 1, grossCents: 39000, vatCents: 0, netCents: 39000, discountCents: 0, memberSavingsCents: 0, units: 1 },
      refunds: { count: 1, totalCents: 39000 },
      refundTenders: [{ method: "CARD", label: "Card", amountCents: 29000, count: 1 }, { method: "CASH", label: "Cash", amountCents: 10000, count: 1 }],
      online: { count: 0, grossCents: 0 }, tenders: [], points: { issued: 0, redeemed: 0 },
      cash: { floatCents: 100000, cashNetCents: 0, expectedCents: 100000, countedCents: 100000, varianceCents: 0, counts: null }, takingsCents: 0, notes: null, emailedTo: null,
    } satisfies ZReport;
    const zt = text(zReportBytes(z, { cols: 48, cut: false }));
    expect(zt).toMatch(/Refunds \(1\) +-R390\.00\n {2}Card \(1\) +-R290\.00\n {2}Cash \(1\) +-R100\.00/);
  });
});

describe("new online orders at the till", () => {
  it("announces only orders not seen before, and nothing on the first read", async () => {
    const { freshOrders, ordersWaitingText } = await import("@/components/pos/lib/rules");
    expect(freshOrders(null, ["a", "b"])).toBe(0); // opening the till sets the baseline
    expect(freshOrders(new Set(["a"]), ["a"])).toBe(0);
    expect(freshOrders(new Set(["a"]), ["a", "b", "c"])).toBe(2);
    expect(freshOrders(new Set(["a", "b"]), ["c"])).toBe(1); // two packed, one new: the count fell but one is new
    expect(ordersWaitingText(1)).toBe("1 new order waiting");
    expect(ordersWaitingText(3)).toBe("3 new orders waiting");
  });
});

describe("outbox when the tablet's storage is full", () => {
  it("reports the failed write, keeps the sale in memory and saves it once the storage takes it", async () => {
    const { vi } = await import("vitest");
    const disk = new Map<string, string>();
    let full = false;
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => disk.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (full) throw new Error("QuotaExceededError");
        disk.set(k, v);
      },
      removeItem: (k: string) => void disk.delete(k),
    });
    const { enqueue, loadOutbox, outboxUnsaved, retryOutboxSave, updateQueued } = await import("@/components/pos/lib/storage");
    const item = (id: string) => ({ payload: { id, number: id }, deviceId: "d1", totalCents: 1000, queuedAt: "2026-01-01T00:00:00Z", attempts: 0 }) as never;
    try {
      expect(enqueue(item("s1"))).toBe(true);
      expect(outboxUnsaved()).toBe(false);

      full = true;
      expect(enqueue(item("s2"))).toBe(false);
      expect(outboxUnsaved()).toBe(true);
      expect(loadOutbox().map((i) => i.payload.id)).toEqual(["s1", "s2"]); // still there for this session
      expect(JSON.parse(disk.get("hh-pos:v1:outbox")!)).toHaveLength(1); // but not on disk
      expect(retryOutboxSave()).toBe(false);

      full = false;
      expect(retryOutboxSave()).toBe(true);
      expect(outboxUnsaved()).toBe(false);
      expect(JSON.parse(disk.get("hh-pos:v1:outbox")!)).toHaveLength(2);

      // Synced while the storage is full: an emptied outbox is a removal, which always sticks.
      full = true;
      expect(enqueue(item("s3"))).toBe(false);
      for (const id of ["s1", "s2", "s3"]) updateQueued(id, () => null);
      expect(outboxUnsaved()).toBe(false);
      expect(loadOutbox()).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
