"use server";
// The rep app's actions. Each re-checks the signed-in rep; the services only ever touch that rep's own rows.
import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { reportFailure } from "@/server/alerts";
import { background } from "@/server/background";
import { getStaff } from "@/server/auth";
import { fail, done, DENIED, type ActionState } from "@/server/hq/guard";
import { createClaim, createVisit, markVisit, placeVisitOrder, repVisit, saveVisit, sellFromStock, setVisitLines, SaleError, StockError, TradeOrderError, VisitError } from "@/server/trade/visits";
import { cleanLines, readFix } from "@/lib/rep";

const rep = async () => {
  const u = await getStaff();
  return u && (u.role === "TRADE_REP" || u.role === "HQ_ADMIN") ? u : null;
};

async function attempt(fn: () => Promise<ActionState>): Promise<ActionState> {
  try {
    return await fn();
  } catch (e) {
    unstable_rethrow(e);
    if (e instanceof VisitError || e instanceof TradeOrderError || e instanceof SaleError || e instanceof StockError) return fail(e.message);
    background("Rep app report", reportFailure(e, "Rep app action"));
    return fail("Something went wrong. Please try again.");
  }
}

const fields = (fd: FormData) => Object.fromEntries(["storeName", "kind", "contactName", "phone", "email", "addressLine", "city", "interest", "need", "notes", "day"].map((k) => [k, fd.get(k)]));

export async function startVisit(_: ActionState, fd: FormData): Promise<ActionState> {
  const u = await rep();
  if (!u) return DENIED;
  return attempt(async () => {
    const v = await createVisit(u, { ...fields(fd), accountId: String(fd.get("accountId") ?? "") || null });
    revalidatePath("/rep");
    redirect(`/rep/visits/${v.id}`);
  });
}

export async function saveVisitAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const u = await rep();
  if (!u) return DENIED;
  return attempt(async () => {
    await saveVisit(u, id, fields(fd));
    revalidatePath(`/rep/visits/${id}`);
    return done("Saved");
  });
}

/** Check in or out with the phone's position (empty fields: the phone gave none). */
export async function markVisitAction(id: string, what: "arrive" | "leave", _: ActionState, fd: FormData): Promise<ActionState> {
  const u = await rep();
  if (!u) return DENIED;
  return attempt(async () => {
    await markVisit(u, id, what, readFix(fd.get("lat"), fd.get("lng"), fd.get("acc")));
    revalidatePath(`/rep/visits/${id}`);
    revalidatePath("/rep");
    return done(what === "arrive" ? "Checked in" : "Checked out");
  });
}

/** Every `qty:<variantId>` field on the page sets that item's quantity (0 or empty removes it); other items stay. */
export async function saveLinesAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const u = await rep();
  if (!u) return DENIED;
  return attempt(async () => {
    const v = await repVisit(u, id);
    const by = new Map(cleanLines(v.lines).map((l) => [l.variantId, l.qty]));
    for (const [k, val] of fd.entries()) if (k.startsWith("qty:")) by.set(k.slice(4), Math.floor(Number(val) || 0));
    await setVisitLines(u, id, [...by].map(([variantId, qty]) => ({ variantId, qty })), fd.get("discount") ?? undefined);
    revalidatePath(`/rep/visits/${id}`);
    return done("Quantities saved");
  });
}

export async function placeOrderAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const u = await rep();
  if (!u) return DENIED;
  return attempt(async () => {
    const collect = fd.get("fulfilment") === "COLLECT"; // collected at a store: paid there by card
    const o = await placeVisitOrder(u, id, { payMethod: collect ? "CARD" : fd.get("payMethod") === "ACCOUNT" ? "ACCOUNT" : fd.get("payMethod") === "CARD" ? "CARD" : "EFT", reference: String(fd.get("reference") ?? "") || null, collectStoreId: fd.get("fulfilment") === "COLLECT" ? String(fd.get("storeId") ?? "") || "none" : null });
    revalidatePath("/rep");
    redirect(`/rep/orders/${o.id}`);
  });
}

/** Sells the visit's quantities now, from the rep's own stock: the tax invoice is issued at once. */
export async function sellNowAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const u = await rep();
  if (!u) return DENIED;
  return attempt(async () => {
    const m = fd.get("method");
    const sale = await sellFromStock(u, id, { method: m === "CASH" || m === "EFT" ? m : "ACCOUNT", reference: String(fd.get("eftReference") ?? ""), idChecked: fd.get("idChecked") === "on" });
    revalidatePath("/rep");
    redirect(`/rep/invoices/${sale.id}`);
  });
}

/** Goods returned, damaged or lost in transit, against one of the rep's invoices: HQ decides. */
export async function claimAction(saleId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const u = await rep();
  if (!u) return DENIED;
  return attempt(async () => {
    const lines = [...fd.entries()].filter(([k]) => k.startsWith("qty:")).map(([k, v]) => ({ saleLineId: k.slice(4), qty: v }));
    await createClaim({ id: u.id, name: u.name, rep: true }, { saleId, kind: fd.get("kind"), lines, note: fd.get("note") });
    revalidatePath(`/rep/invoices/${saleId}`);
    return done("Sent to HQ. You will see the decision here.");
  });
}
