// Store scorecard (one row per store: trading, margin, members, THC share, stock health) and the
// product mix (category and class mix, THC grams and buyers). Trading figures come from the rollups;
// THC buyers read raw sales, bounded by the report's stores and range.
import { db, Prisma } from "../db";
import { availability, availKey } from "../inventory";
import { getSettings } from "../settings";
import { addDays, dayKey, rangeFromParams, type DateRange } from "@/lib/format";
import { delta, previousRange, toDateRanges } from "@/lib/ranges";
import { sastDay } from "../sql";
import { cashWaitingByStore } from "./finance";
import type { ReportChart, ReportCtx, ReportDef, Row, Table } from "./types";
import { STAT_SUMS, bounds, eachDay, ratio, retailIds, statWhere, storeDrill, storeLabel, summaryOf } from "./util";

const inList = (ids: readonly string[]) => Prisma.sql`SELECT value FROM json_each(${JSON.stringify(ids)})`;
const inSet = (vals: readonly string[]) => Prisma.sql`IN (SELECT value FROM json_each(${JSON.stringify(vals)}))`;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Net sales, cost, units and grams per store × regulatory class, from DailyVariantStat. */
async function classMix(storeIds: string[], from: Date, to: Date) {
  return db.$queryRaw<{ storeId: string; regClass: string; net: number; cost: number; units: number; grams: number }[]>`
    SELECT d."storeId", p."regClass", cast(SUM(d."netCents") AS real) AS net, cast(SUM(d."costCents") AS real) AS cost,
      cast(SUM(d.units) AS real) AS units, cast(SUM(d.units * COALESCE(v.grams, 0)) AS real) AS grams
    FROM "DailyVariantStat" d JOIN "Variant" v ON v.id = d."variantId" JOIN "Product" p ON p.id = v."productId"
    WHERE d."storeId" IN (${inList(storeIds)}) AND d.date >= ${from} AND d.date <= ${to}
    GROUP BY 1, 2`;
}

// Stock health reads live stock levels per store: fine for a pilot network, heavy across hundreds of stores.
// ponytail: skipped above 60 stores; roll stock health into a nightly stat if the scorecard is run network-wide at scale.
const STOCK_HEALTH_MAX_STORES = 60;

async function stockHealth(storeIds: string[]) {
  if (!storeIds.length || storeIds.length > STOCK_HEALTH_MAX_STORES) return null;
  const [ranged, avail] = await Promise.all([
    db.storeVariant.findMany({
      where: { storeId: { in: storeIds }, variant: { active: true, product: { status: "ACTIVE" } } },
      select: { storeId: true, variantId: true, reorderPoint: true, variant: { select: { costCents: true } } },
    }),
    availability(storeIds),
  ]);
  const out = new Map<string, { lines: number; out: number; low: number; valueCents: number }>();
  for (const r of ranged) {
    const a = avail.get(availKey(r.storeId, r.variantId))?.available ?? 0;
    const s = out.get(r.storeId) ?? { lines: 0, out: 0, low: 0, valueCents: 0 };
    s.lines++;
    if (a <= 0) s.out++;
    else if (a <= r.reorderPoint) s.low++;
    s.valueCents += Math.max(0, a) * r.variant.costCents;
    out.set(r.storeId, s);
  }
  return out;
}

// ── Store scorecard ─────────────────────────────────────────────────────────
export const storeScorecard: ReportDef = {
  key: "store-scorecard",
  title: "Store scorecard",
  description: "How is each store doing? Sales and growth, basket, margin, members, THC share and stock health in one row.",
  group: "Sales",
  scopes: ["hq", "store"],
  filters: ["range"],
  defaultRange: "7d",
  async run(ctx) {
    const ids = retailIds(ctx);
    const prevR = previousRange(ctx.range);
    const where = { ...statWhere(ctx), storeId: { in: ids } };
    const [cur, before, mix, health, extras] = await Promise.all([
      db.dailyStoreStat.groupBy({ by: ["storeId"], where, _sum: STAT_SUMS }),
      db.dailyStoreStat.groupBy({ by: ["storeId"], where: { ...statWhere(ctx, prevR), storeId: { in: ids } }, _sum: { grossCents: true, vatCents: true } }),
      ids.length ? classMix(ids, ctx.range.fromDate, ctx.range.toDate) : Promise.resolve([]),
      stockHealth(ids),
      scorecardExtras(ctx, ids),
    ]);
    const now = new Map(cur.map((x) => [x.storeId, summaryOf(x._sum)]));
    const prev = new Map(before.map((x) => [x.storeId, (x._sum.grossCents ?? 0) - (x._sum.vatCents ?? 0)]));
    const thc = new Map<string, { net: number; grams: number }>();
    for (const m of mix) if (m.regClass === "THC") thc.set(m.storeId, { net: m.net, grams: m.grams });

    const list = ids.map((id) => ({ id, s: now.get(id) ?? summaryOf(null), prev: prev.get(id) ?? 0 })).sort((a, b) => b.s.netCents - a.s.netCents);
    const rows: Row[] = list.map((x, i) => {
      const st = ctx.stores.get(x.id)!;
      const h = health?.get(x.id);
      const t = thc.get(x.id);
      return {
        _link: "store", _href: storeDrill(ctx, st.code, "sales-overview"),
        rank: i + 1, store: storeLabel(ctx, x.id), code: st.code, status: st.status,
        net: x.s.netCents, growth: delta(x.s.netCents, x.prev), sales: x.s.sales,
        atv: x.s.sales ? x.s.atvCents : null, upt: x.s.sales ? Math.round(x.s.upt * 100) / 100 : null,
        margin: x.s.netCents ? x.s.marginPct : null, gp: x.s.grossProfitCents,
        members: x.s.sales ? x.s.memberRate : null,
        thcShare: ratio(t?.net ?? 0, x.s.netCents), thcGrams: Math.round((t?.grams ?? 0) * 10) / 10,
        discount: ratio(x.s.discountCents, x.s.grossCents + x.s.discountCents),
        outOfStock: h ? h.out : null, low: h ? h.low : null, stockValue: h ? h.valueCents : null,
      };
    });
    const t = summaryOf(Object.fromEntries(Object.keys(STAT_SUMS).map((k) => [k, cur.reduce((s, x) => s + ((x._sum as Record<string, number | null>)[k] ?? 0), 0)])));
    const prevTotal = list.reduce((s, x) => s + x.prev, 0);
    const thcNet = [...thc.values()].reduce((s, x) => s + x.net, 0);
    const thcGrams = [...thc.values()].reduce((s, x) => s + x.grams, 0);
    const outTotal = health ? [...health.values()].reduce((s, x) => s + x.out, 0) : null;
    const { extra, chart } = extras(cur, list.map((x) => x.id));
    return {
      title: "Scorecard",
      columns: [
        { key: "rank", label: "#", format: "number" },
        { key: "store", label: "Store" },
        { key: "code", label: "Code", csvOnly: true },
        { key: "status", label: "Status", csvOnly: true },
        { key: "net", label: "Net sales", format: "zar" },
        { key: "growth", label: "vs prior", format: "pct" },
        { key: "sales", label: "Baskets", format: "number" },
        { key: "atv", label: "Avg basket", format: "zar" },
        { key: "upt", label: "Items / basket", format: "number" },
        { key: "margin", label: "Margin", format: "pct" },
        { key: "gp", label: "Gross profit", format: "zar", csvOnly: true },
        { key: "members", label: "Member sales", format: "pct" },
        { key: "thcShare", label: "THC share", format: "pct" },
        { key: "thcGrams", label: "THC grams", format: "number" },
        { key: "discount", label: "Discount rate", format: "pct", csvOnly: true },
        { key: "outOfStock", label: "Out of stock", format: "number" },
        { key: "low", label: "Low stock", format: "number" },
        { key: "stockValue", label: "Stock at cost", format: "zar" },
      ],
      rows,
      totals: {
        rank: "", store: "Total", net: t.netCents, growth: delta(t.netCents, prevTotal), sales: t.sales,
        atv: t.sales ? t.atvCents : null, upt: t.sales ? Math.round(t.upt * 100) / 100 : null, margin: t.netCents ? t.marginPct : null,
        gp: t.grossProfitCents, members: t.sales ? t.memberRate : null, thcShare: ratio(thcNet, t.netCents), thcGrams: Math.round(thcGrams * 10) / 10,
        outOfStock: outTotal, low: health ? [...health.values()].reduce((s, x) => s + x.low, 0) : null,
        stockValue: health ? [...health.values()].reduce((s, x) => s + x.valueCents, 0) : null,
      },
      summary: [
        { label: "Net sales (ex VAT)", value: t.netCents, format: "zar", delta: delta(t.netCents, prevTotal) },
        { label: "Margin", value: t.netCents ? t.marginPct : null, format: "pct", sub: "on cost prices loaded" },
        { label: "THC share of sales", value: ratio(thcNet, t.netCents), format: "pct", sub: `${Math.round(thcGrams)} g sold` },
        { label: "Out-of-stock lines", value: outTotal, format: "number", sub: health ? "across ranged products" : "too many stores to check live" },
      ],
      chart,
      extra,
      note: "Margin uses the cost prices loaded per product. Stock health and cash waiting are live (today); week and month to date run to the last day chosen; the rest covers the chosen dates.",
      empty: "No retail stores in this view.",
    };
  },
};

// ── THC and product mix ─────────────────────────────────────────────────────
const CLASS_LABEL: Record<string, string> = {
  THC: "THC", CBD: "CBD", CBD_FOOD: "CBD food", CBD_TOPICAL: "CBD topical", HEMP: "Hemp", SUPPLEMENT: "Supplements",
  ACCESSORY: "Accessories", APPAREL: "Apparel", GROW: "Grow",
};

export const productMix: ReportDef = {
  key: "thc-product-mix",
  title: "THC and product mix",
  description: "What share of sales is THC, how many grams went out and to how many buyers, and how does the category mix look?",
  group: "Sales",
  scopes: ["store", "hq"],
  filters: ["range"],
  defaultRange: "7d",
  async run(ctx) {
    const ids = retailIds(ctx);
    if (!ids.length) return { columns: [], rows: [], empty: "No retail stores in this view." };
    const { start, end } = bounds(ctx);
    const { compliance } = await getSettings();
    const [cats, classes, buyers] = await Promise.all([
      db.$queryRaw<{ category: string; regClass: string; net: number; cost: number; units: number; grams: number }[]>`
        SELECT c.name AS category, p."regClass", cast(SUM(d."netCents") AS real) AS net, cast(SUM(d."costCents") AS real) AS cost,
          cast(SUM(d.units) AS real) AS units, cast(SUM(d.units * COALESCE(v.grams, 0)) AS real) AS grams
        FROM "DailyVariantStat" d JOIN "Variant" v ON v.id = d."variantId" JOIN "Product" p ON p.id = v."productId" JOIN "Category" c ON c.id = p."categoryId"
        WHERE d."storeId" IN (${inList(ids)}) AND d.date >= ${ctx.range.fromDate} AND d.date <= ${ctx.range.toDate}
        GROUP BY 1, 2`,
      classMix(ids, ctx.range.fromDate, ctx.range.toDate),
      db.$queryRaw<{ storeId: string; buyers: number; baskets: number; anon: number }[]>`
        SELECT s."storeId", cast(COUNT(DISTINCT s."customerId") AS real) AS buyers, cast(COUNT(DISTINCT s.id) AS real) AS baskets,
          cast(COUNT(DISTINCT CASE WHEN s."customerId" IS NULL THEN s.id END) AS real) AS anon
        FROM "Sale" s JOIN "SaleLine" l ON l."saleId" = s.id JOIN "Variant" v ON v.id = l."variantId" JOIN "Product" p ON p.id = v."productId"
        WHERE s."storeId" IN (${inList(ids)}) AND s."createdAt" >= ${start} AND s."createdAt" < ${end} AND s.kind = 'SALE'
          AND p."regClass" ${inSet(compliance.licensedOnly)}
        GROUP BY 1`,
    ]);

    // Merge the category rows (a category can hold several classes).
    const byCat = new Map<string, { net: number; cost: number; units: number; grams: number; thc: number }>();
    for (const r of cats) {
      const c = byCat.get(r.category) ?? { net: 0, cost: 0, units: 0, grams: 0, thc: 0 };
      c.net += r.net; c.cost += r.cost; c.units += r.units;
      if (r.regClass === "THC") { c.grams += r.grams; c.thc += r.net; }
      byCat.set(r.category, c);
    }
    const total = [...byCat.values()].reduce((s, x) => s + x.net, 0);
    const rows: Row[] = [...byCat.entries()]
      .sort((a, b) => b[1].net - a[1].net)
      .map(([category, x]) => ({
        category, net: x.net, share: ratio(x.net, total), units: x.units, margin: ratio(x.net - x.cost, x.net),
        grams: x.grams ? Math.round(x.grams * 10) / 10 : null, thcShare: ratio(x.thc, x.net),
      }));

    const byClass = new Map<string, { net: number; units: number; grams: number }>();
    for (const r of classes) {
      const c = byClass.get(r.regClass) ?? { net: 0, units: 0, grams: 0 };
      c.net += r.net; c.units += r.units; c.grams += r.grams;
      byClass.set(r.regClass, c);
    }
    const thc = byClass.get("THC") ?? { net: 0, units: 0, grams: 0 };
    const b = buyers.reduce((s, x) => ({ buyers: s.buyers + x.buyers, baskets: s.baskets + x.baskets, anon: s.anon + x.anon }), { buyers: 0, baskets: 0, anon: 0 });

    // Per store (only when the view covers several stores).
    const perStore: Row[] = ids.length > 1
      ? ids.map((id) => {
          const ms = classes.filter((m) => m.storeId === id);
          const net = ms.reduce((s, m) => s + m.net, 0);
          const t = ms.find((m) => m.regClass === "THC");
          const by = buyers.find((x) => x.storeId === id);
          return {
            _href: storeDrill(ctx, ctx.stores.get(id)!.code, "thc-product-mix"), store: storeLabel(ctx, id),
            net, thcNet: t?.net ?? 0, thcShare: ratio(t?.net ?? 0, net), grams: Math.round((t?.grams ?? 0) * 10) / 10,
            buyers: by?.buyers ?? 0, baskets: by?.baskets ?? 0,
          };
        }).sort((a, c) => (c.net as number) - (a.net as number))
      : [];

    return {
      title: "By category",
      columns: [
        { key: "category", label: "Category" },
        { key: "net", label: "Net sales", format: "zar" },
        { key: "share", label: "Share", format: "pct" },
        { key: "units", label: "Units", format: "number" },
        { key: "margin", label: "Margin", format: "pct" },
        { key: "grams", label: "THC grams", format: "number" },
        { key: "thcShare", label: "THC part", format: "pct", csvOnly: true },
      ],
      rows,
      totals: { category: "Total", net: total, share: total ? 1 : null, units: rows.reduce((s, r) => s + (r.units as number), 0), grams: Math.round(thc.grams * 10) / 10 },
      summary: [
        { label: "THC share of sales", value: ratio(thc.net, total), format: "pct", sub: `of net sales ex VAT` },
        { label: "THC grams sold", value: Math.round(thc.grams * 10) / 10, format: "number", sub: "flower and products with a gram weight" },
        { label: "THC buyers", value: b.buyers, format: "number", sub: b.anon ? `+ ${b.anon} baskets with no member` : `${b.baskets} baskets` },
        { label: "Grams per buyer", value: b.buyers ? Math.round((thc.grams / b.buyers) * 10) / 10 : null, format: "number", sub: `limit ${compliance.dailyLimitGrams} g a day` },
      ],
      chart: rows.length ? { kind: "donut", title: "Category mix", format: "zar", data: rows.slice(0, 8).map((r) => ({ label: r.category as string, value: r.net as number })) } : null,
      extra: [
        {
          title: "By product class",
          columns: [
            { key: "cls", label: "Class" }, { key: "net", label: "Net sales", format: "zar" }, { key: "share", label: "Share", format: "pct" },
            { key: "units", label: "Units", format: "number" }, { key: "grams", label: "Grams", format: "number" },
          ],
          rows: [...byClass.entries()].sort((a, c) => c[1].net - a[1].net).map(([cls, x]) => ({
            cls: CLASS_LABEL[cls] ?? cls, net: x.net, share: ratio(x.net, total), units: x.units, grams: x.grams ? Math.round(x.grams * 10) / 10 : null,
          })),
        },
        ...(perStore.length
          ? [{
              title: "THC by store",
              columns: [
                { key: "store", label: "Store" }, { key: "net", label: "Net sales", format: "zar" as const }, { key: "thcNet", label: "THC sales", format: "zar" as const },
                { key: "thcShare", label: "THC share", format: "pct" as const }, { key: "grams", label: "Grams", format: "number" as const },
                { key: "buyers", label: "Buyers", format: "number" as const }, { key: "baskets", label: "THC baskets", format: "number" as const },
              ],
              rows: perStore,
            }]
          : []),
      ],
      note: `Grams count products with a gram weight (flower). Edibles, oils, vapes and concentrates count in sales and units, not grams. Range ${isoDay(ctx.range.fromDate)} to ${isoDay(ctx.range.toDate)}.`,
      empty: "No sales in this period yet.",
    };
  },
};

// ── Scorecard extras: week/month to date, daily trend, tenders, deposits, repeat members ──
type Ctx = ReportCtx;
const sumOf = (rows: { storeId: string; _sum: Record<string, number | null> }[]) => new Map(rows.map((x) => [x.storeId, summaryOf(x._sum)]));

/** Loads the extra tables; call the result with the range totals and the store order to build them. */
async function scorecardExtras(ctx: Ctx, ids: string[]) {
  const p = toDateRanges(ctx.range.to);
  const trendR = ctx.range.days >= 7 ? ctx.range : rangeFromParams({ from: dayKey(addDays(ctx.range.toDate, -13)), to: ctx.range.to });
  const grp = (r: DateRange) => db.dailyStoreStat.groupBy({ by: ["storeId"], where: { ...statWhere(ctx, r), storeId: { in: ids } }, _sum: STAT_SUMS });
  const [wtd, wtdPrev, mtd, mtdPrev, daily, shifts, deps, waiting, repeat] = await Promise.all([
    grp(p.wtd), grp(p.wtdPrev), grp(p.mtd), grp(p.mtdPrev),
    db.dailyStoreStat.groupBy({ by: ["storeId", "date"], where: { ...statWhere(ctx, trendR), storeId: { in: ids } }, _sum: { grossCents: true, vatCents: true } }),
    db.$queryRaw<{ storeId: string; cash: number }[]>`
      SELECT "storeId", cast(SUM(MAX("countedCashCents" - "openingFloatCents", 0)) AS real) AS cash FROM "Shift"
      WHERE "storeId" IN (${inList(ids)}) AND "closedAt" >= ${p.mtd.start} AND "closedAt" < ${p.mtd.end} AND "countedCashCents" IS NOT NULL
      GROUP BY 1`,
    db.$queryRaw<{ storeId: string; banked: number; diff: number; pending: number; queried: number; last: string | null }[]>`
      SELECT "storeId", cast(SUM("amountCents") AS real) AS banked, cast(SUM("amountCents" - "expectedCents") AS real) AS diff,
        cast(SUM(CASE WHEN status = 'RECORDED' THEN 1 ELSE 0 END) AS real) AS pending,
        cast(SUM(CASE WHEN status = 'QUERIED' THEN 1 ELSE 0 END) AS real) AS queried, MAX(${sastDay('"bankedOn"')}) AS last
      FROM "CashDeposit" WHERE "storeId" IN (${inList(ids)}) AND "bankedOn" >= ${p.mtd.fromDate} AND "bankedOn" <= ${p.mtd.toDate}
      GROUP BY 1`,
    cashWaitingByStore(ids, ctx.now),
    // Members who bought this month at the store, how many came back 2+ times, and how many had bought there in the 90 days before.
    db.$queryRaw<{ storeId: string; members: number; repeaters: number; returners: number }[]>`
      WITH m AS (
        SELECT "storeId", "customerId", COUNT(*) AS n FROM "Sale"
        WHERE "storeId" IN (${inList(ids)}) AND kind = 'SALE' AND "customerId" IS NOT NULL AND "createdAt" >= ${p.mtd.start} AND "createdAt" < ${p.mtd.end}
        GROUP BY 1, 2)
      SELECT m."storeId", cast(COUNT(*) AS real) AS members, cast(SUM(CASE WHEN m.n > 1 THEN 1 ELSE 0 END) AS real) AS repeaters,
        cast(SUM(CASE WHEN EXISTS (SELECT 1 FROM "Sale" b WHERE b."storeId" = m."storeId" AND b."customerId" = m."customerId" AND b.kind = 'SALE'
          AND b."createdAt" >= ${addDays(p.mtd.start, -90)} AND b."createdAt" < ${p.mtd.start}) THEN 1 ELSE 0 END) AS real) AS "returners"
      FROM m GROUP BY 1`,
  ]);
  return (range: Parameters<typeof sumOf>[0], order: string[]) => {
    const W = sumOf(wtd), WP = sumOf(wtdPrev), M = sumOf(mtd), MP = sumOf(mtdPrev), R = sumOf(range);
    const S = new Map(shifts.map((x) => [x.storeId, x.cash]));
    const D = new Map(deps.map((x) => [x.storeId, x]));
    const Wt = new Map(waiting.map((x) => [x.storeId, x]));
    const Rp = new Map(repeat.map((x) => [x.storeId, x]));
    const none = summaryOf(null);
    const name = (id: string) => storeLabel(ctx, id);
    const rangeOf = (r: { from: string; to: string }) => `${r.from} to ${r.to}`;

    const periods = order.map((id) => {
      const w = W.get(id) ?? none, m = M.get(id) ?? none;
      return {
        store: name(id), wtd: w.netCents, wtdGrowth: delta(w.netCents, (WP.get(id) ?? none).netCents),
        mtd: m.netCents, mtdGrowth: delta(m.netCents, (MP.get(id) ?? none).netCents), baskets: m.sales,
        atv: m.sales ? m.atvCents : null, members: m.sales ? m.memberRate : null, margin: m.netCents ? m.marginPct : null,
        refunds: m.refunds, discount: ratio(m.discountCents, m.grossCents + m.discountCents),
      };
    });
    const tenders = order.map((id) => {
      const r = R.get(id) ?? none, m = M.get(id) ?? none;
      const other = r.loyaltyCents + r.onlineCents + r.accountCents;
      const money = r.cashCents + r.cardCents + r.payshapCents + r.eftCents + other;
      return {
        store: name(id), cash: r.cashCents, card: r.cardCents, payshap: r.payshapCents + r.eftCents, other,
        cashShare: ratio(r.cashCents, money), cardShare: ratio(r.cardCents, money), mtdCash: m.cashCents, mtdCard: m.cardCents,
      };
    });
    const deposits = order.map((id) => {
      const d = D.get(id), w = Wt.get(id);
      return {
        store: name(id), counted: S.get(id) ?? 0, banked: d?.banked ?? 0, diff: d?.diff ?? 0,
        pending: d?.pending ?? 0, queried: d?.queried ?? 0, waiting: w?.cash ?? 0, overdue: w?.overdue ?? 0, last: d?.last ?? null,
      };
    });
    const repeats = order.map((id) => {
      const x = Rp.get(id);
      return {
        store: name(id), members: x?.members ?? 0, repeaters: x?.repeaters ?? 0, repeatRate: x ? ratio(x.repeaters, x.members) : null,
        returning: x?.returners ?? 0, returnRate: x ? ratio(x.returners, x.members) : null, newMembers: x ? x.members - x.returners : 0,
      };
    });
    const days = eachDay(trendR);
    const byDay = new Map(daily.map((x) => [`${x.storeId}|${isoDay(x.date)}`, (x._sum.grossCents ?? 0) - (x._sum.vatCents ?? 0)]));
    const trendRows = days.map((d) => ({ day: d, ...Object.fromEntries(order.map((id) => [id, byDay.get(`${id}|${d}`) ?? 0])), total: order.reduce((s, id) => s + (byDay.get(`${id}|${d}`) ?? 0), 0) }));
    const tot = <T extends Record<string, unknown>>(rows: T[], keys: (keyof T)[]) => Object.fromEntries(keys.map((k) => [k, rows.reduce((s, r) => s + (Number(r[k]) || 0), 0)]));

    const extra: Table[] = [
      {
        title: "Week and month to date",
        description: `Week ${rangeOf(p.wtd)} against the same days last week; month ${rangeOf(p.mtd)} against the same days last month.`,
        position: "before",
        columns: [
          { key: "store", label: "Store" },
          { key: "wtd", label: "Week to date", format: "zar" }, { key: "wtdGrowth", label: "vs last week", format: "pct" },
          { key: "mtd", label: "Month to date", format: "zar" }, { key: "mtdGrowth", label: "vs last month", format: "pct" },
          { key: "baskets", label: "Baskets", format: "number" }, { key: "atv", label: "Avg basket", format: "zar" },
          { key: "members", label: "Member sales", format: "pct" }, { key: "margin", label: "Margin", format: "pct" },
          { key: "refunds", label: "Refunds", format: "number" }, { key: "discount", label: "Discount rate", format: "pct" },
        ],
        rows: periods,
        totals: { store: "Total", ...tot(periods, ["wtd", "mtd", "baskets", "refunds"]) },
      },
      {
        title: "Cash vs card",
        description: `Takings by tender, ${ctx.range.from} to ${ctx.range.to} (VAT incl.), with month to date cash and card.`,
        columns: [
          { key: "store", label: "Store" },
          { key: "cash", label: "Cash", format: "zar" }, { key: "card", label: "Card", format: "zar" },
          { key: "payshap", label: "PayShap / EFT", format: "zar" }, { key: "other", label: "Points, online, account", format: "zar" },
          { key: "cashShare", label: "Cash share", format: "pct" }, { key: "cardShare", label: "Card share", format: "pct" },
          { key: "mtdCash", label: "Cash MTD", format: "zar" }, { key: "mtdCard", label: "Card MTD", format: "zar" },
        ],
        rows: tenders,
        totals: { store: "Total", ...tot(tenders, ["cash", "card", "payshap", "other", "mtdCash", "mtdCard"]) },
      },
      {
        title: "Cash banking, month to date",
        description: "Cash counted at cash-up (less float) against deposits banked this month. Waiting is cash counted but not yet on a deposit, as of now.",
        columns: [
          { key: "store", label: "Store" },
          { key: "counted", label: "Cash counted", format: "zar" }, { key: "banked", label: "Banked", format: "zar" },
          { key: "diff", label: "Short / over", format: "zar" }, { key: "pending", label: "To verify", format: "number" },
          { key: "queried", label: "Queried", format: "number" }, { key: "waiting", label: "Waiting to bank", format: "zar" },
          { key: "overdue", label: "Overdue", format: "zar" }, { key: "last", label: "Last deposit", format: "date" },
        ],
        rows: deposits,
        totals: { store: "Total", ...tot(deposits, ["counted", "banked", "diff", "pending", "queried", "waiting", "overdue"]) },
      },
      {
        title: "Members coming back, month to date",
        description: "Members who bought at the store this month; repeat = 2+ baskets this month; returning = also bought there in the 90 days before the month.",
        columns: [
          { key: "store", label: "Store" },
          { key: "members", label: "Members buying", format: "number" }, { key: "repeaters", label: "Repeat buyers", format: "number" },
          { key: "repeatRate", label: "Repeat rate", format: "pct" }, { key: "returning", label: "Returning", format: "number" },
          { key: "returnRate", label: "Return rate", format: "pct" }, { key: "newMembers", label: "New to store", format: "number" },
        ],
        rows: repeats,
        totals: { store: "Total", ...tot(repeats, ["members", "repeaters", "returning", "newMembers"]) },
      },
      {
        title: "Daily net sales",
        description: `Net sales (ex VAT) per day, ${rangeOf(trendR)}.`,
        columns: [{ key: "day", label: "Day", format: "day" }, ...order.map((id) => ({ key: id, label: name(id), format: "zar" as const })), { key: "total", label: "Total", format: "zar" }],
        rows: trendRows,
      },
    ];
    const chart: ReportChart = {
      kind: "area", title: "Daily net sales by store", format: "zar", labels: days,
      series: order.map((id) => ({ name: name(id), values: days.map((d) => byDay.get(`${id}|${d}`) ?? 0) })),
    };
    return { extra, chart };
  };
}
