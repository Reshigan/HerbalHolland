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
 * A rep's sales today, this week and this month (their orders ex VAT; the caller leaves cancelled ones out) against
 * their targets, and the month's incentive so far: commission on the month's sales (none on a fixed salary), plus the
 * bonus once the month's target is reached.
 */
export function repPerformance(orders: { createdAt: Date; subtotalCents: number }[], plan: RepPlan = NO_PLAN, now = new Date()) {
  const p = repPeriods(now);
  const of = (from: Date, targetCents: number): Progress => {
    const mine = orders.filter((o) => o.createdAt >= from && o.createdAt <= now);
    const salesCents = mine.reduce((s, o) => s + o.subtotalCents, 0);
    return { salesCents, orders: mine.length, targetCents, pct: targetCents > 0 ? Math.round((salesCents / targetCents) * 100) : null };
  };
  const month = of(p.month, plan.monthTargetCents);
  const commissionCents = plan.pay === "SALARY" ? 0 : Math.round((month.salesCents * plan.commissionBps) / 10_000);
  const bonusCents = plan.monthTargetCents > 0 && month.salesCents >= plan.monthTargetCents ? plan.bonusCents : 0;
  return { day: of(p.day, plan.dayTargetCents), week: of(p.week, plan.weekTargetCents), month, commissionCents, bonusCents, incentiveCents: commissionCents + bonusCents };
}
export type RepPerformance = ReturnType<typeof repPerformance>;
