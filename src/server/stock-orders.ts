// Stores buy stock from HQ distribution centres (WHOLESALE) or from each other
// (NETWORK). Shipping moves batches out FEFO; receiving books the same batches in
// at the agreed cost, so traceability survives every hop.
import { background } from "@/server/background";
import { db, prismaCode, tx } from "./db";
import { takeStock, putStock, availability, availKey } from "./inventory";
import { nextNumber } from "./counters";
import { audit, type Actor } from "./audit";
import { recordStatementInvoice } from "./supplier-invoices";
import { queuePosting } from "./ledger/core";
import { vatOnExcl } from "@/lib/money";
import type { StockOrderKind, StockOrderStatus } from "@/generated/prisma/client";
import { inBatches } from "@/lib/json-list";

export class PurchaseError extends Error {}

type Shipped = { batchId: string; qty: number }[];

/** Only a store whose company is a VAT vendor may charge VAT. */
const chargesVat = async (storeId: string) => !!(await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { company: { select: { vatNumber: true } } } })).company.vatNumber;

export async function createStockOrder(a: {
  buyerId: string;
  sellerId: string;
  kind: StockOrderKind;
  lines: { variantId: string; qty: number; unitCostCents?: number }[];
  notes?: string;
  actor: Actor;
  submit?: boolean;
  listingId?: string;
}) {
  const lines = a.lines.filter((l) => l.qty > 0);
  if (!lines.length) throw new PurchaseError("Add at least one item");
  if (a.buyerId === a.sellerId) throw new PurchaseError("A store can't buy from itself");
  const variants = await inBatches(lines.map((l) => l.variantId), (part) => db.variant.findMany({ where: { id: { in: part } } }));
  const unit = (id: string, given?: number) => given ?? variants.find((v) => v.id === id)!.wholesaleCents;
  const priced = lines.map((l) => ({ variantId: l.variantId, qty: l.qty, unitCostCents: unit(l.variantId, l.unitCostCents) }));
  const subtotal = priced.reduce((s, l) => s + l.qty * l.unitCostCents, 0);
  const vat = (await chargesVat(a.sellerId)) ? vatOnExcl(subtotal) : 0;

  return tx(async (t) => {
    const n = await nextNumber(t, "PO");
    const order = await t.stockOrder.create({
      data: {
        number: `PO-${String(n).padStart(6, "0")}`,
        kind: a.kind,
        status: a.submit ? "SUBMITTED" : "DRAFT",
        buyerId: a.buyerId,
        sellerId: a.sellerId,
        subtotalCents: subtotal,
        vatCents: vat,
        totalCents: subtotal + vat,
        notes: a.notes,
        createdById: a.actor.id,
        submittedAt: a.submit ? new Date() : null,
        lines: { create: priced },
      },
    });
    if (a.listingId) {
      const l = await t.listing.findUnique({ where: { id: a.listingId } });
      if (l) {
        const left = Math.max(0, l.qty - priced.reduce((s, x) => s + x.qty, 0));
        await t.listing.update({ where: { id: l.id }, data: { qty: left, active: left > 0 } });
      }
    }
    await audit(t, a.actor, "stockorder.create", { storeId: a.buyerId, entity: "StockOrder", entityId: order.id, data: { number: order.number, kind: a.kind } });
    return order;
  });
}

export type StockOrderAction = "submit" | "approve" | "reject" | "ship" | "receive" | "cancel";

const ALLOWED: Record<StockOrderAction, StockOrderStatus[]> = {
  submit: ["DRAFT"],
  approve: ["SUBMITTED"],
  reject: ["SUBMITTED"],
  ship: ["APPROVED"],
  receive: ["SHIPPED"],
  cancel: ["DRAFT", "SUBMITTED", "APPROVED"],
};

const STATUS_AFTER: Record<StockOrderAction, StockOrderStatus> = {
  submit: "SUBMITTED", approve: "APPROVED", reject: "REJECTED", ship: "SHIPPED", receive: "RECEIVED", cancel: "CANCELLED",
};

export async function actOnStockOrder(
  id: string,
  action: StockOrderAction,
  actor: Actor,
  opts: { received?: Record<string, number> } = {},
) {
  const o = await db.stockOrder.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  // A ship or receive that stopped midway (D1 has no rollback) left the order in its new status without the stamp:
  // the same action may run again and finishes it. Every step below is once-only, so a second run adds nothing.
  const resume = (action === "ship" && o.status === "SHIPPED" && !o.shippedAt) || (action === "receive" && o.status === "RECEIVED" && !o.receivedAt);
  if (!resume && !ALLOWED[action].includes(o.status)) throw new PurchaseError(`Can't ${action} an order that is ${o.status.toLowerCase()}`);
  if (action === "receive" && !resume && !o.shippedAt) throw new PurchaseError("Shipping this order did not finish. Ask the seller to ship it again, then receive it");

  const result = await tx(async (t) => {
    const now = new Date();
    // One step at a time: the order moves only from a status the action allows, so a second ship or receive (or a
    // cancel racing a ship) finds it moved and stops before stock moves twice.
    if (!resume) {
      // The order's VAT is settled when the seller approves it: a vendor then charges it, anyone else can't.
      const vat = action !== "approve" ? null : (await chargesVat(o.sellerId)) ? vatOnExcl(o.subtotalCents) : 0;
      const claimed = await t.stockOrder.updateMany({ where: { id, status: { in: ALLOWED[action] } }, data: { status: STATUS_AFTER[action], ...(vat !== null && { vatCents: vat, totalCents: o.subtotalCents + vat }) } });
      if (claimed.count !== 1) throw new PurchaseError("This order changed while you were working on it. Refresh and try again");
    }
    if (action === "ship") {
      // Stock that left for this order but is on no line yet: a run that stopped between the two writes.
      const unrecorded = new Map<string, Shipped>();
      if (resume) {
        const onLines = new Map<string, number>();
        for (const l of o.lines) for (const b of (l.shipped as Shipped | null) ?? []) onLines.set(`${l.variantId}:${b.batchId}`, (onLines.get(`${l.variantId}:${b.batchId}`) ?? 0) + b.qty);
        const out = await t.stockMovement.groupBy({ by: ["variantId", "batchId"], where: { stockOrderId: o.id, type: "TRANSFER_OUT" }, _sum: { qty: true } });
        for (const m of out) {
          const qty = -(m._sum.qty ?? 0) - (onLines.get(`${m.variantId}:${m.batchId}`) ?? 0);
          if (qty > 0) unrecorded.set(m.variantId, [...(unrecorded.get(m.variantId) ?? []), { batchId: m.batchId, qty }]);
        }
      }
      // Ship what the seller actually has; shortfalls are visible on the order.
      const avail = await availability([o.sellerId], o.lines.map((l) => l.variantId));
      for (const line of o.lines) {
        if (((line.shipped as Shipped | null) ?? []).length) continue; // shipped by the run before
        let shipped = unrecorded.get(line.variantId);
        unrecorded.delete(line.variantId);
        if (!shipped) {
          // Each line is claimed before its stock leaves, so two runs at once cannot both take it. A line claimed by a
          // run that then stopped ships short: the stock stays with the seller.
          if ((await t.$executeRaw`UPDATE "StockOrderLine" SET "shipped" = '[]' WHERE "id" = ${line.id} AND "shipped" IS NULL`) !== 1) continue;
          const qty = Math.min(line.qty, Math.max(0, avail.get(availKey(o.sellerId, line.variantId))?.available ?? 0));
          if (!qty) continue;
          shipped = (await takeStock(t, { storeId: o.sellerId, variantId: line.variantId, qty, type: "TRANSFER_OUT", stockOrderId: o.id, userId: actor.id, note: o.number })).map((a) => ({ batchId: a.batchId, qty: a.qty }));
        }
        await t.stockOrderLine.update({ where: { id: line.id }, data: { shipped } });
      }
    }
    if (action === "receive") {
      for (const line of o.lines) {
        if (line.receivedQty != null) continue; // booked in by the run before
        const shipped = (line.shipped as Shipped | null) ?? [];
        const shippedQty = shipped.reduce((s, b) => s + b.qty, 0);
        let left = Math.min(opts.received?.[line.id] ?? shippedQty, shippedQty);
        let receivedQty = 0;
        for (const b of shipped) {
          if (left <= 0) break;
          let q = Math.min(left, b.qty);
          // The movement's id is fixed per line and batch: a batch the run before booked in is not booked in again,
          // and counts at the quantity that run received.
          const moveId = `recv-${o.id}-${line.id}-${b.batchId}`;
          try {
            await putStock(t, {
              id: moveId, storeId: o.buyerId, variantId: line.variantId, batchId: b.batchId, qty: q, unitCostCents: line.unitCostCents,
              type: "TRANSFER_IN", stockOrderId: o.id, userId: actor.id, note: o.number,
            });
          } catch (e) {
            const done = prismaCode(e) === "P2002" ? await t.stockMovement.findUnique({ where: { id: moveId }, select: { qty: true } }) : null;
            if (!done) throw e;
            q = done.qty;
          }
          left -= q;
          receivedQty += q;
        }
        await t.stockOrderLine.update({ where: { id: line.id }, data: { receivedQty } });
      }
      // On the buyer's supplier invoices for what was received, settled on the month's statement.
      const invoice = await recordStatementInvoice(t, id, actor, now);
      // Two runs at the same moment can each record one: the first stands.
      const first = invoice && (await t.supplierInvoice.findFirst({ where: { stockOrderId: id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } }));
      if (invoice && first && first.id !== invoice.id) await t.supplierInvoice.delete({ where: { id: invoice.id } });
    }
    if (action === "ship" || action === "receive") await queuePosting(t, `stock-${action}`, id); // before the stamp: a run that stops here runs again
    // The stamp closes the action, once: a run that finds it set was overtaken and leaves the audit and the invoice email to the other.
    const stamp = ({ submit: "submittedAt", approve: "approvedAt", ship: "shippedAt", receive: "receivedAt" } as const)[action as "submit"];
    if (stamp && (await t.stockOrder.updateMany({ where: { id, [stamp]: null }, data: { [stamp]: now } })).count !== 1) return null;
    await audit(t, actor, `stockorder.${action}`, { storeId: action === "receive" || action === "submit" ? o.buyerId : o.sellerId, entity: "StockOrder", entityId: id, data: { number: o.number } });
    return t.stockOrder.findUniqueOrThrow({ where: { id } });
  });
  if (!result) return db.stockOrder.findUniqueOrThrow({ where: { id } });
  // After commit, so the invoice bills the quantities actually received (not the ordered total).
  if (action === "receive") background(`stock order invoice ${id}`, import("./invoices").then((m) => m.emailStockOrderInvoice(id)));
  return result;
}

/** Value actually received on a stock order (with VAT when its seller charges it): what the buyer is invoiced. */
export function receivedValue(o: { vatCents: number; lines: { receivedQty: number | null; unitCostCents: number }[] }) {
  const ex = o.lines.reduce((s, l) => s + (l.receivedQty ?? 0) * l.unitCostCents, 0);
  return ex + (o.vatCents ? vatOnExcl(ex) : 0);
}
