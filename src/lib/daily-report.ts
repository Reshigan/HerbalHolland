// The one morning email's words (pure): the tills and shifts that need attention after yesterday's trading, then sales,
// the app, stock and members.
import { membershipDigestText, type Digest } from "./membership-digest";
import { zar } from "./money";
import type { Insight } from "./daily-insights";

export type StoreDay = {
  name: string;
  sales: number;
  totalCents: number;
  memberSales: number; // sales with a member's card on them
  refunds: number;
  lastWeekCents: number; // the same weekday a week earlier
  tillSeen: boolean; // a till of this store was online yesterday
  shiftOpenSince: string | null; // a shift opened before yesterday and never cashed up
  outOfStock: number; // items on the store's list with nothing on hand
  ranged: number;
};
export type DailyReport = {
  day: string; // the day reported on
  stores: StoreDay[];
  top: { name: string; qty: number; totalCents: number }[];
  appMembers: number; // members who opened the app or shop yesterday
  orders: number; // click and collect orders placed yesterday
  ordersWaiting: number; // placed and not yet collected, now
  members: Digest;
};

/** Names, at most six, then how many more: a list stays readable at 1,000 stores. */
const names = (xs: string[]) => (xs.length <= 6 ? xs.join(", ") : `${xs.slice(0, 6).join(", ")} and ${xs.length - 6} more`);

/** What needs someone's attention at the tills and shifts today, one point per kind of problem with the stores it applies to. Ranked with the rest in attentionInsights (src/lib/daily-insights.ts). */
export function insights(r: DailyReport): Insight[] {
  const out: Insight[] = [];
  const where = (test: (s: StoreDay) => boolean, say: (s: StoreDay) => string = (s) => s.name) => r.stores.filter(test).map(say);
  const silent = where((s) => !s.sales && s.tillSeen);
  if (silent.length) out.push({ rank: 3, head: `Till online, no sales: ${names(silent)}`, text: "If the shop traded, those sales were taken outside the system, so stock, rewards and this report miss them." });
  const dark = where((s) => !s.sales && !s.tillSeen);
  if (dark.length) out.push({ rank: 3, head: `No sales and the till offline all day: ${names(dark)}`, text: "" });
  const open = where((s) => !!s.shiftOpenSince, (s) => `${s.name} (opened ${s.shiftOpenSince})`);
  if (open.length) out.push({ rank: 3, head: `Shifts never cashed up: ${names(open)}`, text: "Close each one and count the cash, then open a new shift each day." });
  const refunds = where((s) => !!s.sales && s.refunds / s.sales >= 0.1, (s) => `${s.name} (${s.refunds} against ${s.sales} sales)`);
  if (refunds.length) out.push({ rank: 4, head: `Refunds at one in ten sales or more: ${names(refunds)}`, text: "Have a look at why." });
  const empty = where((s) => !!s.ranged && s.outOfStock / s.ranged >= 0.2, (s) => `${s.name} (${s.outOfStock} of ${s.ranged})`);
  if (empty.length) out.push({ rank: 6, head: `A fifth or more of the range has no stock: ${names(empty)}`, text: "Members cannot see or order those items." });
  const cards = where((s) => s.sales >= 5 && s.memberSales / s.sales < 0.5, (s) => `${s.name} (${s.memberSales} of ${s.sales})`);
  if (cards.length) out.push({ rank: 8, head: `Fewer than half the sales had a member's card: ${names(cards)}`, text: "Ask for the card at every sale." });
  if (r.appMembers && !r.orders) out.push({ rank: 9, head: `${r.appMembers} ${r.appMembers === 1 ? "member" : "members"} opened the app and nobody ordered`, text: "Tell members that click and collect is open, in store and by message." });
  const m = r.members;
  if (m.total && m.verified / m.total < 0.5) out.push({ rank: 9, head: `${m.total - m.verified} of ${m.total} members have not shown an ID`, text: "Check it at their next visit." });
  return out;
}

export function dailyReportText(r: DailyReport) {
  const points = insights(r);
  const lines = [
    `Daily report for ${r.day}`,
    "",
    "Sales at the till:",
    ...r.stores.map((s) => `  ${s.name}: ${zar(s.totalCents)} in ${s.sales} ${s.sales === 1 ? "sale" : "sales"}${s.sales ? `, average ${zar(Math.round(s.totalCents / s.sales))}, ${s.memberSales} with a member's card` : ""}${s.refunds ? `, ${s.refunds} refunded` : ""}`),
    ...(r.top.length ? ["", "Best sellers:", ...r.top.map((t) => `  ${t.name}: ${t.qty} sold, ${zar(t.totalCents)}`)] : []),
    "",
    "App and click and collect:",
    `  Members who opened the app: ${r.appMembers}`,
    `  Orders placed: ${r.orders}`,
    `  Orders waiting to be collected now: ${r.ordersWaiting}`,
    "",
    "Stock:",
    ...r.stores.map((s) => `  ${s.name}: ${s.outOfStock} of ${s.ranged} items have no stock`),
    "",
    membershipDigestText(r.members).text,
  ];
  return { points, day: r.day, text: lines.join("\n") };
}
