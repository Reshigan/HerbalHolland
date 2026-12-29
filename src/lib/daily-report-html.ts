// The daily report as a document (pure): the printed PDF's pages and the charts the email shows, as HTML with inline
// SVG. One page for all stores, one per store, then products and members. Colours are the brand's (globals.css).
import type { Period, Scope } from "./daily-analytics";
import { shortDay } from "./daily-analytics";

export type ReportDoc = {
  dayLabel: string;
  all: Scope;
  stores: Scope[];
  moreStores: number; // stores left out of the per-store pages (the largest are shown)
  wholesale: Scope; // trade sales, all agents and direct orders together
  agents: Scope[]; // per sales agent (the account's agent), then the accounts without one
  together: Scope; // retail and wholesale
  heat: Record<string, number[][]>; // scope id → [weekday Mon..Sun][hour 0..23] sales count, the last 28 days
  insights: string[];
  products: { name: string; units: number; cents: number; prevCents: number }[]; // the last 7 days, ex VAT
  categories: { name: string; cents: number; prevCents: number }[]; // the last 30 days, ex VAT
  members: { total: number; verified: number; joined: { day: string; n: number }[]; appMembers: number; orders: number; ordersWaiting: number };
  fontBase: string | null; // where the brand fonts are served from
};

const C = { ink: "#0c0a09", text: "#2f2824", muted: "#6b5f57", line: "#ddd5cc", soft: "#f4eee8", page: "#fbf7f3", brand: "#f5913c", bar: "#d9621f", up: "#1d7a3c", down: "#b32f2f", prev: "#c9bfb5" };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const R = (cents: number) => `R${Math.round(cents / 100).toLocaleString("en-US")}`;
const Rk = (cents: number) => (Math.abs(cents) >= 100_000_000 ? `R${(cents / 100_000_000).toFixed(1).replace(".0", "")}m` : Math.abs(cents) >= 1_000_000 ? `R${Math.round(cents / 100_000)}k` : R(cents));
const N = (n: number) => n.toLocaleString("en-US");
const pct = (cur: number, prev: number) => (prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null);
const delta = (p: number | null) => (p === null ? `<span class="d" style="color:${C.muted}">no full earlier period</span>` : p === 0 ? `<span class="d" style="color:${C.muted}">no change</span>` : `<span class="d" style="color:${p > 0 ? C.up : C.down}">${p > 0 ? "▲" : "▼"} ${Math.abs(p)}%</span>`);
const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((m) => m >= v)!;
};

/** Daily takings as columns with the 7-day average as a line. */
function trendChart(s: Scope, w = 700, h = 190) {
  const padL = 44, padB = 20, padT = 8, iw = w - padL - 4, ih = h - padB - padT;
  const max = niceMax(Math.max(...s.daily.map((d) => Math.max(d.cents, d.avg7))));
  const step = iw / s.daily.length, bw = step * 0.68;
  const y = (v: number) => padT + ih - (v / max) * ih;
  const grid = [0, 0.5, 1].map((f) => `<line x1="${padL}" x2="${w}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="${C.line}" stroke-width="1"/><text x="${padL - 6}" y="${y(max * f) + 3}" text-anchor="end" class="ax">${Rk(max * f)}</text>`).join("");
  const bars = s.daily.map((d, i) => `<rect x="${(padL + i * step + (step - bw) / 2).toFixed(1)}" y="${y(Math.max(0, d.cents)).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0, (Math.max(0, d.cents) / max) * ih).toFixed(1)}" rx="1.5" fill="${i === s.daily.length - 1 ? C.bar : "#edb48d"}"/>`).join("");
  const line = s.daily.map((d, i) => `${i ? "L" : "M"}${(padL + i * step + step / 2).toFixed(1)} ${y(d.avg7).toFixed(1)}`).join(" ");
  const labels = s.daily.map((d, i) => (i % 7 === 6 || i === 0 ? `<text x="${(padL + i * step + step / 2).toFixed(1)}" y="${h - 5}" text-anchor="${i === s.daily.length - 1 ? "end" : "middle"}" class="ax">${shortDay(d.day)}</text>` : "")).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Daily sales, last 35 days">${grid}${bars}<path d="${line}" fill="none" stroke="${C.ink}" stroke-width="2" stroke-linejoin="round"/>${labels}</svg>`;
}

/** Labelled columns (months, weekdays): the last one, or the marked one, in the brand colour. */
function columns(items: { label: string; cents: number; note?: string }[], mark: number, w = 330, h = 150) {
  const padB = 20, padT = 16, ih = h - padB - padT;
  const max = niceMax(Math.max(...items.map((i) => i.cents)));
  const step = w / items.length, bw = step * 0.62;
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">${items
    .map((it, i) => {
      const bh = (Math.max(0, it.cents) / max) * ih, x = i * step + (step - bw) / 2;
      return `<rect x="${x.toFixed(1)}" y="${(padT + ih - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${i === mark ? C.bar : C.prev}"/><text x="${(x + bw / 2).toFixed(1)}" y="${(padT + ih - bh - 4).toFixed(1)}" text-anchor="middle" class="ax" fill="${C.text}">${Rk(it.cents)}</text><text x="${(x + bw / 2).toFixed(1)}" y="${h - 5}" text-anchor="middle" class="ax">${esc(it.label)}${it.note ?? ""}</text>`;
    })
    .join("")}</svg>`;
}

/** When the shop is busy: sales by weekday and hour, darker = more. */
function heatmap(grid: number[][] | undefined) {
  if (!grid) return "";
  const hours = Array.from({ length: 24 }, (_, i) => i).filter((hr) => grid.some((row) => row[hr] > 0));
  if (!hours.length) return `<p class="note">No sales in the last 28 days.</p>`;
  const from = hours[0], to = hours[hours.length - 1], n = to - from + 1;
  const max = Math.max(...grid.flat());
  const cw = 300 / n, ch = 15, padL = 28;
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const cells = grid.map((row, d) => `<text x="0" y="${d * (ch + 2) + 11}" class="ax">${days[d]}</text>` + Array.from({ length: n }, (_, i) => `<rect x="${(padL + i * cw).toFixed(1)}" y="${d * (ch + 2)}" width="${(cw - 2).toFixed(1)}" height="${ch}" rx="2" fill="${C.bar}" fill-opacity="${(0.06 + 0.94 * (row[from + i] / max)).toFixed(2)}"/>`).join("")).join("");
  const labels = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? `<text x="${(padL + i * cw + cw / 2).toFixed(1)}" y="${7 * (ch + 2) + 10}" text-anchor="middle" class="ax">${String(from + i).padStart(2, "0")}</text>` : "")).join("");
  return `<svg viewBox="0 0 ${padL + 300} ${7 * (ch + 2) + 14}" width="100%" role="img" aria-label="Sales by weekday and hour">${cells}${labels}</svg>`;
}

function tiles(s: Scope) {
  return `<div class="tiles">${s.periods
    .map((p: Period) => `<div class="tile"><div class="lab">${esc(p.label)}</div><div class="big">${R(p.cur.cents)}</div>${delta(p.changePct)}<div class="sub">against ${R(p.prev.cents)}<br>${esc(p.against)}</div><div class="mini">${N(p.cur.sales)} sales · basket ${R(p.cur.basketCents)}</div></div>`)
    .join("")}</div>`;
}

/** Rows of measures against the four periods, each with its change on the period before. */
function measures(s: Scope, trade = false) {
  // name, value, format, change as a percentage (else a difference), more is better (else the change is shown plain)
  const rows: [string, (m: Period["cur"]) => number, (v: number) => string, boolean, boolean][] = [
    ["Sales", (m) => m.sales, N, true, true],
    ["Average basket", (m) => m.basketCents, R, true, true],
    ["Items per sale", (m) => m.unitsPerSale, (v) => v.toFixed(1), true, true],
    ["With a member's card", (m) => m.memberPct, (v) => `${v}%`, false, true],
    ["Gross margin", (m) => m.marginPct, (v) => `${v}%`, false, true],
    ["Discounts given", (m) => m.discountCents, R, true, false],
    ["Refunds", (m) => m.refunds, N, false, false],
  ];
  const shown = trade ? rows.filter(([n]) => ["Sales", "Average basket", "Gross margin", "Refunds"].includes(n)).map((r): typeof r => (r[0] === "Sales" ? ["Invoices", r[1], r[2], r[3], r[4]] : r[0] === "Average basket" ? ["Average invoice", r[1], r[2], r[3], r[4]] : r[0] === "Refunds" ? ["Credit notes", r[1], r[2], r[3], r[4]] : r)) : rows;
  return `<table class="t"><thead><tr><th></th>${s.periods.map((p) => `<th class="r">${esc(trade ? p.label.replace(" 2026", "") : p.label)}</th>`).join("")}</tr></thead><tbody>${shown
    .map(([name, get, fmt, rel, good]) => `<tr><td>${name}</td>${s.periods.map((p) => {
      const a = get(p.cur), b = get(p.prev);
      const ch = p.changePct === null ? null : rel ? pct(a, b) : a - b;
      const tag = ch === null || ch === 0 || trade ? "" : `<span class="chg" style="color:${!good ? C.muted : ch > 0 ? C.up : C.down}">${ch > 0 ? "+" : ""}${ch}${rel ? "%" : name === "Refunds" ? "" : " pts"}</span>`;
      return `<td class="r">${fmt(a)}${tag}</td>`;
    }).join("")}</tr>`)
    .join("")}</tbody></table>`;
}

function tender(s: Scope) {
  const t = s.tender, sum = t.card + t.cash + t.other;
  if (sum <= 0) return `<p class="note">No payments in the last 28 days.</p>`;
  const parts: [string, number, string][] = [["Card", t.card, C.bar], ["Cash", t.cash, C.ink], ["Other", t.other, C.prev]];
  return `<div class="stack">${parts.filter((p) => p[1] > 0).map(([, v, col]) => `<i style="width:${((v / sum) * 100).toFixed(1)}%;background:${col}"></i>`).join("")}</div><div class="legend">${parts.filter((p) => p[1] > 0).map(([n, v, col]) => `<span><b style="background:${col}"></b>${n} ${Math.round((v / sum) * 100)}% · ${R(v)}</span>`).join("")}</div>`;
}

const head = (d: ReportDoc, title: string, sub: string) => `<header><div><div class="wm">Herbal Holland</div><div class="tag">Dutch heritage. African soil.</div></div><div class="hr"><div class="ti">${esc(title)}</div><div class="tag">${esc(sub)}</div></div></header>`;

function scopePage(d: ReportDoc, s: Scope, title: string, extra = "") {
  return `<section class="page">${head(d, title, `Daily report · ${d.dayLabel}`)}${tiles(s)}
<h3>Sales each day, last 35 days <span class="key"><b style="background:${C.ink}"></b>7-day average</span></h3>${trendChart(s)}
<div class="two"><div><h3>Month on month</h3>${columns(s.months.map((m) => ({ label: m.label, cents: m.cents, note: m.partial ? " so far" : "" })), s.months.length - 1)}</div><div><h3>Average by weekday, last 8 weeks</h3>${columns(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label, i) => ({ label, cents: s.weekday[i] })), s.weekday.indexOf(Math.max(...s.weekday)))}</div></div>
<h3>The measures</h3>${measures(s)}
<div class="two"><div><h3>Busy hours, last 28 days</h3>${heatmap(d.heat[s.id])}</div><div><h3>How people paid, last 28 days</h3>${tender(s)}${extra}</div></div></section>`;
}

/** Stores side by side: each period's sales with its change, and the share of the week. */
function storeTable(d: ReportDoc) {
  const wk = (s: Scope) => s.periods[1].cur.cents;
  const max = Math.max(1, ...d.stores.map(wk));
  const row = (s: Scope, bold = false) => `<tr${bold ? ' class="tot"' : ""}><td>${esc(s.name)}</td>${s.periods.map((p) => `<td class="r">${R(p.cur.cents)}${!p.changePct ? "" : `<span class="chg" style="color:${p.changePct > 0 ? C.up : C.down}">${p.changePct > 0 ? "+" : ""}${p.changePct}%</span>`}</td>`).join("")}<td class="barc">${bold ? "" : `<i style="width:${((Math.max(0, wk(s)) / max) * 100).toFixed(0)}%"></i>`}</td></tr>`;
  return `<table class="t"><thead><tr><th>Store</th>${d.all.periods.map((p) => `<th class="r">${esc(p.label)}</th>`).join("")}<th>Last 7 days</th></tr></thead><tbody>${d.stores.map((s) => row(s)).join("")}${row({ ...d.all, name: "All stores" }, true)}</tbody></table>${d.moreStores ? `<p class="note">The ${d.stores.length} largest stores are listed; ${d.moreStores} more are in the total.</p>` : ""}`;
}

/** Retail against wholesale: each period's sales, its change, and wholesale's share of the two together. */
function splitTable(d: ReportDoc) {
  const row = (name: string, s: Scope, bold = false) => `<tr${bold ? ' class="tot"' : ""}><td>${name}</td>${s.periods.map((p, i) => {
    const share = !bold && d.together.periods[i].cur.cents > 0 ? `<span class="chg" style="color:${C.muted}">${Math.round((p.cur.cents / d.together.periods[i].cur.cents) * 100)}% of all</span>` : "";
    return `<td class="r">${R(p.cur.cents)}${!p.changePct ? "" : `<span class="chg" style="color:${p.changePct > 0 ? C.up : C.down}">${p.changePct > 0 ? "+" : ""}${p.changePct}%</span>`}${share}</td>`;
  }).join("")}</tr>`;
  return `<table class="t"><thead><tr><th></th>${d.all.periods.map((p) => `<th class="r">${esc(p.label)}</th>`).join("")}</tr></thead><tbody>${row("Retail (stores)", d.all)}${row("Wholesale (agents)", d.wholesale)}${row("Together", d.together, true)}</tbody></table>`;
}

/** The wholesale page: the trade channel's own figures and trend, then agent by agent. */
function wholesalePage(d: ReportDoc) {
  const s = d.wholesale;
  const wk = (a: Scope) => a.periods[1].cur.cents;
  const max = Math.max(1, ...d.agents.map(wk));
  const rows = d.agents.map((a) => `<tr><td style="white-space:nowrap">${esc(a.name)}</td>${a.periods.map((p) => `<td class="r">${R(p.cur.cents)}${!p.changePct ? "" : `<span class="chg" style="color:${p.changePct > 0 ? C.up : C.down}">${p.changePct > 0 ? "+" : ""}${p.changePct}%</span>`}</td>`).join("")}<td class="barc" style="width:16%"><i style="width:${((Math.max(0, wk(a)) / max) * 100).toFixed(0)}%"></i></td></tr>`).join("");
  return `<section class="page">${head(d, "Wholesale: agents", `Daily report · ${d.dayLabel}`)}${tiles(s)}
<h3>Invoiced each day, last 35 days <span class="key"><b style="background:${C.ink}"></b>7-day average</span></h3>${trendChart(s)}
<h3>Agent by agent (tax invoices, VAT included)</h3>${d.agents.length ? `<table class="t"><thead><tr><th>Agent</th>${s.periods.map((p) => `<th class="r">${esc(p.label)}</th>`).join("")}<th>Last 7 days</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="note">No agents yet.</p>`}
<p class="note">An invoice counts for the agent who looks after the account today. Orders an account places itself, with no agent, are under Direct.</p>
<div class="two"><div><h3>Month on month</h3>${columns(s.months.map((m) => ({ label: m.label, cents: m.cents, note: m.partial ? " so far" : "" })), s.months.length - 1)}</div><div><h3>The measures</h3>${measures(s, true)}</div></div></section>`;
}

function rankBars(items: { name: string; cents: number; prevCents: number; right?: string }[]) {
  if (!items.length) return `<p class="note">Nothing sold in this period.</p>`;
  const max = Math.max(1, ...items.map((i) => i.cents));
  return `<table class="t rank"><tbody>${items.map((i) => {
    const ch = pct(i.cents, i.prevCents);
    return `<tr><td>${esc(i.name)}</td><td class="barc"><i style="width:${((Math.max(0, i.cents) / max) * 100).toFixed(0)}%"></i></td><td class="r">${i.right ? `${i.right} · ` : ""}${R(i.cents)}${ch === null ? `<span class="chg" style="color:${C.muted}">new</span>` : `<span class="chg" style="color:${ch >= 0 ? C.up : C.down}">${ch >= 0 ? "+" : ""}${ch}%</span>`}</td></tr>`;
  }).join("")}</tbody></table>`;
}

function lastPage(d: ReportDoc) {
  const m = d.members, max = Math.max(1, ...m.joined.map((j) => j.n));
  const w = 700, h = 110, step = w / m.joined.length;
  const joined = `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Members joining each day">${m.joined.map((j, i) => `<rect x="${(i * step + step * 0.16).toFixed(1)}" y="${(8 + (h - 28) * (1 - j.n / max)).toFixed(1)}" width="${(step * 0.68).toFixed(1)}" height="${((h - 28) * (j.n / max)).toFixed(1)}" rx="1.5" fill="${C.bar}"/>${i % 7 === 6 || i === 0 ? `<text x="${(i === 0 ? 0 : i === m.joined.length - 1 ? w : i * step + step / 2).toFixed(1)}" y="${h - 5}" text-anchor="${i === 0 ? "start" : i === m.joined.length - 1 ? "end" : "middle"}" class="ax">${shortDay(j.day)}</text>` : ""}`).join("")}</svg>`;
  const total = m.joined.reduce((n, j) => n + j.n, 0);
  return `<section class="page">${head(d, "Products and members", `Daily report · ${d.dayLabel}`)}
<h3>Best sellers, last 7 days against the 7 before (ex VAT)</h3>${rankBars(d.products.map((p) => ({ ...p, right: `${N(p.units)} sold` })))}
<h3>Categories, last 30 days against the 30 before (ex VAT)</h3>${rankBars(d.categories)}
<h3>Members joining each day, last 35 days</h3>${joined}
<div class="tiles"><div class="tile"><div class="lab">Members</div><div class="big">${N(m.total)}</div><div class="sub">${N(total)} joined in 35 days</div></div><div class="tile"><div class="lab">ID checked</div><div class="big">${m.total ? Math.round((m.verified / m.total) * 100) : 0}%</div><div class="sub">${N(m.verified)} of ${N(m.total)}</div></div><div class="tile"><div class="lab">Opened the app</div><div class="big">${m.appMembers}</div><div class="sub">members, on the day</div></div><div class="tile"><div class="lab">Click and collect</div><div class="big">${m.orders}</div><div class="sub">placed on the day · ${m.ordersWaiting} waiting now</div></div></div></section>`;
}

const css = (d: ReportDoc) => `${d.fontBase ? `@font-face{font-family:Outfit;font-weight:600;src:url(${d.fontBase}/outfit-600.ttf)}@font-face{font-family:Outfit;font-weight:700;src:url(${d.fontBase}/outfit-700.ttf)}@font-face{font-family:Inter;font-weight:400;src:url(${d.fontBase}/inter-400.ttf)}@font-face{font-family:Inter;font-weight:600;src:url(${d.fontBase}/inter-600.ttf)}` : ""}
@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;background:${C.page};color:${C.text};font:400 11px/1.45 Inter,-apple-system,'Segoe UI',Helvetica,sans-serif;font-variant-numeric:tabular-nums;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;min-height:297mm;padding:0 12mm 10mm;break-after:page;background:${C.page}}.page:last-child{break-after:auto}
header{display:flex;justify-content:space-between;align-items:flex-end;background:${C.ink};color:#fff;margin:0 -12mm 7mm;padding:9mm 12mm 6mm;border-bottom:3px solid ${C.brand}}
.wm{font:700 22px/1 Outfit,Helvetica,sans-serif;color:${C.brand}}.ti{font:600 17px/1.1 Outfit,Helvetica,sans-serif}.tag{font-size:10px;color:#cfc6bd;margin-top:4px}.hr{text-align:right}
h3{font:600 12px/1.2 Outfit,Helvetica,sans-serif;color:${C.ink};margin:6mm 0 2.5mm}.key{font:400 10px Inter,sans-serif;color:${C.muted};margin-left:8px}.key b,.legend b{display:inline-block;width:10px;height:3px;margin-right:4px;vertical-align:middle}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm}.tile{background:#fff;border:1px solid ${C.line};border-radius:10px;padding:3.5mm}
.lab{font-size:10px;color:${C.muted}}.big{font:700 21px/1.15 Outfit,Helvetica,sans-serif;color:${C.ink};margin-top:1mm}.d{font-weight:600;font-size:11px}.sub{font-size:9.5px;color:${C.muted};margin-top:1mm}.mini{font-size:9.5px;color:${C.text};margin-top:1.5mm;padding-top:1.5mm;border-top:1px solid ${C.soft}}
.two{display:grid;grid-template-columns:1fr 1fr;gap:8mm}.ax{font:9px Inter,Helvetica,sans-serif;fill:${C.muted}}
.t{width:100%;border-collapse:collapse}.t th{font-weight:600;font-size:9.5px;color:${C.muted};text-align:left;padding:1.5mm 2mm;border-bottom:1px solid ${C.line}}.t td{padding:1.6mm 2mm;border-bottom:1px solid ${C.soft}}.t .r{text-align:right;white-space:nowrap}.t .tot td{font-weight:600;border-top:1px solid ${C.ink};border-bottom:0}
.chg{font-size:9px;font-weight:600;margin-left:5px}.barc{width:26%}.barc i{display:block;height:8px;border-radius:2px;background:${C.bar}}.rank td:first-child{width:38%}
.stack{display:flex;height:14px;border-radius:4px;overflow:hidden}.stack i{display:block}.legend{margin-top:2mm;font-size:10px}.legend span{margin-right:10px;white-space:nowrap}.legend b{height:8px;border-radius:2px}
.note{color:${C.muted};font-size:10px;margin:2mm 0 0}ul.ins{margin:0;padding-left:4.5mm}ul.ins li{margin-bottom:1.2mm}
#mail{width:640px;padding:16px;background:#fff}`;

/** The whole report as one printable document. `#mail` is the block the email shows as a picture. */
export function reportHtml(d: ReportDoc) {
  const overview = `<section class="page">${head(d, "All stores", `Daily report · ${d.dayLabel}`)}${tiles(d.all)}
<h3>Retail and wholesale</h3>${splitTable(d)}
<h3>Sales each day, last 35 days <span class="key"><b style="background:${C.ink}"></b>7-day average</span></h3>${trendChart(d.all)}
<h3>What the numbers say</h3><ul class="ins">${(d.insights.length ? d.insights : ["Nothing needs attention."]).map((i) => `<li>${esc(i)}</li>`).join("")}</ul>
<h3>Store by store</h3>${storeTable(d)}
<div class="two"><div><h3>Month on month</h3>${columns(d.all.months.map((m) => ({ label: m.label, cents: m.cents, note: m.partial ? " so far" : "" })), d.all.months.length - 1)}</div><div><h3>Average by weekday, last 8 weeks</h3>${columns(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label, i) => ({ label, cents: d.all.weekday[i] })), d.all.weekday.indexOf(Math.max(...d.all.weekday)))}</div></div></section>`;
  const allDetail = `<section class="page">${head(d, "All stores: the detail", `Daily report · ${d.dayLabel}`)}<h3>The measures</h3>${measures(d.all)}<div class="two"><div><h3>Busy hours, last 28 days</h3>${heatmap(d.heat[d.all.id])}</div><div><h3>How people paid, last 28 days</h3>${tender(d.all)}</div></div></section>`;
  const mail = `<div id="mail"><h3 style="margin-top:0">All stores: sales each day, last 35 days <span class="key"><b style="background:${C.ink}"></b>7-day average</span></h3>${trendChart(d.all, 608, 170)}<div class="two" style="gap:16px"><div><h3>Month on month</h3>${columns(d.all.months.map((m) => ({ label: m.label, cents: m.cents })), d.all.months.length - 1, 296, 140)}</div><div><h3>Average by weekday</h3>${columns(["M", "T", "W", "T", "F", "S", "S"].map((label, i) => ({ label, cents: d.all.weekday[i] })), d.all.weekday.indexOf(Math.max(...d.all.weekday)), 296, 140)}</div></div></div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Herbal Holland daily report, ${esc(d.dayLabel)}</title><style>${css(d)}</style></head><body>${overview}${allDetail}${d.stores.map((s) => scopePage(d, s, s.name)).join("")}${wholesalePage(d)}${lastPage(d)}<div class="noprint">${mail}</div><style>@media print{.noprint{display:none}}</style></body></html>`;
}

/** The email's own figures, as tables every mail client draws: the four periods for all stores, then each store. */
export function reportEmailBody(d: ReportDoc, chartCid: string | null) {
  const td = "padding:8px 10px;border-bottom:1px solid #f4eee8;font:14px/1.4 Inter,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#2f2824";
  const chg = (p: number | null) => (!p ? "" : ` <span style="font-size:12px;font-weight:600;color:${p > 0 ? C.up : C.down}">${p > 0 ? "▲" : "▼"} ${Math.abs(p)}%</span>`);
  const tile = (p: Period) => `<td width="25%" valign="top" style="padding:4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #ddd5cc;border-radius:10px"><tr><td style="padding:10px;font:12px/1.4 Inter,Helvetica,Arial,sans-serif;color:#6b5f57">${esc(p.label)}<div style="font:700 19px/1.2 Outfit,'Helvetica Neue',Helvetica,Arial,sans-serif;color:#0c0a09;margin:3px 0">${R(p.cur.cents)}</div>${chg(p.changePct).trim() || "&nbsp;"}<div style="font-size:11px;margin-top:3px">against ${R(p.prev.cents)}</div></td></tr></table></td>`;
  const rows = [...d.stores, { ...d.all, name: "All stores" }].map((s, i, a) => `<tr><td style="${td}${i === a.length - 1 ? ";font-weight:600;border-top:1px solid #0c0a09" : ""}">${esc(s.name)}</td>${s.periods.map((p) => `<td align="right" style="${td};white-space:nowrap${i === a.length - 1 ? ";font-weight:600;border-top:1px solid #0c0a09" : ""}">${R(p.cur.cents)}${chg(p.changePct)}</td>`).join("")}</tr>`).join("");
  const th = "padding:6px 10px;font:600 12px Inter,Helvetica,Arial,sans-serif;color:#6b5f57;border-bottom:1px solid #ddd5cc";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -4px 16px"><tr>${d.all.periods.map(tile).join("")}</tr></table>
${chartCid ? `<img src="cid:${chartCid}" width="608" alt="All stores: daily sales for 35 days with the 7-day average, month on month, and the average by weekday" style="display:block;width:100%;max-width:608px;height:auto;margin:0 0 20px;border:0">` : ""}
<ul style="margin:0 0 20px;padding-left:20px;font:15px/1.5 Inter,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#2f2824">${(d.insights.length ? d.insights : ["Nothing needs attention."]).map((p) => `<li style="margin:0 0 8px">${esc(p)}</li>`).join("")}</ul>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px"><tr><th align="left" style="${th}">Store</th>${d.all.periods.map((p) => `<th align="right" style="${th}">${esc(p.label)}</th>`).join("")}</tr>${rows}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px"><tr><th align="left" style="${th}">Retail and wholesale</th>${d.all.periods.map((p) => `<th align="right" style="${th}">${esc(p.label)}</th>`).join("")}</tr>${[["Retail (stores)", d.all] as const, ["Wholesale (agents)", d.wholesale] as const, ...d.agents.map((a) => [`\u00a0\u00a0${a.name}`, a] as const), ["Together", d.together] as const].map(([name, s], i, a) => `<tr><td style="${td}${i === a.length - 1 ? ";font-weight:600;border-top:1px solid #0c0a09" : ""}">${esc(name)}</td>${s.periods.map((p) => `<td align="right" style="${td};white-space:nowrap${i === a.length - 1 ? ";font-weight:600;border-top:1px solid #0c0a09" : ""}">${R(p.cur.cents)}${chg(p.changePct)}</td>`).join("")}</tr>`).join("")}</table>
<p style="margin:0 0 16px;font:13px/1.5 Inter,Helvetica,Arial,sans-serif;color:#6b5f57">Each figure is set against the period before it: the same weekday last week, the 7 days before, the same days of last month, and the month before. The attached PDF has a page for every store, a page for wholesale agent by agent, busy hours, how people paid, best sellers, categories and members.</p>`;
}
