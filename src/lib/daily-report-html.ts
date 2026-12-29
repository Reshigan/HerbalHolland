// The daily report as a document (pure): the printed PDF's A4 pages and the email's body, as HTML with inline SVG.
// Every page is exactly A4: fixed blocks at their natural height and one chart that takes the rest, so no page is half
// empty and none spills onto the next. Pages: the day, the network, items, a page per store, wholesale, stock, then
// exceptions and members. Colours are the brand's (globals.css); figures are tabular.
import type { Period, Scope } from "./daily-analytics";
import { shortDay } from "./daily-analytics";
import { coverDays, marginOf, movers, perDay, type Facts, type ProductStat, type StockRisk } from "./daily-insights";

export type ReportDoc = {
  day: string; // YYYY-MM-DD, the day reported on
  dayLabel: string;
  all: Scope;
  stores: Scope[]; // the stores with a page of their own, the largest first
  moreStores: number; // stores left out of the per-store pages
  wholesale: Scope; // trade sales, all agents and direct orders together
  agents: Scope[]; // per sales agent (the account's agent), then the accounts without one
  together: Scope; // retail and wholesale
  heat: Record<string, number[][]>; // scope id → [weekday Mon..Sun][hour 0..23] sales count, the last 28 days
  lead: string[]; // what changed and why, most useful first
  attention: string[]; // what needs someone today
  storeNotes: Record<string, string[]>; // store id → its own sentences
  facts: Facts;
  fontBase: string | null; // where the brand fonts are served from
};

const C = { ink: "#0c0a09", text: "#2f2824", muted: "#6b5f57", line: "#ddd5cc", soft: "#ece5dd", page: "#fbf7f3", brand: "#f5913c", bar: "#d9621f", light: "#edb48d", up: "#1d7a3c", down: "#b32f2f", prev: "#c9bfb5" };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const R = (cents: number) => `${cents < 0 ? "−" : ""}R${Math.round(Math.abs(cents) / 100).toLocaleString("en-US")}`;
const Rk = (cents: number) => (Math.abs(cents) >= 100_000_000 ? `R${(cents / 100_000_000).toFixed(1).replace(".0", "")}m` : Math.abs(cents) >= 1_000_000 ? `R${Math.round(cents / 100_000)}k` : R(cents));
const N = (n: number) => n.toLocaleString("en-US");
const pct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);
const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** A change in its colour, always with its sign (colour is never the only signal). */
const chg = (p: number | null, unit = "%", good = true) =>
  p === null ? `<span class="chg mu">new</span>` : p === 0 ? `<span class="chg mu">0${unit}</span>` : `<span class="chg" style="color:${!good ? C.muted : p > 0 ? C.up : C.down}">${p > 0 ? "+" : "−"}${Math.abs(p)}${unit}</span>`;
const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((m) => m * pow).find((m) => m >= v)!;
};
const period = (s: Scope, k: Period["key"]) => s.periods.find((p) => p.key === k)!;

/** A ruled strip of figures: label, the figure, then a line of context. */
function strip(cells: { label: string; value: string; note?: string }[]) {
  return `<div class="strip" style="grid-template-columns:repeat(${cells.length},1fr)">${cells.map((c) => `<div><div class="lab">${esc(c.label)}</div><div class="big">${c.value}</div>${c.note ? `<div class="sub">${c.note}</div>` : ""}</div>`).join("")}</div>`;
}
const periodCell = (p: Period, sub = true) => ({
  label: p.label,
  value: R(p.cur.cents),
  note: `${p.changePct === null ? `<span class="mu">no full earlier period</span>` : `${chg(p.changePct)} on ${esc(p.against)}`}${sub ? `<br>${N(p.cur.sales)} sales · basket ${R(p.cur.basketCents)}` : ""}`,
});

/**
 * Columns that fill their box (a flex child), with an optional line (the 7-day average) drawn over them. Text stays
 * HTML so a stretched chart never stretches its labels.
 */
function fillChart(items: { label: string; v: number; line?: number; mark?: boolean; show?: string }[], { key = "", axis = true, every = 1 } = {}) {
  if (!items.length) return "";
  const max = niceMax(Math.max(...items.map((i) => Math.max(i.v, i.line ?? 0))));
  const line = items.some((i) => i.line !== undefined)
    ? `<svg class="ln" viewBox="0 0 ${items.length} 100" preserveAspectRatio="none"><path d="${items.map((it, i) => `${i ? "L" : "M"}${(i + 0.5).toFixed(2)} ${(100 - ((it.line ?? 0) / max) * 100).toFixed(2)}`).join(" ")}" fill="none" stroke="${C.ink}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`
    : "";
  const grid = axis ? [1, 0.5, 0].map((f) => `<i class="gl" style="bottom:${f * 100}%"><b>${Rk(max * f)}</b></i>`).join("") : "";
  return `<div class="fc${axis ? " ax" : ""}">${key}<div class="plot">${grid}<div class="cols">${items
    .map((it) => `<div class="col">${it.show ? `<span class="cv">${it.show}</span>` : ""}<i style="height:${((Math.max(0, it.v) / max) * 100).toFixed(1)}%;background:${it.mark ? C.bar : it.line !== undefined ? C.light : C.prev}"></i></div>`)
    .join("")}</div>${line}</div><div class="xl">${items.map((it, i) => `<span>${i % every === 0 || i === items.length - 1 ? esc(it.label) : ""}</span>`).join("")}</div></div>`;
}
const dailyItems = (s: Scope) => s.daily.map((d, i) => ({ label: shortDay(d.day), v: d.cents, line: d.avg7, mark: i === s.daily.length - 1 }));
const avgKey = `<span class="key"><b></b>7-day average</span>`;
const monthItems = (s: Scope) => s.months.map((m, i) => ({ label: m.partial ? `${m.label} so far` : m.label, v: m.cents, mark: i === s.months.length - 1, show: Rk(m.cents) }));
const weekdayItems = (s: Scope) => {
  const best = s.weekday.indexOf(Math.max(...s.weekday));
  return WD.map((label, i) => ({ label, v: s.weekday[i], mark: i === best, show: Rk(s.weekday[i]) }));
};

/** The 35-day chart as a fixed picture, for the email (mail clients cannot stretch HTML columns). */
function trendSvg(s: Scope, w: number, h: number) {
  const padL = 52, padB = 22, padT = 8, iw = w - padL - 4, ih = h - padB - padT;
  const max = niceMax(Math.max(...s.daily.map((d) => Math.max(d.cents, d.avg7))));
  const step = iw / s.daily.length, bw = step * 0.68;
  const y = (v: number) => padT + ih - (v / max) * ih;
  const grid = [0, 0.5, 1].map((f) => `<line x1="${padL}" x2="${w}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="${C.line}"/><text x="${padL - 6}" y="${y(max * f) + 3}" text-anchor="end" class="axt">${Rk(max * f)}</text>`).join("");
  const bars = s.daily.map((d, i) => `<rect x="${(padL + i * step + (step - bw) / 2).toFixed(1)}" y="${y(Math.max(0, d.cents)).toFixed(1)}" width="${bw.toFixed(1)}" height="${((Math.max(0, d.cents) / max) * ih).toFixed(1)}" rx="1.5" fill="${i === s.daily.length - 1 ? C.bar : C.light}"/>`).join("");
  const line = s.daily.map((d, i) => `${i ? "L" : "M"}${(padL + i * step + step / 2).toFixed(1)} ${y(d.avg7).toFixed(1)}`).join(" ");
  const labels = s.daily.map((d, i) => (i % 7 === 6 || i === 0 ? `<text x="${(padL + i * step + step / 2).toFixed(1)}" y="${h - 5}" text-anchor="${i === s.daily.length - 1 ? "end" : "middle"}" class="axt">${shortDay(d.day)}</text>` : "")).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Daily sales, last 35 days">${grid}${bars}<path d="${line}" fill="none" stroke="${C.ink}" stroke-width="2" stroke-linejoin="round"/>${labels}</svg>`;
}

/** When the shop is busy: sales by weekday and hour, darker = more. */
function heatmap(grid: number[][] | undefined) {
  const hours = grid ? Array.from({ length: 24 }, (_, i) => i).filter((hr) => grid.some((row) => row[hr] > 0)) : [];
  if (!grid || !hours.length) return "";
  const from = hours[0], n = hours[hours.length - 1] - from + 1;
  const max = Math.max(...grid.flat());
  const cw = 300 / n, ch = 14, padL = 28;
  const cells = grid.map((row, d) => `<text x="0" y="${d * (ch + 2) + 10.5}" class="axt">${WD[d]}</text>` + Array.from({ length: n }, (_, i) => `<rect x="${(padL + i * cw).toFixed(1)}" y="${d * (ch + 2)}" width="${(cw - 2).toFixed(1)}" height="${ch}" rx="2" fill="${C.bar}" fill-opacity="${(0.06 + 0.94 * (row[from + i] / max)).toFixed(2)}"/>`).join("")).join("");
  const labels = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? `<text x="${(padL + i * cw + cw / 2).toFixed(1)}" y="${7 * (ch + 2) + 10}" text-anchor="middle" class="axt">${String(from + i).padStart(2, "0")}</text>` : "")).join("");
  return `<svg viewBox="0 0 ${padL + 300} ${7 * (ch + 2) + 14}" width="100%" role="img" aria-label="Sales by weekday and hour">${cells}${labels}</svg>`;
}

function tender(s: Scope) {
  const t = s.tender, sum = t.card + t.cash + t.other;
  if (sum <= 0) return "";
  const parts = ([["Card", t.card, C.bar], ["Cash", t.cash, C.ink], ["Other (EFT, PayShap, points, online)", t.other, C.prev]] as const).filter((p) => p[1] > 0);
  return `<div class="stack">${parts.map(([, v, col]) => `<i style="width:${((v / sum) * 100).toFixed(1)}%;background:${col}"></i>`).join("")}</div><table class="t"><tbody>${parts.map(([n, v, col]) => `<tr><td><b class="sw" style="background:${col}"></b>${n}</td><td class="r">${Math.round((v / sum) * 100)}%</td><td class="r">${R(v)}</td></tr>`).join("")}</tbody></table>`;
}

/** Rows of measures against the four periods, each with its change on the period before. */
function measures(s: Scope, trade = false) {
  const rows: [string, (m: Period["cur"]) => number, (v: number) => string, boolean, boolean][] = trade
    ? [["Invoices", (m) => m.sales, N, true, true], ["Average invoice", (m) => m.basketCents, R, true, true], ["Gross margin", (m) => m.marginPct, (v) => `${v}%`, false, true], ["Gross profit, ex VAT", (m) => m.profitCents, R, true, true], ["Credit notes", (m) => m.refunds, N, false, false]]
    : [
        ["Sales", (m) => m.sales, N, true, true],
        ["Average basket", (m) => m.basketCents, R, true, true],
        ["Items per sale", (m) => m.unitsPerSale, (v) => v.toFixed(1), true, true],
        ["With a member's card", (m) => m.memberPct, (v) => `${v}%`, false, true],
        ["Gross margin", (m) => m.marginPct, (v) => `${v}%`, false, true],
        ["Gross profit, ex VAT", (m) => m.profitCents, R, true, true],
        ["Discounts given", (m) => m.discountCents, R, true, false],
        ["Refunds", (m) => m.refunds, N, false, false],
      ];
  return `<table class="t"><thead><tr><th></th>${s.periods.map((p) => `<th class="r">${esc(p.label)}</th>`).join("")}</tr></thead><tbody>${rows
    .map(([name, get, fmt, rel, good]) => `<tr><td>${name}</td>${s.periods.map((p) => {
      const a = get(p.cur), b = get(p.prev);
      const ch = p.changePct === null ? null : rel ? pct(a, b) : a - b;
      return `<td class="r">${fmt(a)}${ch === null || ch === 0 ? "" : chg(ch, rel ? "%" : name.startsWith("Refunds") || name.startsWith("Credit") ? "" : " pts", good)}</td>`;
    }).join("")}</tr>`)
    .join("")}</tbody></table>`;
}

const tbl = (head: string[], rows: string[][], { cls = "", right = [] as number[], total }: { cls?: string; right?: number[]; total?: string[] } = {}) =>
  `<table class="t ${cls}"><thead><tr>${head.map((h, i) => `<th${right.includes(i) ? ' class="r"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${right.includes(i) ? ' class="r"' : ""}>${c}</td>`).join("")}</tr>`).join("")}${total ? `<tr class="tot">${total.map((c, i) => `<td${right.includes(i) ? ' class="r"' : ""}>${c}</td>`).join("")}</tr>` : ""}</tbody></table>`;
/** An item or store name on one line, cut with an ellipsis when it is too long for its column. */
const dash = (v: number, f: (v: number) => string) => (v ? f(v) : `<span class="mu">–</span>`);
const nm = (s: string) => `<span class="nm">${esc(s)}</span>`;
const bar = (v: number, max: number) => `<span class="bar"><i style="width:${((Math.max(0, v) / Math.max(1, max)) * 100).toFixed(0)}%"></i></span>`;
const ul = (xs: string[], cls = "ins") => `<ul class="${cls}">${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
const block = (title: string, body: string, cls = "") => (body ? `<section class="blk ${cls}"><h3>${title}</h3>${body}</section>` : "");

/** Items with their week: units, sales, margin and the change on the 7 days before. */
function itemTable(items: ProductStat[], n: number, withCategory = true) {
  if (!items.length) return "";
  const shown = [...items].sort((a, b) => b.cents - a.cents).slice(0, n);
  const max = shown[0]?.cents ?? 1;
  return tbl(["Item", ...(withCategory ? ["Category"] : []), "Units", "Sales ex VAT", "", "Margin", "On 7 days before"], shown.map((p) => [nm(p.name), ...(withCategory ? [esc(p.category)] : []), N(p.units), R(p.cents), bar(p.cents, max), `${marginOf(p.cents, p.costCents) ?? "–"}%`, chg(pct(p.cents, p.prevCents))]), { cls: "dense", right: withCategory ? [2, 3, 5, 6] : [1, 2, 4, 5] });
}
const moverTable = (xs: ProductStat[]) => (xs.length ? tbl(["Item", "Last 7 days", "Change"], xs.map((p) => [nm(p.name), R(p.cents), `${p.cents - p.prevCents > 0 ? "+" : "−"}${R(Math.abs(p.cents - p.prevCents))} ${chg(pct(p.cents, p.prevCents))}`]), { cls: "dense", right: [1, 2] }) : "");
const riskTable = (xs: StockRisk[], kind: "low" | "out", withStore = true) =>
  xs.length
    ? kind === "low"
      ? tbl(["Item", ...(withStore ? ["Store"] : []), "On hand", "A day", "Days"], xs.map((r) => [nm(r.name), ...(withStore ? [nm(r.store)] : []), N(r.onHand), String(perDay(r.sold14)), String(coverDays(r.onHand, r.sold14) ?? "–")]), { cls: "dense", right: withStore ? [2, 3, 4] : [1, 2, 3] })
      : tbl(["Item", ...(withStore ? ["Store"] : []), "Sold, 14 days"], xs.map((r) => [nm(r.name), ...(withStore ? [nm(r.store)] : []), N(r.sold14)]), { cls: "dense", right: withStore ? [2] : [1] })
    : "";

type Page = { title: string; sub?: string; body: string; cover?: boolean };

function coverPage(d: ReportDoc): Page {
  const day = period(d.all, "day"), mtd = period(d.all, "mtd"), wd = period(d.wholesale, "day"), f = d.facts;
  const first = strip([
    { label: `Retail sales, ${day.label}`, value: R(day.cur.cents), note: day.changePct === null ? "" : `${chg(day.changePct)} on ${esc(day.against.replace(", the same weekday", ""))}` },
    { label: mtd.label, value: R(mtd.cur.cents), note: mtd.changePct === null ? "" : `${chg(mtd.changePct)} on ${esc(mtd.against)}` },
    { label: "Gross profit on the day, ex VAT", value: R(day.cur.profitCents), note: `${day.cur.marginPct}% margin, ${day.prev.marginPct}% a week earlier` },
    { label: "Wholesale invoiced", value: R(wd.cur.cents), note: wd.changePct === null ? `${R(period(d.wholesale, "mtd").cur.cents)} this month` : `${chg(wd.changePct)} · ${R(period(d.wholesale, "mtd").cur.cents)} this month` },
  ]);
  const second = strip([
    { label: "Sales", value: N(day.cur.sales), note: `basket ${R(day.cur.basketCents)} · ${day.cur.unitsPerSale.toFixed(1)} items each` },
    { label: "With a member's card", value: `${day.cur.memberPct}%`, note: `${N(f.members.newDay)} new members · ${N(f.members.total)} in all` },
    { label: "Click and collect", value: N(f.online.placed), note: `placed · ${f.online.collected} collected · ${f.online.waiting} waiting${f.online.late ? ` · ${f.online.late} late` : ""}` },
    { label: "Open loss alerts", value: N(f.alerts.reduce((n, a) => n + a.open, 0)), note: `${R(f.alerts.reduce((n, a) => n + a.cents, 0))} at risk · ${f.alerts.reduce((n, a) => n + a.newDay, 0)} new` },
  ]);
  const attention = d.attention.length ? ul(d.attention.slice(0, 5), "ins att") + (d.attention.length > 5 ? `<p class="note">${d.attention.length - 5} more on the store pages.</p>` : "") : `<p class="note">Nothing needs attention today.</p>`;
  return {
    title: "The day",
    cover: true,
    body: `${first}${second}
${block("What changed and why", ul(d.lead))}
${block("Needs attention", attention)}
<section class="blk grow"><h3>Retail sales each day, last 35 days ${avgKey}</h3>${fillChart(dailyItems(d.all), { every: 7 })}</section>
<div class="two">${block("Busy hours, last 28 days", heatmap(d.heat[d.all.id]))}${block("How people paid, last 28 days", tender(d.all))}</div>`,
  };
}

function networkPage(d: ReportDoc): Page {
  const wk = (s: Scope) => period(s, "week").cur.cents;
  const max = Math.max(1, ...d.stores.map(wk));
  const row = (s: Scope) => [esc(s.name), ...s.periods.slice(0, 3).flatMap((p) => [R(p.cur.cents), p.changePct === null ? `<span class="mu">–</span>` : chg(p.changePct)]), `${period(s, "week").cur.marginPct}%`, R(period(s, "week").cur.basketCents), bar(wk(s), max)];
  const a = d.all;
  const stores = tbl(["Store", a.periods[0].label, "", "Last 7 days", "", a.periods[2].label, "", "Margin", "Basket", "Share of 7 days"], d.stores.map(row), { cls: "dense", right: [1, 2, 3, 4, 5, 6, 7, 8], total: row({ ...a, name: "All stores" }).slice(0, -1).concat("") });
  return {
    title: "The network",
    sub: "Retail: in store and online, VAT included",
    body: `${strip(a.periods.map((p) => periodCell(p)))}
${block("Store by store", stores + (d.moreStores ? `<p class="note">The ${d.stores.length} largest stores have a page each; ${d.moreStores} more are in the total.</p>` : ""))}
${block("The measures", measures(a))}
<div class="two grow"><section class="blk fill"><h3>Month on month</h3>${fillChart(monthItems(a), { axis: false })}</section><section class="blk fill"><h3>Average by weekday, last 8 weeks</h3>${fillChart(weekdayItems(a), { axis: false })}</section></div>`,
  };
}

function itemsPage(d: ReportDoc): Page | null {
  const f = d.facts;
  if (!f.products.length && !f.categories.length) return null;
  const mv = movers(f.products, 6);
  const cmax = Math.max(1, ...f.categories.map((c) => c.cents));
  const cats = f.categories.length ? tbl(["Category", "Sales ex VAT", "", "Margin", "On 30 days before"], f.categories.map((c) => [esc(c.name), R(c.cents), bar(c.cents, cmax), `${marginOf(c.cents, c.costCents) ?? "–"}%`, chg(pct(c.cents, c.prevCents))]), { cls: "dense", right: [1, 3, 4] }) : "";
  return {
    title: "Items",
    sub: "Retail sales ex VAT; margin is gross, on cost",
    body: `${block("Best sellers, last 7 days", itemTable(f.products, 15))}
<div class="two">${block("Rising most, on the 7 days before", moverTable(mv.up))}${block("Falling most, on the 7 days before", moverTable(mv.down))}</div>
${block("Categories, last 30 days", cats, "grow")}`,
  };
}

function storePage(d: ReportDoc, s: Scope): Page {
  const f = d.facts, risks = f.storeRisks[s.id], notes = d.storeNotes[s.id] ?? [];
  const items = f.storeProducts[s.id] ?? [];
  const stock = risks && (risks.low.length || risks.out.length) ? `<div class="two">${block("Running low (under 7 days)", riskTable(risks.low, "low", false))}${block("Out of stock, sold in the last 14 days", riskTable(risks.out, "out", false))}</div>` : "";
  const heat = heatmap(d.heat[s.id]);
  return {
    title: s.name,
    sub: "Store page · retail, VAT included",
    body: `${strip(s.periods.map((p) => periodCell(p)))}
${notes.length ? block("What changed", ul(notes)) : ""}
<div class="two grow w64"><section class="blk fill"><h3>Sales each day, last 35 days ${avgKey}</h3>${fillChart(dailyItems(s), { every: 7 })}</section>${heat ? `<section class="blk fill"><h3>Busy hours, last 28 days</h3>${heat}<h3 style="margin-top:4mm">How people paid, last 28 days</h3>${tender(s)}</section>` : ""}</div>
${block("Best sellers here, last 7 days (ex VAT)", itemTable(items, 8, false))}
${stock}`,
  };
}

function wholesalePage(d: ReportDoc): Page | null {
  const s = d.wholesale, t = d.facts.trade;
  if (!s.daily.some((x) => x.cents) && !t.waiting && !t.owedCents && !t.inTransit && !t.transfersOpen) return null;
  const split = (name: string, x: Scope) => [name, ...x.periods.map((p, i) => `${R(p.cur.cents)}${p.changePct ? chg(p.changePct) : ""}${name === "Together" || !d.together.periods[i].cur.cents ? "" : `<span class="chg mu">${Math.round((p.cur.cents / d.together.periods[i].cur.cents) * 100)}%</span>`}`)];
  const wk = (a: Scope) => period(a, "week").cur.cents;
  const amax = Math.max(1, ...d.agents.map(wk));
  const agents = d.agents.length ? tbl(["Agent", ...s.periods.map((p) => p.label), "Margin, 7 days", ""], d.agents.map((a) => [esc(a.name), ...a.periods.map((p) => `${R(p.cur.cents)}${p.changePct ? chg(p.changePct) : ""}`), `${period(a, "week").cur.marginPct}%`, bar(wk(a), amax)]), { cls: "dense", right: [1, 2, 3, 4, 5] }) : "";
  return {
    title: "Wholesale",
    sub: "Trade invoices, VAT included",
    body: `${strip(s.periods.map((p) => periodCell(p, false)))}
${strip([
  { label: "Orders placed on the day", value: N(t.orders), note: R(t.ordersCents) },
  { label: "Waiting to ship or collect", value: N(t.waiting), note: `${R(t.waitingCents)} · ${t.unpaid} pro formas unpaid (${R(t.unpaidCents)})` },
  { label: "Owed on account", value: R(t.owedCents), note: `${R(t.overdueCents)} overdue on ${t.overdueAccounts} ${t.overdueAccounts === 1 ? "account" : "accounts"} · ${R(t.dueSoonCents)} due in 7 days` },
  { label: "DC to store transfers", value: N(t.inTransit), note: `in transit (${R(t.inTransitCents)}) · ${t.transfersOpen} to ship · ${t.received} received` },
])}
${block("Retail and wholesale", tbl(["", ...d.all.periods.map((p) => p.label)], [split("Retail (stores)", d.all), split("Wholesale", s), split("Together", d.together)], { cls: "dense", right: [1, 2, 3, 4] }))}
${block("Agent by agent", agents + `<p class="note">An invoice counts for the agent who looks after the account today; orders an account places itself are under Direct.</p>`)}
<section class="blk grow"><h3>Invoiced each day, last 35 days ${avgKey}</h3>${fillChart(dailyItems(s), { every: 7 })}</section>
${block("The measures", measures(s, true))}`,
  };
}

function stockPage(d: ReportDoc): Page {
  const st = d.facts.stock;
  const name = new Map(d.stores.map((s) => [s.id, s.name]));
  const all = new Map([...d.facts.exceptions.map((x) => [x.storeId, x.store] as const), ...name]);
  const worst = [...st.byStore].sort((a, b) => b.lowCover + b.out - (a.lowCover + a.out) || b.valueCents - a.valueCents).slice(0, 10);
  const byStore = worst.length ? tbl(["Store", "Stock at cost", "Running low", "Out, still selling", "Expiring in 60 days"], worst.map((x) => [esc(all.get(x.storeId) ?? st.lowCover.find((r) => r.storeId === x.storeId)?.store ?? st.out.find((r) => r.storeId === x.storeId)?.store ?? "Store"), R(x.valueCents), N(x.lowCover), N(x.out), R(x.expiringCents)]), { cls: "dense", right: [1, 2, 3, 4] }) : "";
  const exp = st.expiring.length ? tbl(["Batch of", "Store", "Units", "At cost", "Expires"], st.expiring.slice(0, 8).map((e) => [nm(e.name), nm(e.store), N(e.units), R(e.valueCents), `${e.expired ? `<b style="color:${C.down}">Expired</b> ` : ""}${shortDay(e.expires)}`]), { cls: "dense", right: [2, 3, 4] }) : "";
  return {
    title: "Stock",
    sub: `At cost, VAT excluded; cover at the last 14 days' rate`,
    body: `${strip([
  { label: "Stock in stores", value: R(st.retailValueCents), note: `and ${R(st.dcValueCents)} at the DCs` },
  { label: "Running low", value: N(st.lowCoverCount), note: "selling items, under 7 days of stock" },
  { label: "Out, still selling", value: N(st.outCount), note: "none on hand, sold in the last 14 days" },
  { label: "Expiring within 60 days", value: R(st.expiringCents), note: `${R(st.expiredCents)} already past expiry` },
])}
<div class="two risk">${block("Running low, the fastest sellers first", riskTable(st.lowCover, "low"))}${block("Out of stock, the most sold first", riskTable(st.out, "out"))}</div>
${block("Store by store, the most at risk first", byStore)}
${block("Batches expiring or expired, the most value first", exp, "grow")}`,
  };
}

function exceptionsPage(d: ReportDoc): Page {
  const f = d.facts, day = period(d.all, "day");
  const ex = [...f.exceptions].filter((x) => x.refunds || x.cashVarianceCents || x.alertsOpen || x.discountCents).sort((a, b) => b.alertCents - a.alertCents || Math.abs(b.cashVarianceCents) - Math.abs(a.cashVarianceCents) || b.refunds - a.refunds).slice(0, 12);
  const tot = f.exceptions.reduce((a, x) => ({ refunds: a.refunds + x.refunds, refundCents: a.refundCents + x.refundCents, cash: a.cash + x.cashVarianceCents, shifts: a.shifts + x.shifts, short: a.short + x.shortShifts }), { refunds: 0, refundCents: 0, cash: 0, shifts: 0, short: 0 });
  const exTable = ex.length ? tbl(["Store", "Refunds", "Refunded", "Discounts", "Of sales", "Cash-up variance", "Open alerts", "At risk"], ex.map((x) => [nm(x.store), dash(x.refunds, N), dash(Math.abs(x.refundCents), R), dash(x.discountCents, R), x.salesCents && x.discountCents ? `${((x.discountCents / x.salesCents) * 100).toFixed(1)}%` : "–", x.cashVarianceCents ? `${x.cashVarianceCents > 0 ? "+" : ""}${R(x.cashVarianceCents)}` : "–", dash(x.alertsOpen, N), dash(x.alertCents, R)]), { cls: "dense", right: [1, 2, 3, 4, 5, 6, 7] }) : "";
  const alerts = f.alerts.length ? tbl(["Area", "New on the day", "Open", "Value at risk"], f.alerts.map((a) => [esc(a.label), N(a.newDay), N(a.open), R(a.cents)]), { cls: "dense", right: [1, 2, 3] }) : "";
  const m = f.members;
  const sources = m.bySource.slice(0, 6).map((s) => [esc(s.source || "Direct (no link)"), N(s.members)]);
  return {
    title: "Exceptions and members",
    sub: "Counts and rand only; the detail is in HQ",
    body: `${strip([
  { label: "Refunds", value: N(tot.refunds), note: `${R(Math.abs(tot.refundCents))} refunded` },
  { label: "Discounts", value: R(day.cur.discountCents), note: `${day.cur.cents ? ((day.cur.discountCents / day.cur.cents) * 100).toFixed(1) : "0"}% of sales` },
  { label: "Cash-up variance", value: `${tot.cash > 0 ? "+" : ""}${R(tot.cash)}`, note: `${tot.shifts} shifts counted · ${tot.short} short` },
  { label: "Loss alerts open", value: N(f.alerts.reduce((n, a) => n + a.open, 0)), note: `${R(f.alerts.reduce((n, a) => n + a.cents, 0))} at risk` },
])}
${block("Store by store, on the day", exTable || `<p class="note">No refunds, cash differences or alerts on the day.</p>`)}
${block("Loss alerts by area", alerts)}
${strip([
  { label: "Members", value: N(m.total), note: `${m.total ? Math.round((m.verified / m.total) * 100) : 0}% have shown an ID` },
  { label: "Joined on the day", value: N(m.newDay), note: `${N(m.new7)} in 7 days, ${N(m.newPrev7)} the 7 before` },
  { label: "Opened the app", value: N(m.appMembers), note: "members, on the day" },
  { label: "Click and collect waiting", value: N(f.online.waiting), note: `${f.online.late} past the pick-up time · ${f.online.delivering} courier orders on the way` },
])}
<div class="${sources.length > 1 ? "two w64 " : ""}grow"><section class="blk fill"><h3>Members joining each day, last 35 days</h3>${fillChart(m.joined.map((j, i) => ({ label: shortDay(j.day), v: j.n, mark: i === m.joined.length - 1, show: i === m.joined.length - 1 || j.n === Math.max(...m.joined.map((x) => x.n)) ? N(j.n) : "" })), { axis: false, every: 7 })}</section>${sources.length > 1 ? block("Where members joined, all time", tbl(["Link or code", "Members"], sources, { cls: "dense", right: [1] })) : ""}</div>`,
  };
}

const css = (d: ReportDoc) => `${d.fontBase ? `@font-face{font-family:Outfit;font-weight:600;src:url(${d.fontBase}/outfit-600.ttf)}@font-face{font-family:Outfit;font-weight:700;src:url(${d.fontBase}/outfit-700.ttf)}@font-face{font-family:Inter;font-weight:400;src:url(${d.fontBase}/inter-400.ttf)}@font-face{font-family:Inter;font-weight:600;src:url(${d.fontBase}/inter-600.ttf)}` : ""}
@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;background:${C.page};color:${C.text};font:400 9.5px/1.45 Inter,-apple-system,'Segoe UI',Helvetica,sans-serif;font-variant-numeric:tabular-nums;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;height:297mm;padding:0 13mm;display:flex;flex-direction:column;overflow:hidden;break-after:page;background:${C.page}}.page:last-child{break-after:auto}
header{display:flex;justify-content:space-between;align-items:baseline;margin:0 -13mm 5mm;padding:5.5mm 13mm 4mm;background:${C.ink};color:#fff;border-bottom:2px solid ${C.brand}}
.cover header{padding:11mm 13mm 6mm;align-items:flex-end}.cover .ti{font-size:24px}.cover .wm{font-size:15px}
.wm{font:700 12px/1 Outfit,Helvetica,sans-serif;color:${C.brand}}.ti{font:600 16px/1.1 Outfit,Helvetica,sans-serif;margin-top:1.5mm}.hs{font-size:9px;color:#cfc6bd;text-align:right}
footer{margin-top:auto;padding:2.5mm 0 6mm;display:flex;justify-content:space-between;font-size:8px;color:${C.muted};border-top:1px solid ${C.line}}
h3{font:600 11px/1.2 Outfit,Helvetica,sans-serif;color:${C.ink};margin:0 0 2mm}.blk{margin:0 0 4.5mm}.key{font:400 8.5px Inter,sans-serif;color:${C.muted};margin-left:8px}.key b{display:inline-block;width:12px;height:2px;background:${C.ink};margin-right:4px;vertical-align:middle}
.strip{display:grid;border-top:1.5px solid ${C.ink};border-bottom:1px solid ${C.line};margin:0 0 4.5mm}.strip>div{padding:2.6mm 3mm 2.8mm 0}.strip>div+div{padding-left:3mm;border-left:1px solid ${C.line}}
.lab{font-size:8.5px;color:${C.muted}}.big{font:700 18px/1.15 Outfit,Helvetica,sans-serif;color:${C.ink};margin:1mm 0 .6mm;letter-spacing:-.01em}.sub{font-size:8.5px;color:${C.text};line-height:1.4}
.two{display:grid;grid-template-columns:1fr 1fr;gap:7mm}.two.w64{grid-template-columns:1.55fr 1fr}.two>.blk{min-width:0}
.grow{flex:1 1 0;min-height:26mm;display:flex;flex-direction:column}.two.grow{display:grid;align-items:stretch}.grow>.blk{flex:1}.fill{display:flex;flex-direction:column}
.nm{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:80mm}.two .nm{max-width:54mm}.two.risk .nm{max-width:38mm}.two.risk .t td:nth-child(2) .nm{max-width:21mm}
.fc{flex:1;display:flex;flex-direction:column;min-height:22mm}.plot{flex:1;position:relative}.fc.ax .plot{margin-left:11mm}.cols{position:absolute;inset:0;display:flex;align-items:flex-end;gap:1.5px}
.col{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;position:relative}.col i{display:block;width:72%;border-radius:1.5px 1.5px 0 0}.cv{font-size:8px;color:${C.text};margin-bottom:1mm;white-space:nowrap}
.gl{position:absolute;left:0;right:0;border-top:1px solid ${C.soft}}.gl b{position:absolute;right:100%;margin-right:2mm;transform:translateY(-50%);font:400 8px Inter,sans-serif;color:${C.muted}}
.ln{position:absolute;inset:0;width:100%;height:100%;overflow:visible}.xl{display:flex;gap:1.5px;margin-top:1.2mm;font-size:8px;color:${C.muted}}.fc.ax .xl{margin-left:11mm}.xl span{flex:1;text-align:center;white-space:nowrap;overflow:visible}
.axt{font:8px Inter,Helvetica,sans-serif;fill:${C.muted}}
.t{width:100%;border-collapse:collapse}.t th{font-weight:600;font-size:8.5px;color:${C.muted};text-align:left;padding:1.3mm 1.6mm;border-bottom:1px solid ${C.line};white-space:nowrap}.t td{padding:1.35mm 1.6mm;border-bottom:1px solid ${C.soft};vertical-align:baseline}.t th:first-child,.t td:first-child{padding-left:0}.t .r{text-align:right;white-space:nowrap}
.t.dense td{padding-top:1.05mm;padding-bottom:1.05mm}.t .tot td{font-weight:600;border-top:1px solid ${C.ink};border-bottom:0}
.chg{font-size:8px;font-weight:600;margin-left:4px}.mu{color:${C.muted};font-weight:400}.bar{display:inline-block;width:100%;min-width:14mm}.bar i{display:block;height:6px;border-radius:1px;background:${C.bar}}
.stack{display:flex;height:10px;border-radius:2px;overflow:hidden;margin-bottom:2mm}.stack i{display:block}.sw{display:inline-block;width:8px;height:8px;border-radius:1px;margin-right:5px;vertical-align:-1px}
.note{color:${C.muted};font-size:8.5px;margin:1.5mm 0 0}ul.ins{margin:0;padding-left:4mm}ul.ins li{margin-bottom:1.6mm;font-size:10px;line-height:1.5;color:${C.ink}}ul.ins li::marker{color:${C.bar}}ul.att li{font-size:9.5px;color:${C.text}}
#mail{width:640px;padding:16px;background:#fff}#mail .axt{font-size:13px}#mail h3{font-size:17px}#mail .key{font-size:13px}`;

/** The whole report as one printable document. `#mail` is the block the email shows as a picture. */
export function reportHtml(d: ReportDoc) {
  const pages = [coverPage(d), networkPage(d), itemsPage(d), ...d.stores.map((s) => storePage(d, s)), wholesalePage(d), stockPage(d), exceptionsPage(d)].filter((p): p is Page => !!p);
  const html = pages
    .map((p, i) => `<section class="page${p.cover ? " cover" : ""}"><header><div><div class="wm">Herbal Holland</div><div class="ti">${esc(p.title)}</div></div><div class="hs">${p.cover ? "Shareholders' daily report<br>" : ""}${esc(d.dayLabel)}${p.sub ? `<br>${esc(p.sub)}` : ""}</div></header>${p.body}<footer><span>Herbal Holland shareholders' daily report · ${esc(d.dayLabel)} · confidential</span><span>Page ${i + 1} of ${pages.length}</span></footer></section>`)
    .join("");
  const a = d.all;
  const mail = `<div id="mail"><h3 style="margin-top:0;font-size:14px">Retail sales each day, last 35 days <span class="key"><b></b>7-day average</span></h3>${trendSvg(a, 608, 260)}</div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Herbal Holland shareholders' daily report, ${esc(d.dayLabel)}</title><style>${css(d)}</style></head><body>${html}<div class="noprint">${mail}</div><style>@media print{.noprint{display:none}}</style></body></html>`;
}

/** The email on its own, phone first: the figures, what changed, what needs attention, the stores and the chart. */
export function reportEmailBody(d: ReportDoc, chartCid: string | null) {
  const font = "Inter,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
  const td = `padding:8px 6px;border-bottom:1px solid #ece5dd;font:14px/1.4 ${font};color:#2f2824`;
  const th = `padding:6px;font:600 12px ${font};color:#6b5f57;border-bottom:1px solid #ddd5cc`;
  const ch = (p: number | null) => (p === null || p === 0 ? "" : ` <span style="font-size:12px;font-weight:600;color:${p > 0 ? C.up : C.down}">${p > 0 ? "+" : "−"}${Math.abs(p)}%</span>`);
  const day = period(d.all, "day"), mtd = period(d.all, "mtd"), wd = period(d.wholesale, "day");
  const fig = (label: string, value: string, note: string) => `<td width="50%" valign="top" style="padding:10px 8px 12px 0;border-top:2px solid #0c0a09"><div style="font:12px/1.3 ${font};color:#6b5f57">${esc(label)}</div><div style="font:700 22px/1.2 Outfit,'Helvetica Neue',Helvetica,Arial,sans-serif;color:#0c0a09;margin:3px 0">${value}</div><div style="font:12px/1.4 ${font};color:#2f2824">${note}</div></td>`;
  const figures = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr>${fig(`Retail sales, ${day.label}`, R(day.cur.cents), `${ch(day.changePct).trim() || "–"} on the same day last week`)}${fig(mtd.label, R(mtd.cur.cents), `${ch(mtd.changePct).trim() || "–"} on ${esc(mtd.against)}`)}</tr><tr>${fig("Gross margin on the day", `${day.cur.marginPct}%`, `${R(day.cur.profitCents)} gross profit ex VAT`)}${fig("Wholesale invoiced", R(wd.cur.cents), `${R(period(d.wholesale, "mtd").cur.cents)} this month`)}</tr></table>`;
  const h = (t: string) => `<h2 style="margin:0 0 8px;font:600 16px/1.3 Outfit,'Helvetica Neue',Helvetica,Arial,sans-serif;color:#0c0a09">${t}</h2>`;
  const list = (xs: string[]) => `<ul style="margin:0 0 20px;padding-left:20px;font:15px/1.5 ${font};color:#2f2824">${xs.map((p) => `<li style="margin:0 0 8px">${esc(p)}</li>`).join("")}</ul>`;
  const rows = [...d.stores, { ...d.all, name: "All stores" }].map((s, i, a) => {
    const last = i === a.length - 1, b = last ? ";font-weight:600;border-top:1px solid #0c0a09" : "";
    const p0 = period(s, "day"), p2 = period(s, "mtd");
    return `<tr><td style="${td}${b}">${esc(s.name)}</td><td align="right" style="${td};white-space:nowrap${b}">${R(p0.cur.cents)}${ch(p0.changePct)}</td><td align="right" style="${td};white-space:nowrap${b}">${R(p2.cur.cents)}${ch(p2.changePct)}</td></tr>`;
  }).join("");
  return `${figures}
${h("What changed and why")}${list(d.lead.slice(0, 5))}
${d.attention.length ? h("Needs attention") + list(d.attention.slice(0, 3)) : ""}
${h("Stores")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr><th align="left" style="${th}">Store</th><th align="right" style="${th}">${esc(day.label)}</th><th align="right" style="${th}">${esc(mtd.label)}</th></tr>${rows}</table>
${chartCid ? `<img src="cid:${chartCid}" width="608" alt="Retail sales each day for the last 35 days, with the 7-day average" style="display:block;width:100%;max-width:608px;height:auto;margin:0 0 20px;border:0">` : ""}
<p style="margin:0 0 16px;font:13px/1.5 ${font};color:#6b5f57">Changes are against the same weekday last week and the same days of last month. The full report is attached: the network, items, a page for each of the ${d.stores.length} largest stores, wholesale and money owed, stock and expiry, exceptions and members.</p>`;
}
