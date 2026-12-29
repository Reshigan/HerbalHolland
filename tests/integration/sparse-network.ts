// A network shaped like the live one in its first week, for the daily report: four stores and a DC, trading only since
// 24 December 2026. Bluff and Hillcrest take a handful of sales a day, Raisethorpe one sale on the 26th, and Hilton has
// a till but has never sold. No wholesale accounts or invoices, a few members, no earlier month. The report for
// 28 December goes out at 05:00 SAST on the 29th (SPARSE_NOW). Rollups are written as the till would have written them.
import { db, tx } from "@/server/db";
import { putStock } from "@/server/inventory";
import { DEFAULT_SETTINGS } from "@/server/settings";

export const SPARSE_NOW = new Date("2026-12-29T03:00:00Z");
export const SPARSE_DAY = "2026-12-28";
const DAYS = ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"];
/** A SAST wall-clock time as a Date. */
const sast = (day: string, h: number, m = 0) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8), h - 2, m));
const dateCol = (day: string) => new Date(`${day}T00:00:00Z`);

// Sales per store and day: [hour, [item index, qty][], member?]. Small, uneven, as a first week is.
type SaleSpec = [number, [number, number][], boolean];
const PLAN: Record<string, Record<string, SaleSpec[]>> = {
  BLF: {
    "2026-12-24": [[10, [[0, 1]], true], [12, [[2, 1], [5, 1]], false], [15, [[1, 1]], true], [17, [[0, 1], [3, 2]], true]],
    "2026-12-25": [[11, [[4, 1]], false], [13, [[0, 1]], true]],
    "2026-12-26": [[10, [[1, 1]], true], [11, [[0, 2]], true], [14, [[6, 1]], false], [16, [[2, 1]], true], [18, [[3, 1], [5, 2]], false]],
    "2026-12-27": [[12, [[0, 1]], true], [15, [[7, 1]], true], [16, [[1, 1], [5, 1]], false]],
    "2026-12-28": [[9, [[0, 1]], true], [11, [[2, 1]], true], [13, [[4, 1], [5, 1]], false], [15, [[1, 1]], true], [16, [[0, 1], [3, 1]], true], [17, [[6, 1]], false]],
  },
  HLC: {
    "2026-12-24": [[11, [[1, 1]], true], [14, [[0, 1]], false], [16, [[5, 2]], false]],
    "2026-12-26": [[10, [[3, 1]], true], [12, [[0, 1], [2, 1]], true], [15, [[4, 1]], false], [17, [[1, 1]], true]],
    "2026-12-27": [[11, [[0, 1]], false], [14, [[6, 1]], true]],
    "2026-12-28": [[10, [[2, 1]], true], [12, [[0, 1]], false], [14, [[1, 1], [5, 1]], true], [16, [[3, 1]], false]],
  },
  RTP: { "2026-12-26": [[13, [[0, 1]], false]] },
};

export async function buildSparseNetwork() {
  await db.setting.create({ data: { key: "launch", value: { ...DEFAULT_SETTINGS.launch, phase: "STORES" } } });
  const region = await db.region.create({ data: { code: "KZN", name: "KwaZulu-Natal" } });
  const hq = await db.company.create({ data: { kind: "FRANCHISOR", name: "Herbal Holland", legalName: "Herbal Holland (Pty) Ltd", vatNumber: "4870123456", email: "hq@example.co.za" } });
  const base = { city: "Durban", province: "KZN" as const, postalCode: "4001", regionId: region.id, companyId: hq.id, licences: [] };
  const dc = await db.store.create({ data: { ...base, suburb: "Pinetown", code: "DC-DBN", slug: "dc-dbn", name: "Durban Distribution Centre", kind: "WAREHOUSE", addressLine: "1 Old Main Rd" } });
  const mk = (code: string, name: string, suburb: string) => db.store.create({ data: { ...base, suburb, code, slug: code.toLowerCase(), name, dcId: dc.id, addressLine: `1 ${name} Rd` } });
  const stores = { BLF: await mk("BLF", "Bluff", "Bluff"), HLC: await mk("HLC", "Hillcrest", "Hillcrest"), HLT: await mk("HLT", "Hilton", "Hilton"), RTP: await mk("RTP", "Raisethorpe", "Raisethorpe") };
  const staff: Record<string, string> = {};
  for (const [code, s] of Object.entries(stores)) {
    await db.device.create({ data: { storeId: s.id, name: "Till 1", prefix: code, tokenHash: `sparse-${code}`, lastSeenAt: sast(SPARSE_DAY, 9) } });
    staff[code] = (await db.user.create({ data: { name: `${s.name} manager`, role: "MANAGER", storeId: s.id, canDispense: false } })).id;
  }

  const cat = async (slug: string, name: string) => db.category.create({ data: { slug, name, icon: "Leaf" } });
  const [oils, care, smoking, food] = [await cat("oils", "CBD oils"), await cat("care", "Body care"), await cat("smoking", "Papers and smoking"), await cat("food", "Food and drink")];
  const items: [string, string, string, "CBD" | "CBD_TOPICAL" | "ACCESSORY" | "CBD_FOOD", number, number][] = [
    ["Calm CBD Oil 600mg", "30ml", oils.id, "CBD", 59_500, 17_000],
    ["Rest CBD Oil 300mg", "30ml", oils.id, "CBD", 39_500, 11_500],
    ["Recover CBD Muscle Balm", "50ml", care.id, "CBD_TOPICAL", 29_900, 8_900],
    ["Classic Papers", "Booklet", smoking.id, "ACCESSORY", 2_500, 700],
    ["Hemp Hand Cream", "75ml", care.id, "CBD_TOPICAL", 18_900, 5_200],
    ["Rooibos & CBD Tea", "20 bags", food.id, "CBD_FOOD", 8_900, 2_600],
    ["CBD Softgels 10mg", "30 capsules", oils.id, "CBD", 44_900, 13_000],
    ["Smell-proof Pouch", "One size", smoking.id, "ACCESSORY", 14_900, 4_100],
  ];
  const variants: Awaited<ReturnType<typeof db.variant.create>>[] = [];
  for (const [i, [name, size, categoryId, regClass, price, cost]] of items.entries()) {
    const p = await db.product.create({ data: { slug: `sparse-${i}`, name, categoryId, description: "x", regClass, effects: [], flavours: [], claims: [] } });
    variants.push(await db.variant.create({ data: { productId: p.id, sku: `SP-${i}`, name: size, priceCents: price, wholesaleCents: Math.round(price * 0.45), costCents: cost } }));
  }
  // Stock: each store opened with a few of everything (sales take it down); the DC holds the rest. Two oil batches expire
  // within 60 days. Bluff runs low on the Calm oil and Hillcrest sells out of the balm.
  const batches: Awaited<ReturnType<typeof db.batch.create>>[] = [];
  for (const [i, v] of variants.entries()) batches.push(await db.batch.create({ data: { variantId: v.id, code: `SP-${i}-A`, supplier: "Test", packedAt: sast("2026-11-01", 9), expiresAt: i < 2 ? sast("2027-02-10", 0) : sast("2027-10-01", 0) } }));
  const opening = [8, 6, 6, 20, 5, 8, 4, 6];
  await tx(async (t) => {
    for (const s of Object.values(stores)) for (const [i, v] of variants.entries()) await putStock(t, { storeId: s.id, variantId: v.id, batchId: batches[i].id, qty: s === stores.HLC && i === 2 ? 2 : opening[i], unitCostCents: v.costCents, type: "RECEIVE" });
    for (const [i, v] of variants.entries()) await putStock(t, { storeId: dc.id, variantId: v.id, batchId: batches[i].id, qty: 60, unitCostCents: v.costCents, type: "RECEIVE" });
  });
  await db.storeVariant.createMany({ data: Object.values(stores).flatMap((s) => variants.map((v) => ({ storeId: s.id, variantId: v.id, reorderPoint: 2, parLevel: 6 }))) });

  // Members: a few a day since the 20th; one at 02:00 on the 28th (inside the report day) and one at 01:00 on the 29th
  // (inside the last 24 hours, but not the report day).
  const joins = [["2026-12-20", 10], ["2026-12-22", 11], ["2026-12-24", 10], ["2026-12-24", 15], ["2026-12-26", 12], ["2026-12-27", 16], ["2026-12-28", 2], ["2026-12-28", 14], ["2026-12-29", 1]] as const;
  const members = [];
  for (const [i, [day, h]] of joins.entries()) {
    const at = sast(day, h);
    members.push(await db.customer.create({ data: { memberNo: `HH90${String(i).padStart(5, "0")}`, phone: `+2782900${String(i).padStart(4, "0")}`, firstName: `Sparse${i}`, dob: new Date("1990-01-01"), ageCheck: "ID_NUMBER", ageVerifiedAt: at, referralCode: `SPR${i}`, homeStoreId: stores.BLF.id, createdAt: at } }));
  }

  // Sales, with the rollups the till writes as it posts them, and each day's shift cashed up (Bluff R20 short on the 28th).
  let no = 0;
  const statKey = (sid: string, day: string) => `${sid}|${day}`;
  const storeStat = new Map<string, { storeId: string; day: string; sales: number; units: number; gross: number; vat: number; cost: number; members: number; card: number; cash: number }>();
  const variantStat = new Map<string, { storeId: string; day: string; variantId: string; units: number; net: number; cost: number }>();
  for (const [code, byDay] of Object.entries(PLAN)) {
    const s = stores[code as keyof typeof stores];
    for (const [day, sales] of Object.entries(byDay)) {
      let cash = 0;
      for (const [k, [h, lines, member]] of sales.entries()) {
        const at = sast(day, h, 7 * k);
        const ls = lines.map(([i, qty]) => {
          const v = variants[i], total = v.priceCents * qty, vat = Math.round((total * 15) / 115);
          return { variantId: v.id, qty, unitPriceCents: v.priceCents, totalCents: total, vatCents: vat, costCents: v.costCents * qty, allocations: [{ batchId: batches[i].id, qty, unitCostCents: v.costCents }] };
        });
        const total = ls.reduce((n, l) => n + l.totalCents, 0), vat = ls.reduce((n, l) => n + l.vatCents, 0), cost = ls.reduce((n, l) => n + l.costCents, 0);
        const byCash = k % 3 === 2;
        await db.sale.create({ data: { id: `sparse-${++no}`, number: `${code}-${no}`, storeId: s.id, customerId: member ? members[k % members.length].id : null, subtotalCents: total, totalCents: total, vatCents: vat, costCents: cost, createdAt: at, lines: { create: ls } } });
        const st = storeStat.get(statKey(s.id, day)) ?? storeStat.set(statKey(s.id, day), { storeId: s.id, day, sales: 0, units: 0, gross: 0, vat: 0, cost: 0, members: 0, card: 0, cash: 0 }).get(statKey(s.id, day))!;
        st.sales++; st.units += ls.reduce((n, l) => n + l.qty, 0); st.gross += total; st.vat += vat; st.cost += cost; st.members += member ? 1 : 0;
        if (byCash) { st.cash += total; cash += total; } else st.card += total;
        for (const l of ls) {
          await db.stockLevel.updateMany({ where: { storeId: s.id, variantId: l.variantId }, data: { onHand: { decrement: l.qty } } });
          const vk = `${s.id}|${day}|${l.variantId}`;
          const vs = variantStat.get(vk) ?? variantStat.set(vk, { storeId: s.id, day, variantId: l.variantId, units: 0, net: 0, cost: 0 }).get(vk)!;
          vs.units += l.qty; vs.net += l.totalCents - l.vatCents; vs.cost += l.costCents;
        }
      }
      const short = code === "BLF" && day === SPARSE_DAY ? 2_000 : 0;
      await db.shift.create({ data: { storeId: s.id, openedById: staff[code], openingFloatCents: 50_000, openedAt: sast(day, 8, 30), closedAt: sast(day, 18, 30), expectedCashCents: 50_000 + cash, countedCashCents: 50_000 + cash - short } });
    }
  }
  await db.dailyStoreStat.createMany({ data: [...storeStat.values()].map((x) => ({ storeId: x.storeId, date: dateCol(x.day), channel: "POS" as const, sales: x.sales, units: x.units, grossCents: x.gross, vatCents: x.vat, costCents: x.cost, members: x.members, cardCents: x.card, cashCents: x.cash })) });
  await db.dailyVariantStat.createMany({ data: [...variantStat.values()].map((x) => ({ storeId: x.storeId, date: dateCol(x.day), variantId: x.variantId, units: x.units, netCents: x.net, costCents: x.cost })) });
  return { stores, dc, variants, members, days: DAYS };
}
