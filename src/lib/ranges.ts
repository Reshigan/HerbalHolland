// Named date ranges for reports and dashboards (SAST business days).
import { addDays, dayKey, rangeFromParams, type DateRange } from "./format";

export const PRESETS = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
  { key: "mtd", label: "Month to date" },
  { key: "90d", label: "90 days" },
  { key: "lastmonth", label: "Last month" },
] as const;
export type PresetKey = (typeof PRESETS)[number]["key"];

export function resolveRange(sp: { range?: string; from?: string; to?: string }, fallback: PresetKey = "30d", now = new Date()): DateRange & { preset: string } {
  if (sp.from || sp.to) return { ...rangeFromParams(sp, 30, now), preset: "custom" };
  const key = (PRESETS.find((p) => p.key === sp.range)?.key ?? fallback) as PresetKey;
  const today = dayKey(now);
  const d = (n: number) => dayKey(addDays(new Date(`${today}T12:00:00+02:00`), n));
  const r = (() => {
    switch (key) {
      case "today":
        return rangeFromParams({ from: today, to: today });
      case "yesterday":
        return rangeFromParams({ from: d(-1), to: d(-1) });
      case "7d":
        return rangeFromParams({ from: d(-6), to: today });
      case "30d":
        return rangeFromParams({ from: d(-29), to: today });
      case "90d":
        return rangeFromParams({ from: d(-89), to: today });
      case "mtd":
        return rangeFromParams({ from: `${today.slice(0, 7)}-01`, to: today });
      case "lastmonth": {
        const first = new Date(`${today.slice(0, 7)}-01T12:00:00+02:00`);
        const lastPrev = dayKey(addDays(first, -1));
        return rangeFromParams({ from: `${lastPrev.slice(0, 7)}-01`, to: lastPrev });
      }
    }
  })();
  return { ...r, preset: key };
}

/** The equal-length period immediately before `r` (for deltas). */
export function previousRange(r: DateRange): DateRange {
  const to = dayKey(addDays(new Date(`${r.from}T12:00:00+02:00`), -1));
  const from = dayKey(addDays(new Date(`${r.from}T12:00:00+02:00`), -r.days));
  return rangeFromParams({ from, to });
}

export const delta = (cur: number, prev: number) => (prev ? (cur - prev) / Math.abs(prev) : null);

/** Week to date (Monday to `to`) and month to date, each with the same days a week / a month earlier. */
export function toDateRanges(to: string) {
  const at = (d: string) => new Date(`${d}T12:00:00+02:00`);
  const shift = (d: string, n: number) => dayKey(addDays(at(d), n));
  const monday = shift(to, -((at(to).getUTCDay() + 6) % 7));
  const day = Number(to.slice(8));
  const prevMonth = dayKey(addDays(at(`${to.slice(0, 7)}-01`), -1)); // last day of the month before
  const prevTo = `${prevMonth.slice(0, 8)}${String(Math.min(day, Number(prevMonth.slice(8)))).padStart(2, "0")}`;
  return {
    wtd: rangeFromParams({ from: monday, to }),
    wtdPrev: rangeFromParams({ from: shift(monday, -7), to: shift(to, -7) }),
    mtd: rangeFromParams({ from: `${to.slice(0, 7)}-01`, to }),
    mtdPrev: rangeFromParams({ from: `${prevMonth.slice(0, 8)}01`, to: prevTo }),
  };
}
