// The daily report's figures (pure): per store and for all stores together, the day, the week, the month so far and the
// last full month, each against the period before it, with the series the charts draw. Built from the daily rollups.

export type StatRow = { storeId: string; day: string; sales: number; refunds: number; units: number; grossCents: number; vatCents: number; costCents: number; discountCents: number; members: number; cardCents: number; cashCents: number; otherCents: number };
export type Metrics = { cents: number; sales: number; units: number; basketCents: number; unitsPerSale: number; memberPct: number; marginPct: number; profitCents: number; refunds: number; discountCents: number }; // profitCents: net of VAT less cost
export type Period = { key: "day" | "week" | "mtd" | "month"; label: string; against: string; cur: Metrics; prev: Metrics; changePct: number | null };
export type Scope = {
  id: string;
  name: string;
  first: string | null; // the first day with figures (trading began), up to the day reported on
  periods: Period[];
  daily: { day: string; cents: number; avg7: number }[]; // the last 35 days
  months: { label: string; cents: number; partial: boolean }[]; // the last 6 calendar months
  weekday: number[]; // average takings per weekday (Mon..Sun) over the last 8 weeks
  tender: { card: number; cash: number; other: number }; // the last 28 days
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const at = (day: string) => new Date(`${day}T00:00:00Z`);
const key = (d: Date) => d.toISOString().slice(0, 10);
export const shiftDay = (day: string, n: number) => key(new Date(at(day).getTime() + n * 86_400_000));
const monthStart = (day: string, back = 0) => {
  const d = at(day);
  return key(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1)));
};
const monthEnd = (first: string) => {
  const d = at(first);
  return key(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
};
export const shortDay = (day: string) => `${Number(day.slice(8))} ${MON[Number(day.slice(5, 7)) - 1]}`;
/** "Sat 5 Dec" */
export const dayName = (day: string) => `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][at(day).getUTCDay()]} ${shortDay(day)}`;
export const changePct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);

function metrics(rows: StatRow[], from: string, to: string): Metrics {
  let cents = 0, sales = 0, units = 0, vat = 0, cost = 0, members = 0, refunds = 0, discountCents = 0;
  for (const r of rows) {
    if (r.day < from || r.day > to) continue;
    cents += r.grossCents; sales += r.sales; units += r.units; vat += r.vatCents; cost += r.costCents; members += r.members; refunds += r.refunds; discountCents += r.discountCents;
  }
  const net = cents - vat;
  return {
    cents, sales, units, refunds, discountCents,
    basketCents: sales ? Math.round(cents / sales) : 0,
    unitsPerSale: sales ? Math.round((units / sales) * 10) / 10 : 0,
    memberPct: sales ? Math.round((Math.min(members, sales) / sales) * 100) : 0,
    marginPct: net > 0 ? Math.round(((net - cost) / net) * 100) : 0,
    profitCents: net - cost,
  };
}

/** Below this many sales on either side a change is not shown as a percentage: a few sales swing it wildly. */
export const MIN_SALES = 10;

/**
 * One store's figures (or all stores together, given all the rows) as of `day`, the day reported on. `minSales`: the
 * fewest sales (invoices, for wholesale) each side needs before a change is given as a percentage.
 */
export function scopeOf(id: string, name: string, rows: StatRow[], day: string, minSales = MIN_SALES): Scope {
  const byDay = new Map<string, number>();
  for (const r of rows) byDay.set(r.day, (byDay.get(r.day) ?? 0) + r.grossCents);
  const cents = (d: string) => byDay.get(d) ?? 0;
  const first = [...byDay.keys()].filter((d) => d <= day).sort()[0];
  const period = (k: Period["key"], label: string, against: string, a: [string, string], b: [string, string]): Period => {
    const cur = metrics(rows, ...a), prev = metrics(rows, ...b);
    // No change is shown against a period the store was not yet trading for the whole of, or on a handful of sales.
    const enough = Math.min(cur.sales, prev.sales) >= minSales;
    return { key: k, label, against, cur, prev, changePct: first && first <= b[0] && enough ? changePct(cur.cents, prev.cents) : null };
  };
  const m0 = monthStart(day), m1 = monthStart(day, 1), m2 = monthStart(day, 2);
  const dom = Number(day.slice(8));
  const m1SameDay = (() => {
    const end = monthEnd(m1);
    const d = shiftDay(m1, dom - 1);
    return d > end ? end : d;
  })();
  const monthName = (first: string) => `${MON[Number(first.slice(5, 7)) - 1]} ${first.slice(0, 4)}`;
  const periods = [
    period("day", shortDay(day), `${shortDay(shiftDay(day, -7))}, the same weekday`, [day, day], [shiftDay(day, -7), shiftDay(day, -7)]),
    period("week", "Last 7 days", "the 7 days before", [shiftDay(day, -6), day], [shiftDay(day, -13), shiftDay(day, -7)]),
    period("mtd", `${MON[Number(m0.slice(5, 7)) - 1]} so far`, `${shortDay(m1)} to ${shortDay(m1SameDay)}`, [m0, day], [m1, m1SameDay]),
    period("month", monthName(m1), monthName(m2), [m1, monthEnd(m1)], [m2, monthEnd(m2)]),
  ];
  const daily = Array.from({ length: 35 }, (_, i) => {
    const d = shiftDay(day, i - 34);
    let sum = 0;
    for (let j = 0; j < 7; j++) sum += cents(shiftDay(d, -j));
    return { day: d, cents: cents(d), avg7: Math.round(sum / 7) };
  });
  const months = Array.from({ length: 6 }, (_, i) => {
    const start = monthStart(day, 5 - i);
    const last = i === 5 ? day : monthEnd(start);
    return { label: MON[Number(start.slice(5, 7)) - 1], cents: metrics(rows, start, last).cents, partial: i === 5 && day !== monthEnd(start), last };
  })
    .filter((m, i) => i === 5 || (!!first && m.last >= first)) // from the month trading began
    .map(({ last: _last, ...m }) => m);
  const weekday = Array.from({ length: 7 }, (_, w) => {
    let sum = 0, n = 0;
    for (let i = 0; i < 56; i++) {
      const d = shiftDay(day, -i);
      if ((at(d).getUTCDay() + 6) % 7 !== w) continue;
      sum += cents(d);
      n++;
    }
    return n ? Math.round(sum / n) : 0;
  });
  const tender = { card: 0, cash: 0, other: 0 };
  const from28 = shiftDay(day, -27);
  for (const r of rows) {
    if (r.day < from28 || r.day > day) continue;
    tender.card += r.cardCents; tender.cash += r.cashCents; tender.other += r.otherCents;
  }
  return { id, name, first: first ?? null, periods, daily, months, weekday, tender };
}

/** Days from the first day with figures to `day`, both included (0 when there are none). */
export const tradingDays = (s: Scope, day: string) => (s.first ? Math.round((at(day).getTime() - at(s.first).getTime()) / 86_400_000) + 1 : 0);

export const rand = (cents: number) => `R${Math.round(cents / 100).toLocaleString("en-US")}`;
