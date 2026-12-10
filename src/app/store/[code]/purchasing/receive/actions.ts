"use server";
import { revalidatePath } from "next/cache";
import { db, tx } from "@/server/db";
import { audit } from "@/server/audit";
import { putStock } from "@/server/inventory";
import { queueStoreDay } from "@/server/ledger/core";
import { attempt, done, fail, manage, type ActionState } from "@/server/store/context";
import { str } from "@/server/store/rules";
import { checkDelivery, parseLines } from "@/lib/receive-delivery";
import { dayKey } from "@/lib/format";
import { zar } from "@/lib/money";
import { plural } from "@/lib/plural";

/**
 * Books in a delivery from an outside supplier (not the DC): one batch lot per line, at the cost typed (ex-VAT),
 * credited to goods received not invoiced on the store's day. D1 has no transactions, so a line already booked
 * under the same supplier and reference is skipped: re-submitting after a failure finishes the delivery without doubling it.
 */
export async function receiveDelivery(code: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { store, user, actor } = await manage(code);
    const supplier = str(fd, "supplier").slice(0, 80);
    const ref = str(fd, "ref").slice(0, 40);
    const check = checkDelivery({ supplier, ref, lines: parseLines(str(fd, "lines")) });
    if ("error" in check) return fail(check.error, check.field);
    const ids = [...new Set(check.lines.map((l) => l.variantId))];
    const [variants, batches] = await Promise.all([
      db.variant.findMany({ where: { id: { in: ids } }, select: { id: true } }),
      db.batch.findMany({ where: { code: { in: check.lines.map((l) => l.batch) } }, select: { id: true, code: true, variantId: true } }),
    ]);
    if (variants.length !== ids.length) return fail("One of the items is no longer in the catalogue: reload the page", "lines");
    const clash = check.lines.find((l) => batches.some((b) => b.code === l.batch && b.variantId !== l.variantId));
    if (clash) return fail(`Batch ${clash.batch} already belongs to another item: use a different batch code`, "lines");

    const note = `Delivery from ${supplier}, ref ${ref}`;
    const res = await tx(async (t) => {
      let units = 0, value = 0, skipped = 0;
      for (const l of check.lines) {
        const batch =
          batches.find((b) => b.code === l.batch) ??
          (await t.batch.upsert({ where: { code: l.batch }, create: { code: l.batch, variantId: l.variantId, supplier, packedAt: new Date(), expiresAt: l.expiresAt }, update: {} }));
        const already = await t.stockMovement.findFirst({ where: { storeId: store.id, variantId: l.variantId, batchId: batch.id, type: "RECEIVE", note }, select: { id: true } });
        if (already) { skipped++; continue; }
        await putStock(t, { storeId: store.id, variantId: l.variantId, batchId: batch.id, qty: l.qty, unitCostCents: l.unitCostCents, type: "RECEIVE", userId: user.id, note });
        units += l.qty;
        value += l.qty * l.unitCostCents;
      }
      if (units) {
        await queueStoreDay(t, store.id, dayKey(new Date()));
        await audit(t, actor, "stock.receive_delivery", { storeId: store.id, entity: "Store", entityId: store.id, data: { supplier, ref, lines: check.lines.length - skipped, units, valueCents: value } });
      }
      return { units, value, skipped };
    });
    if (!res.units) return fail(`Delivery ${ref} from ${supplier} was already received`, "ref");
    revalidatePath(`/store/${store.code}/inventory`);
    revalidatePath(`/store/${store.code}/purchasing`);
    return done(`Received ${plural(res.units, "unit")} from ${supplier} (ref ${ref}), ${zar(res.value)} ex-VAT at cost.${res.skipped ? ` ${plural(res.skipped, "line")} already booked earlier were skipped.` : ""}`);
  });
}
