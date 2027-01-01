// The rep app (/rep): a sales rep's visits to shops, the quantities a shop is interested in, the trade order that
// comes of a visit (placed through placeTradeOrder, so every trade rule holds) and the rep's sales against targets.
// A rep sees and changes only their own visits, the accounts HQ gave them and the orders they took.
import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { db, tx, type Prisma } from "../db";
import { audit } from "../audit";
import { getStaffChangingPassword, requireStaff, type Staff } from "../auth";
import { actorOf } from "../hq/guard";
import { quote } from "../pricing";
import { getSettings } from "../settings";
import { nextNumber } from "../counters";
import { postTradeSale, refundSale, SaleError, undoHalfSale } from "../sales";
import { StockError } from "../inventory";
import { ledgerEntries } from "./ledger";
import { collectStoresFor, defaultDc, placeTradeOrder, TradeOrderError } from "./orders";
import { TRADE_CLASSES, TRADE_LIMITS, isTradeKind, normaliseEmail, normaliseTradePhone, openInvoices, tradeCreditNumber, tradeInvoiceNumber } from "@/lib/trade";
import { isEmail } from "@/lib/email";
import { asList, inBatches } from "@/lib/json-list";
import { dayKey } from "@/lib/format";
import { repDiscountBps, CLAIM_KINDS, claimLines, cleanLines, isClaimKind, isDay, isInterest, NO_PLAN, repIncentive, repPerformance, repPeriods, type ClaimLine, type Fix, type RepInvoice, type RepPlan } from "@/lib/rep";

export class VisitError extends Error {}

/** The signed-in rep. HQ administrators may open the rep app too (to see what a rep sees, with their own visits). */
export async function requireRep() {
  const user = await getStaffChangingPassword();
  if (!user) redirect("/rep/sign-in"); // the mobile number and PIN sign-in
  if (user.mustChangePassword) redirect("/rep/pin");
  return requireStaff(["TRADE_REP", "HQ_ADMIN"]);
}

const line = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

export const repAccounts = (repId: string) =>
  db.tradeAccount.findMany({ where: { repId, status: { not: "CLOSED" } }, orderBy: { name: "asc" }, select: { id: true, number: true, name: true, kind: true, status: true, terms: true, city: true, addressLine: true, phone: true, email: true } });

/** The rep's own visit, or a 404: never another rep's. */
export async function repVisit(rep: Pick<Staff, "id">, id: string) {
  const v = await db.tradeVisit.findFirst({ where: { id, repId: rep.id }, include: { account: true, order: { select: { id: true, number: true, status: true, totalCents: true, saleId: true } } } });
  // An account HQ has since given to another rep is no longer this rep's to see or sell to.
  if (!v || (v.account && v.account.repId !== rep.id)) notFound();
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

export async function setVisitLines(rep: Pick<Staff, "id">, id: string, raw: unknown, discountPct?: unknown) {
  const v = await repVisit(rep, id);
  if (v.tradeOrderId || v.saleId) throw new VisitError("This visit's order is placed. Start another visit for more.");
  const lines = cleanLines(raw);
  const known = lines.length ? await db.variant.findMany({ where: { id: { in: lines.map((l) => l.variantId) }, active: true }, select: { id: true } }) : [];
  const ok = new Set(known.map((k) => k.id));
  const discountBps = discountPct === undefined ? undefined : repDiscountBps(discountPct, (await getSettings()).trade.repDiscretionPct ?? 0);
  return db.tradeVisit.update({ where: { id: v.id }, data: { lines: lines.filter((l) => ok.has(l.variantId)), ...(discountBps === undefined ? {} : { discountBps }) } });
}

/** The warehouse a visit's prices and stock come from: the account's own, else the default one. */
export async function visitDc(account: { dcId: string | null } | null) {
  const own = account?.dcId ? await db.store.findFirst({ where: { id: account.dcId, kind: "WAREHOUSE", status: { not: "CLOSED" } } }) : null;
  return own ?? (await defaultDc().catch(() => null));
}

/** What an account may be shown and sold; a prospect is shown every trade range the seller may sell. */
export const visitBuyer = (account: { id: string; priceListId: string | null; classes: unknown } | null) => ({ priceListId: account?.priceListId ?? null, classes: account ? asList<string>(account.classes) : (TRADE_CLASSES as string[]) });

/** The visit's quantities priced at trade prices (ex VAT, VAT shown apart). Items no longer in the range fall away. */
export async function visitQuote(v: { lines: unknown; tradeAccountId: string | null; discountBps: number }, storeId: string) {
  const items = cleanLines(v.lines);
  if (!items.length) return null;
  return quote({ channel: "WHOLESALE", storeId, tradeAccountId: v.tradeAccountId, items, repDiscountBps: v.discountBps });
}

/**
 * Turns the visit's quantities into a trade order for its account: delivered by courier from the warehouse, or picked
 * up by the shop at one of our stores (`collectStoreId`). placeTradeOrder
 * decides everything (approved account, licences, whole cases, the minimum order, credit); its refusals come back as
 * the message. The order and the visit are tied to the rep.
 */
export async function placeVisitOrder(rep: Pick<Staff, "id" | "name">, id: string, a: { payMethod: "EFT" | "ACCOUNT" | "CARD"; reference?: string | null; collectStoreId?: string | null }) {
  const v = await repVisit(rep, id);
  if (v.tradeOrderId || v.saleId) throw new VisitError("This visit already has an order");
  if (!v.tradeAccountId) throw new VisitError("This shop has no trade account yet. It applies first; HQ approves it and gives it to you.");
  if (!v.arrivedAt) throw new VisitError("Check in at the shop before taking the order");
  const lines = cleanLines(v.lines);
  if (!lines.length) throw new VisitError("Add the quantities first");
  // One order per visit, whatever happens: its id is fixed, so a second tap, or a retry after the visit's own write
  // failed, finds the order that was placed and ties the visit to it instead of placing another.
  const orderId = `visit-${v.id}`;
  const link = (oid: string) => db.tradeVisit.update({ where: { id: v.id }, data: { tradeOrderId: oid } });
  const placed = await db.tradeOrder.findUnique({ where: { id: orderId } });
  if (placed) return (await link(placed.id), placed);
  if (a.collectStoreId) {
    const mine = await repStoreIds(rep.id);
    if (mine && !mine.includes(a.collectStoreId)) throw new VisitError("You don't sell for that store. Choose one of your stores");
  }
  const o = await placeTradeOrder({ accountId: v.tradeAccountId, actor: { ...actorOf(rep), name: `${rep.name} (sales rep)` }, lines, payMethod: a.payMethod, fulfilment: a.collectStoreId ? "COLLECT" : "COURIER", storeId: a.collectStoreId ?? null, repDiscountBps: v.discountBps, reference: a.reference, notes: v.need ? `Rep visit: ${v.need}`.slice(0, 1_000) : null , id: orderId, repId: rep.id });
  await link(o.id);
  return o;
}
export { TradeOrderError, collectStoresFor, SaleError, StockError };

/** Where the rep keeps the stock they sell on the spot (a warehouse HQ set up for their vehicle), or null. */
export const repStockStore = (rep: Pick<Staff, "storeId">) => (rep.storeId ? db.store.findFirst({ where: { id: rep.storeId, status: "ACTIVE" }, select: { id: true, name: true, code: true } }) : null);

/**
 * Sells the visit's quantities on the spot from the rep's own stock: one WHOLESALE sale at the rep's stock store
 * through postTradeSale (trade prices, the account's licences and classes, credit for "on account", stock off the
 * rep's store), with the tax invoice emailed to the account at once. One tender for the whole amount: on account,
 * cash, or an EFT whose reference the rep saw.
 */
export async function sellFromStock(rep: Pick<Staff, "id" | "name" | "storeId">, id: string, a: { method: "ACCOUNT" | "CASH" | "EFT"; reference?: string | null; idChecked?: boolean }) {
  const v = await repVisit(rep, id);
  if (!a.idChecked) throw new VisitError("Check that the person taking the goods is 18 or older, and tick the ID check");
  if (v.tradeOrderId || v.saleId) throw new VisitError("This visit already has an order");
  if (!v.tradeAccountId) throw new VisitError("This shop has no trade account yet. It applies first; HQ approves it and gives it to you.");
  if (!v.arrivedAt) throw new VisitError("Check in at the shop before selling");
  const store = await repStockStore(rep);
  if (!store) throw new VisitError("You have no stock of your own to sell from. Ask HQ, or place an order instead.");
  const lines = cleanLines(v.lines);
  if (!lines.length) throw new VisitError("Add the quantities first");
  const reference = String(a.reference ?? "").trim().slice(0, 60);
  if (a.method === "EFT" && reference.length < 4) throw new VisitError("Give the EFT reference from the shop's proof of payment");
  const q = await quote({ channel: "WHOLESALE", storeId: store.id, tradeAccountId: v.tradeAccountId, items: lines, repDiscountBps: v.discountBps });
  if (q.lines.length !== lines.length) throw new VisitError("One of the items isn't in the trade range any more");
  // One sale per visit, under a fixed id: a second tap, or a retry after a dropped signal, finds the first sale
  // (or clears what a failed try left) instead of invoicing and taking stock twice.
  const saleId = `visit-${v.id}`;
  const posted = await db.sale.findUnique({ where: { id: saleId } });
  if (posted && !(await undoHalfSale(saleId))) {
    await db.tradeVisit.update({ where: { id: v.id }, data: { saleId } });
    return posted;
  }
  const number = tradeInvoiceNumber(await tx((t) => nextNumber(t, "trade-invoice")));
  const { sale } = await postTradeSale(
    { id: saleId, number, lines, payments: [{ method: a.method, amountCents: q.totalCents, ...(reference ? { reference } : {}) }], ageCheck: "ID_SIGHTED", trade: { tradeAccountId: v.tradeAccountId, repDiscountBps: v.discountBps } },
    { storeId: store.id, deviceId: null, staffId: rep.id, staffName: `${rep.name} (sales rep)` },
  );
  await db.tradeVisit.update({ where: { id: v.id }, data: { saleId: sale.id } });
  return sale;
}

// ── Sales, targets and incentive ─────────────────────────────────────────────

export const repPlan = async (repId: string): Promise<RepPlan & { salaryCents: number }> => {
  const p = await db.tradeRepPlan.findUnique({ where: { repId } });
  return p ? { pay: p.pay, dayTargetCents: p.dayTargetCents, weekTargetCents: p.weekTargetCents, monthTargetCents: p.monthTargetCents, commissionBps: p.commissionBps, bonusCents: p.bonusCents, salaryCents: p.salaryCents } : { ...NO_PLAN, salaryCents: 0 };
};

const exVat = (x: { totalCents: number; vatCents: number }) => x.totalCents - x.vatCents;

/** The ids of the sales a rep made on the spot from their own stock (each is tied to its visit). */
const spotSaleIds = async (repId: string) => (await db.tradeVisit.findMany({ where: { repId, saleId: { not: null } }, select: { saleId: true } })).map((v) => v.saleId!);

/**
 * A rep's month. Sales today, this week and this month against targets: the orders they took (ex VAT, cancelled ones
 * left out) and what they sold on the spot. The incentive: on the month's tax invoices (shipped or collected orders
 * and sales on the spot, goods ex VAT) that are paid, less credits. An invoice is paid when the account's ledger no
 * longer shows it open (the same first-in-first-out rule as statements); a sale on the spot paid in cash or by EFT
 * was paid when it was made.
 */
export async function repSales(repId: string, now = new Date()) {
  const from = repPeriods(now).month;
  const spot = await spotSaleIds(repId);
  const [plan, orders, spotSales] = await Promise.all([
    repPlan(repId),
    db.tradeOrder.findMany({ where: { repId, status: { not: "CANCELLED" }, OR: [{ createdAt: { gte: from } }, { sale: { createdAt: { gte: from } } }] }, select: { id: true, createdAt: true, subtotalCents: true, deliveryCents: true, handlingCents: true, tradeAccountId: true, sale: { select: { id: true, createdAt: true, totalCents: true, vatCents: true, refunds: { select: { totalCents: true, vatCents: true } } } } } }),
    inBatches(spot, (part) => db.sale.findMany({ where: { id: { in: part }, kind: "SALE", createdAt: { gte: from } }, select: { id: true, createdAt: true, totalCents: true, vatCents: true, tradeAccountId: true, payments: { select: { method: true, amountCents: true } }, refunds: { select: { totalCents: true, vatCents: true } } } })),
  ]);
  const taken = [...orders.filter((o) => o.createdAt >= from).map((o) => ({ createdAt: o.createdAt, subtotalCents: o.subtotalCents })), ...spotSales.map((x) => ({ createdAt: x.createdAt, subtotalCents: exVat(x) }))];
  // Which invoices are still open, by account.
  const accounts = [...new Set([...orders.filter((o) => o.sale && o.sale.createdAt >= from).map((o) => o.tradeAccountId), ...spotSales.map((x) => x.tradeAccountId!)])];
  const open = new Set<string>();
  for (const id of accounts) for (const d of openInvoices(await ledgerEntries(id)).open) for (const k of [d.saleId, d.tradeOrderId]) if (k) open.add(k);
  const credited = (refunds: { totalCents: number; vatCents: number }[]) => refunds.reduce((x, r) => x - exVat(r), 0);
  const invoices: RepInvoice[] = [
    ...orders.filter((o) => o.sale && o.sale.createdAt >= from).map((o) => ({ exCents: Math.max(0, exVat(o.sale!) - o.deliveryCents - o.handlingCents), creditedExCents: credited(o.sale!.refunds), paid: !open.has(o.sale!.id) && !open.has(o.id) })),
    ...spotSales.map((x) => ({ exCents: exVat(x), creditedExCents: credited(x.refunds), paid: !open.has(x.id) })),
  ];
  const cashCents = spotSales.reduce((sum, x) => sum + x.payments.filter((p) => p.method === "CASH").reduce((c, p) => c + p.amountCents, 0), 0);
  return { plan, ...repPerformance(taken, plan, now), ...repIncentive(invoices, plan), cashCents };
}

/** The rep's sales on the spot, newest first. */
export async function repSpotSales(repId: string, take = 50) {
  const ids = (await db.tradeVisit.findMany({ where: { repId, saleId: { not: null } }, orderBy: { updatedAt: "desc" }, take, select: { saleId: true } })).map((v) => v.saleId!);
  const rows = await inBatches(ids, (part) => db.sale.findMany({ where: { id: { in: part } }, select: { id: true, number: true, createdAt: true, totalCents: true, vatCents: true, tradeAccount: { select: { name: true } }, payments: { select: { method: true } } } }));
  return rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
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

export const tradeReps = () => db.user.findMany({ where: { role: "TRADE_REP" }, orderBy: [{ active: "desc" }, { name: "asc" }], select: { id: true, name: true, phone: true, email: true, active: true, lastLoginAt: true, storeId: true, repStores: true } });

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

// ── Claims: goods returned, damaged on arrival, lost in transit ──────────────

type LineAlloc = { lineId?: string };

/** An invoice with, per line, what is already credited or under an open claim. */
export async function claimableSale(saleId: string) {
  const sale = await db.sale.findFirst({
    where: { id: saleId, kind: "SALE", channel: "WHOLESALE", tradeAccountId: { not: null } },
    include: { lines: { include: { variant: { select: { name: true, product: { select: { name: true } } } } } }, refunds: { include: { lines: true } }, tradeAccount: { select: { id: true, name: true, number: true } } },
  });
  if (!sale) return null;
  const taken = new Map<string, number>();
  const add = (id: string, qty: number) => taken.set(id, (taken.get(id) ?? 0) + qty);
  for (const r of sale.refunds) for (const l of r.lines) { const src = (l.allocations as LineAlloc[])[0]?.lineId; if (src) add(src, Math.abs(l.qty)); }
  for (const c of await db.tradeClaim.findMany({ where: { saleId, status: "OPEN" }, select: { lines: true } })) for (const l of asList<ClaimLine>(c.lines)) add(l.saleLineId, l.qty);
  return { sale, lines: sale.lines.map((l) => ({ id: l.id, qty: l.qty, taken: taken.get(l.id) ?? 0, name: `${l.variant.product.name} · ${l.variant.name}`, unitPriceCents: l.unitPriceCents })) };
}

/** True when the invoice is the rep's: an order they took, or a sale they made on the spot. */
export const repOwnsSale = async (repId: string, saleId: string) =>
  (await db.tradeOrder.count({ where: { repId, saleId } })) + (await db.tradeVisit.count({ where: { repId, saleId } })) > 0;

/** Logs a claim against an invoice for HQ to decide. A rep may only claim against their own invoices. */
export async function createClaim(by: { id: string; name: string; rep: boolean }, a: { saleId: string; kind: unknown; lines: { saleLineId: string; qty: unknown }[]; note: unknown }) {
  if (!isClaimKind(a.kind)) throw new VisitError("Say what happened: returned, damaged or lost in transit");
  const note = text(a.note, 1_000);
  if (note.length < 5) throw new VisitError("Describe what happened in a few words");
  if (by.rep && !(await repOwnsSale(by.id, a.saleId))) throw new VisitError("That invoice isn't one of yours");
  const c = await claimableSale(a.saleId);
  if (!c) throw new VisitError("That invoice can't be claimed against");
  const checked = claimLines(a.lines, c.lines);
  if ("problem" in checked) throw new VisitError(checked.problem);
  const claim = await db.tradeClaim.create({ data: { tradeAccountId: c.sale.tradeAccountId!, saleId: c.sale.id, repId: by.rep ? by.id : null, kind: a.kind, lines: checked.lines, note } });
  await audit(db, { type: "USER", id: by.id, name: by.name }, "trade.claim", { entity: "TradeClaim", entityId: claim.id, data: { invoice: c.sale.number, kind: a.kind, lines: checked.lines } });
  return claim;
}

/**
 * HQ's decision. Approving credits the invoice's lines through refundSale: what was on account comes back as a credit
 * note on the account, what was paid in money goes back the way it was paid (HQ pays an EFT back by hand). `restock`
 * puts the goods back into stock at the store that sold them: only for returns that can be sold again. Safe to repeat:
 * the credit's id is kept on the claim before it is posted.
 */
export async function decideClaim(hq: Pick<Staff, "id" | "name">, id: string, a: { approve: boolean; restock?: boolean; note?: string | null }) {
  const claim = await db.tradeClaim.findUnique({ where: { id } });
  if (!claim) throw new VisitError("That claim no longer exists");
  if (claim.status !== "OPEN") return claim;
  const decided = { decisionNote: text(a.note, 500) || null, decidedById: hq.id, decidedAt: new Date() };
  if (!a.approve) {
    if (!decided.decisionNote) throw new VisitError("Say why it is declined");
    const c = await db.tradeClaim.update({ where: { id }, data: { status: "DECLINED", ...decided } });
    await audit(db, actorOf(hq), "trade.claim.decline", { entity: "TradeClaim", entityId: id, data: { note: decided.decisionNote } });
    return c;
  }
  const restock = claim.kind === "RETURN" && !!a.restock; // damaged or lost goods never go back on the shelf
  const creditSaleId = claim.creditSaleId ?? randomUUID();
  if (!claim.creditSaleId) await db.tradeClaim.update({ where: { id }, data: { creditSaleId } });
  const number = (await db.sale.findUnique({ where: { id: creditSaleId }, select: { number: true } }))?.number ?? tradeCreditNumber(await tx((t) => nextNumber(t, "trade-credit")));
  const credit = await refundSale({ id: creditSaleId, number, saleId: claim.saleId, lines: asList<ClaimLine>(claim.lines).map((l) => ({ ...l, restock })), method: "ORIGINAL", reason: `${CLAIM_KINDS[claim.kind]}: ${claim.note}`.slice(0, 500), staffId: hq.id, staffName: hq.name });
  const c = await db.tradeClaim.update({ where: { id }, data: { status: "APPROVED", restocked: restock, ...decided } });
  await audit(db, actorOf(hq), "trade.claim.approve", { entity: "TradeClaim", entityId: id, data: { credit: credit.number, restock } });
  return c;
}

export async function listClaims(f: { status?: "OPEN" | "APPROVED" | "DECLINED" | null; repId?: string | null; page?: number; pageSize?: number } = {}) {
  const page = Math.max(1, Math.floor(f.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(f.pageSize ?? 25)));
  const where: Prisma.TradeClaimWhereInput = { ...(f.status ? { status: f.status } : {}), ...(f.repId ? { repId: f.repId } : {}) };
  const [total, rows] = await Promise.all([db.tradeClaim.count({ where }), db.tradeClaim.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize })]);
  return { rows, total, page, pageSize };
}

/**
 * The shops whose shelves a rep sells from, for the price list and the product search on a visit: the stores HQ set for
 * the rep, or every trading store when HQ set none (`own` says which). Goods leave from these stores, so what may be
 * sold and what is in stock are read there.
 */
export async function repShelves(repId: string) {
  const mine = await repStoreIds(repId);
  const stores = await db.store.findMany({ where: { kind: "RETAIL", status: "ACTIVE", ...(mine && { id: { in: mine } }) }, orderBy: { name: "asc" }, select: { id: true, code: true, name: true, companyId: true } });
  return { own: !!mine, stores };
}

/** The stores a rep sells for (their orders are collected there), or null when HQ hasn't limited them. */
export async function repStoreIds(repId: string) {
  const u = await db.user.findUnique({ where: { id: repId }, select: { repStores: true } });
  const ids = asList<string>(u?.repStores);
  return u?.repStores == null ? null : ids;
}
