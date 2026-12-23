// Opening count: a new store's first stock, counted on the till. Each line goes in as a receipt at HQ cost (reason
// CORRECTION), the same way a catalogue import's opening stock does. Openness is decided per item: an item can be
// counted once, until a receipt, transfer or stock count sets its stock; sales don't close it. The number typed is what
// is on the shelf now, so the receipt is that number less the current level (which is negative after a first sale).
// The movement id is fixed per store and variant, so two posts at the same moment cannot both add the stock.
import { z } from "zod";
import { db, prismaCode } from "@/server/db";
import { audit } from "@/server/audit";
import { openingBatch, openingCount, OPENING_NOTE, putStock } from "@/server/inventory";
import { queueStoreDay } from "@/server/ledger/core";
import { dayKey } from "@/lib/format";
import { actorOf, json, PosError, readBody, withStaff } from "@/server/pos/http";

const Body = z.object({ lines: z.array(z.object({ variantId: z.string().min(1), qty: z.number().int().min(0).max(100_000) })).min(1).max(500) });

export const GET = withStaff(async (_req, pos) => {
  const { open, closed } = await openingCount(pos.device.storeId);
  return json({ open, closed: [...closed] });
});

/** Brings one item to the number on its shelf. False when another request counted it first. */
async function countIn(store: { id: string; code: string }, v: { id: string; sku: string; costCents: number }, qty: number, userId: string) {
  const id = `opening-${store.id}-${v.id}`;
  for (let attempt = 0; ; attempt++) {
    const lots = await db.stockLevel.findMany({ where: { storeId: store.id, variantId: v.id }, select: { batchId: true, onHand: true, batch: { select: { status: true } } }, orderBy: { onHand: "asc" } });
    // A sale before the count left its lot negative: the stock goes there, so no negative lot stays beside a full one.
    const batchId = lots.find((l) => l.batch.status === "RELEASED")?.batchId ?? (await openingBatch(db, store.code, v)).id;
    const now = lots.reduce((s, l) => s + l.onHand, 0);
    try {
      // The level moves by the difference, so a sale at this very moment still comes off the number counted.
      await putStock(db, { id, storeId: store.id, variantId: v.id, batchId, qty: qty - now, unitCostCents: v.costCents, type: "RECEIVE", reason: "CORRECTION", userId, note: OPENING_NOTE });
      return true;
    } catch (e) {
      if (prismaCode(e) !== "P2002") throw e;
      if (await db.stockMovement.findUnique({ where: { id }, select: { id: true } })) return false;
      if (attempt) throw e; // otherwise a first sale created the lot in between: read it again
    }
  }
}

export const POST = withStaff(async (req, pos) => {
  const storeId = pos.device.storeId;
  const { lines } = await readBody(req, Body);
  if (new Set(lines.map((l) => l.variantId)).size !== lines.length) throw new PosError("Each product can be counted once");
  const { open, closed } = await openingCount(storeId);
  if (!open) throw new PosError("The opening count is closed: use a stock take to correct counts", 409, "OPENING_CLOSED");
  const store = await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { id: true, code: true } });
  const variants = new Map(
    (await db.variant.findMany({ where: { id: { in: lines.map((l) => l.variantId) }, active: true }, select: { id: true, sku: true, costCents: true } })).map((v) => [v.id, v]),
  );
  if (variants.size !== lines.length) throw new PosError("A product in the count is no longer sold: refresh the till and try again");
  const counted: typeof lines = [];
  for (const l of lines) if (!closed.has(l.variantId) && (await countIn(store, variants.get(l.variantId)!, l.qty, pos.user.id))) counted.push(l);
  if (!counted.length) throw new PosError("Already counted: use a stock take to correct the number", 409, "ALREADY_COUNTED");
  await queueStoreDay(db, storeId, dayKey(new Date()));
  await audit(db, actorOf(pos), "stock.opening_count", { storeId, entity: "Store", entityId: storeId, data: { lines: counted.length, units: counted.reduce((s, l) => s + l.qty, 0), skipped: lines.length - counted.length } });
  return json({ counted: counted.length, skipped: lines.length - counted.length });
});
