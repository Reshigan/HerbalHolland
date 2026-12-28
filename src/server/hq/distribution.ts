// Distribution centre operations: stock health (on hand vs committed vs demand) and
// FEFO pick lists for approved store orders.
import { db } from "@/server/db";
import { allocate } from "@/lib/fefo";
import { addDays, dateOnly, dayKey } from "@/lib/format";
import { availability, availKey } from "@/server/inventory";
import { FORECAST_WINDOW, dailySeries, forecast, forecastQty } from "@/lib/forecast";
import { inBatches } from "@/lib/json-list";

export async function dcStockHealth(dcId: string) {
  const now = new Date();
  const since = addDays(now, -28);
  const fresh = { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }; // an expired lot is not picked or sold (takeStock)
  const [released, blocked, committed, shipped, lots] = await Promise.all([
    db.stockLevel.groupBy({ by: ["variantId"], where: { storeId: dcId, batch: { status: "RELEASED", ...fresh } }, _sum: { onHand: true } }),
    db.stockLevel.groupBy({ by: ["variantId"], where: { storeId: dcId, onHand: { gt: 0 }, batch: { OR: [{ status: { not: "RELEASED" } }, { expiresAt: { lte: now } }] } }, _sum: { onHand: true } }),
    db.$queryRaw<{ variantId: string; qty: number }[]>`
      SELECT l."variantId", SUM(l.qty) AS qty FROM "StockOrderLine" l JOIN "StockOrder" o ON o.id = l."stockOrderId"
      WHERE o."sellerId" = ${dcId} AND o.status IN ('SUBMITTED', 'APPROVED') GROUP BY 1`,
    db.$queryRaw<{ variantId: string; qty: number }[]>`
      SELECT l."variantId", SUM(l.qty) AS qty FROM "StockOrderLine" l JOIN "StockOrder" o ON o.id = l."stockOrderId"
      WHERE o."sellerId" = ${dcId} AND o.status IN ('SHIPPED', 'RECEIVED') AND o."shippedAt" >= ${since} GROUP BY 1`,
    db.stockLevel.findMany({
      where: { storeId: dcId, onHand: { gt: 0 }, batch: { status: "RELEASED", expiresAt: { not: null } } },
      select: { variantId: true, batch: { select: { expiresAt: true } } },
      orderBy: { batch: { expiresAt: "asc" } },
    }),
  ]);
  const ids = [...new Set([...released, ...blocked].map((r) => r.variantId).concat(committed.map((c) => c.variantId)))];
  const variants = await inBatches(ids, (part) => db.variant.findMany({ where: { id: { in: part } }, select: { id: true, sku: true, name: true, product: { select: { name: true } } } }));
  const m = <T extends { variantId: string }>(rows: T[], f: (r: T) => number) => new Map(rows.map((r) => [r.variantId, f(r)]));
  const onHand = m(released, (r) => r._sum.onHand ?? 0), held = m(blocked, (r) => r._sum.onHand ?? 0);
  const commit = m(committed, (r) => r.qty), demand = m(shipped, (r) => r.qty);
  const nextExpiry = new Map<string, Date>();
  for (const l of lots) if (!nextExpiry.has(l.variantId)) nextExpiry.set(l.variantId, l.batch.expiresAt!);
  return variants
    .map((v) => {
      const available = (onHand.get(v.id) ?? 0) - (commit.get(v.id) ?? 0);
      const perDay = (demand.get(v.id) ?? 0) / 28;
      const cover = perDay > 0 ? available / perDay : available > 0 ? Infinity : 0;
      return {
        variantId: v.id, sku: v.sku, name: `${v.product.name} · ${v.name}`,
        onHand: onHand.get(v.id) ?? 0, blocked: held.get(v.id) ?? 0, committed: commit.get(v.id) ?? 0, available,
        shipped28: demand.get(v.id) ?? 0, cover, low: cover < 14, nextExpiry: nextExpiry.get(v.id) ?? null,
      };
    })
    .sort((a, b) => a.cover - b.cover || a.name.localeCompare(b.name));
}
export type DcStockRow = Awaited<ReturnType<typeof dcStockHealth>>[number];

/** FEFO pick suggestion for each line of an order, from the seller's released, unexpired lots. */
export async function pickList(order: { sellerId: string; lines: { id: string; variantId: string; qty: number }[] }) {
  const lots = await db.stockLevel.findMany({
    where: { storeId: order.sellerId, variantId: { in: order.lines.map((l) => l.variantId) }, onHand: { gt: 0 } },
    select: { variantId: true, batchId: true, onHand: true, unitCostCents: true, batch: { select: { code: true, status: true, expiresAt: true, packedAt: true } } },
  });
  const now = Date.now();
  return new Map(
    order.lines.map((line) => {
      const mine = lots.filter((l) => l.variantId === line.variantId);
      const { allocations, short } = allocate(
        mine.map((l) => ({ batchId: l.batchId, onHand: l.onHand, unitCostCents: l.unitCostCents, sellable: l.batch.status === "RELEASED" && !(l.batch.expiresAt && l.batch.expiresAt.getTime() <= now), expiresAt: l.batch.expiresAt, packedAt: l.batch.packedAt })),
        line.qty,
      );
      const byId = new Map(mine.map((l) => [l.batchId, l.batch]));
      return [line.id, { picks: allocations.map((a) => ({ ...a, code: byId.get(a.batchId)?.code ?? "?", expiresAt: byId.get(a.batchId)?.expiresAt ?? null })), short }];
    }),
  );
}

export const DC_LEAD_DAYS = 7;
export const DC_COVER_DAYS = 28;

/**
 * What the distribution centre should buy from its suppliers. Demand is what the public and the trade bought across
 * the stores this DC serves, plus the trade orders it delivered itself, forecast day by day (@/lib/forecast). The
 * suggestion tops the DC up to lead + cover days of that demand plus safety stock, less what it has free (released,
 * unexpired, not reserved for trade orders or committed to store orders).
 */
// ponytail: stock already in the stores and stock on order from suppliers are not netted off (no supplier purchase
// order exists in the system yet). Net them when supplier orders are recorded here.
export async function dcBuyingPlan(dcId: string, opts: { leadDays?: number; coverDays?: number } = {}) {
  const now = new Date();
  const leadDays = opts.leadDays ?? DC_LEAD_DAYS;
  const coverDays = opts.coverDays ?? DC_COVER_DAYS;
  const yesterday = dayKey(addDays(now, -1)); // today is still trading
  const since28 = dayKey(addDays(now, -28));
  const served = await db.store.findMany({ where: { dcId, status: { not: "CLOSED" } }, select: { id: true } });
  const [days, committed, variants] = await Promise.all([
    inBatches([dcId, ...served.map((s) => s.id)], (part) =>
      db.dailyVariantStat.groupBy({
        by: ["variantId", "date"],
        where: { storeId: { in: part }, date: { gte: dateOnly(addDays(now, -FORECAST_WINDOW)), lte: dateOnly(addDays(now, -1)) } },
        _sum: { units: true, tradeUnits: true },
      }),
    ),
    db.$queryRaw<{ variantId: string; qty: number }[]>`
      SELECT l."variantId", SUM(l.qty) AS qty FROM "StockOrderLine" l JOIN "StockOrder" o ON o.id = l."stockOrderId"
      WHERE o."sellerId" = ${dcId} AND o.status IN ('SUBMITTED', 'APPROVED') GROUP BY 1`,
    db.variant.findMany({
      where: { active: true, product: { status: "ACTIVE" } },
      select: { id: true, sku: true, name: true, costCents: true, product: { select: { name: true, category: { select: { name: true } } } } },
    }),
  ]);
  const avail = await availability([dcId]);
  const commit = new Map(committed.map((c) => [c.variantId, Number(c.qty)]));
  const by = new Map<string, { rows: { date: string; units: number }[]; retail28: number; wholesale28: number }>();
  for (const d of days) {
    const date = d.date.toISOString().slice(0, 10);
    const units = d._sum.units ?? 0, trade = d._sum.tradeUnits ?? 0;
    const v = by.get(d.variantId) ?? { rows: [], retail28: 0, wholesale28: 0 };
    v.rows.push({ date, units });
    if (date >= since28) (v.retail28 += units - trade), (v.wholesale28 += trade);
    by.set(d.variantId, v);
  }
  return variants
    .map((v) => {
      const d = by.get(v.id);
      const a = avail.get(availKey(dcId, v.id));
      const available = (a?.available ?? 0) - (commit.get(v.id) ?? 0);
      const series = dailySeries(d?.rows ?? [], FORECAST_WINDOW, yesterday);
      const first = series.findIndex((u) => u > 0);
      // Days before the item's first sale anywhere are not days without demand.
      const model = { leadDays, endDay: yesterday, history: first < 0 ? 0 : series.length - first };
      const f = forecast(series, model);
      const suggested = forecastQty({ ...model, available, onOrder: 0, reorderPoint: 0, parLevel: 0, daily: series, coverDays });
      return {
        variantId: v.id, sku: v.sku, name: `${v.product.name} · ${v.name}`, category: v.product.category.name,
        onHand: a?.onHand ?? 0, available,
        retail28: d?.retail28 ?? 0, wholesale28: Math.max(0, d?.wholesale28 ?? 0),
        forecastPerWeek: f.perWeek, safetyStock: f.safetyStock,
        cover: f.perDay > 0 ? available / f.perDay : Infinity,
        suggested, costCents: v.costCents, valueCents: suggested * v.costCents,
      };
    })
    .filter((r) => r.onHand > 0 || r.retail28 + r.wholesale28 > 0 || r.suggested > 0)
    .sort((x, y) => y.valueCents - x.valueCents || x.cover - y.cover || x.name.localeCompare(y.name));
}
export type DcBuyRow = Awaited<ReturnType<typeof dcBuyingPlan>>[number];

/** Lead and cover days from the page's query, kept to sane bounds. */
export function planDays(lead?: string | null, cover?: string | null) {
  const n = (v: string | null | undefined, d: number, max: number) => (v && /^\d+$/.test(v) ? Math.min(max, Math.max(1, Number(v))) : d);
  return { leadDays: n(lead, DC_LEAD_DAYS, 60), coverDays: n(cover, DC_COVER_DAYS, 90) };
}
