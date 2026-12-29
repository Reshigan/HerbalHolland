// The daily report's facts beyond the sales rollups (products, stock, click & collect, wholesale, exceptions, members),
// and what they say: what changed and why (sales, the month, items, members, wholesale), and what needs attention
// (cash, loss alerts, stock, money owed, late orders), most serious first. Each point is a short bold lead and one or two
// short sentences. Pure: the figures are gathered in src/server/membership-digest.ts. Nothing here is a
// target or a forecast; every sentence is a comparison of stored figures. Counts only for members, never a name.
import { dayName, rand, shortDay, tradingDays, type Period, type Scope } from "./daily-analytics";

/** One item's retail sales (in store and online, ex VAT): the last 7 days, the 7 before, the day and its weekday a week earlier. */
export type ProductStat = { id: string; name: string; category: string; units: number; cents: number; costCents: number; prevUnits: number; prevCents: number; dayUnits: number; dayCents: number; lwUnits: number; lwCents: number };
export type CategoryStat = { name: string; cents: number; costCents: number; prevCents: number }; // the last 30 days and the 30 before, ex VAT
export type StockRisk = { storeId: string; store: string; name: string; onHand: number; sold14: number }; // sold14: retail units, the last 14 days
export type Expiring = { store: string; name: string; units: number; valueCents: number; expires: string; expired: boolean };
export type StoreStock = { storeId: string; valueCents: number; lowCover: number; out: number; expiringCents: number };
export type StockFacts = {
  retailValueCents: number; // on hand at cost, VAT excl.
  dcValueCents: number;
  lowCover: StockRisk[]; // selling, under LOW_COVER_DAYS of stock at the last 14 days' rate, the fastest first
  lowCoverCount: number;
  out: StockRisk[]; // nothing on hand, sold in the last 14 days
  outCount: number;
  expiring: Expiring[]; // expired, or expiring within 60 days, the most value first
  expiringCents: number;
  expiredCents: number;
  byStore: StoreStock[];
};
export type OnlineFacts = { placed: number; placedCents: number; collected: number; waiting: number; late: number; delivering: number; byStore: Record<string, { waiting: number; late: number }> };
export type TradeFacts = {
  orders: number; // placed on the day
  ordersCents: number;
  waiting: number; // confirmed, not yet shipped or collected
  waitingCents: number;
  unpaid: number; // EFT pro formas waiting for payment
  unpaidCents: number;
  owedCents: number; // on account, after payments and credits
  overdueCents: number;
  overdue60Cents: number; // more than 30 days past due
  overdueAccounts: number;
  dueSoonCents: number; // falls due within 7 days
  transfersOpen: number; // DC to store stock orders submitted or approved, not yet shipped
  transfersOpenCents: number;
  inTransit: number; // shipped, not yet received
  inTransitCents: number;
  received: number; // received on the day
};
export type StoreExceptions = { storeId: string; store: string; refunds: number; refundCents: number; discountCents: number; salesCents: number; cashVarianceCents: number; shifts: number; shortShifts: number; alertsNew: number; alertsOpen: number; alertCents: number };
export type AlertGroup = { label: string; newDay: number; open: number; cents: number };
export type MemberFacts = { total: number; verified: number; newDay: number; new7: number; newPrev7: number; appMembers: number; joined: { day: string; n: number }[]; bySource: { source: string; members: number }[] };
export type Facts = {
  products: ProductStat[]; // every item sold in the last 14 days, the most sold (rand, 7 days) first
  storeProducts: Record<string, ProductStat[]>; // the same per store shown
  categories: CategoryStat[];
  categoryDaily: { name: string; days: Record<string, number> }[]; // the largest categories' retail sales ex VAT each day, the last 35 days
  stock: StockFacts;
  storeRisks: Record<string, { low: StockRisk[]; out: StockRisk[] }>;
  online: OnlineFacts;
  trade: TradeFacts;
  exceptions: StoreExceptions[];
  alerts: AlertGroup[];
  members: MemberFacts;
};

export const LOW_COVER_DAYS = 7;
/** Days of stock at the rate of the last 14 days (one decimal), or null when it did not sell. */
export const coverDays = (onHand: number, sold14: number) => (sold14 > 0 ? Math.round((onHand / (sold14 / 14)) * 10) / 10 : null);
export const perDay = (sold14: number) => Math.round((sold14 / 14) * 10) / 10;
export const marginOf = (cents: number, costCents: number) => (cents > 0 ? Math.round(((cents - costCents) / cents) * 100) : null);

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const signed = (cents: number) => `${cents < 0 ? "−" : "+"}${rand(Math.abs(cents))}`;
const period = (s: Scope, k: Period["key"]) => s.periods.find((p) => p.key === k)!;
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekday = (day: string) => WEEKDAY[new Date(`${day}T00:00:00Z`).getUTCDay()];
/** "up 9%" / "down 9%" / "level" */
const move = (p: number) => (p === 0 ? "level" : `${p > 0 ? "up" : "down"} ${Math.abs(p)}%`);
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((n, x) => n + f(x), 0);

/** A point in the report: a short lead (printed bold) and one or two short sentences. `rank`: lower is more serious. */
export type Insight = { head: string; text: string; rank?: number; figures?: boolean }; // figures: it restates sales a table already shows
export const insightLine = (i: Insight) => (i.text ? `${i.head}. ${i.text}` : `${i.head}.`);

/** The items that gained and lost the most against the period before (rand, ex VAT), `n` each way. */
export function movers<T extends { cents: number; prevCents: number }>(items: T[], n = 5) {
  const d = (x: T) => x.cents - x.prevCents;
  return {
    up: items.filter((x) => d(x) > 0).sort((a, b) => d(b) - d(a)).slice(0, n),
    down: items.filter((x) => d(x) < 0).sort((a, b) => d(a) - d(b)).slice(0, n),
  };
}

/** Where a day's change came from: the store that gave most of it and the item that moved most, in its direction. */
function dayWhy(stores: Scope[], products: ProductStat[], delta: number) {
  if (!delta) return "";
  const dir = Math.sign(delta);
  const store = stores.length > 1 ? stores.map((s) => ({ s, d: period(s, "day").cur.cents - period(s, "day").prev.cents })).filter((x) => Math.sign(x.d) === dir).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0] : undefined;
  const item = products.map((p) => ({ p, d: p.dayCents - p.lwCents })).filter((x) => Math.sign(x.d) === dir).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
  const what = dir > 0 ? "rise" : "drop";
  if (store && item) return ` Most of the ${what} was at ${store.s.name} (${signed(store.d)}); ${item.p.name} ${dir > 0 ? "gained" : "lost"} most (${signed(item.d)} ex VAT).`;
  if (store) return ` Most of the ${what} was at ${store.s.name} (${signed(store.d)}).`;
  if (item) return ` ${item.p.name} ${dir > 0 ? "gained" : "lost"} most (${signed(item.d)} ex VAT).`;
  return "";
}

/** "R4,300 from 6 sales" */
const took = (m: Period["cur"]) => `${rand(m.cents)} from ${plural(m.sales, "sale")}`;
/** The member share honestly: a percentage on 10 or more sales, a count below that. */
const memberShare = (m: Period["cur"]) => (m.sales >= 10 ? `${m.memberPct}% of sales with a member's card` : `${Math.round((m.memberPct * m.sales) / 100)} of ${plural(m.sales, "sale")} with a member's card`);

export type LeadInput = { day: string; all: Scope; stores: Scope[]; wholesale: Scope; facts: Facts };

/**
 * What changed and why, for the cover and the email: the day, the month, items, members and wholesale. A comparison is
 * only made against a full earlier period with enough sales; otherwise the figures stand on their own.
 */
export function leadInsights({ day, all, stores, wholesale, facts: f }: LeadInput): Insight[] {
  const out: Insight[] = [];
  const d = period(all, "day"), w = period(all, "week"), m = period(all, "mtd");
  const young = tradingDays(all, day) < 7;
  // 1. The day.
  if (!d.cur.sales && !d.prev.sales) out.push({ head: `No retail sales on ${dayName(day)}`, text: "" });
  else if (d.changePct !== null) {
    const delta = d.cur.cents - d.prev.cents;
    out.push({ head: `Sales ${move(d.changePct)} on last ${weekday(day)}`, text: `${took(d.cur)}, against ${took(d.prev)}.${dayWhy(stores, f.products, delta)}` });
  } else {
    const byStore = stores.filter((s) => period(s, "day").cur.sales).map((s) => `${s.name} ${rand(period(s, "day").cur.cents)}`);
    const split = byStore.length > 1 ? ` ${byStore.slice(0, 4).join(", ")}.` : "";
    const lw = d.prev.sales ? ` A week earlier: ${took(d.prev)}.` : "";
    out.push({ head: `${took(d.cur)} on ${dayName(day)}`, text: `Average basket ${rand(d.cur.basketCents)}.${split}${lw}`.trim() });
  }
  // 2. The month so far, the week and gross margin.
  if (m.cur.sales) {
    const since = all.first && all.first > `${day.slice(0, 8)}01` ? ` since trading began on ${shortDay(all.first)}` : "";
    out.push({
      head: m.changePct === null ? `${m.label}: ${rand(m.cur.cents)}${since}` : `${m.label}: ${rand(m.cur.cents)}, ${move(m.changePct)} on the same days last month`,
      text: `Gross margin ${m.cur.marginPct}%, ${rand(m.cur.profitCents)} gross profit ex VAT.${w.changePct === null ? "" : ` The last 7 days are ${move(w.changePct)} on the 7 before.`}`,
    });
  }
  // 3. Items: the best seller, then the biggest riser and faller when there is a full week before to compare with.
  const top = f.products[0];
  if (top && top.cents > 0) {
    const tm = marginOf(top.cents, top.costCents);
    const span = young && all.first ? `since ${shortDay(all.first)}` : "in 7 days";
    out.push({ head: `Best seller: ${top.name}`, text: `${plural(top.units, "unit")} for ${rand(top.cents)} ex VAT ${span}${tm === null ? "" : `, ${tm}% margin`}.` });
    const mv = w.changePct === null ? { up: [], down: [] } : movers(f.products, 1);
    if (mv.up[0] || mv.down[0]) out.push({ head: "Biggest movers on the week before", text: [mv.up[0] && `${mv.up[0].name} rose most (${signed(mv.up[0].cents - mv.up[0].prevCents)}).`, mv.down[0] && `${mv.down[0].name} fell most (${signed(mv.down[0].cents - mv.down[0].prevCents)}).`].filter(Boolean).join(" ") });
  }
  // 4. Members and click and collect.
  const o = f.online, mb = f.members;
  // A young network counts members since it began trading, and compares with no week before it.
  const sinceStart = young && all.first ? mb.joined.filter((j) => j.day >= all.first!).reduce((n, j) => n + j.n, 0) : 0;
  const joins = young && all.first
    ? `${plural(mb.newDay, "member")} joined on the day, ${sinceStart.toLocaleString("en-US")} since ${shortDay(all.first)}.`
    : `${plural(mb.newDay, "member")} joined on the day, ${mb.new7.toLocaleString("en-US")} in 7 days${mb.newPrev7 ? ` against ${mb.newPrev7.toLocaleString("en-US")} the 7 before` : ""}.`;
  out.push(d.cur.sales ? { head: memberShare(d.cur), text: joins } : { head: `${plural(mb.newDay, "new member")}`, text: `${mb.total.toLocaleString("en-US")} in all.` });
  if (o.placed || o.waiting || o.collected) out.push({ head: `${plural(o.placed, "click and collect order")} placed`, text: `${o.collected} collected and ${o.waiting} waiting.` });
  // 5. Wholesale, when there is any.
  const wd = period(wholesale, "day"), wm = period(wholesale, "mtd"), t = f.trade;
  if (wd.cur.cents || wm.cur.cents || t.waiting || t.orders) {
    out.push({
      head: wd.cur.cents ? `Wholesale ${rand(wd.cur.cents)} on the day${wd.changePct === null ? "" : `, ${move(wd.changePct)} on a week earlier`}` : `Wholesale ${rand(wm.cur.cents)} this month`,
      text: [wd.cur.cents ? `${rand(wm.cur.cents)} this month.` : "", t.orders ? `${plural(t.orders, "order")} placed (${rand(t.ordersCents)}).` : "", t.waiting ? `${plural(t.waiting, "order")} waiting to ship (${rand(t.waitingCents)}).` : ""].filter(Boolean).join(" "),
    });
  }
  return out;
}

/**
 * What needs someone today, from the same figures the report prints, most serious first: cash short, loss alerts,
 * expired stock, sellers out of stock, money overdue, late orders, low cover, stock expiring; `base` adds the tills and
 * shifts (src/lib/daily-report.ts), each with its own rank. Empty only when every one of them is clear.
 */
export function attentionInsights(f: Facts, base: Insight[] = []): Insight[] {
  const out: Insight[] = [...base];
  const short = f.exceptions.filter((x) => x.cashVarianceCents < 0).sort((a, b) => a.cashVarianceCents - b.cashVarianceCents);
  if (short.length) {
    const shifts = sum(f.exceptions, (x) => x.shifts), shortShifts = sum(f.exceptions, (x) => x.shortShifts);
    out.push({ rank: 1, head: `Cash short by ${rand(-sum(short, (x) => x.cashVarianceCents))} at cash-up`, text: `${shortShifts} of ${plural(shifts, "shift")} counted short; most at ${short[0].store} (${signed(short[0].cashVarianceCents)}).` });
  }
  const open = sum(f.alerts, (a) => a.open);
  if (open) {
    const g = [...f.alerts].sort((a, b) => b.open - a.open)[0];
    const fresh = sum(f.alerts, (a) => a.newDay);
    out.push({ rank: 2, head: `${plural(open, "loss alert")} open, ${rand(sum(f.alerts, (a) => a.cents))} at risk`, text: `${fresh ? `${fresh} new on the day; m` : "M"}ost are ${g.label.toLowerCase()} (${g.open}). Work through them in HQ.` });
  }
  const s = f.stock;
  if (s.expiredCents > 0) out.push({ rank: 4, head: `${rand(s.expiredCents)} of expired stock still on hand`, text: "Take it off sale and write it off." });
  if (s.outCount) out.push({ rank: 5, head: `${plural(s.outCount, "selling item")} out of stock`, text: `${s.out[0] ? `Most missed: ${s.out[0].name} at ${s.out[0].store} (${s.out[0].sold14} sold in 14 days). ` : ""}Order them in.` });
  const t = f.trade;
  if (t.overdueCents > 0) out.push({ rank: 5, head: `${rand(t.overdueCents)} overdue on wholesale accounts`, text: `${plural(t.overdueAccounts, "account")}${t.overdue60Cents ? `; ${rand(t.overdue60Cents)} is more than 30 days late` : ""}.` });
  if (t.unpaid) out.push({ rank: 7, head: `${plural(t.unpaid, "wholesale pro forma")} unpaid`, text: `${rand(t.unpaidCents)} waiting for payment before the orders ship.` });
  if (f.online.late) out.push({ rank: 6, head: `${plural(f.online.late, "click and collect order")} past the pick-up time`, text: `${f.online.waiting} waiting in all. Call the member or cancel.` });
  if (s.lowCoverCount) {
    const lo = s.lowCover[0];
    out.push({ rank: 7, head: `${plural(s.lowCoverCount, "selling item")} under ${LOW_COVER_DAYS} days of stock`, text: lo ? `Fastest: ${lo.name} at ${lo.store}, ${lo.onHand} left at ${perDay(lo.sold14)} a day.` : "" });
  }
  if (s.expiringCents > 0) {
    const e = s.expiring.find((x) => !x.expired);
    out.push({ rank: 8, head: `${rand(s.expiringCents)} of stock expires within 60 days`, text: e ? `The most: ${e.name} at ${e.store} (${rand(e.valueCents)}, ${shortDay(e.expires)}).` : "" });
  }
  return out.map((x, i) => ({ x, i })).sort((a, b) => (a.x.rank ?? 5) - (b.x.rank ?? 5) || a.i - b.i).map((a) => a.x);
}

export type StoreInput = { day: string; store: Scope; all: Scope; stores: number; products: ProductStat[]; risks?: { low: StockRisk[]; out: StockRisk[] }; exceptions?: StoreExceptions; online?: { waiting: number; late: number } };

/** Up to five points for a store: its day and why, its week or month, how it compares, stock and exceptions. `stores`: how many trade. */
export function storeInsights({ day, store: s, all, stores, products, risks, exceptions: x, online }: StoreInput): Insight[] {
  const out: Insight[] = [];
  const d = period(s, "day"), w = period(s, "week"), m = period(s, "mtd");
  if (d.changePct !== null) out.push({ figures: true, head: `${d.changePct === 0 ? "Level with" : `${d.changePct > 0 ? "Up" : "Down"} ${Math.abs(d.changePct)}% on`} last ${weekday(day)}`, text: `${took(d.cur)}, against ${took(d.prev)}.${dayWhy([], products, d.cur.cents - d.prev.cents)}` });
  else if (d.cur.sales) out.push({ figures: true, head: `${took(d.cur)} on ${dayName(day)}`, text: d.prev.sales ? `A week earlier: ${took(d.prev)}.` : `Average basket ${rand(d.cur.basketCents)}.` });
  else out.push({ figures: true, head: `No sales on ${dayName(day)}`, text: "" });
  if (tradingDays(s, day) < 7 && s.first) out.push({ figures: true, head: `${rand(m.cur.cents)} since ${shortDay(s.first)}`, text: `${plural(m.cur.sales, "sale")}, average basket ${rand(m.cur.basketCents)}.` });
  else if (w.cur.sales) out.push({ figures: true, head: `Last 7 days ${rand(w.cur.cents)}${w.changePct === null ? "" : `, ${move(w.changePct)}`}`, text: `${m.label} ${rand(m.cur.cents)}${m.changePct === null ? "" : `, ${move(m.changePct)} on the same days last month`}.` });
  const nw = period(all, "week").cur;
  if (stores > 1 && w.cur.sales >= 10 && nw.sales) out.push({ head: `Basket ${rand(w.cur.basketCents)} against ${rand(nw.basketCents)} for the network`, text: `${w.cur.memberPct}% with a member's card (network ${nw.memberPct}%); margin ${w.cur.marginPct}% (network ${nw.marginPct}%).` });
  if (risks && (risks.low.length || risks.out.length)) {
    const lo = risks.low[0], ou = risks.out[0];
    out.push(lo
      ? { head: `${plural(risks.low.length, "item")} under ${LOW_COVER_DAYS} days of stock`, text: `First: ${lo.name}, ${lo.onHand} left.${ou ? ` ${risks.out.length} more out but still selling.` : ""}` }
      : { head: `${plural(risks.out.length, "selling item")} out of stock`, text: `First: ${ou!.name} (${ou!.sold14} sold in 14 days).` });
  }
  const ex = [x?.refunds && `${plural(x.refunds, "refund")} (${rand(Math.abs(x.refundCents))})`, x?.cashVarianceCents && `cash-up ${x.cashVarianceCents < 0 ? "short" : "over"} by ${rand(Math.abs(x.cashVarianceCents))}`, x?.alertsOpen && `${plural(x.alertsOpen, "open loss alert")}`, online?.waiting && `${online.waiting} click and collect waiting`].filter(Boolean) as string[];
  if (ex.length) out.push({ head: "On the day", text: `${ex.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()) });
  return out.slice(0, 5);
}
