// Pure FormData / input parsing for HQ server actions. Everything the browser sends is
// untrusted text: these helpers normalise it and never throw.
import { isEmail } from "@/lib/email";
import { str } from "@/server/store/rules";

// The basics are defined once, with the store back office's rules, so both consoles read input the same way.
export { str, bool, list, parseRand, parseLocal, toLocalInput, clock } from "@/server/store/rules";
export const opt = (fd: FormData, name: string) => str(fd, name) || null;

/** "6" / "6.5%" → basis points (600 / 650). */
export function parsePctToBps(raw: string | null | undefined): number | null {
  const s = String(raw ?? "").replace(/[%\s]/g, "").replace(",", "."); // 2,5 as well as 2.5
  if (!s || !/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

/** "7.5", "7,5" and "1 500" or "1,500" as people write them here; anything unclear ("5 0", "1,5,0") is not a number. */
export function parseNum(raw: string | null | undefined): number | null {
  let s = String(raw ?? "").trim().replace(/−/g, "-");
  if (/^-?\d{1,3}([\s,]\d{3})+([.,]\d{1,2})?$/.test(s) && !/^-?0/.test(s)) s = s.replace(/[\s,](?=\d{3}(\D|$))/g, ""); // thousands
  s = s.replace(/^(-?\d*),(\d+)$/, "$1.$2");
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function parseInt10(raw: string | null | undefined): number | null {
  const n = parseNum(raw);
  return n != null && Number.isInteger(n) ? n : null;
}

/** <input type="date"> (SAST calendar day) → start of that day in SAST as a UTC Date. */
export function parseDay(raw: string | null | undefined): Date | null {
  const s = String(raw ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00+02:00`) : null;
}

/** "16:30" (or "9:30") → minutes after midnight. */
export function parseClock(raw: string | null | undefined): number | null {
  const m = String(raw ?? "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/** Comma or newline separated text → trimmed unique values. */
export const splitList = (raw: string) => [...new Set(raw.split(/[\n,]/).map((s) => s.trim()).filter(Boolean))];

export { slugify } from "@/lib/format";

/** Builds a query string from params, dropping empty values. */
export function qs(params: Record<string, string | number | null | undefined>) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v != null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

/**
 * NCC opt-out registry / refusal list import: one value per line or comma separated.
 * Phones are normalised to E.164 (+27…), emails lower-cased; anything else is rejected.
 */
export function parseSuppressionList(raw: string, normalisePhone: (s: string) => string | null) {
  const values = new Set<string>();
  const rejected: string[] = [];
  for (const cell of raw.split(/[\n,;\t]/).map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean)) {
    if (/^(phone|msisdn|mobile|email|number|value)$/i.test(cell)) continue; // header row
    if (cell.includes("@")) {
      const e = cell.toLowerCase();
      if (isEmail(e)) values.add(e);
      else rejected.push(cell);
      continue;
    }
    const p = normalisePhone(cell);
    if (p) values.add(p);
    else rejected.push(cell);
  }
  return { values: [...values], rejected };
}
