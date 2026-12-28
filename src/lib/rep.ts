// The rep app's rules that need no database: a GPS fix worth keeping, the quantities on a visit, and a rep's sales
// against their targets with the incentive that follows.
import { dayKey, startOfDaySA, addDays, weekdaySA } from "./format";

export const INTERESTS = { HOT: "Wants to buy now", WARM: "Interested, follow up", COLD: "Not now", NONE: "Not interested" } as const;
export type Interest = keyof typeof INTERESTS;
export const isInterest = (v: unknown): v is Interest => typeof v === "string" && v in INTERESTS;

export type Fix = { lat: number; lng: number; accM: number | null };

/** A position from the phone, or null when it is not a real one (the form sends text). */
export function readFix(lat: unknown, lng: unknown, acc: unknown): Fix | null {
  const [a, o, m] = [lat, lng, acc].map((v) => (v == null || String(v).trim() === "" ? NaN : Number(v)));
  if (!Number.isFinite(a) || !Number.isFinite(o) || Math.abs(a) > 90 || Math.abs(o) > 180 || (a === 0 && o === 0)) return null;
  return { lat: Math.round(a * 1e6) / 1e6, lng: Math.round(o * 1e6) / 1e6, accM: Number.isFinite(m) && m >= 0 ? Math.min(Math.round(m), 100_000) : null };
}

export const mapUrl = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;

export type VisitLine = { variantId: string; qty: number };

/** The quantities on a visit: whole units above zero, one line per item, at most 60 items. */
export function cleanLines(raw: unknown): VisitLine[] {
  const by = new Map<string, number>();
  for (const l of Array.isArray(raw) ? raw : []) {
    const id = typeof l?.variantId === "string" ? l.variantId : "";
    const qty = Math.floor(Number(l?.qty));
    if (id && qty > 0 && qty <= 100_000) by.set(id, qty);
  }
  return [...by].slice(0, 60).map(([variantId, qty]) => ({ variantId, qty }));
}

export const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00+02:00`));

/** Where today, this week (from Monday) and this month start, in South African time. */
export function repPeriods(now = new Date()) {
  const day = startOfDaySA(now);
  const week = addDays(day, -((weekdaySA(now) + 6) % 7));
  const month = new Date(`${dayKey(now).slice(0, 7)}-01T00:00:00+02:00`);
  return { day, week, month };
}

export const REP_PAY = { SALARY: "Fixed salary", SALARY_COMMISSION: "Salary and commission", COMMISSION: "Commission only" } as const;
export type RepPay = keyof typeof REP_PAY;
export const isRepPay = (v: unknown): v is RepPay => typeof v === "string" && v in REP_PAY;

export type RepPlan = { pay: RepPay; dayTargetCents: number; weekTargetCents: number; monthTargetCents: number; commissionBps: number; bonusCents: number };
export const NO_PLAN: RepPlan = { pay: "SALARY", dayTargetCents: 0, weekTargetCents: 0, monthTargetCents: 0, commissionBps: 0, bonusCents: 0 };
export type Progress = { salesCents: number; orders: number; targetCents: number; pct: number | null };

/**
 * A rep's sales today, this week and this month against their targets: the orders they took and the sales they made
 * from their own stock, ex VAT (the caller leaves cancelled orders out). The incentive is not worked out on these:
 * see repIncentive.
 */
export function repPerformance(orders: { createdAt: Date; subtotalCents: number }[], plan: RepPlan = NO_PLAN, now = new Date()) {
  const p = repPeriods(now);
  const of = (from: Date, targetCents: number): Progress => {
    const mine = orders.filter((o) => o.createdAt >= from && o.createdAt <= now);
    const salesCents = mine.reduce((s, o) => s + o.subtotalCents, 0);
    return { salesCents, orders: mine.length, targetCents, pct: targetCents > 0 ? Math.round((salesCents / targetCents) * 100) : null };
  };
  return { day: of(p.day, plan.dayTargetCents), week: of(p.week, plan.weekTargetCents), month: of(p.month, plan.monthTargetCents) };
}
export type RepPerformance = ReturnType<typeof repPerformance>;

/** One tax invoice of the rep's in the month: goods ex VAT, what has been credited back on it, and whether it is paid. */
export type RepInvoice = { exCents: number; creditedExCents: number; paid: boolean };

/**
 * The month's incentive. It is earned on what was invoiced in the month and has been paid, less what was credited back
 * (returns, damages, goods lost in transit): commission on that (none on a fixed salary), plus the bonus once it
 * reaches the month's target. An invoice paid later raises the figure for the month it was invoiced in.
 */
export function repIncentive(invoices: RepInvoice[], plan: RepPlan = NO_PLAN) {
  const net = (i: RepInvoice) => Math.max(0, i.exCents - i.creditedExCents);
  const invoicedCents = invoices.reduce((s, i) => s + net(i), 0);
  const paidCents = invoices.filter((i) => i.paid).reduce((s, i) => s + net(i), 0);
  const commissionCents = plan.pay === "SALARY" ? 0 : Math.round((paidCents * plan.commissionBps) / 10_000);
  const bonusCents = plan.monthTargetCents > 0 && paidCents >= plan.monthTargetCents ? plan.bonusCents : 0;
  return { invoicedCents, paidCents, awaitingCents: invoicedCents - paidCents, commissionCents, bonusCents, incentiveCents: commissionCents + bonusCents };
}
export type RepIncentive = ReturnType<typeof repIncentive>;

/** A rep's discretionary discount as basis points: what they asked for (a percentage), never above HQ's limit. */
export const repDiscountBps = (pct: unknown, maxPct: number) => Math.round(Math.min(Math.max(0, Number(pct) || 0), Math.max(0, maxPct)) * 100);

export const CLAIM_KINDS = { RETURN: "Goods returned", DAMAGED: "Damaged on arrival", LOST_IN_TRANSIT: "Lost in transit" } as const;
export type ClaimKind = keyof typeof CLAIM_KINDS;
export const isClaimKind = (v: unknown): v is ClaimKind => typeof v === "string" && v in CLAIM_KINDS;

export type ClaimLine = { saleLineId: string; qty: number };

/**
 * The lines of a claim against an invoice: whole units above zero, never more than was invoiced on the line less what
 * earlier credits and open claims already cover. Returns the problem as text when a line asks for too much.
 */
export function claimLines(raw: { saleLineId: string; qty: unknown }[], invoiced: { id: string; qty: number; taken: number; name: string }[]): { lines: ClaimLine[] } | { problem: string } {
  const lines: ClaimLine[] = [];
  for (const r of raw) {
    const qty = Math.floor(Number(r.qty) || 0);
    if (qty <= 0) continue;
    const l = invoiced.find((x) => x.id === r.saleLineId);
    if (!l) return { problem: "That item is not on this invoice" };
    const left = l.qty - l.taken;
    if (qty > left) return { problem: left > 0 ? `Only ${left} of ${l.name} can still be claimed` : `${l.name} is already claimed or credited in full` };
    lines.push({ saleLineId: l.id, qty });
  }
  return lines.length ? { lines } : { problem: "Give the quantity for at least one item" };
}
