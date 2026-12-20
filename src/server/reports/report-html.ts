// A report as one printable HTML page (summary tiles, then every table): the source of the PDF
// in the HQ console's "Download PDF" and of the PDF attached to scheduled report emails.
import { csvValue } from "@/lib/csv";
import { zar } from "@/lib/money";
import { esc } from "../email";
import type { Format, ReportResult, Table } from "./types";

function cell(v: unknown, f?: Format) {
  if (v == null || v === "") return "";
  if (f === "zar") return zar(Number(v));
  if (f === "pct") return Number.isFinite(Number(v)) ? `${(Number(v) * 100).toFixed(1)}%` : "";
  if (f === "number" || f === "points") return Number.isFinite(Number(v)) ? Number(v).toLocaleString("en-ZA", { maximumFractionDigits: 1 }) : "";
  if (f && f !== "text" && f !== "badge") return csvValue(v, f);
  return typeof v === "boolean" ? (v ? "Yes" : "No") : Array.isArray(v) ? v.join(", ") : String(v);
}

const right = (f?: Format) => f === "zar" || f === "pct" || f === "number" || f === "points";

function table(t: Table) {
  const cols = t.columns.filter((c) => !c.csvOnly);
  if (!cols.length) return "";
  const head = cols.map((c) => `<th class="${right(c.format) ? "r" : ""}">${esc(c.label)}</th>`).join("");
  const row = (r: Record<string, unknown>, cls = "") =>
    `<tr class="${cls}">${cols.map((c) => `<td class="${right(c.format) ? "r" : ""}">${esc(cell(r[c.key], c.format))}</td>`).join("")}</tr>`;
  const body = t.rows.length ? t.rows.map((r) => row(r, r._style ?? "")).join("") : `<tr><td colspan="${cols.length}" class="muted">Nothing in this period.</td></tr>`;
  return `${t.title ? `<h2>${esc(t.title)}</h2>` : ""}${t.description ? `<p class="muted">${esc(t.description)}</p>` : ""}
<table><thead><tr>${head}</tr></thead><tbody>${body}${t.totals ? row(t.totals, "strong") : ""}</tbody></table>`;
}

export function reportHtml(o: { title: string; scopeLabel: string; rangeLabel: string; result: ReportResult; generated: string }) {
  const r = o.result;
  const tiles = (r.summary ?? [])
    .map((s) => `<div class="tile"><div class="muted">${esc(s.label)}</div><div class="big">${esc(cell(s.value, s.format) || "—")}</div>${
      s.delta != null ? `<div class="muted">${s.delta >= 0 ? "+" : ""}${(s.delta * 100).toFixed(1)}% vs prior</div>` : ""
    }${s.sub ? `<div class="muted">${esc(s.sub)}</div>` : ""}</div>`)
    .join("");
  const extras = r.extra ?? [];
  const tables = [...extras.filter((t) => t.position === "before"), r, ...extras.filter((t) => t.position !== "before")].map(table).join("");
  return `<!doctype html><html lang="en-ZA"><head><meta charset="utf-8"/><title>${esc(o.title)}</title><style>
@page{size:A4 landscape;margin:10mm}
body{font-family:Inter,Arial,sans-serif;color:#1C1917;font-size:10px;margin:0}
header{border-bottom:4px solid #F5913C;padding-bottom:6px;margin-bottom:10px}
h1{font-size:18px;margin:0}h2{font-size:13px;margin:16px 0 4px;break-after:avoid}
.muted{color:#6B5F57}.tiles{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}
.tile{border:1px solid #E7E1DA;border-radius:8px;padding:6px 10px;min-width:140px}.big{font-size:15px;font-weight:700}
table{border-collapse:collapse;width:100%}th,td{padding:3px 5px;border-bottom:1px solid #EEE8E2;text-align:left}
th{background:#F7F3EE;font-weight:600}.r{text-align:right;font-variant-numeric:tabular-nums}
tr{break-inside:avoid}tr.strong td{font-weight:700;border-top:1px solid #1C1917}tr.section td{font-weight:700;background:#FBF8F4}tr.muted td{color:#6B5F57}
</style></head><body>
<header><h1>Herbal Holland · ${esc(o.title)}</h1><div class="muted">${esc(o.scopeLabel)} · ${esc(o.rangeLabel)} · ${esc(o.generated)}</div></header>
${tiles ? `<div class="tiles">${tiles}</div>` : ""}${tables}${r.note ? `<p class="muted">${esc(r.note)}</p>` : ""}
</body></html>`;
}
