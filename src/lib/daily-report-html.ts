// The daily report as a document (pure): the printed PDF's A4 pages and the email's body, as HTML with inline SVG.
// Every page is exactly A4: fixed blocks at their natural height and one chart that takes the rest, so no page is half
// empty and none spills onto the next. Pages: the day, the network, cash and fixed costs, items, a page per established store, shared pages
// for newer or quieter stores, wholesale, stock, then exceptions and members (stock, exceptions and members share a page
// when there is little of each). Charts cover the days the network has traded, up to 35; a comparison is only printed
// against a full earlier period. Colours are the brand's (globals.css); figures are tabular.
import type { Period, Scope } from "./daily-analytics";
import { shortDay, tradingDays } from "./daily-analytics";
import { coverDays, marginOf, movers, perDay, type Facts, type Insight, type ProductStat, type StockRisk } from "./daily-insights";

import { EXPENSE_LABEL } from "./expenses";
import { storeCostInsights, type RunningCosts, type StoreCosts } from "./running-costs";

export type ReportDoc = {
  day: string; // YYYY-MM-DD, the day reported on
  dayLabel: string;
  all: Scope;
  stores: Scope[]; // the stores with a page of their own (two weeks of trading or more), the largest first
  shared: Scope[]; // stores with less trading behind them, three to a page
  idle: { name: string; ever: boolean }[]; // stores with a till and no sale in 35 days (ever: they have sold before)
  moreStores: number; // trading stores left out of the store pages
  wholesale: Scope; // trade sales, all agents and direct orders together
  agents: Scope[]; // per sales agent (the account's agent), then the accounts without one
  together: Scope; // retail and wholesale
  heat: Record<string, number[][]>; // scope id → [weekday Mon..Sun][hour 0..23] sales count, the last 28 days
  lead: Insight[]; // what changed and why, most useful first
  attention: Insight[]; // what needs someone today, most serious first
  storeNotes: Record<string, Insight[]>; // store id → its own points
  facts: Facts;
  costs: RunningCosts | null; // the stores' running costs; null when no store has a monthly bill
  fontBase: string | null; // where the brand fonts are served from
};

const SERIES = ["#d9621f", "#2a78d6", "#1baf7a", "#4a3aa7", "#e87ba4", "#008300", "#eda100", "#e34948"]; // --color-series-1..8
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
/** The periods with anything in them (a month before trading began is left out). */
const live = (s: Scope) => {
  const w = period(s, "week").cur, m = period(s, "mtd").cur;
  const same = w.sales === m.sales && w.cents === m.cents; // a young network's week is its month so far: print it once
  return s.periods.filter((p) => (p.key === "day" || p.cur.sales || p.prev.sales) && !(same && p.key === "week"));
};
/** Days the charts cover: those the network has traded, up to 35. */
const span = (d: ReportDoc) => Math.max(1, Math.min(35, tradingDays(d.all, d.day)));
/** "last 28 days", or "since 24 Dec" when the network is younger than that. */
const since = (d: ReportDoc, n: number) => (tradingDays(d.all, d.day) < n && d.all.first ? `since ${shortDay(d.all.first)}` : `last ${n} days`);
/** "7 days" / "14 days", or "since 24 Dec" when the network is younger than the window. */
const win = (d: ReportDoc, n: number) => (tradingDays(d.all, d.day) < n && d.all.first ? `since ${shortDay(d.all.first)}` : `${n} days`);
/** Whether there is a full earlier week to compare items with. */
const hasPrevWeek = (d: ReportDoc) => period(d.all, "week").changePct !== null || tradingDays(d.all, d.day) >= 14;

/** A ruled strip of figures: label, the figure, then a line of context. */
function strip(cells: { label: string; value: string; note?: string }[]) {
  return `<div class="strip" style="grid-template-columns:repeat(${cells.length},1fr)">${cells.map((c) => `<div><div class="lab">${esc(c.label)}</div><div class="big">${c.value}</div>${c.note ? `<div class="sub">${c.note}</div>` : ""}</div>`).join("")}</div>`;
}
const periodCell = (p: Period, sub = true) => ({
  label: p.label,
  value: R(p.cur.cents),
  note: `${p.changePct === null ? "" : `${chg(p.changePct)} on ${esc(p.against)}${sub ? "<br>" : ""}`}${sub ? `${N(p.cur.sales)} ${p.cur.sales === 1 ? "sale" : "sales"} · basket ${R(p.cur.basketCents)}` : ""}`,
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
/** The last `n` days; the 7-day average only once there are two weeks to average. */
const dailyItems = (s: Scope, n = 35) => s.daily.slice(-n).map((d, i, a) => ({ label: shortDay(d.day), v: d.cents, line: n >= 14 ? d.avg7 : undefined, mark: i === a.length - 1 }));
const dailyChart = (s: Scope, n: number) => fillChart(dailyItems(s, n), { every: n > 14 ? 7 : 1 });
const avgKey = (n: number) => (n >= 14 ? `<span class="key"><b></b>7-day average</span>` : "");
/** Columns per day, one per series side by side, for a few stores over a few days. */
function groupChart(days: string[], series: { name: string; values: number[] }[]) {
  const max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const grid = [1, 0.5, 0].map((f) => `<i class="gl" style="bottom:${f * 100}%"><b>${Rk(max * f)}</b></i>`).join("");
  const key = series.length > 1 ? `<div class="legend">${series.map((s, i) => `<span><b class="sw" style="background:${SERIES[i]}"></b>${esc(s.name)}</span>`).join("")}</div>` : "";
  return `<div class="fc ax">${key}<div class="plot">${grid}<div class="cols">${days.map((_, di) => `<div class="col grp">${series.map((s, i) => `<i title="${esc(s.name)}" style="height:${((Math.max(0, s.values[di]) / max) * 100).toFixed(1)}%;background:${SERIES[i]}"></i>`).join("")}</div>`).join("")}</div></div><div class="xl">${days.map((d) => `<span>${esc(shortDay(d))}</span>`).join("")}</div></div>`;
}
const monthItems = (s: Scope) => s.months.map((m, i) => ({ label: m.partial ? `${m.label} so far` : m.label, v: m.cents, mark: i === s.months.length - 1, show: Rk(m.cents) }));
const weekdayItems = (s: Scope) => {
  const best = s.weekday.indexOf(Math.max(...s.weekday));
  return WD.map((label, i) => ({ label, v: s.weekday[i], mark: i === best, show: Rk(s.weekday[i]) }));
};

/** The 35-day chart as a fixed picture, for the email (mail clients cannot stretch HTML columns). */
function trendSvg(all: Scope, n: number, w: number, h: number) {
  const s = { daily: all.daily.slice(-n) }, avg = n >= 14;
  const padL = 70, padB = 24, padT = 8, iw = w - padL - 4, ih = h - padB - padT;
  const max = niceMax(Math.max(1, ...s.daily.map((d) => Math.max(d.cents, avg ? d.avg7 : 0))));
  const step = iw / s.daily.length, bw = Math.min(step * 0.68, 48);
  const y = (v: number) => padT + ih - (v / max) * ih;
  const grid = [0, 0.5, 1].map((f) => `<line x1="${padL}" x2="${w}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="${C.line}"/><text x="${padL - 6}" y="${y(max * f) + 3}" text-anchor="end" class="axt">${Rk(max * f)}</text>`).join("");
  const bars = s.daily.map((d, i) => `<rect x="${(padL + i * step + (step - bw) / 2).toFixed(1)}" y="${y(Math.max(0, d.cents)).toFixed(1)}" width="${bw.toFixed(1)}" height="${((Math.max(0, d.cents) / max) * ih).toFixed(1)}" rx="1.5" fill="${i === s.daily.length - 1 ? C.bar : C.light}"/>`).join("");
  const line = avg ? `<path d="${s.daily.map((d, i) => `${i ? "L" : "M"}${(padL + i * step + step / 2).toFixed(1)} ${y(d.avg7).toFixed(1)}`).join(" ")}" fill="none" stroke="${C.ink}" stroke-width="2" stroke-linejoin="round"/>` : "";
  const labels = s.daily.map((d, i) => (n <= 14 || i % 7 === 6 || i === 0 ? `<text x="${(padL + i * step + step / 2).toFixed(1)}" y="${h - 5}" text-anchor="${n > 14 && i === s.daily.length - 1 ? "end" : "middle"}" class="axt">${shortDay(d.day)}</text>` : "")).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Daily sales, last ${n} days">${grid}${bars}${line}${labels}</svg>`;
}

/** When the shop is busy: sales by weekday and hour, darker = more. */
function heatmap(grid: number[][] | undefined, young = false) {
  const hours = grid ? Array.from({ length: 24 }, (_, i) => i).filter((hr) => grid.some((row) => row[hr] > 0)) : [];
  if (!grid || !hours.length) return "";
  const from = hours[0], n = hours[hours.length - 1] - from + 1;
  const max = Math.max(...grid.flat());
  const cw = 300 / n, ch = 14, padL = 28;
  const rows = grid.map((row, d) => ({ row, d })).filter((x) => !young || x.row.some((v) => v > 0));
  const cells = rows.map(({ row, d: wd }, d) => `<text x="0" y="${d * (ch + 2) + 10.5}" class="axt">${WD[wd]}</text>` + Array.from({ length: n }, (_, i) => `<rect x="${(padL + i * cw).toFixed(1)}" y="${d * (ch + 2)}" width="${(cw - 2).toFixed(1)}" height="${ch}" rx="2" fill="${C.bar}" fill-opacity="${(0.06 + 0.94 * (row[from + i] / max)).toFixed(2)}"/>`).join("")).join("");
  const labels = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? `<text x="${(padL + i * cw + cw / 2).toFixed(1)}" y="${rows.length * (ch + 2) + 10}" text-anchor="middle" class="axt">${String(from + i).padStart(2, "0")}</text>` : "")).join("");
  return `<svg viewBox="0 0 ${padL + 300} ${rows.length * (ch + 2) + 14}" width="100%" role="img" aria-label="Sales by weekday and hour">${cells}${labels}</svg>`;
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
        ["Discounts given", (m) => m.discountCents, R, false, false],
        ["Refunds", (m) => m.refunds, N, false, false],
      ];
  const ps = live(s);
  return `<table class="t"><thead><tr><th></th>${ps.map((p) => `<th class="r">${esc(p.label)}</th>`).join("")}</tr></thead><tbody>${rows
    .map(([name, get, fmt, rel, good]) => `<tr><td>${name}</td>${ps.map((p) => {
      const a = get(p.cur), b = get(p.prev);
      const ch = p.changePct === null || name === "Discounts given" ? null : rel ? pct(a, b) : a - b;
      return `<td class="r">${fmt(a)}${ch === null || ch === 0 ? "" : chg(ch, rel ? "%" : name.startsWith("Refunds") || name.startsWith("Credit") ? "" : Math.abs(ch) === 1 ? " pt" : " pts", good)}</td>`;
    }).join("")}</tr>`)
    .join("")}</tbody></table>`;
}

const tbl = (head: string[], rows: string[][], { cls = "", right = [] as number[], total }: { cls?: string; right?: number[]; total?: string[] } = {}) =>
  `<table class="t ${cls}"><thead><tr>${head.map((h, i) => `<th${right.includes(i) ? ' class="r"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${right.includes(i) ? ' class="r"' : ""}>${c}</td>`).join("")}</tr>`).join("")}${total ? `<tr class="tot">${total.map((c, i) => `<td${right.includes(i) ? ' class="r"' : ""}>${c}</td>`).join("")}</tr>` : ""}</tbody></table>`;
/** An item or store name on one line, cut with an ellipsis when it is too long for its column. */
const dash = (v: number, f: (v: number) => string) => (v ? f(v) : `<span class="mu">–</span>`);
const nm = (s: string) => `<span class="nm">${esc(s)}</span>`;
const bar = (v: number, max: number) => `<span class="bar"><i style="width:${((Math.max(0, v) / Math.max(1, max)) * 100).toFixed(0)}%"></i></span>`;
const ul = (xs: Insight[], cls = "ins") => `<ul class="${cls}">${xs.map((x) => `<li><b>${esc(x.head)}.</b>${x.text ? ` ${esc(x.text)}` : ""}</li>`).join("")}</ul>`;
const block = (title: string, body: string, cls = "") => (body ? `<section class="blk ${cls}"><h3>${title}</h3>${body}</section>` : "");

/** Items with their week: units, sales, margin and the change on the 7 days before. */
function itemTable(items: ProductStat[], n: number, { withCategory = true, prev = true } = {}) {
  const shown = [...items].filter((p) => p.cents > 0).sort((a, b) => b.cents - a.cents).slice(0, n);
  if (!shown.length) return "";
  const max = shown[0].cents;
  const c = withCategory ? 1 : 0;
  return tbl(["Item", ...(withCategory ? ["Category"] : []), "Units", "Sales ex VAT", "", "Margin", ...(prev ? ["On 7 days before"] : [])], shown.map((p) => [nm(p.name), ...(withCategory ? [esc(p.category)] : []), N(p.units), R(p.cents), bar(p.cents, max), `${marginOf(p.cents, p.costCents) ?? "–"}%`, ...(prev ? [chg(pct(p.cents, p.prevCents))] : [])]), { cls: "dense", right: [1 + c, 2 + c, 4 + c, ...(prev ? [5 + c] : [])] });
}
const moverTable = (xs: ProductStat[]) => (xs.length ? tbl(["Item", "Last 7 days", "Change"], xs.map((p) => [nm(p.name), R(p.cents), `${p.cents - p.prevCents > 0 ? "+" : "−"}${R(Math.abs(p.cents - p.prevCents))} ${chg(pct(p.cents, p.prevCents))}`]), { cls: "dense", right: [1, 2] }) : "");
const riskTable = (xs: StockRisk[], kind: "low" | "out", withStore = true, soldLabel = "Sold, 14 days") =>
  xs.length
    ? kind === "low"
      ? tbl(["Item", ...(withStore ? ["Store"] : []), "On hand", "A day", "Days"], xs.map((r) => [nm(r.name), ...(withStore ? [nm(r.store)] : []), N(r.onHand), String(perDay(r.sold14)), String(coverDays(r.onHand, r.sold14) ?? "–")]), { cls: "dense", right: withStore ? [2, 3, 4] : [1, 2, 3] })
      : tbl(["Item", ...(withStore ? ["Store"] : []), soldLabel], xs.map((r) => [nm(r.name), ...(withStore ? [nm(r.store)] : []), N(r.sold14)]), { cls: "dense", right: withStore ? [2] : [1] })
    : "";

type Page = { title: string; sub?: string; body: string; cover?: boolean };

const anyWholesale = (d: ReportDoc) => live(d.wholesale).some((p) => p.cur.cents || p.prev.cents) || !!d.facts.trade.waiting || !!d.facts.trade.owedCents;
/** The member share honestly: a percentage on 10 or more sales, a count below that. */
const share = (m: Period["cur"]) => (m.sales >= 10 ? `${m.memberPct}%` : `${Math.round((m.memberPct * m.sales) / 100)} of ${m.sales}`);

function coverPage(d: ReportDoc): Page {
  const day = period(d.all, "day"), mtd = period(d.all, "mtd"), wd = period(d.wholesale, "day"), f = d.facts, n = span(d);
  const first = strip([
    { label: `Retail sales, ${day.label}`, value: R(day.cur.cents), note: day.changePct === null ? `${N(day.cur.sales)} ${day.cur.sales === 1 ? "sale" : "sales"}` : `${chg(day.changePct)} on ${esc(day.against.replace(", the same weekday", ""))}` },
    { label: mtd.label, value: R(mtd.cur.cents), note: mtd.changePct === null ? (d.all.first && d.all.first > `${d.day.slice(0, 8)}01` ? `since trading began on ${shortDay(d.all.first)}` : `${N(mtd.cur.sales)} sales`) : `${chg(mtd.changePct)} on ${esc(mtd.against)}` },
    { label: "Gross profit on the day, ex VAT", value: R(day.cur.profitCents), note: `${day.cur.marginPct}% margin${day.prev.sales ? `, ${day.prev.marginPct}% a week earlier` : `; ${mtd.cur.marginPct}% for the month`}` },
    anyWholesale(d)
      ? { label: "Wholesale invoiced", value: R(wd.cur.cents), note: `${wd.changePct === null ? "" : `${chg(wd.changePct)} · `}${R(period(d.wholesale, "mtd").cur.cents)} this month` }
      : { label: "Stock in stores, at cost", value: R(f.stock.retailValueCents), note: `${R(f.stock.dcValueCents)} more at the DCs` },
  ]);
  const alerts = f.alerts.reduce((n, a) => n + a.open, 0);
  const second = strip([
    { label: "Sales", value: N(day.cur.sales), note: day.cur.sales ? `basket ${R(day.cur.basketCents)} · ${day.cur.unitsPerSale.toFixed(1)} items each` : "" },
    { label: "With a member's card", value: day.cur.sales ? share(day.cur) : "–", note: `${N(f.members.newDay)} new ${f.members.newDay === 1 ? "member" : "members"} · ${N(f.members.total)} in all` },
    { label: "Click and collect", value: N(f.online.placed), note: `placed · ${f.online.collected} collected · ${f.online.waiting} waiting${f.online.late ? ` · ${f.online.late} late` : ""}` },
    { label: "Open loss alerts", value: N(alerts), note: alerts ? `${R(f.alerts.reduce((n, a) => n + a.cents, 0))} at risk · ${f.alerts.reduce((n, a) => n + a.newDay, 0)} new` : "none open" },
  ]);
  const attention = d.attention.length ? ul(d.attention.slice(0, 5), "ins att") + (d.attention.length > 5 ? `<p class="note">${d.attention.length - 5} more on the pages that follow.</p>` : "") : `<p class="note">Nothing needs attention today.</p>`;
  return {
    title: "The day",
    cover: true,
    body: `${first}${second}
${block("What changed and why", ul(d.lead))}
${block("Needs attention", attention)}
<section class="blk grow"><h3>Retail sales each day, ${since(d, 35)} ${avgKey(n)}</h3>${dailyChart(d.all, n)}</section>
<div class="two">${block(`Busy hours, ${since(d, 28)}`, heatmap(d.heat[d.all.id], tradingDays(d.all, d.day) < 7))}${block(`How people paid, ${since(d, 28)}`, tender(d.all))}</div>`,
  };
}

function networkPage(d: ReportDoc): Page {
  const a = d.all, ps = live(a).filter((p) => p.key !== "month"), all = [...d.stores, ...d.shared];
  const changes = all.some((s) => s.periods.slice(0, 3).some((p) => p.changePct !== null));
  const wk = (s: Scope) => period(s, "week").cur.cents;
  const max = Math.max(1, ...all.map(wk));
  const row = (s: Scope) => [esc(s.name), ...ps.flatMap((p) => { const q = period(s, p.key); return [R(q.cur.cents), ...(changes ? [q.changePct === null ? `<span class="mu">–</span>` : chg(q.changePct)] : [])]; }), `${period(s, "week").cur.marginPct}%`, R(period(s, "week").cur.basketCents), bar(wk(s), max)];
  const cols = ps.length * (changes ? 2 : 1);
  const idle = d.idle.map((x) => [esc(x.name), `<span class="mu">${x.ever ? "No sales in 35 days" : "No sales yet"}</span>`, ...Array<string>(cols + 2).fill("")]);
  const stores = tbl(["Store", ...ps.flatMap((p) => [p.label, ...(changes ? [""] : [])]), `Margin, ${win(d, 7)}`, `Basket, ${win(d, 7)}`, `Share, ${win(d, 7)}`], [...all.map(row), ...idle.slice(0, 8)], { cls: "dense", right: Array.from({ length: cols + 2 }, (_, i) => i + 1), total: row({ ...a, name: "All stores" }).slice(0, -1).concat("") });
  const notes = [d.moreStores ? `${d.moreStores} smaller stores are in the total without a page.` : "", d.idle.length > 8 ? `${d.idle.length - 8} more stores had no sales.` : ""].filter(Boolean).join(" ");
  const n = span(d), days = a.daily.slice(-n).map((x) => x.day);
  const charts = tradingDays(a, d.day) >= 56 && a.months.length >= 2
    ? `<div class="two grow"><section class="blk fill"><h3>Month on month</h3>${fillChart(monthItems(a), { axis: false })}</section><section class="blk fill"><h3>Average by weekday, last 8 weeks</h3>${fillChart(weekdayItems(a), { axis: false })}</section></div>`
    : all.length > 1 && all.length <= SERIES.length
      ? `<section class="blk grow"><h3>Sales by store each day, ${since(d, 35)}</h3>${groupChart(days, all.map((s) => ({ name: s.name, values: s.daily.slice(-n).map((x) => x.cents) })))}</section>`
      : `<section class="blk grow"><h3>Sales each day, ${since(d, 35)} ${avgKey(n)}</h3>${dailyChart(a, n)}</section>`;
  return {
    title: "The network",
    sub: "Retail: in store and online, VAT included",
    body: `${strip(live(a).map((p) => periodCell(p)))}
${block("Store by store", stores + (notes ? `<p class="note">${notes}</p>` : ""))}
${block("The measures", measures(a))}
${charts}`,
  };
}

const COST_ROWS = 14, COST_POINTS = 6;
/** What the stores cost to run, what they earned against it, and the sales a day that cover it. */
function costsPage(d: ReportDoc): Page | null {
  const c = d.costs;
  if (!c) return null;
  const t = c.total, n = span(d), mtd = period(d.all, "mtd").label, shown = c.stores.slice(0, COST_ROWS);
  const need = (v: number | null) => (v === null ? "–" : R(v));
  const cats = Object.entries(t.byCategory).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const main = cats.slice(0, 5), rest = cats.slice(5); // the largest five, then the others together
  const catRow = (s: StoreCosts) => [esc(s.name), ...main.map((k) => dash(s.byCategory[k] ?? 0, R)), ...(rest.length ? [dash(rest.reduce((a, k) => a + (s.byCategory[k] ?? 0), 0), R)] : []), R(s.monthlyCents)];
  const label = (k: string) => EXPENSE_LABEL[k as keyof typeof EXPENSE_LABEL] ?? k;
  const notes = [
    c.stores.length > shown.length ? `${c.stores.length - shown.length} more stores are in the total.` : "",
    c.missing.length ? `No monthly costs on record for ${esc(c.missing.slice(0, 6).join(", "))}${c.missing.length > 6 ? ` and ${c.missing.length - 6} more` : ""}, so the total leaves them out.` : "",
    "Fixed costs are the monthly bills, spread evenly over the month. Cash in is card, cash, EFT, PayShap and online; the cost of the stock sold is set aside to buy it again. Head office costs and wholesale are not included.",
  ].filter(Boolean).join(" ");
  const items = dailyItems(d.all, n).map((x) => ({ ...x, line: t.needCents ?? undefined }));
  const cashRow = (s: StoreCosts) => [esc(s.name), R(s.cash.dayInCents), R(s.cash.inCents), R(s.cash.stockCents), R(s.cash.leftCents), R(s.monthlyCents), s.starts ? `<span class="mu">from ${shortDay(s.starts)}</span>` : `${s.cash.coveredPct}%`, s.starts ? "–" : `<b style="color:${s.cash.aheadCents < 0 ? C.down : C.up}">${s.cash.aheadCents > 0 ? "+" : ""}${R(s.cash.aheadCents)}</b>`];
  const cash = tbl(["Store", `In, ${period(d.all, "day").label}`, `In, ${mtd}`, "Stock to replace", "Left for fixed costs", "Fixed costs a month", "Covered", "Against the pace"], shown.map(cashRow), { cls: "dense", right: [1, 2, 3, 4, 5, 6, 7], total: cashRow(t) });
  const pace = t.starts ? "" : `<section class="blk grow"><h3>Cash left for fixed costs, added up over the month <span class="key"><b></b>fixed costs to date</span></h3>${fillChart(c.cashDaily.map((x, i, a) => ({ label: shortDay(x.day), v: x.leftCents, line: x.fixedCents, mark: i === a.length - 1 })), { every: c.cashDaily.length > 14 ? 7 : 1 })}</section>`;
  return {
    title: "Cash and fixed costs",
    sub: "Retail; costs less VAT where it can be claimed",
    body: `${strip([
      { label: "Fixed costs a month", value: R(t.monthlyCents), note: t.starts ? `from ${shortDay(t.starts)}` : `${N(c.stores.length)} ${c.stores.length === 1 ? "store" : "stores"}` },
      { label: `Gross profit, ${mtd}`, value: R(t.profitCents), note: t.starts ? "before fixed costs" : `against ${R(t.costCents)} of costs` },
      t.starts ? { label: "After fixed costs", value: "–", note: `counted from ${shortDay(t.starts)}` } : { label: `After fixed costs, ${mtd}`, value: R(t.resultCents), note: t.resultCents < 0 ? "costs not covered yet" : "costs covered" },
      { label: "Sales a day to cover them", value: need(t.needCents), note: `${R(t.dayCents)} a day now, ${win(d, 7)}` },
    ])}
${block("Store by store", ul(storeCostInsights(c, d.day).slice(0, COST_POINTS)))}
${block("Cash in against fixed costs", cash)}
${block("What the fixed costs are, a month", tbl(["Store", ...main.map(label), ...(rest.length ? ["Other"] : []), "Total"], shown.map(catRow), { cls: "dense", right: Array.from({ length: main.length + 2 }, (_, i) => i + 1), total: catRow(t) }) + `<p class="note">${notes}</p>`)}
${pace}
<section class="blk grow"><h3>Retail sales each day, ${since(d, 35)}${t.needCents === null ? "" : ` <span class="key"><b></b>sales a day that cover the fixed costs</span>`}</h3>${fillChart(items, { every: n > 14 ? 7 : 1 })}</section>`,
  };
}

function itemsPage(d: ReportDoc): Page | null {
  const f = d.facts, prev = hasPrevWeek(d), long = tradingDays(d.all, d.day) >= 60;
  if (!f.products.some((p) => p.cents > 0) && !f.categories.length) return null;
  const mv = prev ? movers(f.products, 6) : { up: [], down: [] };
  const cmax = Math.max(1, ...f.categories.map((c) => c.cents));
  const cats = f.categories.length ? tbl(["Category", "Sales ex VAT", "", "Margin", ...(long ? ["On 30 days before"] : [])], f.categories.map((c) => [esc(c.name), R(c.cents), bar(c.cents, cmax), `${marginOf(c.cents, c.costCents) ?? "–"}%`, ...(long ? [chg(pct(c.cents, c.prevCents))] : [])]), { cls: "dense", right: [1, 3, 4] }) : "";
  const movesBlock = mv.up.length || mv.down.length ? `<div class="two">${block("Rising most, on the 7 days before", moverTable(mv.up))}${block("Falling most, on the 7 days before", moverTable(mv.down))}</div>` : "";
  // Without a week before to compare with, the page shows how each category sold day by day instead.
  const n = span(d), days = d.all.daily.slice(-n).map((x) => x.day);
  const catChart = !movesBlock && f.categoryDaily.length ? `<section class="blk grow"><h3>Category sales each day, ${since(d, 35)} (ex VAT)</h3>${groupChart(days, f.categoryDaily.map((c) => ({ name: c.name, values: days.map((x) => c.days[x] ?? 0) })))}</section>` : "";
  return {
    title: "Items",
    sub: "Retail sales ex VAT; margin is gross, on cost",
    body: `${block(`Best sellers, ${since(d, 7)}`, itemTable(f.products, 15, { prev }))}
${movesBlock}
${block(`Categories, ${since(d, 30)}`, cats, catChart ? "" : "grow")}
${catChart}`,
  };
}

function storePage(d: ReportDoc, s: Scope): Page {
  const f = d.facts, risks = f.storeRisks[s.id], notes = d.storeNotes[s.id] ?? [], n = span(d);
  const items = f.storeProducts[s.id] ?? [];
  const lowB = risks ? block("Running low (under 7 days)", riskTable(risks.low.slice(0, 5), "low", false)) : "", outB = risks ? block(`Out of stock, sold ${win(d, 14).startsWith("since") ? win(d, 14) : "in the last 14 days"}`, riskTable(risks.out.slice(0, 5), "out", false, `Sold, ${win(d, 14)}`)) : "";
  const stock = lowB && outB ? `<div class="two">${lowB}${outB}</div>` : lowB || outB;
  const heat = heatmap(d.heat[s.id], tradingDays(d.all, d.day) < 7);
  return {
    title: s.name,
    sub: "Store page · retail, VAT included",
    body: `${strip(live(s).map((p) => periodCell(p)))}
${notes.length ? block("What changed", ul(notes)) : ""}
<section class="blk grow"><h3>Sales each day, ${since(d, 35)} ${avgKey(n)}</h3>${dailyChart(s, n)}</section>
<div class="two">${block(`Busy hours, ${since(d, 28)}`, heat)}${block(`How people paid, ${since(d, 28)}`, tender(s))}</div>
${block(`Best sellers here, ${since(d, 7)} (ex VAT)`, itemTable(items, 6, { withCategory: false, prev: hasPrevWeek(d) }))}
${stock}`,
  };
}

/** Up to three stores with little trading behind them on one page: their figures, points, best sellers and days. */
function sharedPage(d: ReportDoc, group: Scope[], first: boolean): Page {
  const n = span(d), per = group.length;
  const panel = (s: Scope) => {
    const day = period(s, "day"), mtd = period(s, "mtd"), notes = (d.storeNotes[s.id] ?? []).filter((x) => !x.figures).slice(0, per > 2 ? 2 : 4);
    const sales = (n: number) => `${N(n)} ${n === 1 ? "sale" : "sales"}`;
    const figs = strip([
      { label: `Sales, ${day.label}`, value: R(day.cur.cents), note: sales(day.cur.sales) },
      { label: mtd.label, value: R(mtd.cur.cents), note: `${sales(mtd.cur.sales)}${s.first ? ` since ${shortDay(s.first)}` : ""}` },
      { label: `Average basket, ${mtd.label.toLowerCase()}`, value: R(mtd.cur.basketCents), note: `${mtd.cur.unitsPerSale.toFixed(1)} items a sale · ${mtd.cur.marginPct}% margin` },
      { label: `With a member's card, ${mtd.label.toLowerCase()}`, value: mtd.cur.sales ? share(mtd.cur) : "–", note: mtd.cur.sales >= 10 ? `${Math.round((mtd.cur.memberPct * mtd.cur.sales) / 100)} of ${sales(mtd.cur.sales)}` : "too few sales for a share" },
    ]);
    return `<section class="panel"><h2>${esc(s.name)}</h2>${figs}<div class="two grow w55"><div class="blk">${notes.length ? ul(notes) : ""}${block(`Best sellers, ${s.first && d.all.first && s.first > d.all.first && tradingDays(d.all, d.day) < 7 ? `since ${shortDay(s.first)}` : since(d, 7)}`, itemTable(d.facts.storeProducts[s.id] ?? [], per > 2 ? 4 : 6, { withCategory: false, prev: false }))}</div><section class="blk fill"><h3>Sales each day, ${since(d, 35)}</h3>${dailyChart(s, n)}</section></div></section>`;
  };
  return { title: first ? "Stores" : "Stores, continued", sub: "Store pages · retail, VAT included", body: group.map(panel).join("") };
}

function wholesalePage(d: ReportDoc): Page | null {
  const s = d.wholesale, t = d.facts.trade, n = span(d);
  if (!anyWholesale(d) && !t.inTransit && !t.transfersOpen) return null;
  const ps = live(s);
  const split = (name: string, x: Scope) => [name, ...ps.map((p0) => { const p = period(x, p0.key), tot = period(d.together, p0.key).cur.cents; return `${R(p.cur.cents)}${p.changePct ? chg(p.changePct) : ""}${name === "Together" || !tot ? "" : `<span class="chg mu">${Math.round((p.cur.cents / tot) * 100)}%</span>`}`; })];
  const wk = (a: Scope) => period(a, "week").cur.cents;
  const amax = Math.max(1, ...d.agents.map(wk));
  const agents = d.agents.length > 1 ? tbl(["Agent", ...ps.map((p) => p.label), "Margin, 7 days", ""], d.agents.map((a) => [esc(a.name), ...ps.map((p0) => { const p = period(a, p0.key); return `${R(p.cur.cents)}${p.changePct ? chg(p.changePct) : ""}`; }), `${period(a, "week").cur.marginPct}%`, bar(wk(a), amax)]), { cls: "dense", right: ps.map((_, i) => i + 1).concat(ps.length + 1) }) : "";
  return {
    title: "Wholesale",
    sub: "Trade invoices, VAT included",
    body: `${strip(ps.map((p) => periodCell(p, false)))}
${strip([
  { label: "Orders placed on the day", value: N(t.orders), note: R(t.ordersCents) },
  { label: "Waiting to ship or collect", value: N(t.waiting), note: `${R(t.waitingCents)} · ${t.unpaid} pro formas unpaid (${R(t.unpaidCents)})` },
  { label: "Owed on account", value: R(t.owedCents), note: `${R(t.overdueCents)} overdue on ${t.overdueAccounts} ${t.overdueAccounts === 1 ? "account" : "accounts"} · ${R(t.dueSoonCents)} due in 7 days` },
  { label: "DC to store transfers", value: N(t.inTransit), note: `in transit (${R(t.inTransitCents)}) · ${t.transfersOpen} to ship · ${t.received} received` },
])}
${block("Retail and wholesale", tbl(["", ...ps.map((p) => p.label)], [split("Retail (stores)", d.all), split("Wholesale", s), split("Together", d.together)], { cls: "dense", right: ps.map((_, i) => i + 1) }))}
${agents ? block("Agent by agent", agents + `<p class="note">An invoice counts for the agent who looks after the account today; orders an account places itself are under Direct.</p>`) : ""}
<section class="blk grow"><h3>Invoiced each day, ${since(d, 35)} ${avgKey(n)}</h3>${dailyChart(s, n)}</section>
${block("The measures", measures(s, true))}`,
  };
}

function stockBlocks(d: ReportDoc, compact: boolean) {
  const st = d.facts.stock;
  const name = new Map([...d.stores, ...d.shared].map((s) => [s.id, s.name]));
  const all = new Map([...d.facts.exceptions.map((x) => [x.storeId, x.store] as const), ...name]);
  const worst = [...st.byStore].sort((a, b) => b.lowCover + b.out - (a.lowCover + a.out) || b.valueCents - a.valueCents).slice(0, 10);
  const byStore = worst.length > 1 ? tbl(["Store", "Stock at cost", "Running low", "Out, still selling", "Expiring in 60 days"], worst.map((x) => [esc(all.get(x.storeId) ?? st.lowCover.find((r) => r.storeId === x.storeId)?.store ?? st.out.find((r) => r.storeId === x.storeId)?.store ?? "Store"), R(x.valueCents), N(x.lowCover), N(x.out), R(x.expiringCents)]), { cls: "dense", right: [1, 2, 3, 4] }) : "";
  const exp = st.expiring.length ? tbl(["Batch of", "Store", "Units", "At cost", "Expires"], st.expiring.slice(0, compact ? 4 : 7).map((e) => [nm(e.name), nm(e.store), N(e.units), R(e.valueCents), `${e.expired ? `<b style="color:${C.down}">Expired</b> ` : ""}${shortDay(e.expires)}`]), { cls: "dense", right: [2, 3, 4] }) : "";
  const lowB = block("Running low, the fastest sellers first", riskTable(st.lowCover.slice(0, compact ? 5 : 10), "low")), outB = block("Out of stock, the most sold first", riskTable(st.out.slice(0, compact ? 5 : 10), "out", true, `Sold, ${win(d, 14)}`));
  const risk = lowB && outB ? `<div class="two risk">${lowB}${outB}</div>` : lowB || outB;
  return `${strip([
  { label: "Stock in stores, at cost", value: R(st.retailValueCents), note: `and ${R(st.dcValueCents)} at the DCs` },
  { label: "Running low", value: N(st.lowCoverCount), note: "selling items, under 7 days of stock" },
  { label: "Out, still selling", value: N(st.outCount), note: "none on hand, sold in the last 14 days" },
  { label: "Expiring within 60 days", value: R(st.expiringCents), note: st.expiredCents ? `${R(st.expiredCents)} already past expiry` : "none past expiry" },
])}
${risk}
${compact ? "" : block("Store by store, the most at risk first", byStore)}
${block("Batches expiring or expired, the most value first", exp, compact ? "" : "grow")}`;
}

function exceptionBlocks(d: ReportDoc) {
  const f = d.facts, day = period(d.all, "day");
  const ex = [...f.exceptions].filter((x) => x.refunds || x.cashVarianceCents || x.alertsOpen || x.discountCents).sort((a, b) => b.alertCents - a.alertCents || Math.abs(b.cashVarianceCents) - Math.abs(a.cashVarianceCents) || b.refunds - a.refunds).slice(0, 12);
  const tot = f.exceptions.reduce((a, x) => ({ refunds: a.refunds + x.refunds, refundCents: a.refundCents + x.refundCents, cash: a.cash + x.cashVarianceCents, shifts: a.shifts + x.shifts, short: a.short + x.shortShifts }), { refunds: 0, refundCents: 0, cash: 0, shifts: 0, short: 0 });
  const exTable = ex.length ? tbl(["Store", "Refunds", "Refunded", "Discounts", "Of sales", "Cash-up variance", "Open alerts", "At risk"], ex.map((x) => [nm(x.store), dash(x.refunds, N), dash(Math.abs(x.refundCents), R), dash(x.discountCents, R), x.salesCents && x.discountCents ? `${((x.discountCents / x.salesCents) * 100).toFixed(1)}%` : "–", x.cashVarianceCents ? `${x.cashVarianceCents > 0 ? "+" : ""}${R(x.cashVarianceCents)}` : "–", dash(x.alertsOpen, N), dash(x.alertCents, R)]), { cls: "dense", right: [1, 2, 3, 4, 5, 6, 7] }) : "";
  const alerts = f.alerts.length ? tbl(["Area", "New on the day", "Open", "Value at risk"], f.alerts.map((a) => [esc(a.label), N(a.newDay), N(a.open), R(a.cents)]), { cls: "dense", right: [1, 2, 3] }) : "";
  return `${strip([
  { label: "Refunds", value: N(tot.refunds), note: tot.refunds ? `${R(Math.abs(tot.refundCents))} refunded` : "none on the day" },
  { label: "Discounts", value: R(day.cur.discountCents), note: `${day.cur.cents ? ((day.cur.discountCents / day.cur.cents) * 100).toFixed(1) : "0"}% of sales` },
  { label: "Cash-up variance", value: `${tot.cash > 0 ? "+" : ""}${R(tot.cash)}`, note: `${tot.shifts} ${tot.shifts === 1 ? "shift" : "shifts"} counted · ${tot.short} short` },
  { label: "Loss alerts open", value: N(f.alerts.reduce((n, a) => n + a.open, 0)), note: `${R(f.alerts.reduce((n, a) => n + a.cents, 0))} at risk` },
])}
${exTable ? block("Store by store, on the day", exTable) : ""}
${block("Loss alerts by area", alerts)}`;
}

function memberBlocks(d: ReportDoc) {
  const f = d.facts, m = f.members, n = span(d);
  const joined = m.joined.slice(-n);
  const top = Math.max(...joined.map((x) => x.n));
  const sources = m.bySource.slice(0, 6).map((s) => [esc(s.source || "Direct (no link)"), N(s.members)]);
  return `${strip([
  { label: "Members", value: N(m.total), note: `${m.total ? Math.round((m.verified / m.total) * 100) : 0}% have shown an ID` },
  { label: "Joined on the day", value: N(m.newDay), note: tradingDays(d.all, d.day) < 14 ? `${N(joined.reduce((a, x) => a + x.n, 0))} ${since(d, 35)}` : `${N(m.new7)} in 7 days${m.newPrev7 ? `, ${N(m.newPrev7)} the 7 before` : ""}` },
  m.appMembers ? { label: "Opened the app", value: N(m.appMembers), note: "members, on the day" } : { label: "Shown an ID", value: N(m.verified), note: `of ${N(m.total)} members` },
  { label: "Click and collect waiting", value: N(f.online.waiting), note: `${f.online.late} past the pick-up time · ${f.online.delivering} courier orders on the way` },
])}
<div class="${sources.length > 1 ? "two w64 " : ""}grow"><section class="blk fill"><h3>Members joining each day, ${since(d, 35)}</h3>${fillChart(joined.map((j, i) => ({ label: shortDay(j.day), v: j.n, mark: i === joined.length - 1, show: n <= 14 || i === joined.length - 1 || j.n === top ? N(j.n) : "" })), { axis: false, every: n > 14 ? 7 : 1 })}</section>${sources.length > 1 ? block("Where members joined, all time", tbl(["Link or code", "Members"], sources, { cls: "dense", right: [1] })) : ""}</div>`;
}

/** Stock, then exceptions and members: one page each, or one page together when there is little of each. */
function stockAndExceptionPages(d: ReportDoc): Page[] {
  const st = d.facts.stock, exRows = d.facts.exceptions.filter((x) => x.refunds || x.cashVarianceCents || x.alertsOpen || x.discountCents).length;
  const small = Math.max(Math.min(st.lowCover.length, 5), Math.min(st.out.length, 5)) + Math.min(st.expiring.length, 4) + exRows + d.facts.alerts.length <= 14 && st.lowCover.length + st.out.length <= 10;
  if (small) return [{ title: "Stock, exceptions and members", sub: "Stock at cost, VAT excluded; counts and rand only", body: `${stockBlocks(d, true)}${exceptionBlocks(d)}${memberBlocks(d)}` }];
  return [
    { title: "Stock", sub: "At cost, VAT excluded; cover at the last 14 days' rate", body: stockBlocks(d, false) },
    { title: "Exceptions and members", sub: "Counts and rand only; the detail is in HQ", body: `${exceptionBlocks(d)}${memberBlocks(d)}` },
  ];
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
.two{display:grid;grid-template-columns:1fr 1fr;gap:7mm}.two.w64{grid-template-columns:1.55fr 1fr}.two.w55{grid-template-columns:1.1fr 1fr}
.panel{flex:1 0 auto;display:flex;flex-direction:column;margin-bottom:2mm}.panel+.panel{border-top:1px solid ${C.line};padding-top:3mm}.panel h2{font:600 14px/1.2 Outfit,Helvetica,sans-serif;color:${C.ink};margin:0 0 2.5mm}.panel .strip{margin-bottom:3mm}.panel .strip>div{padding:2mm 3mm 2mm 0}.panel .strip>div+div{padding-left:3mm}.panel .big{font-size:16px}.panel ul.ins{margin-bottom:3mm}
.legend{display:flex;gap:5mm;font-size:8.5px;color:${C.text};margin:0 0 2mm 11mm}.col.grp{flex-direction:row;align-items:flex-end;justify-content:center;gap:1px}.col.grp i{width:auto;flex:0 1 7mm}.two>.blk{min-width:0}
.grow{flex:1 0 auto;min-height:26mm;display:flex;flex-direction:column}.two.grow{display:grid;align-items:stretch}.grow>.blk{flex:1}.fill{display:flex;flex-direction:column}
.nm{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:80mm}.two .nm{max-width:54mm}.two.risk .nm{max-width:38mm;white-space:normal}.two.risk .t td:nth-child(2) .nm{max-width:21mm}
.fc{flex:1;display:flex;flex-direction:column;min-height:22mm}.plot{flex:1;position:relative}.fc.ax .plot{margin-left:11mm}.cols{position:absolute;inset:0;display:flex;align-items:flex-end;gap:1.5px}
.col{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;position:relative}.col i{display:block;width:72%;max-width:16mm;border-radius:1.5px 1.5px 0 0}.cv{font-size:8px;color:${C.text};margin-bottom:1mm;white-space:nowrap}
.gl{position:absolute;left:0;right:0;border-top:1px solid ${C.soft}}.gl b{position:absolute;right:100%;margin-right:2mm;transform:translateY(-50%);font:400 8px Inter,sans-serif;color:${C.muted}}
.ln{position:absolute;inset:0;width:100%;height:100%;overflow:visible}.xl{display:flex;gap:1.5px;margin-top:1.2mm;font-size:8px;color:${C.muted}}.fc.ax .xl{margin-left:11mm}.xl span{flex:1;text-align:center;white-space:nowrap;overflow:visible}
.axt{font:8px Inter,Helvetica,sans-serif;fill:${C.muted}}
.t{width:100%;border-collapse:collapse}.t th{font-weight:600;font-size:8.5px;color:${C.muted};text-align:left;padding:1.3mm 1.6mm;border-bottom:1px solid ${C.line};white-space:nowrap}.t td{padding:1.35mm 1.6mm;border-bottom:1px solid ${C.soft};vertical-align:baseline}.t th:first-child,.t td:first-child{padding-left:0}.t .r{text-align:right;white-space:nowrap}
.t.dense td{padding-top:1.05mm;padding-bottom:1.05mm}.t .tot td{font-weight:600;border-top:1px solid ${C.ink};border-bottom:0}
.chg{font-size:8px;font-weight:600;margin-left:4px}.mu{color:${C.muted};font-weight:400}.bar{display:inline-block;width:100%;min-width:14mm}.bar i{display:block;height:6px;border-radius:1px;background:${C.bar}}
.stack{display:flex;height:10px;border-radius:2px;overflow:hidden;margin-bottom:2mm}.stack i{display:block}.sw{display:inline-block;width:8px;height:8px;border-radius:1px;margin-right:5px;vertical-align:-1px}
.note{color:${C.muted};font-size:8.5px;margin:1.5mm 0 0}ul.ins{margin:0;padding-left:4mm}ul.ins li{margin-bottom:1.6mm;font-size:10px;line-height:1.5;color:${C.text}}ul.ins li b{font-weight:600;color:${C.ink}}ul.ins li::marker{color:${C.bar}}ul.att li{font-size:9.5px;color:${C.text}}
#mail{width:640px;padding:16px;background:#fff}#mail .axt{font-size:15px}#mail h3{font-size:17px}#mail .key{font-size:13px}`;

/** The whole report as one printable document. `#mail` is the block the email shows as a picture. */
export function reportHtml(d: ReportDoc) {
  const groups: Scope[][] = [];
  for (let i = 0; i < d.shared.length; i += 3) groups.push(d.shared.slice(i, i + 3));
  const pages = [coverPage(d), networkPage(d), costsPage(d), itemsPage(d), ...d.stores.map((s) => storePage(d, s)), ...groups.map((g, i) => sharedPage(d, g, i === 0)), wholesalePage(d), ...stockAndExceptionPages(d)].filter((p): p is Page => !!p);
  const html = pages
    .map((p, i) => `<section class="page${p.cover ? " cover" : ""}"><header><div><div class="wm">Herbal Holland</div><div class="ti">${esc(p.title)}</div></div><div class="hs">${p.cover ? "Shareholders' daily report<br>" : ""}${esc(d.dayLabel)}${p.sub ? `<br>${esc(p.sub)}` : ""}</div></header>${p.body}<footer><span>Herbal Holland shareholders' daily report · ${esc(d.dayLabel)} · confidential</span><span>Page ${i + 1} of ${pages.length}</span></footer></section>`)
    .join("");
  const n = span(d);
  const mail = `<div id="mail"><h3 style="margin-top:0;font-size:20px">Retail sales each day, ${since(d, 35)} ${avgKey(n)}</h3>${trendSvg(d.all, n, 608, 260)}</div>`;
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
  const sales = (m: Period["cur"]) => `${N(m.sales)} ${m.sales === 1 ? "sale" : "sales"}`;
  const fourth = anyWholesale(d) ? fig("Wholesale invoiced", R(wd.cur.cents), `${R(period(d.wholesale, "mtd").cur.cents)} this month`) : fig("Members", N(d.facts.members.total), `${N(d.facts.members.newDay)} joined on the day`);
  const figures = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr>${fig(`Retail sales, ${day.label}`, R(day.cur.cents), day.changePct === null ? sales(day.cur) : `${ch(day.changePct).trim()} on the same day last week`)}${fig(mtd.label, R(mtd.cur.cents), mtd.changePct === null ? sales(mtd.cur) : `${ch(mtd.changePct).trim()} on ${esc(mtd.against)}`)}</tr><tr>${fig("Gross margin on the day", `${day.cur.marginPct}%`, `${R(day.cur.profitCents)} gross profit ex VAT`)}${fourth}</tr></table>`;
  const h = (t: string) => `<h2 style="margin:0 0 8px;font:600 16px/1.3 Outfit,'Helvetica Neue',Helvetica,Arial,sans-serif;color:#0c0a09">${t}</h2>`;
  const list = (xs: Insight[]) => `<ul style="margin:0 0 20px;padding-left:20px;font:15px/1.5 ${font};color:#2f2824">${xs.map((p) => `<li style="margin:0 0 10px"><b style="color:#0c0a09">${esc(p.head)}.</b>${p.text ? ` ${esc(p.text)}` : ""}</li>`).join("")}</ul>`;
  const rows = [...d.stores, ...d.shared, { ...d.all, name: "All stores" }].map((s, i, a) => {
    const last = i === a.length - 1, b = last ? ";font-weight:600;border-top:1px solid #0c0a09" : "";
    const p0 = period(s, "day"), p2 = period(s, "mtd");
    return `<tr><td style="${td}${b}">${esc(s.name)}</td><td align="right" style="${td};white-space:nowrap${b}">${R(p0.cur.cents)}${ch(p0.changePct)}</td><td align="right" style="${td};white-space:nowrap${b}">${R(p2.cur.cents)}${ch(p2.changePct)}</td></tr>`;
  }).join("");
  const more = d.moreStores ? `<p style="margin:-12px 0 20px;font:13px/1.5 ${font};color:#6b5f57">${d.moreStores} smaller stores are in the total.</p>` : "";
  const idle = d.idle.length ? `<p style="margin:${more ? "0" : "-12px"} 0 20px;font:13px/1.5 ${font};color:#6b5f57">No sales ${d.idle.some((x) => x.ever) ? "in 35 days" : "yet"}: ${esc(d.idle.slice(0, 8).map((x) => x.name).join(", "))}${d.idle.length > 8 ? ` and ${d.idle.length - 8} more` : ""}.</p>` : "";
  const shown = d.stores.length + d.shared.length;
  const c = d.costs;
  const costRows = c ? [...c.stores.slice(0, 8), c.total].map((s, i, a) => {
    const b = i === a.length - 1 ? ";font-weight:600;border-top:1px solid #0c0a09" : "";
    return `<tr><td style="${td}${b}">${esc(s.name)}</td>${[R(s.monthlyCents), ...(c.total.starts ? [] : [s.starts ? "–" : `${s.cash.coveredPct}%`]), ((v) => (v === null ? "–" : R(v)))(s.starts ? s.needCents : s.cash.restNeedCents), R(s.dayCents)].map((v) => `<td align="right" style="${td};white-space:nowrap${b}">${v}</td>`).join("")}</tr>`;
  }).join("") : "";
  const costs = c ? `${h("Cash against fixed costs")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr><th align="left" style="${th}">Store</th><th align="right" style="${th}">A month</th>${c.total.starts ? "" : `<th align="right" style="${th}">Covered</th>`}<th align="right" style="${th}">Sales a day needed</th><th align="right" style="${th}">Now</th></tr>${costRows}</table>${list(storeCostInsights(c, d.day).slice(0, COST_POINTS))}${c.missing.length ? `<p style="margin:-12px 0 20px;font:13px/1.5 ${font};color:#6b5f57">No costs on record yet: ${esc(c.missing.slice(0, 6).join(", "))}${c.missing.length > 6 ? ` and ${c.missing.length - 6} more` : ""}.</p>` : ""}` : "";
  const pages = [shown ? `a page for ${shown === 1 ? "the store" : d.moreStores ? `each of the ${shown} largest stores` : `each of the ${shown} stores trading`}` : "", anyWholesale(d) ? "wholesale and money owed" : "", "stock and expiry", "exceptions and members"].filter(Boolean);
  return `${figures}
${h("What changed and why")}${list(d.lead.slice(0, 5))}
${h("Needs attention")}${d.attention.length ? list(d.attention.slice(0, 4)) : `<p style="margin:0 0 20px;font:15px/1.5 ${font};color:#2f2824">Nothing needs attention today.</p>`}
${h("Stores")}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr><th align="left" style="${th}">Store</th><th align="right" style="${th}">${esc(day.label)}</th><th align="right" style="${th}">${esc(mtd.label)}</th></tr>${rows}</table>${more}${idle}
${costs}
${chartCid ? `<img src="cid:${chartCid}" width="608" alt="Retail sales each day, ${since(d, 35)}" style="display:block;width:100%;max-width:608px;height:auto;margin:0 0 20px;border:0">` : ""}
<p style="margin:0 0 16px;font:13px/1.5 ${font};color:#6b5f57">${[...d.stores, ...d.shared, d.all].some((s) => s.periods.some((p) => p.changePct !== null)) ? "Changes are against the same weekday last week and the same days of last month, and only where there is a full earlier period with enough sales. " : ""}The full report is attached: the network, ${c ? "cash and fixed costs, " : ""}items, ${pages.join(", ")}.</p>`;
}
