// The daily report's facts beyond the sales rollups (products, stock, click & collect, wholesale, exceptions, members),
// and what they say in plain sentences with numbers: what changed and why first, then products, members and the app,
// wholesale, stock and exceptions. Pure: the figures are gathered in src/server/membership-digest.ts. Nothing here is a
// target or a forecast; every sentence is a comparison of stored figures. Counts only for members, never a name.
import { changePct, dayName, rand, shiftDay, type Period, type Scope } from "./daily-analytics";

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
const signedPct = (p: number) => `${p < 0 ? "−" : "+"}${Math.abs(p)}%`;
const signed = (cents: number) => `${cents < 0 ? "−" : "+"}${rand(Math.abs(cents))}`;
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const period = (s: Scope, k: Period["key"]) => s.periods.find((p) => p.key === k)!;
const upDown = (p: number | null) => (p === null ? "" : p === 0 ? "level with" : `${p > 0 ? "up" : "down"} ${Math.abs(p)}% on`);

/** The items that gained and lost the most against the period before (rand, ex VAT), `n` each way. */
export function movers<T extends { cents: number; prevCents: number }>(items: T[], n = 5) {
  const d = (x: T) => x.cents - x.prevCents;
  return {
    up: items.filter((x) => d(x) > 0).sort((a, b) => d(b) - d(a)).slice(0, n),
    down: items.filter((x) => d(x) < 0).sort((a, b) => d(a) - d(b)).slice(0, n),
  };
}

/** Why a day moved: the stores and the items whose change on the same weekday last week was largest, in its direction. */
function dayWhy(stores: Scope[], products: ProductStat[], totalDelta: number) {
  const parts: string[] = [];
  if (stores.length > 1 && totalDelta) {
    const dir = Math.sign(totalDelta);
    const moved = stores.map((s) => ({ s, d: period(s, "day").cur.cents - period(s, "day").prev.cents })).filter((x) => Math.sign(x.d) === dir).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 3);
    if (moved.length) {
      const share = Math.round((moved.reduce((n, x) => n + x.d, 0) / totalDelta) * 100);
      parts.push(`${list(moved.map((x) => `${x.s.name} (${signed(x.d)})`))} ${moved.length === 1 ? "accounts" : "account"} for ${Math.min(share, 100)}% of the ${dir > 0 ? "rise" : "drop"}`);
    }
  }
  const byDay = products.map((p) => ({ p, d: p.dayCents - p.lwCents })).filter((x) => x.d);
  const up = byDay.filter((x) => x.d > 0).sort((a, b) => b.d - a.d)[0];
  const down = byDay.filter((x) => x.d < 0).sort((a, b) => a.d - b.d)[0];
  const item = (x: { p: ProductStat; d: number }) => `${x.p.name} (${signed(x.d)} ex VAT, ${x.p.dayUnits} sold against ${x.p.lwUnits})`;
  const lead = totalDelta >= 0 ? up : down, other = totalDelta >= 0 ? down : up;
  if (lead) parts.push(`${parts.length ? "by" : "By"} item, ${item(lead)} moved most${other ? ` and ${item(other)} most the other way` : ""}`);
  return parts.length ? ` ${parts.join("; ")}.` : "";
}

/** Busier or bigger baskets: which of the two moved a change between two periods. */
function volumeOrBasket(p: Period) {
  const n = changePct(p.cur.sales, p.prev.sales), b = changePct(p.cur.basketCents, p.prev.basketCents);
  if (n === null || b === null || (Math.abs(n) < 3 && Math.abs(b) < 3)) return "";
  const what = Math.abs(n) >= Math.abs(b) ? (n > 0 ? "more sales" : "fewer sales") : b > 0 ? "bigger baskets" : "smaller baskets";
  return ` It came from ${what}: ${p.cur.sales.toLocaleString("en-US")} sales at ${rand(p.cur.basketCents)} on average, against ${p.prev.sales.toLocaleString("en-US")} at ${rand(p.prev.basketCents)}.`;
}

export type LeadInput = { day: string; all: Scope; stores: Scope[]; wholesale: Scope; facts: Facts };

/** The 5–8 sharpest sentences for the cover and the email, most useful first. Each one leaves out what the data cannot say. */
export function leadInsights({ day, all, stores, wholesale, facts: f }: LeadInput): string[] {
  const out: string[] = [];
  const d = period(all, "day");
  // 1. The day against the same weekday last week, and who moved it.
  if (d.cur.sales || d.prev.sales) {
    const delta = d.cur.cents - d.prev.cents;
    const head = d.changePct === null
      ? `Retail sales on ${dayName(day)} were ${rand(d.cur.cents)} from ${plural(d.cur.sales, "sale")}.`
      : `Retail sales on ${dayName(day)} were ${rand(d.cur.cents)}, ${upDown(d.changePct)} ${dayName(shiftDay(day, -7))} (${signed(delta)}).`;
    out.push(head + (d.changePct === null ? "" : volumeOrBasket(d) + dayWhy(stores, f.products, delta)));
  } else out.push(`No retail sales were recorded on ${dayName(day)}.`);
  // 2. The month so far and the week, with gross margin.
  const m = period(all, "mtd"), w = period(all, "week");
  if (m.cur.sales) {
    const mm = m.changePct === null ? `${m.label} stands at ${rand(m.cur.cents)}` : `${m.label} stands at ${rand(m.cur.cents)}, ${upDown(m.changePct)} ${m.against} (${rand(m.prev.cents)})`;
    const ww = w.changePct === null ? "" : `; the last 7 days are ${upDown(w.changePct)} the 7 before`;
    const gm = `Gross margin was ${d.cur.marginPct}% on the day (${d.prev.marginPct}% a week earlier) and ${m.cur.marginPct}% for the month, ${rand(m.cur.profitCents)} gross profit ex VAT.`;
    out.push(`${mm}${ww}. ${gm}`);
  }
  // 3. Products: the week's best seller, and the biggest movers.
  const top = f.products[0];
  if (top && top.cents > 0) {
    const mv = movers(f.products, 1);
    const tm = marginOf(top.cents, top.costCents);
    const bits = [`Best seller over 7 days: ${top.name}, ${plural(top.units, "unit")} for ${rand(top.cents)} ex VAT${tm === null ? "" : ` at ${tm}% margin`}.`];
    if (mv.up[0]) bits.push(`Biggest riser ${mv.up[0].name} (${signed(mv.up[0].cents - mv.up[0].prevCents)}${mv.up[0].prevCents ? `, ${signedPct(changePct(mv.up[0].cents, mv.up[0].prevCents)!)}` : ", new"})`);
    if (mv.down[0]) bits.push(`${mv.up[0] ? "biggest faller" : "Biggest faller"} ${mv.down[0].name} (${signed(mv.down[0].cents - mv.down[0].prevCents)}, ${signedPct(changePct(mv.down[0].cents, mv.down[0].prevCents)!)})`);
    out.push(bits.length > 1 ? `${bits[0]} ${bits.slice(1).join("; ")}.` : bits[0]);
  }
  // 4. Members and click & collect.
  const o = f.online, mb = f.members;
  const memberBits: string[] = [];
  if (d.cur.sales) memberBits.push(`${d.cur.memberPct}% of sales had a member's card`);
  memberBits.push(`${plural(mb.newDay, "member")} joined (${mb.new7.toLocaleString("en-US")} in 7 days against ${mb.newPrev7.toLocaleString("en-US")} the week before)`);
  const cc = o.placed || o.waiting ? ` Click and collect: ${o.placed} placed for ${rand(o.placedCents)}, ${o.collected} collected, ${o.waiting} waiting${o.late ? `, ${o.late} past the pick-up time` : ""}.` : "";
  out.push(`${memberBits.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()) + cc);
  // 5. Wholesale.
  const wd = period(wholesale, "day"), t = f.trade;
  if (wd.cur.cents || wd.prev.cents || t.waiting || t.owedCents) {
    const bits = [`Wholesale invoiced ${rand(wd.cur.cents)} on the day${wd.changePct === null ? "" : ` (${upDown(wd.changePct)} a week earlier)`} and ${rand(period(wholesale, "mtd").cur.cents)} this month`];
    if (t.waiting) bits.push(`${plural(t.waiting, "order")} worth ${rand(t.waitingCents)} waiting to ship or be collected`);
    if (t.overdueCents > 0) bits.push(`${rand(t.overdueCents)} overdue on ${plural(t.overdueAccounts, "account")}`);
    else if (t.dueSoonCents > 0) bits.push(`${rand(t.dueSoonCents)} falls due within 7 days`);
    out.push(`${bits.join("; ")}.`);
  }
  // 6. Stock.
  const s = f.stock;
  if (s.lowCoverCount || s.outCount || s.expiringCents || s.expiredCents) {
    const bits: string[] = [];
    const lo = s.lowCover[0];
    if (lo) bits.push(`${plural(s.lowCoverCount, "item")} at stores ${s.lowCoverCount === 1 ? "has" : "have"} under ${LOW_COVER_DAYS} days of stock at the current rate, led by ${lo.name} at ${lo.store} (${lo.onHand} left, selling ${perDay(lo.sold14)} a day)`);
    const ou = s.out[0];
    if (ou) bits.push(`${plural(s.outCount, "item")} that sold in the last 14 days ${s.outCount === 1 ? "is" : "are"} out of stock, such as ${ou.name} at ${ou.store} (${ou.sold14} sold)`);
    if (s.expiredCents > 0) bits.push(`${rand(s.expiredCents)} of stock (at cost) is past its expiry date`);
    if (s.expiringCents > 0) bits.push(`${rand(s.expiringCents)} expires within 60 days`);
    out.push(`${bits.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()));
  }
  // 7. Exceptions: counts and rand, never who.
  const ex = f.exceptions.reduce((a, x) => ({ refunds: a.refunds + x.refunds, refundCents: a.refundCents + x.refundCents, cash: a.cash + x.cashVarianceCents, short: a.short + x.shortShifts }), { refunds: 0, refundCents: 0, cash: 0, short: 0 });
  const newAlerts = f.alerts.reduce((n, a) => n + a.newDay, 0), openAlerts = f.alerts.reduce((n, a) => n + a.open, 0), atRisk = f.alerts.reduce((n, a) => n + a.cents, 0);
  if (ex.refunds || d.cur.discountCents || ex.cash || openAlerts) {
    const bits: string[] = [];
    if (ex.refunds) bits.push(`${plural(ex.refunds, "refund")} for ${rand(Math.abs(ex.refundCents))}`);
    if (d.cur.discountCents) bits.push(`${rand(d.cur.discountCents)} in discounts (${d.cur.cents ? ((d.cur.discountCents / d.cur.cents) * 100).toFixed(1) : "0"}% of sales)`);
    if (ex.cash) bits.push(`cash-ups ${ex.cash < 0 ? "short" : "over"} by ${rand(Math.abs(ex.cash))} in total${ex.short ? ` (${plural(ex.short, "shift")} short)` : ""}`);
    if (openAlerts) bits.push(`${plural(newAlerts, "new loss alert")}, ${openAlerts} open with ${rand(atRisk)} at risk`);
    out.push(`Exceptions: ${bits.join("; ")}.`);
  }
  return out.slice(0, 8);
}

export type StoreInput = { day: string; store: Scope; all: Scope; products: ProductStat[]; risks?: { low: StockRisk[]; out: StockRisk[] }; exceptions?: StoreExceptions; online?: { waiting: number; late: number } };

/** Three to five sentences for a store's own page: its day and why, its week, how it compares, stock and exceptions. */
export function storeInsights({ day, store: s, all, products, risks, exceptions: x, online }: StoreInput): string[] {
  const out: string[] = [];
  const d = period(s, "day"), w = period(s, "week"), m = period(s, "mtd");
  if (d.changePct !== null && (d.cur.sales || d.prev.sales)) out.push(`${dayName(day)}: ${rand(d.cur.cents)}, ${upDown(d.changePct)} the same day last week (${signed(d.cur.cents - d.prev.cents)}).${volumeOrBasket(d)}${dayWhy([], products, d.cur.cents - d.prev.cents)}`);
  else if (d.cur.sales) out.push(`${dayName(day)}: ${rand(d.cur.cents)} from ${plural(d.cur.sales, "sale")}.`);
  if (w.changePct !== null || m.changePct !== null) out.push(`The last 7 days took ${rand(w.cur.cents)}${w.changePct === null ? "" : `, ${upDown(w.changePct)} the 7 before`}; ${m.label.toLowerCase().replace(/^\w/, (c) => c.toUpperCase())} is ${rand(m.cur.cents)}${m.changePct === null ? "" : `, ${upDown(m.changePct)} ${m.against}`}.`);
  const nw = period(all, "week").cur;
  if (w.cur.sales && nw.sales) {
    const b = changePct(w.cur.basketCents, nw.basketCents) ?? 0;
    out.push(`Over 7 days the average basket was ${rand(w.cur.basketCents)} (${b === 0 ? "the same as" : `${Math.abs(b)}% ${b > 0 ? "above" : "below"}`} the network's ${rand(nw.basketCents)}), ${w.cur.memberPct}% of sales had a member's card (network ${nw.memberPct}%) and gross margin was ${w.cur.marginPct}% (network ${nw.marginPct}%).`);
  }
  if (risks && (risks.low.length || risks.out.length)) {
    const bits: string[] = [];
    if (risks.low[0]) bits.push(`${plural(risks.low.length, "selling item")} under ${LOW_COVER_DAYS} days of stock, first ${risks.low[0].name} (${risks.low[0].onHand} left, ${coverDays(risks.low[0].onHand, risks.low[0].sold14)} days)`);
    if (risks.out[0]) bits.push(`${plural(risks.out.length, "item")} out of stock that sold in the last 14 days, first ${risks.out[0].name} (${risks.out[0].sold14} sold)`);
    out.push(`Stock: ${bits.join("; ")}.`);
  }
  const ex: string[] = [];
  if (x?.refunds) ex.push(`${plural(x.refunds, "refund")} (${rand(Math.abs(x.refundCents))})`);
  if (x?.cashVarianceCents) ex.push(`cash-ups ${x.cashVarianceCents < 0 ? "short" : "over"} by ${rand(Math.abs(x.cashVarianceCents))}`);
  if (x?.alertsOpen) ex.push(`${plural(x.alertsOpen, "open loss alert")} (${rand(x.alertCents)} at risk)`);
  if (online?.waiting) ex.push(`${online.waiting} click and collect ${online.waiting === 1 ? "order" : "orders"} waiting${online.late ? `, ${online.late} late` : ""}`);
  if (ex.length) out.push(`On the day: ${ex.join("; ")}.`);
  return out.slice(0, 5);
}
