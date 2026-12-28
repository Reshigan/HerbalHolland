"use server";
// The rep app's actions. Each re-checks the signed-in rep; the services only ever touch that rep's own rows.
import { redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { reportFailure } from "@/server/alerts";
import { background } from "@/server/background";
import { getStaff } from "@/server/auth";
import { fail, done, DENIED, type ActionState } from "@/server/hq/guard";
import { createVisit, markVisit, placeVisitOrder, repVisit, saveVisit, setVisitLines, TradeOrderError, VisitError } from "@/server/trade/visits";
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
    if (e instanceof VisitError || e instanceof TradeOrderError) return fail(e.message);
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
    await setVisitLines(u, id, [...by].map(([variantId, qty]) => ({ variantId, qty })));
    revalidatePath(`/rep/visits/${id}`);
    return done("Quantities saved");
  });
}

export async function placeOrderAction(id: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const u = await rep();
  if (!u) return DENIED;
  return attempt(async () => {
    const o = await placeVisitOrder(u, id, { payMethod: fd.get("payMethod") === "ACCOUNT" ? "ACCOUNT" : "EFT", reference: String(fd.get("reference") ?? "") || null, collectStoreId: fd.get("fulfilment") === "COLLECT" ? String(fd.get("storeId") ?? "") || "none" : null });
    revalidatePath("/rep");
    redirect(`/rep/orders/${o.id}`);
  });
}
