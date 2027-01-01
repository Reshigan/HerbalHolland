// What the stores cost to run against what they earn (pure), for the daily report. The monthly bills are the expenses
// marked "Repeats every month" (src/server/bills.ts books each month's copy and moves the flag to it). A month's bills
// are spread evenly over its days, so rent booked on the 1st doesn't make every month start with a loss; an expense
// that doesn't repeat counts in full.
// The cash view sets the money taken against the same bills (the fixed costs): what came in, less what the stock sold
// cost (that money buys it again), is what is left to pay them with.
import { rand, shortDay, tradingDays, type Scope } from "./daily-analytics";
import type { Insight } from "./daily-insights";

export type CostRow = { id: string; storeId: string; day: string; category: string; netCents: number; repeats: boolean }; // netCents: less claimable VAT
export type CashRow = { storeId: string; day: string; inCents: number; stockCents: number }; // money taken (card, cash, EFT, PayShap, online), less refunds, and what the stock sold cost
export type StoreCosts = {
  storeId: string;
  name: string;
  monthlyCents: number; // the bills that repeat
  byCategory: Record<string, number>;
  starts: string | null; // the day the first bill falls due, when none has yet
  profitCents: number; // gross profit, the month so far
  costCents: number; // the month so far: its share of the monthly bills, and one-off expenses
  resultCents: number;
  needCents: number | null; // sales a day that cover the monthly bills at the current margin; null without a margin
  cash: {
    dayInCents: number; // came in on the day
    dayLeftCents: number; // of it, after the stock it replaces
    inCents: number; // the month so far
    stockCents: number;
    leftCents: number; // towards the fixed costs
    coveredPct: number; // of the month's fixed costs
    aheadCents: number; // against the fixed costs of the days gone by; negative = behind
    restNeedCents: number | null; // sales a day over the rest of the month that cover what remains; null on the last day or without a margin
  };
  dayCents: number; // sales a day over the last 7 days (or since trading began)
};
export type RunningCosts = { stores: StoreCosts[]; total: StoreCosts; missing: string[]; dayOfMonth: number; daysInMonth: number; cashDaily: { day: string; leftCents: number; fixedCents: number }[] }; // missing: stores without a monthly bill

const COPY = /^bill_\d\d_(.+)_\d{4}-\d\d$/; // a repeated bill's id holds the first expense's
const seriesOf = (id: string) => COPY.exec(id)?.[1] ?? id;

const profitRate = (s?: Scope) => {
  const w = s?.periods.find((p) => p.key === "week")?.cur;
  return w && w.cents > 0 && w.profitCents > 0 ? w.profitCents / w.cents : null;
};

/** `rows`: every repeating bill, and the month's other expenses. `scopes`: the stores with sales; `day`: the day reported on. */
export function runningCosts(o: { day: string; rows: CostRow[]; cash: CashRow[]; stores: { id: string; name: string }[]; scopes: Scope[]; all: Scope }): RunningCosts | null {
  const { day, all } = o;
  const [y, m, dom] = day.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const figures = (id: string, name: string, rows: CostRow[], cash: CashRow[], scope?: Scope): StoreCosts => {
    const bills = rows.filter((r) => r.repeats);
    const series = new Set(bills.map((b) => seriesOf(b.id)));
    // A copy means the bill ran before, even when its next copy is dated after the day reported on.
    const running = bills.filter((b) => b.day <= day || COPY.test(b.id));
    const once = rows.filter((r) => !r.repeats && !series.has(seriesOf(r.id)) && r.day.slice(0, 7) === day.slice(0, 7) && r.day <= day);
    const monthlyCents = bills.reduce((n, b) => n + b.netCents, 0);
    const byCategory: Record<string, number> = {};
    for (const b of bills) byCategory[b.category] = (byCategory[b.category] ?? 0) + b.netCents;
    const profitCents = scope?.periods.find((p) => p.key === "mtd")?.cur.profitCents ?? 0;
    const costCents = Math.round((running.reduce((n, b) => n + b.netCents, 0) * dom) / daysInMonth) + once.reduce((n, r) => n + r.netCents, 0);
    const rate = profitRate(scope) ?? profitRate(all);
    const taken = (xs: CashRow[]) => xs.reduce((n, x) => ({ in: n.in + x.inCents, stock: n.stock + x.stockCents }), { in: 0, stock: 0 });
    const mtd = taken(cash), today = taken(cash.filter((x) => x.day === day));
    const left = mtd.in - mtd.stock, rest = daysInMonth - dom;
    const week = scope?.periods.find((p) => p.key === "week")?.cur.cents ?? 0;
    return {
      storeId: id, name, monthlyCents, byCategory,
      starts: bills.length && !running.length ? bills.map((b) => b.day).sort()[0] : null,
      profitCents, costCents, resultCents: profitCents - costCents,
      needCents: rate ? Math.round(monthlyCents / daysInMonth / rate) : null,
      cash: {
        dayInCents: today.in, dayLeftCents: today.in - today.stock, inCents: mtd.in, stockCents: mtd.stock, leftCents: left,
        coveredPct: monthlyCents ? Math.max(0, Math.floor((left / monthlyCents) * 100)) : 0,
        aheadCents: left - Math.round((monthlyCents * dom) / daysInMonth),
        restNeedCents: rest && rate ? Math.round(Math.max(0, monthlyCents - left) / rest / rate) : null,
      },
      dayCents: scope ? Math.round(week / Math.min(7, Math.max(1, tradingDays(scope, day)))) : 0,
    };
  };
  const month = o.cash.filter((x) => x.day.slice(0, 7) === day.slice(0, 7) && x.day <= day);
  const stores = o.stores.map((s) => figures(s.id, s.name, o.rows.filter((r) => r.storeId === s.id), month.filter((x) => x.storeId === s.id), o.scopes.find((x) => x.id === s.id)));
  const withBills = stores.filter((s) => s.monthlyCents > 0).sort((a, b) => b.monthlyCents - a.monthlyCents || a.name.localeCompare(b.name));
  if (!withBills.length) return null;
  // Only the stores with bills: another store's cash can't pay for costs that aren't on record.
  const counted = new Set(withBills.map((s) => s.storeId)), cash = month.filter((x) => counted.has(x.storeId));
  const total = figures("all", "All stores", o.rows.filter((r) => counted.has(r.storeId)), cash, all);
  if (withBills.length < stores.length) {
    total.profitCents = withBills.reduce((n, s) => n + s.profitCents, 0);
    total.resultCents = total.profitCents - total.costCents;
    total.dayCents = withBills.reduce((n, s) => n + s.dayCents, 0);
  }
  // The stores' own needs added up, so the total agrees with the rows above it.
  total.needCents = withBills.every((s) => s.needCents !== null) ? withBills.reduce((n, s) => n + s.needCents!, 0) : null;
  let left = 0;
  const cashDaily = Array.from({ length: dom }, (_, i) => {
    const d = `${day.slice(0, 8)}${String(i + 1).padStart(2, "0")}`;
    for (const x of cash) if (x.day === d) left += x.inCents - x.stockCents;
    return { day: d, leftCents: left, fixedCents: Math.round((total.monthlyCents * (i + 1)) / daysInMonth) };
  });
  return { stores: withBills, total, missing: stores.filter((s) => !s.monthlyCents).map((s) => s.name), dayOfMonth: dom, daysInMonth, cashDaily };
}

/** What the figures say, all stores together or (named) one store: the cash taken against the fixed costs, or before they start what they will need. */
function cashPoint(c: RunningCosts, t: StoreCosts, day: string, name = ""): Insight {
  const k = t.cash, perDay = Math.round(t.monthlyCents / c.daysInMonth), at = name ? `${name}: ` : "";
  const today = `${rand(k.dayInCents)} came in on ${shortDay(day)}, ${rand(k.dayLeftCents)} after the stock it replaces, against ${rand(perDay)} of fixed costs a day.`;
  if (t.starts) return { head: `${at}${name ? "fixed" : "Fixed"} costs of ${rand(t.monthlyCents)} a month start on ${shortDay(t.starts)}`, text: `${today}${t.needCents === null ? "" : ` Covering them takes about ${rand(t.needCents)} of sales a day; sales now average ${rand(t.dayCents)}.`}` };
  const pace = k.aheadCents < 0 ? `${rand(-k.aheadCents)} behind` : `${rand(k.aheadCents)} ahead of`;
  const rest = k.restNeedCents === null ? "" : k.restNeedCents === 0 ? " The month's fixed costs are covered." : ` The rest of the month needs about ${rand(k.restNeedCents)} of sales a day; sales now average ${rand(t.dayCents)}.`;
  return { head: `${at}${name ? "cash" : "Cash"} has covered ${k.coveredPct}% of the month's fixed costs, ${pace} the pace`, text: `${today} The month so far: ${rand(k.leftCents)} of ${rand(t.monthlyCents)} on day ${c.dayOfMonth} of ${c.daysInMonth}.${rest}` };
}

/** The point for the cover and the email, all stores together. */
export const costInsight = (c: RunningCosts, day: string) => cashPoint(c, c.total, day);
/** The same for each store with fixed costs, the largest first. */
export const storeCostInsights = (c: RunningCosts, day: string) => c.stores.map((s) => cashPoint(c, s, day, s.name));
