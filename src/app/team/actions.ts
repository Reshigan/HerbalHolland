"use server";
// The Team app's writes. Each re-checks who is signed in on this staff phone (requireTeam) and works only on that
// store's records, through the same domain code the till and the back office use. Nothing here sells or takes money.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { cookies } from "next/headers";
import { COOKIE, endSession } from "@/server/auth";
import { advanceOrder, OrderError } from "@/server/orders";
import { advanceTradeOrder, TradeOrderError } from "@/server/trade/orders";
import { recordCounts, StockError } from "@/server/inventory";
import { requireTeam } from "@/server/team";
import { isTeamCategory, setNotify } from "@/lib/team";

export type TeamResult = { ok?: string; error?: string };

const failed = (e: unknown): TeamResult => {
  if (e instanceof OrderError || e instanceof TradeOrderError || e instanceof StockError) return { error: e.message };
  throw e;
};

/** Locks the phone: the next person signs in with their PIN. */
export async function lockTeam() {
  await endSession("team");
  redirect("/team/lock");
}

/** A manager unpairs this phone: it stops working for the store until it is paired again. */
export async function unpairPhone(): Promise<TeamResult> {
  const t = await requireTeam();
  if (!t.manager) return { error: "Only a manager or owner can unpair this phone" };
  await db.device.update({ where: { id: t.device.id }, data: { active: false } });
  await db.session.deleteMany({ where: { deviceId: t.device.id } });
  await audit(db, t.actor, "device.unpair", { storeId: t.store.id, entity: "Device", entityId: t.device.id, data: { name: t.device.name, kind: "PHONE", via: "team app" } });
  const jar = await cookies();
  jar.delete(COOKIE.phone);
  jar.delete(COOKIE.team);
  redirect("/team/pair");
}

/** Packing and ready, for online (click & collect or delivery) and wholesale collect orders. Handover stays on the till. */
export async function moveOrder(kind: "online" | "trade", id: string, to: "PICKING" | "READY"): Promise<TeamResult> {
  const t = await requireTeam();
  if (to !== "PICKING" && to !== "READY") return { error: "The phone only packs orders and marks them ready" };
  try {
    if (kind === "online") {
      const o = await db.order.findFirst({ where: { id, storeId: t.store.id }, select: { code: true } });
      if (!o) return { error: "That order isn't at this store" };
      await advanceOrder(id, to, t.actor, { staffId: t.user.id, staffCanDispense: t.user.canDispense, deviceId: t.device.id });
      revalidatePath("/team/orders");
      return { ok: to === "PICKING" ? `${o.code}: packing` : `${o.code} is ready for collection` };
    }
    const o = await db.tradeOrder.findFirst({ where: { id, storeId: t.store.id, fulfilment: "COLLECT" }, select: { number: true } });
    if (!o) return { error: "That pre-order isn't collected at this store" };
    await advanceTradeOrder(id, to === "PICKING" ? "pick" : "ready", t.actor);
    revalidatePath("/team/orders");
    return { ok: to === "PICKING" ? `${o.number}: packing` : `${o.number} is ready for collection` };
  } catch (e) {
    return failed(e);
  }
}

/** Saves counts from the phone into the open stock take (the back office's own recordCounts; only changed lines). */
export async function saveTeamCounts(takeId: string, counts: { lineId: string; qty: number | null }[]): Promise<TeamResult> {
  const t = await requireTeam();
  const take = await db.stockTake.findFirst({ where: { id: takeId, storeId: t.store.id }, select: { id: true, number: true, status: true } });
  if (!take) return { error: "Stock take not found" };
  if (take.status !== "COUNTING") return { error: `This stock take is already ${take.status.toLowerCase()}` };
  if (!Array.isArray(counts) || !counts.length || counts.length > 5_000) return { error: "Nothing to save" };
  for (const c of counts) {
    if (typeof c?.lineId !== "string") return { error: "Invalid line" };
    if (c.qty != null && (!Number.isInteger(c.qty) || c.qty < 0 || c.qty > 100_000)) return { error: "Counts must be whole numbers of 0 or more" };
  }
  try {
    await recordCounts(t.store.id, take.id, counts);
  } catch (e) {
    return failed(e);
  }
  await audit(db, t.actor, "stocktake.count", { storeId: t.store.id, entity: "StockTake", entityId: take.id, data: { number: take.number, lines: counts.length, counts: counts.slice(0, 500), via: "team app" } });
  revalidatePath("/team/count");
  return { ok: `Saved ${counts.length} ${counts.length === 1 ? "count" : "counts"}` };
}

/** Turns one notification category on or off for the signed-in person. */
export async function setTeamNotify(category: string, on: boolean): Promise<TeamResult> {
  const t = await requireTeam();
  if (!isTeamCategory(category)) return { error: "Unknown notification" };
  const user = await db.user.findUniqueOrThrow({ where: { id: t.user.id }, select: { notify: true } });
  await db.user.update({ where: { id: t.user.id }, data: { notify: setNotify(user.notify, category, on) } });
  revalidatePath("/team/me");
  return { ok: on ? "On" : "Off" };
}
