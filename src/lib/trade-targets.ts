// Monthly wholesale targets, without the database: which target holds for a month, and how the month is going.
import { dayKey } from "./format";

export type Targets = { salesCents: number; orders: number; newAccounts: number };
export const NO_TARGETS: Targets = { salesCents: 0, orders: 0, newAccounts: 0 };

export const isMonth = (v: unknown): v is string => typeof v === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v);

/** A month `n` months later (earlier when negative): shiftMonth("2027-01", -1) is "2026-12". */
export function shiftMonth(month: string, n: number) {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/** The month's first instant and the next month's, South African time. */
export const monthBounds = (month: string) => ({ start: new Date(`${month}-01T00:00:00+02:00`), end: new Date(`${shiftMonth(month, 1)}-01T00:00:00+02:00`) });

/** The target that holds for a month: its own, else the latest one before it. */
export function targetFor<T extends { month: string }>(rows: readonly T[], month: string): T | null {
  return rows.reduce<T | null>((best, r) => (r.month <= month && (!best || r.month > best.month) ? r : best), null);
}

/**
 * How a month is going against its target. By the end of today the month should have had its share of the target, by
 * calendar day; `perDayCents` is what each day left (today included) still has to bring.
 */
export function targetPace(salesCents: number, targetCents: number, month: string, now = new Date()) {
  const { start, end } = monthBounds(month);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  const today = dayKey(now);
  const gone = today.slice(0, 7) > month ? days : today.slice(0, 7) < month ? 0 : Number(today.slice(8));
  const leftCents = Math.max(0, targetCents - salesCents);
  const daysLeft = gone === days && today.slice(0, 7) !== month ? 0 : days - Math.max(0, gone - 1);
  return {
    pct: targetCents > 0 ? Math.round((salesCents / targetCents) * 100) : null,
    dueCents: Math.round((targetCents * gone) / days),
    leftCents, daysLeft,
    perDayCents: daysLeft ? Math.ceil(leftCents / daysLeft) : 0,
    state: targetCents <= 0 ? ("none" as const) : salesCents >= targetCents ? ("reached" as const) : gone === 0 ? ("ahead" as const) : daysLeft === 0 ? ("missed" as const) : salesCents >= Math.round((targetCents * gone) / days) ? ("ahead" as const) : ("behind" as const),
  };
}
export type Pace = ReturnType<typeof targetPace>;
