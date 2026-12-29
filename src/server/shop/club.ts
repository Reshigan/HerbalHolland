// Herbal Holland Rewards member views: card, tier progress, points ledger, orders, invoices,
// marketing preferences and patient-authorisation status. Always scoped to the
// signed-in member: callers pass the id from the session, never from the client.
import { db } from "@/server/db";
import { qualifiedReferrals, spend12m } from "@/server/loyalty";
import { activeAuthorisation, gramsSince } from "@/server/compliance";
import { getSettings } from "@/server/settings";
import { invoiceUrl } from "@/server/invoices";
import { tierFor, TIERS } from "@/lib/loyalty-rules";
import { activeHold } from "@/lib/referral-ladder";
import { addDays } from "@/lib/format";

/** Position of a tier on the ladder (driven by TIERS, so renamed tiers still resolve to a rung). */
export function tierIndex(key: string) {
  const i = TIERS.findIndex((t) => t.key === key);
  return i >= 0 ? i : key === "SEED" ? 0 : TIERS.length - 1;
}
export const tierMeta = (key: string) => TIERS[tierIndex(key)];

export const LEDGER_LABEL: Record<string, string> = {
  EARN: "Earned", REDEEM: "Redeemed", SIGNUP: "Welcome bonus", REFERRAL: "Referral bonus", BIRTHDAY: "Birthday bonus",
  BONUS: "Bonus", REVERSAL: "Reversal", EXPIRE: "Expired", ADJUST: "Adjustment",
};

/** The member's tier and what guarantees it: `floor` (Founding / First Year) and `boost` (referral ladder), each while active. */
export function memberStanding(c: { tier: string; tierFloor: string | null; tierFloorUntil: Date | null; boostTier: string | null; boostUntil: Date | null }, now = new Date()) {
  const f = activeHold(c.tierFloor, c.tierFloorUntil, now);
  const b = activeHold(c.boostTier, c.boostUntil, now);
  return { tier: tierMeta(c.tier), floor: f ? { tier: tierMeta(f.tier), until: f.until } : null, boost: b ? { tier: tierMeta(b.tier), until: b.until } : null };
}

/** The patient authorisation in force, with the grams left on it over the rolling 30 days. */
async function patientStatus(customerId: string, at = new Date()) {
  const [settings, auth] = await Promise.all([getSettings(), activeAuthorisation(customerId, at)]);
  if (!auth) return { auth: null, patient: null };
  const month = await gramsSince(customerId, settings.compliance.licensedOnly, addDays(at, -30));
  return { auth, patient: { active: true, remainingGrams: Math.max(0, auth.monthlyLimitGrams - month), authNumber: auth.authNumber } };
}

export async function memberOverview(customerId: string) {
  const [customer, spend, ledger, orders, patient, referrals, qualified, saved, wallet, earnedCredit] = await Promise.all([
    db.customer.findUniqueOrThrow({ where: { id: customerId }, include: { homeStore: { select: { name: true, slug: true, code: true } } } }),
    spend12m(db, customerId),
    db.loyaltyEntry.findMany({ where: { customerId }, orderBy: { createdAt: "desc" }, take: 6, include: { store: { select: { name: true } } } }),
    db.order.findMany({ where: { customerId }, orderBy: { createdAt: "desc" }, take: 3, include: { store: { select: { name: true } }, _count: { select: { lines: true } } } }),
    patientStatus(customerId),
    db.customer.count({ where: { referredById: customerId } }),
    qualifiedReferrals(db, customerId),
    db.sale.aggregate({ where: { customerId }, _sum: { memberSavingsCents: true } }),
    db.giftVoucher.findUnique({ where: { affiliateOfId: customerId }, select: { code: true, balanceCents: true, expiresAt: true } }),
    db.affiliateCredit.aggregate({ where: { customerId }, _sum: { cents: true } }),
  ]);
  // Tiers are re-assessed on every purchase against rolling 12-month spend. If spend has
  // slipped below the member's current tier, show what it takes to keep it rather than the next rung,
  // unless a tier floor (Founding Members) or a referral boost guarantees it, in which case the goal is the rung above.
  const held = tierIndex(customer.tier);
  const earned = tierIndex(tierFor(spend).key);
  const { tier, floor, boost } = memberStanding(customer);
  const guaranteed = (!!floor && tierIndex(floor.tier.key) >= held) || (!!boost && tierIndex(boost.tier.key) >= held);
  const up = TIERS[Math.max(held, earned) + 1];
  const goal =
    earned < held && !guaranteed
      ? { mode: "keep" as const, tier: TIERS[held], remainingCents: TIERS[held].minCents - spend }
      : up
        ? { mode: "reach" as const, tier: up, remainingCents: up.minCents - spend }
        : null;
  return {
    customer, spend, goal, floor, boost, tier, ledger, orders, ...patient, referrals, qualifiedReferrals: qualified, savedCents: saved._sum.memberSavingsCents ?? 0,
    // The affiliate wallet: rand credit from referred friends' spend, spent at the till (src/server/affiliate.ts).
    referralCredit: wallet ? { ...wallet, earnedCents: earnedCredit._sum.cents ?? 0 } : null,
  };
}

/** Human title for a points ledger row. */
export function ledgerTitle(e: { kind: string; note: string | null; orderId: string | null; store: { name: string } | null }) {
  if (e.note) return e.note.charAt(0).toUpperCase() + e.note.slice(1);
  const where = e.store ? ` at ${e.store.name}` : "";
  if (e.kind === "EARN") return e.orderId ? `Online order${where}` : `Purchase${where}`;
  if (e.kind === "REDEEM") return e.orderId ? "Spent on an online order" : `Spent${where}`;
  return `${LEDGER_LABEL[e.kind] ?? e.kind}${where}`;
}

export async function memberLedger(customerId: string, page: number, pageSize = 20) {
  const where = { customerId };
  const [rows, total] = await Promise.all([
    db.loyaltyEntry.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize, include: { store: { select: { name: true } } } }),
    db.loyaltyEntry.count({ where }),
  ]);
  return { rows, total };
}

/** The member's app orders, newest first. Cancelled ones are a list of their own, so they never mix with live orders. */
export async function memberOrders(customerId: string, page: number, pageSize = 10, cancelled = false) {
  const where = { customerId, status: cancelled ? ("CANCELLED" as const) : { not: "CANCELLED" as const } };
  const [rows, total] = await Promise.all([
    db.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { store: { select: { name: true } }, lines: { take: 3, include: { variant: { include: { product: { select: { name: true, slug: true, strain: true, regClass: true } } } } } }, _count: { select: { lines: true } } },
    }),
    db.order.count({ where }),
  ]);
  return { rows, total };
}

export async function memberInvoices(customerId: string, page: number, pageSize = 12) {
  const where = { customerId };
  const [rows, total] = await Promise.all([
    db.sale.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true, number: true, kind: true, channel: true, totalCents: true, vatCents: true, pointsEarned: true, createdAt: true, invoiceSentAt: true, invoiceEmail: true,
        store: { select: { name: true, company: { select: { vatNumber: true } } } },
        _count: { select: { lines: true } },
        lines: { take: 3, select: { qty: true, variant: { select: { product: { select: { name: true } } } } } },
      },
    }),
    db.sale.count({ where }),
  ]);
  return { rows: rows.map((r) => ({ ...r, url: invoiceUrl(r.id), title: r.kind === "REFUND" ? (r.store.company.vatNumber ? "Credit note" : "Refund") : r.store.company.vatNumber ? "Tax invoice" : "Invoice" })), total };
}

/** Latest consent event per channel: the evidence trail behind each toggle (POPIA s69). */
export async function consentTrail(customerId: string) {
  const rows = await db.consentEvent.findMany({ where: { customerId }, orderBy: { createdAt: "desc" }, take: 40 });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.channel)) latest.set(r.channel, r);
  return latest;
}
