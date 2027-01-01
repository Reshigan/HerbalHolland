// Inventory control: batch-level stock, FEFO picking, FIFO cost, immutable ledger.
import { db, Prisma, prismaCode, type Tx } from "./db";
import { allocate, allocationCost, type Allocation } from "@/lib/fefo";
import { addDays, dayKey } from "@/lib/format";
import { queueStoreDay } from "./ledger/core";
import type { AdjustReason, MovementType } from "@/generated/prisma/client";
import { chunk, inBatches } from "@/lib/json-list";

export class StockError extends Error {}

export const OPEN_ORDER_STATUSES = ["PENDING_PAYMENT", "PLACED", "PICKING", "READY"] as const;
/** Trade orders that hold stock at their fulfilling store (an EFT order reserves nothing until HQ confirms the payment). */
export const OPEN_TRADE_ORDER_STATUSES = ["PLACED", "PICKING", "READY"] as const;

export type Avail = { onHand: number; reserved: number; available: number };
export const availKey = (storeId: string, variantId: string) => `${storeId}:${variantId}`;

/**
 * Sellable stock = released on-hand − open online reservations − open trade-order reservations (confirmed, not yet
 * shipped or collected). `client`: a transaction that holds the stock locks (checkout re-checks under them).
 */
export async function availability(storeIds: string[], variantIds?: string[], client: Tx | typeof db = db) {
  // Id lists bind as one JSON parameter each: D1 allows 100 bound parameters per statement.
  const levelsQ = () =>
    client.$queryRaw<{ storeId: string; variantId: string; onHand: number }[]>`
      SELECT sl."storeId", sl."variantId", SUM(sl."onHand") AS "onHand"
      FROM "StockLevel" sl JOIN "Batch" b ON b.id = sl."batchId"
      WHERE sl."storeId" IN (SELECT value FROM json_each(${JSON.stringify(storeIds)}))
        ${variantIds ? Prisma.sql`AND sl."variantId" IN (SELECT value FROM json_each(${JSON.stringify(variantIds)}))` : Prisma.empty}
        AND b.status = 'RELEASED' AND (b."expiresAt" IS NULL OR b."expiresAt" > ${new Date()})
      GROUP BY 1, 2`;
  const onlineQ = () =>
    client.$queryRaw<{ storeId: string; variantId: string; qty: number }[]>`
      SELECT o."storeId", l."variantId", SUM(l.qty) AS qty
      FROM "OrderLine" l JOIN "Order" o ON o.id = l."orderId"
      WHERE o.status IN (${Prisma.join([...OPEN_ORDER_STATUSES])}) AND o."storeId" IN (SELECT value FROM json_each(${JSON.stringify(storeIds)}))
      GROUP BY 1, 2`;
  const tradeQ = () =>
    client.$queryRaw<{ storeId: string; variantId: string; qty: number }[]>`
      SELECT o."storeId", l."variantId", SUM(l.qty) AS qty
      FROM "TradeOrderLine" l JOIN "TradeOrder" o ON o.id = l."tradeOrderId"
      WHERE o.status IN (${Prisma.join([...OPEN_TRADE_ORDER_STATUSES])}) AND o."storeId" IN (SELECT value FROM json_each(${JSON.stringify(storeIds)}))
      GROUP BY 1, 2`;
  // In parallel on the pool; one after another inside a transaction (its single connection can't run them at once).
  const [levels, reservedOnline, reservedTrade] = client === db ? await Promise.all([levelsQ(), onlineQ(), tradeQ()]) : [await levelsQ(), await onlineQ(), await tradeQ()];
  const map = new Map<string, Avail>();
  for (const l of levels) {
    const onHand = Number(l.onHand ?? 0);
    map.set(availKey(l.storeId, l.variantId), { onHand, reserved: 0, available: onHand });
  }
  for (const r of [...reservedOnline, ...reservedTrade]) {
    if (variantIds && !variantIds.includes(r.variantId)) continue;
    const k = availKey(r.storeId, r.variantId);
    const a = map.get(k) ?? { onHand: 0, reserved: 0, available: 0 };
    a.reserved += r.qty;
    a.available = a.onHand - a.reserved;
    map.set(k, a);
  }
  return map;
}

type LockedLot = { id: string; batchId: string; onHand: number; unitCostCents: number; status: string; expiresAt: Date | null; packedAt: Date };

async function lockLots(t: Tx, storeId: string, variantId: string) {
  return t.$queryRaw<LockedLot[]>`
    SELECT s.id, s."batchId", s."onHand", s."unitCostCents", b.status AS status, b."expiresAt", b."packedAt"
    FROM "StockLevel" s JOIN "Batch" b ON b.id = s."batchId"
    WHERE s."storeId" = ${storeId} AND s."variantId" = ${variantId}
    ORDER BY s.id`; // lot order, as locks.lockStock reads them (no row locks on D1: writes are serialised)
}

// `at`: when the movement happened, if not now (a till sale queued offline moves stock at the time it was made).
type Refs = { saleId?: string; orderId?: string; stockOrderId?: string; stockTakeId?: string; userId?: string | null; note?: string; at?: Date };

export const OPENING_NOTE = "Opening count";
/** Movements that set an item's stock some other way than the opening count: a receipt, a transfer, a stock count or a
 * manual correction. Sales and refunds are not among them: an item sold before it was counted can still be counted. */
export const TRADED: Prisma.StockMovementWhereInput = { type: { notIn: ["SALE", "ONLINE", "REFUND"] }, OR: [{ note: null }, { note: { not: OPENING_NOTE } }] };
const OPENING_DAYS = 60; // the opening period ends this long after the store's first stock movement

/** The items a store can no longer count in its opening count: counted already, or their stock was set another way. */
export async function openingClosedItems(storeId: string) {
  const [moved, taken] = await Promise.all([
    db.stockMovement.findMany({ where: { storeId, OR: [{ note: OPENING_NOTE }, TRADED] }, select: { variantId: true, note: true }, distinct: ["variantId", "note"] }),
    db.stockTakeLine.findMany({ where: { countedQty: { not: null }, stockTake: { storeId, status: "APPROVED" } }, select: { variantId: true }, distinct: ["variantId"] }),
  ]);
  return { begun: moved.some((m) => m.note === OPENING_NOTE), closed: new Set([...moved, ...taken].map((x) => x.variantId)) };
}

/** Whether a store may still take its opening count, and the items that are closed. Open for OPENING_DAYS, for a store
 * that began the count or has an item left to count: one whose items all came in through receipts never needs it. */
export async function openingCount(storeId: string) {
  const first = await db.stockMovement.findFirst({ where: { storeId }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  if (first && first.createdAt < addDays(new Date(), -OPENING_DAYS)) return { open: false, closed: new Set<string>() };
  const { begun, closed } = await openingClosedItems(storeId);
  if (begun || !closed.size) return { open: true, closed };
  const listed = await db.storeVariant.findMany({ where: { storeId, variant: { active: true, product: { status: "ACTIVE" } } }, select: { variantId: true } });
  return { open: listed.some((l) => !closed.has(l.variantId)), closed };
}
export const openingCountOpen = async (storeId: string) => (await openingCount(storeId)).open;

/** The "Opening stock" batch of an item at a store: found by its code, or created. Used by the opening count and by a first sale. */
export async function openingBatch(t: Tx, storeCode: string, v: { id: string; sku: string }) {
  const code = `OPEN-${storeCode}-${v.sku}`;
  const find = () => t.batch.findUnique({ where: { code }, select: { id: true } });
  const batch = await find();
  if (batch) return batch;
  try {
    return await t.batch.create({ data: { code, variantId: v.id, supplier: "Opening stock", packedAt: new Date() }, select: { id: true } });
  } catch (e) {
    const other = prismaCode(e) === "P2002" ? await find() : null; // another request created it in between
    if (!other) throw e;
    return other;
  }
}

/**
 * Writes that must all land or none. On D1 `tx()` hands over the client itself, which sends them as one atomic batch.
 * The local driver hands over an open transaction (it has no $connect), which is atomic already and cannot hold a batch.
 */
export async function writeAll(t: Tx, writes: Prisma.PrismaPromise<unknown>[]) {
  const whole = t as typeof db;
  if (typeof whole.$connect === "function") await whole.$transaction(writes);
  else for (const w of writes) await w;
}

/**
 * Removes stock FEFO. The till is never blocked: with `allowNegative`, any shortfall
 * lands on the newest lot as negative on-hand and surfaces in the exceptions report.
 */
export async function takeStock(
  t: Tx,
  a: { storeId: string; variantId: string; qty: number; type: MovementType; allowNegative?: boolean } & Refs,
): Promise<Allocation[]> {
  const lots = await lockLots(t, a.storeId, a.variantId);
  // An expired lot is never picked: FEFO would otherwise reach for it first. As of the sale's own time, for one queued offline.
  const asOf = (a.at ?? new Date()).getTime();
  const fresh = (l: LockedLot) => l.status === "RELEASED" && !(l.expiresAt && new Date(l.expiresAt).getTime() <= asOf);
  const { allocations, short } = allocate(
    lots.map((l) => ({ ...l, sellable: fresh(l) })),
    a.qty,
  );
  if (short > 0) {
    if (!a.allowNegative) throw new StockError(`Only ${a.qty - short} available`);
    const byNewest = (ls: LockedLot[]) => [...ls].sort((x, y) => y.packedAt.getTime() - x.packedAt.getTime())[0];
    // The shortfall goes on a lot in date. Never on an expired lot that still holds stock: that stock is waiting to be
    // destroyed, and taking the shortfall off it would hide it. An expired lot already at zero or below is harmless.
    const newest = byNewest(lots.filter(fresh)) ?? byNewest(lots.filter((l) => l.status === "RELEASED" && l.onHand <= 0));
    if (newest) {
      const existing = allocations.find((x) => x.batchId === newest.batchId);
      if (existing) existing.qty += short;
      else allocations.push({ batchId: newest.batchId, qty: short, unitCostCents: newest.unitCostCents });
    } else {
      const variant = await t.variant.findUniqueOrThrow({ where: { id: a.variantId }, select: { id: true, sku: true, wholesaleCents: true } });
      const inDate = { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date(asOf) } }] };
      let batch = await t.batch.findFirst({ where: { variantId: a.variantId, status: "RELEASED", ...inDate, id: { notIn: lots.filter((l) => l.onHand > 0).map((l) => l.batchId) } }, orderBy: { packedAt: "desc" }, select: { id: true } });
      if (!batch) {
        // Nothing in date was ever booked in: the sale opens the item's opening batch (it has no expiry). An item whose
        // batches are all recalled or on hold still stops here.
        if (!(await t.batch.count({ where: { variantId: a.variantId, status: "RELEASED" } })) && (await t.batch.count({ where: { variantId: a.variantId } })))
          throw new StockError("No batch on record for this item");
        const store = await t.store.findUniqueOrThrow({ where: { id: a.storeId }, select: { code: true } });
        batch = await openingBatch(t, store.code, variant);
      }
      const lot = { storeId: a.storeId, variantId: a.variantId, batchId: batch.id };
      await t.stockLevel.upsert({ where: { storeId_variantId_batchId: lot }, update: {}, create: { ...lot, onHand: 0, unitCostCents: variant.wholesaleCents } });
      allocations.push({ batchId: batch.id, qty: short, unitCostCents: variant.wholesaleCents });
    }
  }
  // Every lot's level and movement go in one batch: a Worker that stops here has written all of them or none, so
  // undoHalfSale (sales.ts) always finds a movement for the stock that left.
  const writes = allocations.flatMap((al) => [
    t.stockLevel.update({
      where: { storeId_variantId_batchId: { storeId: a.storeId, variantId: a.variantId, batchId: al.batchId } },
      data: { onHand: { decrement: al.qty } },
    }),
    t.stockMovement.create({
      data: {
        storeId: a.storeId, variantId: a.variantId, batchId: al.batchId, qty: -al.qty, type: a.type,
        unitCostCents: al.unitCostCents, saleId: a.saleId, orderId: a.orderId, stockOrderId: a.stockOrderId, userId: a.userId, note: a.note, createdAt: a.at,
      },
    }),
  ]);
  await writeAll(t, writes);
  return allocations;
}

/**
 * Adds stock to a specific batch lot (receipts, transfers in, refunds, found stock). Weighted-average cost per lot.
 * The movement and the stock level are written in one batch (all or nothing). With `id` (the movement's own id) a
 * receipt can only happen once: a repeat fails with P2002 and adds nothing.
 */
export async function putStock(
  t: Tx,
  a: { storeId: string; variantId: string; batchId: string; qty: number; unitCostCents: number; type: MovementType; reason?: AdjustReason; id?: string } & Refs,
) {
  const [lot] = await t.$queryRaw<{ id: string; onHand: number; unitCostCents: number }[]>`
    SELECT id, "onHand", "unitCostCents" FROM "StockLevel"
    WHERE "storeId" = ${a.storeId} AND "variantId" = ${a.variantId} AND "batchId" = ${a.batchId}`;
  let level;
  let revalueCents = 0; // re-averaging the lot's cost moves its value by more than this movement (rounding, a negative lot)
  if (lot) {
    const base = Math.max(lot.onHand, 0);
    const cost = a.qty > 0 ? Math.round((base * lot.unitCostCents + a.qty * a.unitCostCents) / (base + a.qty)) : lot.unitCostCents;
    revalueCents = (lot.onHand + a.qty) * cost - lot.onHand * lot.unitCostCents - a.qty * a.unitCostCents;
    level = t.stockLevel.update({ where: { id: lot.id }, data: { onHand: { increment: a.qty }, unitCostCents: cost } });
  } else {
    level = t.stockLevel.create({ data: { storeId: a.storeId, variantId: a.variantId, batchId: a.batchId, onHand: a.qty, unitCostCents: a.unitCostCents } });
  }
  const movement = t.stockMovement.create({
    data: {
      id: a.id, storeId: a.storeId, variantId: a.variantId, batchId: a.batchId, qty: a.qty, type: a.type, reason: a.reason,
      unitCostCents: a.unitCostCents, revalueCents, saleId: a.saleId, orderId: a.orderId, stockOrderId: a.stockOrderId,
      stockTakeId: a.stockTakeId, userId: a.userId, note: a.note,
    },
  });
  await writeAll(t, [movement, level]); // the movement first: where the writes run one by one, a repeated id stops before the level
}

/** Manual adjustment against a specific lot, with a mandatory reason code. With `id` (the movement's own id) it can only
 * happen once, as in putStock. */
export async function adjustStock(
  t: Tx,
  a: { storeId: string; variantId: string; batchId: string; delta: number; reason: AdjustReason; userId?: string | null; note?: string; type?: MovementType; stockTakeId?: string; allowNegative?: boolean; id?: string },
) {
  const [lot] = await t.$queryRaw<{ id: string; onHand: number; unitCostCents: number }[]>`
    SELECT id, "onHand", "unitCostCents" FROM "StockLevel"
    WHERE "storeId" = ${a.storeId} AND "variantId" = ${a.variantId} AND "batchId" = ${a.batchId}`;
  const variant = await t.variant.findUniqueOrThrow({ where: { id: a.variantId } });
  const cost = lot?.unitCostCents ?? variant.wholesaleCents;
  if (a.delta < 0 && !a.allowNegative && (lot?.onHand ?? 0) + a.delta < 0) throw new StockError(`Only ${lot?.onHand ?? 0} on hand in that batch`);
  const guarded = !!lot && a.delta < 0 && !a.allowNegative;
  const level = lot
    ? t.stockLevel.update({ where: { id: lot.id }, data: { onHand: { increment: a.delta } } })
    : t.stockLevel.create({ data: { storeId: a.storeId, variantId: a.variantId, batchId: a.batchId, onHand: a.delta, unitCostCents: cost } });
  // Two write-offs at once both pass the check above. This one takes the stock only while it is still there.
  if (guarded && !(await t.stockLevel.updateMany({ where: { id: lot.id, onHand: { gte: -a.delta } }, data: { onHand: { increment: a.delta } } })).count)
    throw new StockError("Someone just took stock from that batch. Refresh to see what's left");
  const movement = t.stockMovement.create({
    data: {
      id: a.id, storeId: a.storeId, variantId: a.variantId, batchId: a.batchId, qty: a.delta, type: a.type ?? "ADJUST",
      reason: a.reason, unitCostCents: cost, userId: a.userId, note: a.note, stockTakeId: a.stockTakeId,
    },
  });
  if (guarded)
    await movement.catch(async (e) => {
      await t.stockLevel.update({ where: { id: lot.id }, data: { onHand: { decrement: a.delta } } }); // no movement (a repeated id, say): the stock goes back
      throw e;
    });
  else await writeAll(t, [movement, level]);
  await queueStoreDay(t, a.storeId, dayKey(new Date())); // write-offs and stock-take counts post with the store's day
  return cost;
}

export { allocationCost };

// ── Stock takes (full or cycle counts, blind by default) ─────────────────────

export async function startStockTake(storeId: string, scope: string, blind: boolean, userId: string | null, number: string) {
  const inScope = scope !== "FULL" && { category: { slug: scope } };
  const levels = await db.stockLevel.findMany({
    where: {
      storeId,
      ...(inScope && { variant: { product: inScope } }),
      OR: [{ onHand: { not: 0 } }, { variant: { storeVariants: { some: { storeId } } } }],
    },
    select: { variantId: true, batchId: true, onHand: true, unitCostCents: true },
  });
  // Ranged items never booked in here go on the sheet at 0, against the store's opening batch: counting one is how a
  // store puts its first stock on hand (approveStockTake receives it at HQ cost, as the till's opening count does).
  const unstocked = await db.variant.findMany({
    where: { active: true, podSku: null, product: { status: "ACTIVE", ...inScope }, storeVariants: { some: { storeId } }, stock: { none: { storeId } } },
    select: { id: true, sku: true, costCents: true },
  });
  const first = unstocked.length ? await openingBatches(storeId, unstocked) : new Map<string, string>();
  return db.stockTake.create({
    data: {
      number, storeId, scope, blind, createdById: userId,
      lines: {
        create: [
          ...levels.map((l) => ({ variantId: l.variantId, batchId: l.batchId, expectedQty: l.onHand, unitCostCents: l.unitCostCents })),
          ...unstocked.map((v) => ({ variantId: v.id, batchId: first.get(v.id)!, expectedQty: 0, unitCostCents: v.costCents })),
        ],
      },
    },
  });
}

/** openingBatch for many items in a few statements (a new store can have hundreds): variant id → batch id. */
async function openingBatches(storeId: string, variants: { id: string; sku: string }[]) {
  const { code } = await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { code: true } });
  const codeOf = (v: { sku: string }) => `OPEN-${code}-${v.sku}`;
  const find = () => inBatches(variants.map(codeOf), (part) => db.batch.findMany({ where: { code: { in: part } }, select: { id: true, code: true } }));
  let have = new Map((await find()).map((b) => [b.code, b.id]));
  const missing = variants.filter((v) => !have.has(codeOf(v)));
  if (missing.length) {
    try {
      await db.batch.createMany({ data: missing.map((v) => ({ code: codeOf(v), variantId: v.id, supplier: "Opening stock", packedAt: new Date() })) });
    } catch (e) {
      if (prismaCode(e) !== "P2002") throw e;
      for (const v of missing) await openingBatch(db, code, v); // another request created one in between
    }
    have = new Map((await find()).map((b) => [b.code, b.id]));
  }
  return new Map(variants.map((v) => [v.id, have.get(codeOf(v))!]));
}

/** Saves counts, snapshotting on-hand as each line is counted so sales during the count don't read as variance. */
export async function recordCounts(storeId: string, stockTakeId: string, counts: { lineId: string; qty: number | null }[]) {
  const lines = await inBatches(counts.map((c) => c.lineId), (part) => db.stockTakeLine.findMany({ where: { stockTakeId, id: { in: part } }, select: { id: true, variantId: true, batchId: true } }));
  const levels = await inBatches([...new Set(lines.map((l) => l.variantId))], (part) => db.stockLevel.findMany({
    where: { storeId, variantId: { in: part } },
    select: { variantId: true, batchId: true, onHand: true },
  }));
  const onHand = new Map(levels.map((l) => [`${l.variantId}:${l.batchId}`, l.onHand]));
  const byId = new Map(lines.map((l) => [l.id, l]));
  await db.$transaction(
    counts
      .filter((c) => byId.has(c.lineId))
      .map((c) => {
        const l = byId.get(c.lineId)!;
        const data = c.qty == null ? { countedQty: null } : { countedQty: c.qty, expectedQty: onHand.get(`${l.variantId}:${l.batchId}`) ?? 0 };
        return db.stockTakeLine.update({ where: { id: c.lineId }, data });
      }),
  );
}

/** Cancels a count that's still open, once: an approval (or another cancel) that got there first wins. */
export async function cancelStockTake(t: Tx, storeId: string, stockTakeId: string) {
  const { count } = await t.stockTake.updateMany({ where: { id: stockTakeId, storeId, status: "COUNTING" }, data: { status: "CANCELLED" } });
  if (count !== 1) throw new StockError("This stock take was closed a moment ago, so refresh to see it");
}

/** Approving posts the difference between counted and on-hand: COUNT movements, or a receipt for an item's first stock. */
export async function approveStockTake(t: Tx, stockTakeId: string, userId: string | null) {
  // Closed once: only the approval that moves it out of COUNTING posts the variances. One that stopped midway (D1 has
  // no rollback) left counted lines without their variance: approving again finishes those, and each line posts once.
  const claimed = await t.stockTake.updateMany({ where: { id: stockTakeId, status: "COUNTING" }, data: { status: "APPROVED", approvedAt: new Date(), approvedById: userId } });
  if (claimed.count !== 1 && !(await t.stockTakeLine.count({ where: { stockTakeId, countedQty: { not: null }, varianceQty: null, stockTake: { status: "APPROVED" } } }))) throw new StockError("Stock take is already closed");
  const st = await t.stockTake.findUniqueOrThrow({ where: { id: stockTakeId }, include: { lines: true } });
  // Items whose stock was never set at this store (no receipt, transfer, count or opening count: sales don't set it).
  // Counting one is its first stock, not a find: it comes in as a receipt at HQ cost, the way the opening count does.
  const up = [...new Set(st.lines.filter((l) => l.countedQty != null && l.countedQty > l.expectedQty).map((l) => l.variantId))];
  const stocked = new Set<string>();
  const hqCost = new Map<string, number>();
  for (const part of chunk(up)) {
    for (const m of await t.stockMovement.findMany({ where: { storeId: st.storeId, variantId: { in: part }, OR: [{ note: OPENING_NOTE }, TRADED] }, select: { variantId: true }, distinct: ["variantId"] })) stocked.add(m.variantId);
    for (const v of await t.variant.findMany({ where: { id: { in: part } }, select: { id: true, costCents: true } })) hqCost.set(v.id, v.costCents);
  }
  let varianceValue = 0;
  let received = false;
  for (const line of st.lines) {
    if (line.countedQty == null || line.varianceQty != null) continue; // not counted, or posted by the run before
    // Against stock when the line was counted (recordCounts); later sales and deliveries stay on top.
    const delta = line.countedQty - line.expectedQty;
    if (delta !== 0) {
      const id = `take-${line.id}`; // the movement's id: the line's stock moves once, however often approval runs
      let cost = hqCost.get(line.variantId) ?? line.unitCostCents;
      try {
        if (delta > 0 && !stocked.has(line.variantId)) {
          await putStock(t, {
            id, storeId: st.storeId, variantId: line.variantId, batchId: line.batchId, qty: delta, unitCostCents: cost,
            type: "RECEIVE", reason: "CORRECTION", userId, stockTakeId, note: `Stock take ${st.number}: first stock`,
          });
          stocked.add(line.variantId);
          received = true;
        } else {
          cost = await adjustStock(t, {
            id, storeId: st.storeId, variantId: line.variantId, batchId: line.batchId, delta,
            reason: delta > 0 ? "FOUND" : "LOST", type: "COUNT", userId, stockTakeId, allowNegative: true,
            note: `Stock take ${st.number}`,
          });
        }
      } catch (e) {
        const done = prismaCode(e) === "P2002" ? await t.stockMovement.findUnique({ where: { id }, select: { unitCostCents: true } }) : null;
        if (!done) throw e;
        cost = done.unitCostCents; // moved by the run before, which stopped before marking the line
      }
      varianceValue += delta * cost;
    }
    await t.stockTakeLine.update({ where: { id: line.id }, data: { varianceQty: delta } });
  }
  if (received) await queueStoreDay(t, st.storeId, dayKey(new Date()));
  return varianceValue;
}

/** Lots, units and cost value a store holds on hand: all of it, blocked (recalled or quarantined), released and expiring
 * within `soon`, and expired. Summed in the database, since a store can hold thousands of lots. */
export async function batchTotals(storeId: string, now: Date, soon: Date) {
  const buckets = {
    onHand: Prisma.sql`1`,
    blocked: Prisma.sql`b.status <> 'RELEASED'`,
    expiring: Prisma.sql`b.status = 'RELEASED' AND b."expiresAt" > ${now} AND b."expiresAt" <= ${soon}`,
    expired: Prisma.sql`b."expiresAt" <= ${now}`,
  };
  const cols = Object.entries(buckets).map(
    ([k, c]) =>
      Prisma.sql`cast(SUM(CASE WHEN ${c} THEN 1 ELSE 0 END) AS real) AS ${Prisma.raw(`"${k}Lots"`)}, cast(SUM(CASE WHEN ${c} THEN l."onHand" ELSE 0 END) AS real) AS ${Prisma.raw(`"${k}Units"`)}, cast(SUM(CASE WHEN ${c} THEN l."onHand" * l."unitCostCents" ELSE 0 END) AS real) AS ${Prisma.raw(`"${k}Value"`)}`,
  );
  const [row] = await db.$queryRaw<Record<string, number | null>[]>`SELECT ${Prisma.join(cols)} FROM "StockLevel" l JOIN "Batch" b ON b.id = l."batchId" WHERE l."storeId" = ${storeId} AND l."onHand" > 0`;
  const get = (k: keyof typeof buckets) => ({ lots: row?.[`${k}Lots`] ?? 0, units: row?.[`${k}Units`] ?? 0, value: row?.[`${k}Value`] ?? 0 });
  return { onHand: get("onHand"), blocked: get("blocked"), expiring: get("expiring"), expired: get("expired") };
}
