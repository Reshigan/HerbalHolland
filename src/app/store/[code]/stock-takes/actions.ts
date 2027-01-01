"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db, tx } from "@/server/db";
import { audit } from "@/server/audit";
import { nextNumber } from "@/server/counters";
import { approveStockTake, cancelStockTake, openingBatch, recordCounts, startStockTake } from "@/server/inventory";
import { addStoreItem, ItemError } from "@/server/store-items";
import { attempt, done, fail, manage, UserError, type ActionState } from "@/server/store/context";
import { bool, parseRand, parseWhole, scopesOverlap, str } from "@/server/store/rules";

async function openTake(storeId: string, id: string) {
  const take = await db.stockTake.findFirst({ where: { id, storeId } });
  if (!take) throw new UserError("Stock take not found");
  if (take.status !== "COUNTING") throw new UserError(`This stock take is already ${take.status.toLowerCase()}`);
  return take;
}

export async function startTake(code: string, _: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const res = await attempt(async () => {
    const { store, user, actor } = await manage(code);
    const scope = str(fd, "scope") === "FULL" ? "FULL" : str(fd, "category");
    if (!scope) return fail("Choose a category to cycle count", "category");
    if (scope !== "FULL" && !(await db.category.findUnique({ where: { slug: scope } }))) return fail("Unknown category", "category");
    const open = await db.stockTake.findMany({ where: { storeId: store.id, status: "COUNTING" }, select: { number: true, scope: true } });
    const clash = open.find((o) => scopesOverlap(o.scope, scope));
    if (clash) return fail(`${clash.number} is still counting ${clash.scope === "FULL" ? "the whole store" : "that category"}. Approve or cancel it first.`);
    const n = await tx((t) => nextNumber(t, "ST"));
    const take = await startStockTake(store.id, scope, bool(fd, "blind"), user.id, `ST-${String(n).padStart(5, "0")}`);
    const lines = await db.stockTakeLine.count({ where: { stockTakeId: take.id } });
    if (!lines) {
      await db.stockTake.delete({ where: { id: take.id } });
      return fail("There's nothing on hand or ranged in that scope to count.");
    }
    const notes = str(fd, "notes").slice(0, 500);
    if (notes) await db.stockTake.update({ where: { id: take.id }, data: { notes } });
    await audit(db, actor, "stocktake.start", { storeId: store.id, entity: "StockTake", entityId: take.id, data: { number: take.number, scope, blind: take.blind, lines } });
    id = take.id;
    return done("Started");
  });
  if (id) redirect(`/store/${code}/stock-takes/${id}`);
  return res;
}

/** Saves counts from the count sheet (only changed lines are sent). null = not counted. */
export async function saveCounts(code: string, id: string, counts: { lineId: string; qty: number | null }[]): Promise<ActionState> {
  return attempt(async () => {
    const { store, actor } = await manage(code);
    const take = await openTake(store.id, id);
    if (!Array.isArray(counts) || counts.length > 5_000) return fail("Nothing to save");
    for (const c of counts) {
      if (typeof c?.lineId !== "string") return fail("Invalid line");
      if (c.qty != null && (!Number.isInteger(c.qty) || c.qty < 0 || c.qty > 100_000)) return fail("Counts must be whole numbers of 0 or more");
    }
    await recordCounts(store.id, id, counts);
    // One row per save: the trail of who keyed which count, and when (the latest save per line is the one that stands).
    await audit(db, actor, "stocktake.count", { storeId: store.id, entity: "StockTake", entityId: id, data: { number: take.number, lines: counts.length, counts: counts.slice(0, 500) } });
    return done(`Saved ${counts.length} ${counts.length === 1 ? "count" : "counts"}`);
  });
}

export async function approveTake(code: string, id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  void fd;
  let ok = false;
  const res = await attempt(async () => {
    const { store, user, actor } = await manage(code);
    // An approval that stopped part-way (approved, some counted lines never posted) is finished by approving again.
    const unposted = await db.stockTakeLine.count({ where: { stockTakeId: id, countedQty: { not: null }, varianceQty: null } });
    const half = unposted > 0 ? await db.stockTake.findFirst({ where: { id, storeId: store.id, status: "APPROVED" } }) : null;
    const take = half ?? (await openTake(store.id, id));
    const counted = await db.stockTakeLine.count({ where: { stockTakeId: id, countedQty: { not: null } } });
    if (!counted) return fail("Count at least one line before approving.");
    const value = await tx(async (t) => {
      const v = await approveStockTake(t, id, user.id);
      await audit(t, actor, "stocktake.approve", { storeId: store.id, entity: "StockTake", entityId: id, data: { number: take.number, varianceValueCents: v, countedLines: counted } });
      return v;
    });
    void value;
    ok = true;
    return done("Approved");
  });
  if (ok) {
    revalidatePath(`/store/${code}/inventory`);
    redirect(`/store/${code}/stock-takes/${id}`);
  }
  return res;
}

export async function cancelTake(code: string, id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  void fd;
  let ok = false;
  const res = await attempt(async () => {
    const { store, actor } = await manage(code);
    const take = await openTake(store.id, id);
    // Only while it's still counting: an approval that got there first keeps its variances.
    await tx(async (t) => {
      await cancelStockTake(t, store.id, id);
      await audit(t, actor, "stocktake.cancel", { storeId: store.id, entity: "StockTake", entityId: id, data: { number: take.number } });
    });
    ok = true;
    return done("Cancelled");
  });
  if (ok) redirect(`/store/${code}/stock-takes/${id}`);
  return res;
}

/**
 * Stock on the shelf that the catalogue doesn't have: the item is created with its price (and deal, if it has one), put
 * on the store's list, and added to this count. A name close to an item we have is refused until the manager says it
 * is a different item, so a spelling slip doesn't become a second product.
 */
export async function addTakeItem(code: string, id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return attempt(async () => {
    const { store, user, actor } = await manage(code);
    await openTake(store.id, id);
    const priceCents = parseRand(str(fd, "price"));
    if (priceCents == null || priceCents <= 0) return fail("Type the shelf price in rand, for example 120 or 120.50", "price");
    const dealQty = str(fd, "dealQty") ? parseWhole(str(fd, "dealQty"), 2, 1000) : null;
    const dealCents = str(fd, "dealPrice") ? parseRand(str(fd, "dealPrice")) : null;
    if (str(fd, "dealQty") && dealQty == null) return fail("For a deal, type how many are bought together, 2 or more", "dealQty");
    if (str(fd, "dealPrice") && (dealCents == null || dealCents <= 0)) return fail("Type the deal price in rand, for example 90", "dealPrice");
    const counted = str(fd, "counted") ? parseWhole(str(fd, "counted")) : null;
    if (str(fd, "counted") && counted == null) return fail("Type the quantity counted as a whole number", "counted");
    const by = { storeId: store.id, actor, byName: user.name, source: "stock take" };
    const item = { name: str(fd, "name"), variant: str(fd, "variant"), category: str(fd, "category"), priceCents, dealQty, dealCents };
    try {
      const check = await addStoreItem({ ...by, item });
      if ("errors" in check && check.errors && check.similar) {
        if (check.errors.length) return fail(check.errors[0]);
        if (!check.exact && check.similar.length && !bool(fd, "different")) return fail(`This looks like ${check.similar[0].label}, which is already on the list. Count that one, or tick "It is a different item".`, "different");
      }
      const made = await addStoreItem({ ...by, item, confirm: true });
      if (!("variantId" in made)) return fail("The item could not be added. Try again.");
      const v = await db.variant.findUniqueOrThrow({ where: { id: made.variantId }, select: { id: true, sku: true, costCents: true, name: true, product: { select: { name: true } } } });
      const on = await db.stockTakeLine.findMany({ where: { stockTakeId: id, variantId: v.id }, select: { id: true, countedQty: true } });
      if (on.length) {
        // Already on the sheet: the quantity goes on its line, unless that is counted or split over batches.
        const label = `${v.product.name}, ${v.name}`;
        if (on.length > 1 || on[0].countedQty != null) return fail(`${label} is already on this count${on.length > 1 ? `, in ${on.length} batches` : `, counted as ${on[0].countedQty}`}. Find it in the list and type the quantity there.`, "counted");
        if (counted == null) return fail(`${label} is already on this count. Find it in the list and type the quantity there.`, "counted");
        await db.stockTakeLine.update({ where: { id: on[0].id }, data: { countedQty: counted } });
        revalidatePath(`/store/${code}/stock-takes/${id}`);
        return done(`${label} was already on this count: counted as ${counted}.`);
      } else {
        const batch = await openingBatch(db, store.code, v);
        const level = await db.stockLevel.findFirst({ where: { storeId: store.id, variantId: v.id, batchId: batch.id }, select: { onHand: true, unitCostCents: true } });
        await db.stockTakeLine.create({ data: { stockTakeId: id, variantId: v.id, batchId: batch.id, expectedQty: level?.onHand ?? 0, countedQty: counted, unitCostCents: level?.unitCostCents ?? v.costCents } });
      }
      revalidatePath(`/store/${code}/stock-takes/${id}`);
      return done(`${v.product.name}, ${v.name} ${made.created ? "added to the catalogue and" : "is already in the catalogue: it is now"} on this count. HQ will check it.`);
    } catch (e) {
      if (e instanceof ItemError) return fail(e.message);
      throw e;
    }
  });
}
