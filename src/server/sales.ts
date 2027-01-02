// Posting sales and refunds. One code path for POS and online orders so stock,
// loyalty, rollups and finance always agree.
import { db, prismaCode, tx, type Prisma, type Tx } from "./db";
import { quote, type Quote } from "./pricing";
import { takeStock, putStock, writeAll, allocationCost } from "./inventory";
import { madeToOrder } from "./merch";
import { bumpStoreStat, bumpVariantStats, paymentColumn, type StoreStatDelta } from "./rollups";
import { recordPurchase, redeemPoints, addPoints } from "./loyalty";
import { getSettings } from "./settings";
import { audit, SYSTEM, type Actor } from "./audit";
import { shortCode } from "./counters";
import { queueSaleInvoice } from "./invoices";
import { isOffer, offerPromo, redeemOffers } from "./offers";
import { dropBlocks } from "./drops";
import { checkTradeBasket, evaluateBasket } from "./compliance";
import type { Guest } from "@/lib/guest";
import type { RegClass } from "@/lib/compliance";
import { asList } from "@/lib/json-list";
import { redeemVoucherTx, restoreVoucherTx, VoucherError } from "./shop/vouchers";
import { lockedCreditCheck, postLedgerEntry } from "./trade/ledger";
import { licenceProblem } from "./trade/licences";
import { lockCustomer } from "./locks";
import { clawbackAffiliateTx } from "./affiliate";
import { promotionProblem } from "./pricing";
import { queuePosting, queueStoreDay } from "./ledger/core";
import { addDays, dayKey, fmtDate } from "@/lib/format";
import { cashDue, vatOf, zar } from "@/lib/money";
import { ACCOUNT_STATUS_PROBLEM, tradeBuyerBlock, tradeGramsProblem } from "@/lib/trade";
import { allocateRefundAcross, maskVoucherCode, normaliseVoucherCode, referralCreditProblem, voucherProblem } from "@/lib/vouchers";
import { backHowTheyPaid, cashLeft, lineShare, moneyPartsOf, pointsBack } from "@/lib/pos-refund";
import { netOfVat, POINT_VALUE_CENTS } from "@/lib/loyalty-rules";
import type { Allocation } from "@/lib/fefo";
import { compProblem, compQuote } from "@/lib/comp-codes";
import { claimCompCode } from "@/server/comp-codes";
import type { AgeCheck, GiftVoucher, PayMethod } from "@/generated/prisma/client";

/** A sale or refund that can't go through, in plain English; `code` names the rule for the till (e.g. NO_CASH_PAID). */
export class SaleError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
  }
}

/**
 * A tender on a sale. VOUCHER is a gift voucher: `reference` is its code, and posting the sale redeems it (online only).
 * ACCOUNT is a trade account's credit terms (trade sales only): invoiced on the account's ledger, never money now.
 */
export type TenderInput = {
  method: "CARD" | "CASH" | "PAYSHAP" | "EFT" | "VOUCHER" | "ACCOUNT";
  amountCents: number;
  tenderedCents?: number;
  changeCents?: number;
  provider?: string;
  reference?: string;
  cardBrand?: string;
  cardLast4?: string;
};
type PaymentRow = Omit<TenderInput, "method"> & { method: PayMethod };

type PostArgs = {
  id: string;
  number: string;
  storeId: string;
  /** Shown on the sale (e.g. which owner comped it); trade orders default to their reference. */
  note?: string | null;
  channel: "POS" | "ONLINE" | "WHOLESALE";
  orderId?: string;
  shiftId?: string | null;
  staffId?: string | null;
  /** Who built the basket when a dispenser (staffId) completed the sale: commission credits them. */
  soldById?: string | null;
  deviceId?: string | null;
  customerId?: string | null;
  guest?: Guest | null;
  /** WHOLESALE: the trade account that bought (the buyer block carries its legal name, address and VAT number). */
  tradeAccountId?: string | null;
  quote: {
    lines: { variantId: string; qty: number; unitPriceCents: number; discountCents: number; totalCents: number; vatCents: number; noEarn?: boolean; noPoints?: string | boolean; memberSavingsCents?: number; offerCents?: number }[];
    offerIds?: string[]; // My Deals to mark redeemed (online orders redeem at placement)
  } & Pick<Quote, "subtotalCents" | "discountCents" | "totalCents" | "vatCents" | "pointsMultiplier" | "promotionId">;
  buyer?: { name: string; address: string; vatNumber?: string } | null;
  promoCode?: string | null;
  payments: PaymentRow[];
  pointsRedeemed: number;
  redeemNow: boolean; // online orders redeem at checkout
  extraCents?: number; // delivery fee (VAT incl.), or a trade order's courier / click & collect handling fee
  ageCheck: AgeCheck;
  offline: boolean;
  createdAt: Date;
  campaignId?: string | null;
  /**
   * The money for this sale was collected by HQ (an online trade order: EFT to HQ's account, or HQ's trade ledger on
   * ACCOUNT) and is settled to the store on its statement, so its EFT and ACCOUNT tenders roll up under
   * `onlineCents`, the HQ-collected column, exactly as gift vouchers do. Till trade sales keep their real columns.
   */
  collectedByHq?: boolean;
  tradeOrderRef?: string | null; // the TO-… number, kept on the sale's note
  /** Not-yet-awaited writes that must land together with the sale's payments (a till trade sale's invoice). */
  alongside?: Prisma.PrismaPromise<unknown>[];
  /** Gift vouchers among the payments, checked (checkVoucherTenders): their money is taken before the sale is written. */
  vouchers?: VoucherTender[];
  actor?: Actor;
};

export async function postSaleTx(t: Tx, a: PostArgs) {
  const settings = await getSettings();
  const vendor = !!(await t.store.findUniqueOrThrow({ where: { id: a.storeId }, select: { company: { select: { vatNumber: true } } } })).company.vatNumber;
  const extra = a.extraCents ?? 0;
  const total = a.quote.totalCents + extra;
  // Non-VAT-vendor franchisees (below the R2.3m threshold) charge no VAT.
  const lineVat = (cents: number, v: number) => (vendor ? v : 0);
  const vat = vendor ? a.quote.lines.reduce((s, l) => s + l.vatCents, 0) + vatOf(extra) : 0;
  const memberSavings = a.customerId ? a.quote.lines.reduce((s, l) => s + (l.memberSavingsCents ?? 0), 0) : 0;
  const offers = a.customerId ? a.quote.lines.reduce((s, l) => s + (l.offerCents ?? 0), 0) : 0;
  const campaignId =
    a.campaignId ??
    (a.quote.promotionId
      ? (await t.campaign.findFirst({ where: { promotionId: a.quote.promotionId, status: "SENT" }, orderBy: { sentAt: "desc" }, select: { id: true } }))?.id
      : null);

  // What the sale spends of the member's (voucher money, My Deals, points) goes first, each with a guard: if another
  // till or the shop spent it a moment ago, the sale stops here with nothing written. D1 can't roll back, so taking it
  // after the sale left a refused sale on record as paid. A failure from here on is put right by takeBackSale.
  await redeemVoucherTendersTx(t, a.vouchers ?? [], { saleId: a.id, orderId: a.orderId, storeId: a.storeId, actor: a.actor ?? SYSTEM });
  if (a.customerId && a.quote.offerIds?.length) await redeemOffers(t, a.quote.offerIds, { saleId: a.id });
  if (a.customerId && a.redeemNow && a.pointsRedeemed > 0) await redeemPoints(t, { customerId: a.customerId, points: a.pointsRedeemed, storeId: a.storeId, saleId: a.id, overdraw: !!a.offline });

  const sale = await t.sale.create({
    data: {
      id: a.id, number: a.number, storeId: a.storeId, channel: a.channel, orderId: a.orderId, shiftId: a.shiftId,
      staffId: a.staffId, soldById: a.soldById && a.soldById !== a.staffId ? a.soldById : null, deviceId: a.deviceId, customerId: a.customerId, tradeAccountId: a.tradeAccountId ?? null,
      guestName: a.guest?.name, guestPhone: a.guest?.phone,
      subtotalCents: a.quote.subtotalCents + extra, discountCents: a.quote.discountCents, totalCents: total, vatCents: vat, memberSavingsCents: memberSavings,
      costCents: 0, promoCode: a.promoCode, promotionId: a.quote.promotionId, campaignId, ageCheck: a.ageCheck,
      buyer: a.buyer ?? undefined, offline: a.offline, createdAt: a.createdAt, note: a.note ?? (a.tradeOrderRef ? `Trade order ${a.tradeOrderRef}` : undefined),
    },
  });

  let cost = 0, units = 0;
  const vstats: { variantId: string; units: number; netCents: number; costCents: number }[] = [];
  const made = await madeToOrder(a.quote.lines.map((l) => l.variantId), t); // no stock: costed at the partner's price
  // Stock is taken in variant order (the order every sale and order locks lots in: customer → promotion → stock,
  // locks.ts), so two postings can't each hold a lot the other waits for. The lines keep the basket's order.
  const taken = new Map<number, Allocation[]>();
  for (const [i, l] of [...a.quote.lines.entries()].sort(([, x], [, y]) => (x.variantId < y.variantId ? -1 : x.variantId > y.variantId ? 1 : 0)))
    taken.set(
      i,
      made.has(l.variantId)
        ? []
        : await takeStock(t, {
            storeId: a.storeId, variantId: l.variantId, qty: l.qty, type: a.channel === "ONLINE" ? "ONLINE" : "SALE",
            saleId: sale.id, orderId: a.orderId, userId: a.staffId, allowNegative: true, at: a.createdAt,
          }),
    );
  const lines: Prisma.PrismaPromise<unknown>[] = [];
  for (const [i, l] of a.quote.lines.entries()) {
    const allocations = taken.get(i)!;
    const c = made.has(l.variantId) ? made.get(l.variantId)! * l.qty : allocationCost(allocations);
    cost += c;
    units += l.qty;
    lines.push(
      t.saleLine.create({
        data: {
          saleId: sale.id, variantId: l.variantId, qty: l.qty, unitPriceCents: l.unitPriceCents, discountCents: l.discountCents,
          memberSavingsCents: a.customerId ? (l.memberSavingsCents ?? 0) : 0, offerCents: a.customerId ? (l.offerCents ?? 0) : 0, totalCents: l.totalCents, vatCents: lineVat(l.totalCents, l.vatCents), costCents: c, allocations,
        },
      }),
    );
    vstats.push({ variantId: l.variantId, units: l.qty, netCents: l.totalCents - lineVat(l.totalCents, l.vatCents), costCents: c });
  }

  const payments: PaymentRow[] = [...a.payments];
  if (a.pointsRedeemed > 0) payments.push({ method: "LOYALTY", amountCents: a.pointsRedeemed * POINT_VALUE_CENTS });
  // Lines, payments, cost and a trade invoice land together: undoHalfSale reads "has payments" as "has all of these".
  await writeAll(t, [
    ...lines,
    ...(payments.length ? [t.payment.createMany({ data: payments.map((p) => ({ saleId: sale.id, ...p })) })] : []),
    t.sale.update({ where: { id: sale.id }, data: { costCents: cost } }),
    ...(a.alongside ?? []),
  ]);

  let pointsEarned = 0;
  if (a.customerId) {
    const noEarn = a.quote.lines.filter((l) => l.noEarn || (!!l.noPoints && l.noPoints !== "special")).reduce((s, l) => s + l.totalCents, 0);
    const r = await recordPurchase(t, {
      customerId: a.customerId, storeId: a.storeId, paidCents: Math.max(0, total - a.pointsRedeemed * POINT_VALUE_CENTS - noEarn), totalCents: total,
      multiplier: a.quote.pointsMultiplier, saleId: sale.id, orderId: a.orderId, at: a.createdAt,
      earnPer100: settings.loyalty.earnPer100, referralBonus: settings.loyalty.referralBonus,
      netCents: netOfVat(Math.max(0, total - a.pointsRedeemed * POINT_VALUE_CENTS - noEarn), total, vat), affiliatePct: settings.loyalty.affiliatePct,
    });
    pointsEarned = r.points;
    if (pointsEarned) await t.sale.update({ where: { id: sale.id }, data: { pointsEarned } });
  }

  const date = dayKey(a.createdAt);
  const delta: StoreStatDelta = {
    storeId: a.storeId, date, channel: a.channel, sales: 1, units, grossCents: total, vatCents: vat, costCents: cost,
    discountCents: a.quote.discountCents, memberSavingsCents: memberSavings, offerCents: offers, members: a.customerId ? 1 : 0, pointsIssued: pointsEarned,
  };
  for (const p of payments) {
    const col = (a.collectedByHq && (p.method === "EFT" || p.method === "ACCOUNT") ? "onlineCents" : paymentColumn(p.method)) as "cardCents";
    delta[col] = (delta[col] ?? 0) + p.amountCents;
  }
  await bumpStoreStat(t, delta);
  await bumpVariantStats(t, a.storeId, date, vstats, a.channel === "WHOLESALE");
  await queueStoreDay(t, a.storeId, date); // a till sale that synced after its day: that day's books again
  if (a.offline && a.shiftId) await queuePosting(t, "shift", a.shiftId); // and its cash-up, if it's closed already
  return { ...sale, costCents: cost, pointsEarned };
}

// ── Gift vouchers as a tender ─────────────────────────────────────────────────

export type VoucherTender = { code: string; cents: number; voucher: GiftVoucher };

/**
 * The gift vouchers among a sale's tenders, checked before anything is posted: each code must be on record, active,
 * unexpired and hold at least what it is tendered for (the same code tendered twice counts once). The failure names
 * the voucher and the shortfall so the operator can lower the amount or add another tender.
 */
/** `member`: who the sale is for and what of it isn't medicines, so a referral credit wallet pays only its member's non-medicine lines. */
export async function checkVoucherTenders(payments: { method: string; amountCents: number; reference?: string | null }[], now = new Date(), member?: { customerId?: string | null; eligibleCents: number }): Promise<VoucherTender[]> {
  const cents = new Map<string, number>();
  for (const p of payments) {
    if (p.method !== "VOUCHER") continue;
    const code = normaliseVoucherCode(p.reference ?? "");
    if (!code) throw new SaleError("A gift voucher tender needs the voucher code (HH-XXXX-XXXX-XXXX)");
    cents.set(code, (cents.get(code) ?? 0) + p.amountCents);
  }
  const out: VoucherTender[] = [];
  for (const [code, amount] of cents) {
    const voucher = await db.giftVoucher.findUnique({ where: { code } });
    const problem = voucherProblem(voucher, now, fmtDate);
    if (problem || !voucher) throw new SaleError(`Gift voucher ${code}: ${problem ?? "can't pay right now"}`);
    if (amount > voucher.balanceCents)
      throw new SaleError(`Gift voucher ${code} has ${zar(voucher.balanceCents)} left, ${zar(amount - voucher.balanceCents)} short of the ${zar(amount)} tendered. Lower the voucher amount or add another tender`);
    if (voucher.affiliateOfId) {
      const wrong = referralCreditProblem({ ownerId: voucher.affiliateOfId, customerId: member?.customerId, cents: amount, eligibleCents: member?.eligibleCents ?? 0 });
      if (wrong) throw new SaleError(wrong);
    }
    out.push({ code, cents: amount, voucher });
  }
  return out;
}

/** Voucher tenders as posted: the code in its canonical form (the refund looks the voucher up by it), no provider. */
export const normaliseVoucherTenders = <T extends { method: string; reference?: string | null; provider?: string | null }>(payments: T[]): T[] =>
  payments.map((p) => (p.method === "VOUCHER" ? { ...p, reference: normaliseVoucherCode(p.reference ?? "") ?? p.reference, provider: undefined } : p));

/** Redeems checked voucher tenders inside the sale's transaction; a balance that moved meanwhile stops the sale. */
export async function redeemVoucherTendersTx(t: Tx, vouchers: VoucherTender[], a: { saleId: string; orderId?: string | null; storeId: string; actor: Actor }) {
  for (const v of vouchers) {
    try {
      await redeemVoucherTx(t, { voucher: v.voucher, cents: v.cents, actor: a.actor, saleId: a.saleId, orderId: a.orderId ?? null, storeId: a.storeId });
    } catch (e) {
      if (e instanceof VoucherError) throw new SaleError(e.message);
      throw e;
    }
  }
}

// ── POS ──────────────────────────────────────────────────────────────────────

export type PosSaleInput = {
  id: string;
  number: string;
  seq?: number;
  createdAt?: string;
  offline?: boolean;
  shiftId?: string | null;
  customerId?: string | null;
  memberNo?: string | null; // a member the till took from their card while offline
  guest?: Guest | null; // a customer who didn't join: recorded on the sale only
  /** Who built the basket when a dispenser stepped in to complete the sale (credited with it for commission). Ignored
   *  unless it's an active user at the store. */
  soldById?: string | null;
  lines: { variantId: string; qty: number; unitPriceCents?: number }[];
  promoCode?: string | null;
  pointsRedeemed?: number;
  payments: TenderInput[];
  ageCheck?: AgeCheck;
  memberScanned?: boolean;
  campaignId?: string | null;
  buyer?: { name: string; address: string; vatNumber?: string } | null;
  invoiceEmail?: string | null; // another address for the tax invoice
  /**
   * Trade-sale mode: the sale is for a trade account (WHOLESALE channel, ex-VAT trade prices with VAT per line, the
   * account's buyer block on the full tax invoice, an ACCOUNT tender allowed within its credit terms). No member, no
   * points, no My Deals, no vouchers, never offline.
   */
  trade?: { tradeAccountId: string; /** A sales rep's discretionary discount on a sale from their own stock. */ repDiscountBps?: number } | null;
  /** An owner's one-time comp code: the whole basket is given away (recorded at zero, its value as discount). Online only. */
  compCode?: string | null;
};

/** SARS: supplies above R5,000 need a full tax invoice (recipient name and address). */
export const FULL_TAX_INVOICE_OVER_CENTS = 500_000;

/**
 * D1 runs a transaction's statements one by one and cannot roll back, so a sale that failed part-way leaves its header
 * (and maybe some stock taken) without its payments. A retry then looked like a duplicate and the sale was lost. This
 * takes such a remainder back in one batch, so the retry posts the sale properly: true when it did. A sale from the
 * last minute may still be posting, so that one is left alone and the till is asked to try again.
 * What the sale spent of the member's (voucher money, points, My Deals) goes back with it.
 * ponytail: covers a stop before the payments are written. One after that has its lines, stock, payments, cost and
 * trade invoice, and answers as a duplicate, but its points earned and daily totals can be missing.
 */
const STILL_SAVING = "This sale is still being saved. Wait a minute, then try again";
export async function undoHalfSale(id: string, opts: { now?: boolean } = {}): Promise<boolean> {
  const s = await db.sale.findUnique({ where: { id }, select: { storeId: true, createdAt: true, syncedAt: true, totalCents: true, costCents: true, _count: { select: { lines: true, payments: true } } } });
  if (!s || s._count.payments || s.costCents || (s._count.lines && !s.totalCents)) return false;
  if (!opts.now && Date.now() - s.syncedAt.getTime() < 60_000) throw new SaleError(STILL_SAVING, "SALE_POSTING");
  const moves = await db.stockMovement.findMany({ where: { storeId: s.storeId, createdAt: s.createdAt, saleId: id }, select: { id: true, variantId: true, batchId: true, qty: true } });
  await db.$transaction([
    ...moves.flatMap((m) => [
      db.stockLevel.update({ where: { storeId_variantId_batchId: { storeId: s.storeId, variantId: m.variantId, batchId: m.batchId } }, data: { onHand: { decrement: m.qty } } }),
      db.stockMovement.delete({ where: { id: m.id } }),
    ]),
    db.compCode.updateMany({ where: { storeId: s.storeId, saleId: id }, data: { usedAt: null, saleId: null, valueCents: null } }),
    db.sale.delete({ where: { id } }),
  ]);
  await releaseSpend(id);
  return true;
}

/** Gives back the voucher money, points and My Deals taken for a sale that isn't on record. Each row goes in the same batch as its balance, so doing it twice gives nothing twice. */
async function releaseSpend(saleId: string) {
  const [vouchers, points] = await Promise.all([
    db.voucherRedemption.findMany({ where: { saleId, cents: { gt: 0 } } }),
    db.loyaltyEntry.findMany({ where: { saleId, kind: "REDEEM" } }),
  ]);
  for (const r of vouchers)
    await db.$transaction([
      db.voucherRedemption.delete({ where: { id: r.id } }),
      db.giftVoucher.update({ where: { id: r.voucherId }, data: { balanceCents: { increment: r.cents } } }),
      db.giftVoucher.updateMany({ where: { id: r.voucherId, status: "REDEEMED", expiresAt: { gt: new Date() } }, data: { status: "ACTIVE" } }),
    ]);
  for (const p of points)
    await db.$transaction([db.loyaltyEntry.delete({ where: { id: p.id } }), db.customer.update({ where: { id: p.customerId }, data: { points: { decrement: p.points } } })]);
  await db.memberOffer.updateMany({ where: { saleId, orderId: null }, data: { redeemedAt: null, saleId: null } });
}

/** After a sale failed to post, outside its tx(): takes back what it wrote and spent, unless it got as far as its payments (then it stands). */
export async function takeBackSale(id: string) {
  if (!(await undoHalfSale(id, { now: true })) && !(await db.sale.count({ where: { id } }))) await releaseSpend(id);
}

/**
 * Runs `post` for a sale that spends vouchers, points or My Deals, one request at a time per sale id: the till sending
 * the same sale twice at once must not spend twice, nor the loser take back what the winner spent. A lease left by a
 * request that died lapses after a minute, and what that one had spent goes back first.
 */
async function spendingOnce<T>(id: string, post: () => Promise<T>): Promise<T> {
  const key = `sale-lease:${id}`;
  if ((await db.staffPushEvent.deleteMany({ where: { key, sentAt: { lt: new Date(Date.now() - 60_000) } } })).count) await takeBackSale(id);
  await db.staffPushEvent.create({ data: { key } }).catch((e) => {
    throw prismaCode(e) === "P2002" ? new SaleError(STILL_SAVING, "SALE_POSTING") : e;
  });
  try {
    return await post();
  } catch (e) {
    await takeBackSale(id).catch((x) => console.error("[sales] take back of a failed sale", id, x));
    throw e;
  } finally {
    await db.staffPushEvent.deleteMany({ where: { key } }).catch(() => undefined);
  }
}

export async function postPosSale(input: PosSaleInput, ctx: { storeId: string; deviceId: string; staffId: string; staffName: string }) {
  const existing = await db.sale.findUnique({ where: { id: input.id } });
  if (existing && !(await undoHalfSale(existing.id))) return { sale: existing, duplicate: true };
  if (input.trade) return postTradeSale(input, ctx);

  const offline = !!input.offline;
  if (input.payments.some((p) => p.method === "ACCOUNT")) throw new SaleError("On account is for trade sales only: choose the trade account first");
  if (!input.customerId && input.memberNo)
    input = { ...input, customerId: (await db.customer.findUnique({ where: { memberNo: input.memberNo.toUpperCase() }, select: { id: true } }))?.id ?? null };
  // An offline sale is priced as of when it was rung up, so a deal that ended (or began) before it synced doesn't move the total.
  const quoteArgs = { storeId: ctx.storeId, channel: "POS" as const, items: input.lines, code: input.promoCode, customerId: input.customerId, at: createdAtOf(input) };
  const listed = await quote({ ...quoteArgs, trustClientPrices: offline });
  // A card or PayShap payment that already went through for another total (a price or deal changed between ringing up
  // and posting): the sale is recorded at the prices the till charged, as an offline one is, and loss prevention sees
  // the difference. Refusing it would leave the customer charged without a sale.
  // A Yoco machine payment may come without a reference (the machine shows none): its provider marks it as charged.
  const went = (p: { method: string; reference?: string | null; provider?: string | null }) => !!p.reference || (p.method === "CARD" && p.provider === "YOCO");
  const charged = input.payments.some((p) => p.method !== "CASH" && p.method !== "VOUCHER" && went(p));
  // Only when all the money is card or PayShap that went through: with cash or EFT in it, the till can simply be told the new total.
  const allCharged = input.payments.filter((p) => p.method !== "VOUCHER").every((p) => (p.method === "CARD" || p.method === "PAYSHAP") && went(p));
  const tendered = input.payments.reduce((s, p) => s + p.amountCents, 0) + Math.max(0, Math.floor(input.pointsRedeemed ?? 0)) * POINT_VALUE_CENTS;
  const asCharged = !offline && charged && allCharged && !input.compCode && tendered !== listed.totalCents;
  const priced = asCharged ? await quote({ ...quoteArgs, trustClientPrices: true }) : listed;
  if (!priced.lines.length) throw new SaleError("The sale has no items");
  if (input.compCode) {
    const p = compProblem({ offline, points: Math.floor(input.pointsRedeemed ?? 0), payments: input.payments.length, lines: priced.lines });
    if (p) throw new SaleError(p, "COMP_CODE");
  }
  const q = input.compCode ? compQuote(priced) : priced;
  // An offline sale is recorded at the prices the till charged; what the server would have charged is kept beside it,
  // so a sale rung up below price (or a till that only claims to be offline) shows up in loss prevention.
  const listTotal = offline ? (await quote(quoteArgs)).totalCents : asCharged ? listed.totalCents : q.totalCents;
  if (q.codeError && !offline && !asCharged) throw new SaleError(q.codeError);
  // Drop limits are checked at the till before payment. If a card/PayShap payment already went through (a race with
  // an online order), post the sale and flag it for HQ rather than leave the customer charged without a sale.
  const dropped = offline ? [] : await dropBlocks(input.customerId, q.lines);
  if (dropped.length && !charged) throw new SaleError(dropped[0]);
  // A gift voucher is redeemed on the server when the sale posts, so it needs the connection: a sale queued offline can
  // never carry one (the till refuses it too). The operator re-tenders that sale with another payment.
  if (offline && input.payments.some((p) => p.method === "VOUCHER"))
    throw new SaleError("Gift vouchers can't be taken on an offline sale. This queued sale needs another tender: ring it up again and discard this one");
  const vouchers = await checkVoucherTenders(input.payments, createdAtOf(input), { customerId: input.customerId, eligibleCents: q.lines.filter((l) => !l.noEarn).reduce((s, l) => s + l.totalCents, 0) });
  const tenders = normaliseVoucherTenders(input.payments);

  const [store, staff, soldBy] = await Promise.all([
    db.store.findUniqueOrThrow({ where: { id: ctx.storeId }, select: { licences: true } }),
    db.user.findUniqueOrThrow({ where: { id: ctx.staffId }, select: { canDispense: true } }),
    // The seller a dispenser completed the sale for: only someone active at this store (anything else is ignored).
    input.soldById && input.soldById !== ctx.staffId ? db.user.findFirst({ where: { id: input.soldById, storeId: ctx.storeId, active: true }, select: { id: true } }) : null,
  ]);
  const basket = {
    items: q.lines.map((l) => ({ name: l.name, regClass: l.regClass, grams: l.grams, qty: l.qty, tobaccoRelated: l.tobaccoRelated })),
    channel: "POS" as const,
    customerId: input.customerId,
    storeLicences: asList<RegClass>(store.licences),
    ageCheckedAtCounter: input.ageCheck === "ID_SIGHTED" || input.ageCheck === "ID_NUMBER",
    staffCanDispense: staff.canDispense,
    memberScanned: input.memberScanned,
    guest: input.guest,
  };
  const comp = await evaluateBasket(basket);
  const customer = comp.ctx.record;
  const points = Math.max(0, Math.floor(input.pointsRedeemed ?? 0));
  if (points && !customer) throw new SaleError("Attach a member to redeem points");
  if (customer && points > customer.points && !offline) throw new SaleError(`Only ${customer.points} points available`);
  if (!comp.ok && !offline) throw new SaleError(comp.blocks[0]);
  if (q.totalCents > FULL_TAX_INVOICE_OVER_CENTS && !input.buyer?.name && !offline)
    throw new SaleError("Over R5,000: capture the buyer's name and address for a full tax invoice");

  const paid = input.payments.reduce((s, p) => s + p.amountCents, 0) + points * POINT_VALUE_CENTS;
  if (paid !== q.totalCents && !offline) throw new SaleError(`Payments (${zar(paid)}) don't match the total (${zar(q.totalCents)})`);

  const actor: Actor = { type: "USER", id: ctx.staffId, name: ctx.staffName };
  const createdAt = createdAtOf(input);

  const post = () => tx(async (t) => {
    // The member's limits (patient grams, drop limits, a welcome gift or capped promotion, My Deals) are decided under
    // the member's row lock, taken first (then the promotion's, then stock: the one order in locks.ts), and checked
    // again: another till or the shop may have sold to this member while this sale waited. The member's own history is
    // read first, under their lock alone (those checks read through a second connection), before any shared lock.
    // An unpaid online sale stops here; one already paid (queued offline, or charged on a card or PayShap) posts as
    // paid, and the exception is logged for HQ.
    let [limits, rules] = [dropped, comp];
    if (customer) {
      await lockCustomer(t, customer.id);
      limits = offline ? [] : await dropBlocks(customer.id, q.lines);
      if (limits.length && !charged) throw new SaleError(limits[0]);
      rules = await evaluateBasket(basket);
      if (!rules.ok && !offline) throw new SaleError(rules.blocks[0]);
    }
    const promo = await promotionProblem(t, { promotionId: q.promotionId, customerId: customer?.id });
    if (promo && !offline && !charged) throw new SaleError(promo);
    // A My Deal another purchase used meanwhile: an unpaid sale is refused when it's redeemed (OfferError); a paid one
    // keeps the price it was charged and the deal isn't redeemed twice.
    const gone = customer && charged && q.offerIds.length ? await offersUsedElsewhere(t, customer.id, q.offerIds) : [];
    const taken = await t.sale.findUnique({ where: { number: input.number }, select: { id: true } });
    const number = taken ? `${input.number}-${shortCode(3)}` : input.number;
    const gift = input.compCode ? await claimCompCode(t, ctx.storeId, input.compCode, input.id, priced.totalCents) : null;
    const sale = await postSaleTx(t, {
      note: gift ? `Comp by ${gift.createdBy}` : undefined,
      id: input.id, number, storeId: ctx.storeId, channel: "POS", shiftId: input.shiftId, staffId: ctx.staffId, soldById: soldBy?.id,
      deviceId: ctx.deviceId, customerId: customer?.id, guest: customer ? null : input.guest, quote: gone.length ? { ...q, offerIds: q.offerIds.filter((id) => !gone.includes(id)) } : q,
      promoCode: input.promoCode, payments: tenders, pointsRedeemed: points, redeemNow: true, ageCheck: input.ageCheck ?? (customer?.ageVerifiedAt ? "VERIFIED" : "NONE"),
      offline, createdAt, campaignId: input.campaignId, buyer: input.buyer, vouchers, actor,
    });
    if (input.seq) await t.device.updateMany({ where: { id: ctx.deviceId, seq: { lt: input.seq } }, data: { seq: input.seq } });
    if (!rules.ok) await audit(t, actor, "compliance.offline_exception", { storeId: ctx.storeId, entity: "Sale", entityId: sale.id, data: { blocks: rules.blocks } });
    if (promo) await audit(t, actor, "promotion.after_payment", { storeId: ctx.storeId, entity: "Sale", entityId: sale.id, data: { problem: promo, promotionId: q.promotionId, offline } });
    if (gone.length)
      await audit(t, actor, "offer.used_after_payment", { storeId: ctx.storeId, entity: "Sale", entityId: sale.id, data: { offers: q.applied.filter((p) => gone.includes(p.id)).map((p) => `${p.name} (${zar(p.discountCents)})`) } });
    if (paid !== q.totalCents) await audit(t, actor, "sale.tender_variance", { storeId: ctx.storeId, entity: "Sale", entityId: sale.id, data: { paid, total: q.totalCents } });
    if (listTotal > q.totalCents) await audit(t, actor, "sale.offline_price", { storeId: ctx.storeId, entity: "Sale", entityId: sale.id, data: { charged: q.totalCents, price: listTotal } });
    if (customer && points > customer.points) await audit(t, actor, "sale.points_overdraw", { storeId: ctx.storeId, entity: "Sale", entityId: sale.id, data: { redeemed: points, balance: customer.points } });
    if (gift) await audit(t, actor, "sale.comp", { storeId: ctx.storeId, entity: "Sale", entityId: sale.id, data: { codeId: gift.id, ownerId: gift.createdById, owner: gift.createdBy, valueCents: priced.totalCents } });
    if (limits.length) await audit(t, actor, "drop.limit_after_payment", { storeId: ctx.storeId, entity: "Sale", entityId: sale.id, data: { blocks: limits } });
    return { sale, duplicate: false };
  });
  // Member sales are not emailed: the member sees each purchase and its tax invoice in the member app (/club/invoices).
  if (vouchers.length || points || q.offerIds.length) return spendingOnce(input.id, post);
  return post().catch(async (e) => {
    // The same sale sent twice at once: the other one is writing it.
    if (prismaCode(e) === "P2002" && (await db.sale.count({ where: { id: input.id } }))) throw new SaleError(STILL_SAVING, "SALE_POSTING");
    throw e;
  });
}

/** The My Deals among a quote's promotions that the member no longer has unused: another purchase took them (read under the member's lock). */
async function offersUsedElsewhere(t: Tx, customerId: string, promoIds: string[]) {
  const unused = await t.memberOffer.findMany({ where: { customerId, redeemedAt: null }, select: { id: true, title: true, kind: true, value: true, productIds: true, categoryIds: true } });
  const open = new Set(unused.map((o) => offerPromo(o).id));
  return promoIds.filter((id) => isOffer(id) && !open.has(id));
}

// ── Trade sales at the till ──────────────────────────────────────────────────

/**
 * A trade sale rung up at any till (a retail store or the DC), or by a sales rep from their own stock (no till: `deviceId` null): priced with the WHOLESALE quote for the account (ex VAT,
 * VAT per line; the till's store's licences apply), checked with the trade basket rule (classes allowed, THC never;
 * no member or age-gate rules), paid in money as usual and/or on ACCOUNT when the credit decision allows (that part
 * is invoiced on the account's ledger, due after its payment days). Posts the Sale in channel WHOLESALE with the
 * account's buyer block, earns and redeems nothing, refuses gift vouchers (consumer money) and queued offline sales,
 * and emails the tax invoice to the account's billing address.
 */
export async function postTradeSale(input: PosSaleInput, ctx: { storeId: string; deviceId: string | null; staffId: string; staffName: string }) {
  if (input.offline) throw new SaleError("Trade sales need a connection, so this queued trade sale can't be posted: ring it up again online and discard this one");
  if (input.payments.some((p) => p.method === "VOUCHER")) throw new SaleError("Gift vouchers can't pay for a trade sale: vouchers are consumer money");
  if ((input.pointsRedeemed ?? 0) > 0) throw new SaleError("Points can't be redeemed on a trade sale");
  if (input.customerId || input.memberNo) throw new SaleError("A trade sale is for the trade account, not a Rewards member. Remove the member first");
  const account = await db.tradeAccount.findUnique({ where: { id: input.trade!.tradeAccountId } });
  if (!account) throw new SaleError("Unknown trade account");
  if (account.status !== "APPROVED" && account.status !== "ON_HOLD") throw new SaleError(ACCOUNT_STATUS_PROBLEM[account.status as keyof typeof ACCOUNT_STATUS_PROBLEM]);
  const lp = await licenceProblem(account);
  if (lp) throw new SaleError(`We can't sell to ${account.name} until its licences are in order: ${lp}`);
  const q = await quote({ storeId: ctx.storeId, channel: "WHOLESALE", items: input.lines, code: input.promoCode, tradeAccountId: account.id, repDiscountBps: input.trade!.repDiscountBps });
  if (!q.lines.length) throw new SaleError("The sale has no items");
  if (q.codeError) throw new SaleError(q.codeError);
  const store = await db.store.findUniqueOrThrow({ where: { id: ctx.storeId }, select: { code: true, licences: true } });
  const comp = await checkTradeBasket({ items: q.lines.map((l) => ({ name: l.name, regClass: l.regClass, categoryId: l.categoryId })), accountClasses: asList<string>(account.classes), storeLicences: asList<string>(store.licences) });
  if (!comp.ok) throw new SaleError(comp.blocks[0]);
  const short = tradeGramsProblem(q.lines, comp.settings.trade.minGrams ?? 0);
  if (short) throw new SaleError(short);

  const paid = input.payments.reduce((s, p) => s + p.amountCents, 0);
  if (paid !== q.totalCents) throw new SaleError(`Payments (${zar(paid)}) don't match the total (${zar(q.totalCents)})`);
  const onAccount = input.payments.filter((p) => p.method === "ACCOUNT").reduce((s, p) => s + p.amountCents, 0);
  if (onAccount < 0) throw new SaleError("The on-account part can't be negative");

  const actor: Actor = { type: "USER", id: ctx.staffId, name: ctx.staffName };
  const createdAt = new Date();
  const result = await tx(async (t) => {
    if (onAccount > 0) {
      const d = await lockedCreditCheck(t, account.id, onAccount);
      if (!d.ok) throw new SaleError(d.reason!);
    }
    const taken = await t.sale.findUnique({ where: { number: input.number }, select: { id: true } });
    const number = taken ? `${input.number}-${shortCode(3)}` : input.number;
    const sale = await postSaleTx(t, {
      id: input.id, number, storeId: ctx.storeId, channel: "WHOLESALE", shiftId: input.shiftId, staffId: ctx.staffId, deviceId: ctx.deviceId,
      customerId: null, tradeAccountId: account.id, quote: q, promoCode: input.promoCode, payments: input.payments, pointsRedeemed: 0, redeemNow: true,
      ageCheck: input.ageCheck ?? "NONE", offline: false, createdAt, campaignId: input.campaignId, buyer: tradeBuyerBlock(account),
      alongside: onAccount > 0
        ? [postLedgerEntry(t, { accountId: account.id, kind: "INVOICE", cents: onAccount, reference: number, saleId: input.id, dueAt: addDays(createdAt, account.paymentDays), note: `Till sale ${number} at ${store.code}`, createdAt, actor })]
        : [],
    });
    if (input.seq && ctx.deviceId) await t.device.updateMany({ where: { id: ctx.deviceId, seq: { lt: input.seq } }, data: { seq: input.seq } });
    await audit(t, actor, "trade.sale", { storeId: ctx.storeId, entity: "Sale", entityId: sale.id, data: { account: account.number, total: q.totalCents, onAccount } });
    return { sale, duplicate: false };
  });
  queueSaleInvoice(result.sale.id, input.invoiceEmail?.trim() || account.email);
  return result;
}

// ── Refunds (a refund is a negative sale, so every report nets naturally) ─────

type LineAlloc = Allocation & { lineId?: string };

type PaymentLike = { method: PayMethod; amountCents: number; reference: string | null };

/**
 * What each gift voucher paid on a sale and what refunds of it have already put back, in tender order: the
 * VOUCHER payment rows on the sale (positive) and on its refunds (negative), by voucher code.
 */
export function voucherPartsOf(sale: { payments: PaymentLike[]; refunds: { payments: PaymentLike[] }[] }) {
  const parts = new Map<string, { code: string; paidCents: number; refundedCents: number }>();
  for (const p of sale.payments) {
    if (p.method !== "VOUCHER" || !p.reference) continue;
    const part = parts.get(p.reference) ?? { code: p.reference, paidCents: 0, refundedCents: 0 };
    part.paidCents += Math.max(0, p.amountCents);
    parts.set(p.reference, part);
  }
  for (const r of sale.refunds)
    for (const p of r.payments) {
      const part = p.method === "VOUCHER" && p.reference ? parts.get(p.reference) : undefined;
      if (part) part.refundedCents += Math.max(0, -p.amountCents);
    }
  return [...parts.values()];
}

export async function refundSale(a: {
  id: string;
  number: string;
  saleId: string;
  lines: { saleLineId: string; qty: number; restock: boolean }[];
  /** Where the money part goes. ORIGINAL (the till's default): back to how they paid, spread over the sale's card,
   *  cash, PayShap and EFT tenders in proportion to what each has left to give back (lib/pos-refund). One tender
   *  instead is a manager's call. ONLINE: back through the shop's payment gateway (a return). The voucher part never
   *  goes here: it returns to the gift voucher(s) that paid, first (lib/vouchers.allocateRefund). On a trade sale the
   *  part that was on account comes back as a credit note on the account's ledger first (never as money). */
  method: Exclude<TenderInput["method"], "VOUCHER" | "ACCOUNT"> | "ONLINE" | "ORIGINAL";
  extraCents?: number; // a delivery fee refunded with the lines (VAT incl.), when a whole online order comes back
  reason: string;
  staffId: string;
  staffName: string;
  deviceId?: string | null;
  shiftId?: string | null;
  /** The till's rule: cash never goes back beyond the cash paid on the sale less cash already refunded (NO_CASH_PAID). */
  capCash?: boolean;
}) {
  const dup = await db.sale.findUnique({ where: { id: a.id } });
  if (dup) return dup;
  // One refund of a sale at a time. D1 has no row locks, so two refunds started together (two tills, or the till and a
  // back-office return) would each see no earlier refund and both go through. A lease row keyed by the sale stops the
  // second; a lease left by a run that died lapses after two minutes.
  const lease = `refund-lease:${a.saleId}`;
  await db.staffPushEvent.deleteMany({ where: { key: lease, sentAt: { lt: new Date(Date.now() - 120_000) } } });
  try {
    await db.staffPushEvent.create({ data: { key: lease } });
  } catch (e) {
    if (prismaCode(e) === "P2002") throw new SaleError("Another refund of this sale is being saved. Try again in a moment");
    throw e;
  }
  try {
    return await refundSaleLeased(a);
  } finally {
    await db.staffPushEvent.deleteMany({ where: { key: lease } }).catch(() => undefined);
  }
}

async function refundSaleLeased(a: Parameters<typeof refundSale>[0]) {
  let invoiceTo: string | null = null;
  return tx(async (t) => {
    // One refund of a sale at a time: what's left to refund (and what goes back to vouchers, points and the account) is
    // worked out from the sale's refunds as they stand (D1 serialises writes; there are no row locks).
    const again = await t.sale.findUnique({ where: { id: a.id } });
    if (again) return again;
    const orig = await t.sale.findUniqueOrThrow({
      where: { id: a.saleId },
      include: { lines: true, payments: true, refunds: { include: { lines: true, payments: true } } },
    });
    if (orig.kind !== "SALE") throw new SaleError("Only sales can be refunded");
    invoiceTo = orig.channel === "WHOLESALE" ? (orig.invoiceEmail ?? null) : null; // member credit notes show in the member app, not by email
    const hqCollected = orig.channel === "WHOLESALE" && !!(await t.tradeOrder.count({ where: { saleId: orig.id, payMethod: { not: "CARD" } } }));

    // What earlier refunds took from each line (refund lines point back via allocations[].lineId, with negative figures),
    // so the last units of a line come back to exactly what was paid for it (lib/pos-refund.lineShare).
    type Back = { qty: number; amount: number; vat: number; saved: number; offer: number };
    const done = new Map<string, Back>();
    for (const r of orig.refunds)
      for (const l of r.lines) {
        const src = (l.allocations as LineAlloc[])[0]?.lineId;
        if (!src) continue;
        const b = done.get(src) ?? { qty: 0, amount: 0, vat: 0, saved: 0, offer: 0 };
        done.set(src, { qty: b.qty - l.qty, amount: b.amount - l.totalCents, vat: b.vat - l.vatCents, saved: b.saved - l.memberSavingsCents, offer: b.offer - l.offerCents });
      }

    const picks: { x: (typeof a.lines)[number]; line: (typeof orig.lines)[number]; amount: number; vat: number; saved: number; offer: number }[] = [];
    for (const x of a.lines) {
      if (x.qty <= 0) continue;
      const line = orig.lines.find((l) => l.id === x.saleLineId);
      if (!line) throw new SaleError("Unknown sale line");
      const b = done.get(line.id) ?? { qty: 0, amount: 0, vat: 0, saved: 0, offer: 0 };
      const left = line.qty - b.qty;
      if (x.qty > left) throw new SaleError(`Only ${left} left to refund on that line`);
      const share = (cents: number, already: number) => lineShare(cents, line.qty, x.qty, b.qty, already);
      const p = { x, line, amount: share(line.totalCents, b.amount), vat: share(line.vatCents, b.vat), saved: share(line.memberSavingsCents, b.saved), offer: share(line.offerCents, b.offer) };
      done.set(line.id, { qty: b.qty + x.qty, amount: b.amount + p.amount, vat: b.vat + p.vat, saved: b.saved + p.saved, offer: b.offer + p.offer }); // the same line twice counts once
      picks.push(p);
    }
    if (!picks.length) throw new SaleError("Choose at least one item to refund");

    const amount = picks.reduce((s, p) => s + p.amount, 0);
    const vat = picks.reduce((s, p) => s + p.vat, 0);
    const saved = picks.reduce((s, p) => s + p.saved, 0);
    const offer = picks.reduce((s, p) => s + p.offer, 0);
    const extra = Math.max(0, Math.min(a.extraCents ?? 0, Math.max(0, orig.totalCents - orig.subtotalCents + orig.discountCents)));
    const extraVat = orig.vatCents > 0 ? vatOf(extra) : 0; // non-VAT-vendor stores charged none
    // Points paid come back in proportion to what's been refunded so far: whole points, all of them by the last refund.
    const loyaltyBack = pointsBack({
      loyaltyPaidCents: orig.payments.filter((p) => p.method === "LOYALTY").reduce((s, p) => s + p.amountCents, 0),
      loyaltyBackCents: orig.refunds.flatMap((r) => r.payments).filter((p) => p.method === "LOYALTY").reduce((s, p) => s - p.amountCents, 0),
      totalCents: orig.totalCents,
      refundedCents: orig.refunds.reduce((s, r) => s - r.totalCents, 0),
      amountCents: amount + extra,
    });
    const moneyBack = amount - loyaltyBack + extra;
    const earnedBack = orig.totalCents > 0 ? Math.round((orig.pointsEarned * amount) / orig.totalCents) : 0;
    // Gift vouchers that paid on the sale take the refund first, up to what each paid less what earlier refunds put back.
    const split = allocateRefundAcross(moneyBack, voucherPartsOf(orig));
    // Trade sales: what was on account comes back onto the account (a credit note), before any money moves.
    const accountPaid = orig.tradeAccountId ? orig.payments.filter((p) => p.method === "ACCOUNT").reduce((s, p) => s + Math.max(0, p.amountCents), 0) : 0;
    const accountBack = orig.refunds.flatMap((r) => r.payments).filter((p) => p.method === "ACCOUNT").reduce((s, p) => s + Math.max(0, -p.amountCents), 0);
    const toAccount = Math.min(split.toTender, Math.max(0, accountPaid - accountBack));
    const toTender = split.toTender - toAccount;
    // The money: back to how they paid (over the sale's money tenders, never more on one than it has left to give
    // back), or to the one tender a manager chose. At the till, cash never goes back beyond the cash the sale took.
    const parts = moneyPartsOf(orig);
    let money: { method: PayMethod; cents: number; cardLast4: string | null }[];
    if (a.method === "ORIGINAL") {
      const how = backHowTheyPaid(parts, toTender);
      if (!how) throw new SaleError(`Nothing on ${orig.number} was paid by card, cash, PayShap or EFT for ${zar(toTender)} to go back to. Choose the tender to refund it to`);
      money = how;
    } else {
      const cash = cashLeft(parts);
      if (a.capCash && a.method === "CASH" && toTender > cash)
        throw new SaleError(
          cash > 0
            ? `Only ${zar(cash)} of the cash paid on ${orig.number} is left to give back. Refund it the way they paid`
            : `No cash was paid on ${orig.number}. Refund it the way they paid, to the card or account it was paid with`,
          "NO_CASH_PAID",
        );
      money = toTender ? [{ method: a.method, cents: toTender, cardLast4: parts.find((p) => p.method === a.method)?.cardLast4 ?? null }] : [];
    }

    const refund = await t.sale.create({
      data: {
        id: a.id, number: a.number, kind: "REFUND", refundOfId: orig.id, channel: orig.channel, storeId: orig.storeId,
        shiftId: a.shiftId, staffId: a.staffId, deviceId: a.deviceId, customerId: orig.customerId, tradeAccountId: orig.tradeAccountId, guestName: orig.guestName, guestPhone: orig.guestPhone,
        subtotalCents: -amount, discountCents: 0, totalCents: -(amount + extra), vatCents: -(vat + extraVat), costCents: 0, memberSavingsCents: -saved,
        pointsEarned: -earnedBack, note: a.reason, buyer: orig.buyer ?? undefined,
      },
    });
    let cost = 0, units = 0;
    const vstats: { variantId: string; units: number; netCents: number; costCents: number }[] = [];
    for (const p of picks) {
      // Return units to the same batches they were sold from.
      let need = p.x.qty;
      const back: LineAlloc[] = [];
      for (const al of p.line.allocations as LineAlloc[]) {
        if (need <= 0) break;
        const q = Math.min(need, al.qty);
        back.push({ batchId: al.batchId, qty: q, unitCostCents: al.unitCostCents, lineId: p.line.id });
        need -= q;
      }
      const lineCost = allocationCost(back);
      if (p.x.restock)
        for (const b of back)
          await putStock(t, { storeId: orig.storeId, variantId: p.line.variantId, batchId: b.batchId, qty: b.qty, unitCostCents: b.unitCostCents, type: "REFUND", saleId: refund.id, userId: a.staffId });
      const c = p.x.restock ? lineCost : 0; // unrestocked returns stay a cost of the original sale
      cost += c;
      units += p.x.qty;
      await t.saleLine.create({
        data: {
          saleId: refund.id, variantId: p.line.variantId, qty: -p.x.qty, unitPriceCents: p.line.unitPriceCents, memberSavingsCents: -p.saved, offerCents: -p.offer,
          totalCents: -p.amount, vatCents: -p.vat, costCents: -c, allocations: back.length ? back : [{ batchId: "", qty: 0, unitCostCents: 0, lineId: p.line.id }],
        },
      });
      vstats.push({ variantId: p.line.variantId, units: -p.x.qty, netCents: -(p.amount - p.vat), costCents: -c });
    }
    const payments: PaymentRow[] = [];
    for (const v of split.parts) payments.push({ method: "VOUCHER", amountCents: -v.cents, reference: v.code });
    if (toAccount) payments.push({ method: "ACCOUNT", amountCents: -toAccount, reference: refund.number });
    for (const m of money) payments.push({ method: m.method, amountCents: -m.cents, ...(m.method === "CASH" && { tenderedCents: -cashDue(m.cents) }), ...(m.cardLast4 && { cardLast4: m.cardLast4 }) });
    if (loyaltyBack) payments.push({ method: "LOYALTY", amountCents: -loyaltyBack });
    await t.payment.createMany({ data: payments.map((p) => ({ saleId: refund.id, ...p })) });
    await t.sale.update({ where: { id: refund.id }, data: { costCents: -cost } });
    // The credit note (numbered as the refund sale) credits the original sale's invoice: saleId names what it settles.
    if (toAccount && orig.tradeAccountId)
      await postLedgerEntry(t, { accountId: orig.tradeAccountId, kind: "CREDIT_NOTE", cents: -toAccount, reference: refund.number, saleId: orig.id, note: `Credit note ${refund.number} for ${orig.number}`, actor: { type: "USER", id: a.staffId, name: a.staffName } });
    for (const v of split.parts) {
      try {
        await restoreVoucherTx(t, { code: v.code, cents: v.cents, actor: { type: "USER", id: a.staffId, name: a.staffName }, saleId: refund.id, orderId: orig.orderId, storeId: orig.storeId });
      } catch (e) {
        if (e instanceof VoucherError) throw new SaleError(e.message);
        throw e;
      }
    }

    if (orig.customerId) {
      if (loyaltyBack) await addPoints(t, { customerId: orig.customerId, points: loyaltyBack / POINT_VALUE_CENTS, kind: "REVERSAL", storeId: orig.storeId, saleId: refund.id, note: "points returned on refund" });
      if (earnedBack) await addPoints(t, { customerId: orig.customerId, points: -earnedBack, kind: "REVERSAL", storeId: orig.storeId, saleId: refund.id, note: "points reversed on refund" });
      // A first purchase refunded in full takes the referral bonus back from both sides (entries carry the sale's id).
      if (orig.totalCents > 0 && orig.refunds.reduce((s, r) => s - r.totalCents, 0) + amount >= orig.totalCents) {
        for (const e of await t.loyaltyEntry.findMany({ where: { saleId: orig.id, kind: "REFERRAL" }, select: { customerId: true, points: true } }))
          await addPoints(t, { customerId: e.customerId, points: -e.points, kind: "REVERSAL", storeId: orig.storeId, saleId: refund.id, note: "referral bonus reversed on refund" });
      }
      // The referrer's affiliate credit comes back in proportion, from what is left in their wallet.
      await clawbackAffiliateTx(t, { origSaleId: orig.id, refundSaleId: refund.id, refundCents: amount, origTotalCents: orig.totalCents });
      await t.customer.update({ where: { id: orig.customerId }, data: { lifetimeCents: { decrement: amount } } });
    }

    const date = dayKey(new Date());
    const delta: StoreStatDelta = {
      storeId: orig.storeId, date, channel: orig.channel, refunds: 1, units: -units, grossCents: -(amount + extra), vatCents: -(vat + extraVat),
      costCents: -cost, memberSavingsCents: -saved, offerCents: -offer, pointsIssued: -earnedBack,
    };
    for (const p of payments) {
      // As the sale booked it: HQ collected a trade order's EFT or account money, so it goes back in the same column.
      const col = (hqCollected && (p.method === "EFT" || p.method === "ACCOUNT") ? "onlineCents" : paymentColumn(p.method)) as "cardCents";
      delta[col] = (delta[col] ?? 0) + p.amountCents;
    }
    await bumpStoreStat(t, delta);
    await bumpVariantStats(t, orig.storeId, date, vstats, orig.channel === "WHOLESALE");
    await queueStoreDay(t, orig.storeId, date);
    await audit(t, { type: "USER", id: a.staffId, name: a.staffName }, "sale.refund", {
      storeId: orig.storeId, entity: "Sale", entityId: refund.id,
      data: {
        of: orig.number, amount, reason: a.reason, to: a.method,
        ...(split.parts.length && { toVouchers: split.parts.map((v) => ({ code: maskVoucherCode(v.code), cents: v.cents })), toTender }),
        ...(toAccount && { creditNote: toAccount }),
        ...(money.length && { money: money.map((m) => `${m.method} ${zar(m.cents)}`) }),
      },
    });
    return refund;
  }).then((refund) => {
    if (invoiceTo) queueSaleInvoice(refund.id, invoiceTo);
    return refund;
  });
}

const createdAtOf = (input: Pick<PosSaleInput, "offline" | "createdAt">) => (input.offline && input.createdAt ? new Date(input.createdAt) : new Date());
