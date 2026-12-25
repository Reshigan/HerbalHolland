// The one morning email's words (pure): what yesterday's trading says, then sales, the app, stock and members.
import { membershipDigestText, type Digest } from "./membership-digest";
import { zar } from "./money";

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

const pct = (a: number, b: number) => Math.round(((a - b) / b) * 100);

/** What the numbers mean, most pressing first. Each line names the store and what to do about it. */
export function insights(r: DailyReport): string[] {
  const out: string[] = [];
  for (const s of r.stores) {
    if (!s.sales && s.tillSeen) out.push(`${s.name}: the till was online but no sale went through it. If the shop traded, sales were taken outside the system, so stock, rewards and this report are all missing them.`);
    else if (!s.sales) out.push(`${s.name}: no sales, and its till was not online all day.`);
    if (s.shiftOpenSince) out.push(`${s.name}: the shift opened on ${s.shiftOpenSince} was never cashed up. Close it and count the cash, then open a new shift each day.`);
    if (s.sales && s.lastWeekCents) {
      const d = pct(s.totalCents, s.lastWeekCents);
      if (Math.abs(d) >= 10) out.push(`${s.name}: sales were ${Math.abs(d)}% ${d > 0 ? "up" : "down"} on the same day last week (${zar(s.totalCents)} against ${zar(s.lastWeekCents)}).`);
    }
    if (s.sales >= 5 && s.memberSales / s.sales < 0.5) out.push(`${s.name}: only ${s.memberSales} of ${s.sales} sales had a member's card on them. Ask for the card at every sale.`);
    if (s.sales && s.refunds / s.sales >= 0.1) out.push(`${s.name}: ${s.refunds} refunds against ${s.sales} sales. Have a look at why.`);
    if (s.ranged && s.outOfStock / s.ranged >= 0.2) out.push(`${s.name}: ${s.outOfStock} of ${s.ranged} items on its list have no stock, so members cannot see or order them.`);
  }
  if (r.appMembers && !r.orders) out.push(`${r.appMembers} ${r.appMembers === 1 ? "member" : "members"} opened the app and nobody ordered. Tell members that click and collect is open, in store and by message.`);
  if (r.ordersWaiting) out.push(`${r.ordersWaiting} click and collect ${r.ordersWaiting === 1 ? "order is" : "orders are"} waiting to be collected.`);
  const m = r.members;
  if (m.total && m.verified / m.total < 0.5) out.push(`${m.total - m.verified} of ${m.total} members have not shown an ID yet. Check it at their next visit.`);
  if (r.top[0]) out.push(`Best seller: ${r.top[0].name}, ${r.top[0].qty} sold for ${zar(r.top[0].totalCents)}.`);
  return out;
}

export function dailyReportText(r: DailyReport) {
  const total = r.stores.reduce((n, s) => n + s.totalCents, 0);
  const sales = r.stores.reduce((n, s) => n + s.sales, 0);
  const points = insights(r);
  const subject = `Herbal Holland daily report, ${r.day}: ${sales ? `${zar(total)} in ${sales} ${sales === 1 ? "sale" : "sales"}` : "no sales recorded"}, ${r.members.newCount ? `+${r.members.newCount}` : "no new"} members`;
  const lines = [
    `Daily report for ${r.day}`,
    "",
    "What it says:",
    ...(points.length ? points.map((p) => `  - ${p}`) : ["  Nothing needs attention."]),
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
  return { subject, points, text: lines.join("\n") };
}
