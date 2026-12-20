// Opening count: a new store's first stock, counted on the till once, before it trades. Each line goes in as an
// "Opening stock" batch received at HQ cost (reason CORRECTION), the same way a catalogue import's opening stock does.
// Open until the store has any other stock movement (its first sale, receipt or count): after that, stock changes go
// through receiving and stock takes. A variant already counted is skipped, so a retry after a dropped connection is safe.
import { z } from "zod";
import { db, tx } from "@/server/db";
import { audit } from "@/server/audit";
import { putStock } from "@/server/inventory";
import { queueStoreDay } from "@/server/ledger/core";
import { dayKey } from "@/lib/format";
import { actorOf, json, PosError, readBody, withStaff } from "@/server/pos/http";

const NOTE = "Opening count";
const Body = z.object({ lines: z.array(z.object({ variantId: z.string().min(1), qty: z.number().int().min(1).max(100_000) })).min(1).max(500) });

const opened = (storeId: string) => db.stockMovement.findFirst({ where: { storeId, NOT: { note: NOTE } }, select: { id: true } });

export const GET = withStaff(async (_req, pos) => json({ open: !(await opened(pos.device.storeId)) }));

export const POST = withStaff(async (req, pos) => {
  const storeId = pos.device.storeId;
  const { lines } = await readBody(req, Body);
  if (new Set(lines.map((l) => l.variantId)).size !== lines.length) throw new PosError("Each product can be counted once");
  if (await opened(storeId)) throw new PosError("This store has already started trading: use a stock take to correct counts", 409, "OPENING_CLOSED");
  const store = await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { code: true } });
  const variants = new Map(
    (await db.variant.findMany({ where: { id: { in: lines.map((l) => l.variantId) }, active: true }, select: { id: true, sku: true, costCents: true } })).map((v) => [v.id, v]),
  );
  if (variants.size !== lines.length) throw new PosError("A product in the count is no longer sold: refresh the till and try again");
  const done = new Set(
    (await db.stockMovement.findMany({ where: { storeId, note: NOTE, variantId: { in: [...variants.keys()] } }, select: { variantId: true } })).map((m) => m.variantId),
  );
  const todo = lines.filter((l) => !done.has(l.variantId));
  await tx(async (t) => {
    for (const l of todo) {
      const v = variants.get(l.variantId)!;
      const code = `OPEN-${store.code}-${v.sku}`;
      const batch = (await t.batch.findUnique({ where: { code }, select: { id: true } })) ?? (await t.batch.create({ data: { code, variantId: v.id, supplier: "Opening stock", packedAt: new Date() }, select: { id: true } }));
      await putStock(t, { storeId, variantId: v.id, batchId: batch.id, qty: l.qty, unitCostCents: v.costCents, type: "RECEIVE", reason: "CORRECTION", userId: pos.user.id, note: NOTE });
    }
    if (todo.length) await queueStoreDay(t, storeId, dayKey(new Date()));
  });
  await audit(db, actorOf(pos), "stock.opening_count", { storeId, entity: "Store", entityId: storeId, data: { lines: todo.length, units: todo.reduce((s, l) => s + l.qty, 0), skipped: lines.length - todo.length } });
  return json({ counted: todo.length, skipped: lines.length - todo.length });
});
