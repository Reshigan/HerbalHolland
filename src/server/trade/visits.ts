// The rep app (/rep): a sales rep's visits to shops, the quantities a shop is interested in, the trade order that
// comes of a visit (placed through placeTradeOrder, so every trade rule holds) and the rep's sales against targets.
// A rep sees and changes only their own visits, the accounts HQ gave them and the orders they took.
import { notFound } from "next/navigation";
import { db, type Prisma } from "../db";
import { audit } from "../audit";
import { requireStaff, type Staff } from "../auth";
import { actorOf } from "../hq/guard";
import { quote } from "../pricing";
import { collectStoresFor, defaultDc, placeTradeOrder, TradeOrderError } from "./orders";
import { TRADE_CLASSES, TRADE_LIMITS, isTradeKind, normaliseEmail, normaliseTradePhone } from "@/lib/trade";
import { isEmail } from "@/lib/email";
import { asList } from "@/lib/json-list";
import { dayKey } from "@/lib/format";
import { cleanLines, isDay, isInterest, NO_PLAN, repPerformance, repPeriods, type Fix, type RepPlan } from "@/lib/rep";

export class VisitError extends Error {}

/** The signed-in rep. HQ administrators may open the rep app too (to see what a rep sees, with their own visits). */
export const requireRep = () => requireStaff(["TRADE_REP", "HQ_ADMIN"]);

const line = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

export const repAccounts = (repId: string) =>
  db.tradeAccount.findMany({ where: { repId, status: { not: "CLOSED" } }, orderBy: { name: "asc" }, select: { id: true, number: true, name: true, kind: true, status: true, terms: true, city: true, addressLine: true, phone: true, email: true } });

/** The rep's own visit, or a 404: never another rep's. */
export async function repVisit(rep: Pick<Staff, "id">, id: string) {
  const v = await db.tradeVisit.findFirst({ where: { id, repId: rep.id }, include: { account: true, order: { select: { id: true, number: true, status: true, totalCents: true, saleId: true } } } });
  if (!v) notFound();
  return v;
}

export const visitsOn = (repId: string, day: string) =>
  db.tradeVisit.findMany({ where: { repId, day }, orderBy: [{ arrivedAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], include: { order: { select: { number: true, subtotalCents: true } } } });

export type VisitDetails = { storeName?: unknown; kind?: unknown; contactName?: unknown; phone?: unknown; email?: unknown; addressLine?: unknown; city?: unknown; interest?: unknown; need?: unknown; notes?: unknown };

function details(d: VisitDetails) {
  const email = line(d.email, TRADE_LIMITS.email);
  if (email && !isEmail(email)) throw new VisitError("That email address doesn't look right");
  const phone = line(d.phone, 30);
  return {
    contactName: line(d.contactName, TRADE_LIMITS.name) || null,
    phone: phone ? (normaliseTradePhone(phone) ?? phone) : null,
    email: email ? normaliseEmail(email) : null,
    addressLine: line(d.addressLine, TRADE_LIMITS.address) || null,
    city: line(d.city, 80) || null,
    interest: isInterest(d.interest) ? d.interest : null,
    need: text(d.need, TRADE_LIMITS.notes) || null,
    notes: text(d.notes, TRADE_LIMITS.notes) || null,
  };
}

/** Plans a visit for a day: to one of the rep's accounts (its details are copied in), or to a shop typed in. */
export async function createVisit(rep: Pick<Staff, "id" | "name">, input: VisitDetails & { accountId?: string | null; day?: unknown }) {
  const day = isDay(input.day) ? input.day : dayKey(new Date());
  if (input.accountId) {
    const a = await db.tradeAccount.findFirst({ where: { id: input.accountId, repId: rep.id, status: { not: "CLOSED" } }, include: { buyers: { where: { active: true }, orderBy: { role: "asc" }, take: 1 } } });
    if (!a) throw new VisitError("That account isn't one of yours");
    return db.tradeVisit.create({ data: { repId: rep.id, tradeAccountId: a.id, day, storeName: a.name, kind: a.kind, contactName: a.buyers[0]?.name ?? null, phone: a.phone, email: a.email, addressLine: a.deliveryLine ?? a.addressLine, city: a.deliveryCity ?? a.city } });
  }
  const storeName = line(input.storeName, TRADE_LIMITS.name);
  if (storeName.length < 2) throw new VisitError("Give the shop's name");
  return db.tradeVisit.create({ data: { repId: rep.id, day, storeName, kind: isTradeKind(input.kind) ? input.kind : "RETAILER", ...details(input) } });
}

export async function saveVisit(rep: Pick<Staff, "id">, id: string, input: VisitDetails) {
  const v = await repVisit(rep, id);
  const storeName = line(input.storeName, TRADE_LIMITS.name);
  // An account's name and kind stay the account's own; a prospect's are the rep's to correct.
  const own = v.tradeAccountId ? {} : { ...(storeName.length >= 2 ? { storeName } : {}), ...(isTradeKind(input.kind) ? { kind: input.kind } : {}) };
  return db.tradeVisit.update({ where: { id: v.id }, data: { ...own, ...details(input) } });
}

/**
 * Arriving and leaving: the time is the server's, the position the phone's (null when the phone gave none, which HQ
 * sees as "no location"). Each is recorded once: a second tap changes nothing.
 */
export async function markVisit(rep: Pick<Staff, "id" | "name">, id: string, what: "arrive" | "leave", fix: Fix | null) {
  const v = await repVisit(rep, id);
  const now = new Date();
  if (what === "arrive") {
    if (v.arrivedAt) return v;
    const u = await db.tradeVisit.update({ where: { id: v.id }, data: { arrivedAt: now, arrivedLat: fix?.lat ?? null, arrivedLng: fix?.lng ?? null, arrivedAccM: fix?.accM ?? null } });
    await audit(db, actorOf(rep), "trade.visit.arrive", { entity: "TradeVisit", entityId: v.id, data: { store: v.storeName, located: !!fix } });
    return u;
  }
  if (!v.arrivedAt) throw new VisitError("Check in first");
  if (v.leftAt) return v;
  return db.tradeVisit.update({ where: { id: v.id }, data: { leftAt: now, leftLat: fix?.lat ?? null, leftLng: fix?.lng ?? null } });
}

export async function setVisitLines(rep: Pick<Staff, "id">, id: string, raw: unknown) {
  const v = await repVisit(rep, id);
  if (v.tradeOrderId) throw new VisitError("This visit's order is placed. Start another visit for more.");
  const lines = cleanLines(raw);
  const known = lines.length ? await db.variant.findMany({ where: { id: { in: lines.map((l) => l.variantId) }, active: true }, select: { id: true } }) : [];
  const ok = new Set(known.map((k) => k.id));
  return db.tradeVisit.update({ where: { id: v.id }, data: { lines: lines.filter((l) => ok.has(l.variantId)) } });
}

/** The warehouse a visit's prices and stock come from: the account's own, else the default one. */
export async function visitDc(account: { dcId: string | null } | null) {
  const own = account?.dcId ? await db.store.findFirst({ where: { id: account.dcId, kind: "WAREHOUSE", status: { not: "CLOSED" } } }) : null;
  return own ?? (await defaultDc().catch(() => null));
}

/** What an account may be shown and sold; a prospect is shown every trade range the seller may sell. */
export const visitBuyer = (account: { id: string; priceListId: string | null; classes: unknown } | null) => ({ priceListId: account?.priceListId ?? null, classes: account ? asList<string>(account.classes) : (TRADE_CLASSES as string[]) });

/** The visit's quantities priced at trade prices (ex VAT, VAT shown apart). Items no longer in the range fall away. */
export async function visitQuote(v: { lines: unknown; tradeAccountId: string | null }, storeId: string) {
  const items = cleanLines(v.lines);
  if (!items.length) return null;
  return quote({ channel: "WHOLESALE", storeId, tradeAccountId: v.tradeAccountId, items });
}

/**
 * Turns the visit's quantities into a trade order for its account: delivered by courier from the warehouse, or picked
 * up by the shop at one of our stores (`collectStoreId`). placeTradeOrder
 * decides everything (approved account, licences, whole cases, the minimum order, credit); its refusals come back as
 * the message. The order and the visit are tied to the rep.
 */
export async function placeVisitOrder(rep: Pick<Staff, "id" | "name">, id: string, a: { payMethod: "EFT" | "ACCOUNT"; reference?: string | null; collectStoreId?: string | null }) {
  const v = await repVisit(rep, id);
  if (v.tradeOrderId) throw new VisitError("This visit already has an order");
  if (!v.tradeAccountId) throw new VisitError("This shop has no trade account yet. It applies first; HQ approves it and gives it to you.");
  if (!v.arrivedAt) throw new VisitError("Check in at the shop before taking the order");
  const lines = cleanLines(v.lines);
  if (!lines.length) throw new VisitError("Add the quantities first");
  const o = await placeTradeOrder({ accountId: v.tradeAccountId, actor: { ...actorOf(rep), name: `${rep.name} (sales rep)` }, lines, payMethod: a.payMethod, fulfilment: a.collectStoreId ? "COLLECT" : "COURIER", storeId: a.collectStoreId ?? null, reference: a.reference, notes: v.need ? `Rep visit: ${v.need}`.slice(0, 1_000) : null });
  await db.$transaction([db.tradeOrder.update({ where: { id: o.id }, data: { repId: rep.id } }), db.tradeVisit.update({ where: { id: v.id }, data: { tradeOrderId: o.id } })]);
  return o;
}
export { TradeOrderError, collectStoresFor };

// ── Sales, targets and incentive ─────────────────────────────────────────────

export const repPlan = async (repId: string): Promise<RepPlan & { salaryCents: number }> => {
  const p = await db.tradeRepPlan.findUnique({ where: { repId } });
  return p ? { pay: p.pay, dayTargetCents: p.dayTargetCents, weekTargetCents: p.weekTargetCents, monthTargetCents: p.monthTargetCents, commissionBps: p.commissionBps, bonusCents: p.bonusCents, salaryCents: p.salaryCents } : { ...NO_PLAN, salaryCents: 0 };
};

/** A rep's sales today, this week and this month: the orders they took, ex VAT, cancelled ones left out. */
export async function repSales(repId: string, now = new Date()) {
  const [plan, orders] = await Promise.all([
    repPlan(repId),
    db.tradeOrder.findMany({ where: { repId, status: { not: "CANCELLED" }, createdAt: { gte: repPeriods(now).month } }, select: { createdAt: true, subtotalCents: true } }),
  ]);
  return { plan, ...repPerformance(orders, plan, now) };
}

export const repOrders = (repId: string, take = 50) =>
  db.tradeOrder.findMany({ where: { repId }, orderBy: { createdAt: "desc" }, take, select: { id: true, number: true, status: true, payMethod: true, subtotalCents: true, totalCents: true, createdAt: true, saleId: true, invoiceNumber: true, account: { select: { name: true } } } });

/** The rep's own order, or a 404. */
export async function repOrder(rep: Pick<Staff, "id">, id: string) {
  const o = await db.tradeOrder.findFirst({ where: { id, repId: rep.id }, include: { account: { select: { name: true, number: true } }, store: { select: { name: true } }, lines: { include: { variant: { select: { name: true, product: { select: { name: true } } } } } } } });
  if (!o) notFound();
  return o;
}

// ── HQ ───────────────────────────────────────────────────────────────────────

export const tradeReps = () => db.user.findMany({ where: { role: "TRADE_REP" }, orderBy: [{ active: "desc" }, { name: "asc" }], select: { id: true, name: true, email: true, active: true, lastLoginAt: true } });

export async function listVisits(f: { repId?: string | null; from: string; to: string; page?: number; pageSize?: number }) {
  const page = Math.max(1, Math.floor(f.page ?? 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(f.pageSize ?? 50)));
  const where: Prisma.TradeVisitWhereInput = { day: { gte: f.from, lte: f.to }, ...(f.repId ? { repId: f.repId } : {}) };
  const [total, rows] = await Promise.all([
    db.tradeVisit.count({ where }),
    db.tradeVisit.findMany({ where, orderBy: [{ day: "desc" }, { arrivedAt: { sort: "desc", nulls: "last" } }], skip: (page - 1) * pageSize, take: pageSize, include: { rep: { select: { name: true } }, account: { select: { id: true, number: true } }, order: { select: { id: true, number: true, subtotalCents: true, status: true } } } }),
  ]);
  return { rows, total, page, pageSize };
}
