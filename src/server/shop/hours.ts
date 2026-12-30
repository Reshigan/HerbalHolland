// Store opening hours in South African time (pure, shared by the store finder,
// store pages and the in-store menu board). Hours are stored per weekday as
// { mon: ["09:00", "20:00"], … }; a missing or null day means closed. A close of
// "late" is open-ended: the store counts as open until midnight, and no closing time is ever shown.
import { TZ } from "@/lib/format";

export const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type DayKey = (typeof DAY_KEYS)[number];
export type Hours = Partial<Record<DayKey, [string, string] | null>>;

const DAY_NAME: Record<DayKey, string> = { sun: "Sunday", mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday" };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const LATE = "late";

/** Validates the JSON column; anything malformed is treated as closed. */
export function parseHours(raw: unknown): Hours {
  const out: Hours = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of DAY_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (Array.isArray(v) && v.length === 2 && TIME.test(String(v[0])) && (v[1] === LATE || TIME.test(String(v[1])))) out[k] = [String(v[0]), String(v[1])];
  }
  return out;
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Minute of the day a store closes; midnight when it trades late or past midnight. */
const closeMin = ([o, c]: [string, string]) => (c === LATE || c <= o ? 24 * 60 : toMin(c));
const span = ([o, c]: [string, string]) => (c === LATE ? `${o} till late` : `${o}–${c}`);

function sastNow(at: Date) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(at);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { day, minute: (Number(get("hour")) % 24) * 60 + Number(get("minute")) };
}

export type OpenState = {
  open: boolean;
  /** No hours published yet (a new store before HQ fills them in). */
  unknown?: boolean;
  /** Short status for badges, e.g. "Open until 20:00" or "Opens tomorrow 09:00". */
  label: string;
  today: [string, string] | null;
};

export function openState(hours: Hours, at = new Date()): OpenState {
  const { day, minute } = sastNow(at);
  const today = hours[DAY_KEYS[day]] ?? null;
  if (today) {
    const o = toMin(today[0]);
    if (minute >= o && minute < closeMin(today)) return { open: true, label: today[1] === LATE ? "Open till late" : `Open until ${today[1]}`, today };
    if (minute < o) return { open: false, label: `Opens today ${today[0]}`, today };
  }
  for (let i = 1; i <= 7; i++) {
    const k = DAY_KEYS[(day + i) % 7];
    const h = hours[k];
    if (h) return { open: false, label: `Opens ${i === 1 ? "tomorrow" : DAY_NAME[k]} ${h[0]}`, today };
  }
  if (!Object.values(hours).some(Boolean)) return { open: false, unknown: true, label: "Hours to be confirmed", today };
  return { open: false, label: "Temporarily closed", today };
}

/** Monday-first rows for an opening-hours table. */
export function weekRows(hours: Hours, at = new Date()) {
  const { day } = sastNow(at);
  return [1, 2, 3, 4, 5, 6, 0].map((i) => {
    const k = DAY_KEYS[i];
    const h = hours[k];
    return { key: k, label: DAY_NAME[k], span: h ? span(h) : "Closed", today: i === day };
  });
}

/**
 * When a click & collect order placed now will be ready: within 2 hours while the store is open for at least that
 * long, before closing while a pick-up today is still offered, otherwise from the next opening ("Ready tomorrow from 09:00"). On a "late" day the closing time is unknown,
 * so once the store is open no time is promised.
 */
export function collectReady(hours: Hours, at = new Date()): { soon: boolean; label: string } {
  const { day, minute } = sastNow(at);
  const today = hours[DAY_KEYS[day]] ?? null;
  if (today) {
    const o = toMin(today[0]);
    if (minute >= o && today[1] === LATE) return { soon: false, label: "We'll let you know when it's ready" };
    if (minute >= o && closeMin(today) - minute >= 120) return { soon: true, label: "Usually ready within 2 hours" };
    if (minute >= o && firstToday(minute) + PICKUP_LAST <= closeMin(today)) return { soon: false, label: `Ready today before ${today[1]}` };
    if (minute < o) return { soon: false, label: `Ready today from ${today[0]}` };
  }
  for (let i = 1; i <= 7; i++) {
    const k = DAY_KEYS[(day + i) % 7];
    const h = hours[k];
    if (h) return { soon: false, label: `Ready ${i === 1 ? "tomorrow" : DAY_NAME[k]} from ${h[0]}` };
  }
  return { soon: false, label: "Ready when the store reopens" };
}

const SHORT: Record<DayKey, string> = { sun: "Sun", mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat" };

/** The week in one line for posts and listings: "Mon–Fri 09:00–19:00, Sat 09:00–17:00, Sun closed". Empty when no hours are set. */
export function hoursLine(hours: Hours) {
  const runs: { from: DayKey; to: DayKey; v: string }[] = [];
  for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const) {
    const h = hours[d];
    const v = h ? span(h) : "closed";
    const last = runs.at(-1);
    if (last?.v === v) last.to = d;
    else runs.push({ from: d, to: d, v });
  }
  if (runs.length === 1 && runs[0].v === "closed") return "";
  return runs.map((r) => `${SHORT[r.from]}${r.from === r.to ? "" : `–${SHORT[r.to]}`} ${r.v}`).join(", ");
}

export type PickupSlot = { value: string; label: string };

/** How long a store needs before the first pick-up it offers, and the last pick-up before closing, in minutes. */
const PICKUP_LEAD = 30;
const PICKUP_LAST = 30;
/** The first half-hour a store that is open now can have an order ready. */
const firstToday = (minute: number) => Math.ceil((minute + PICKUP_LEAD) / 30) * 30;

/**
 * Click & collect times while the store is open: every half hour today, from half an hour ahead, then hourly for the next `days` days.
 * South Africa has no daylight saving, so a slot is a whole number of minutes from now. No published hours, no slots.
 */
export function pickupSlots(hours: Hours, at = new Date(), days = 3, closed: string[] = []): PickupSlot[] {
  const { day, minute } = sastNow(at);
  const midnight = Math.floor(at.getTime() / 60_000) - minute;
  const out: PickupSlot[] = [];
  for (let i = 0; i <= days; i++) {
    const k = DAY_KEYS[(day + i) % 7];
    const h = hours[k];
    if (!h) continue;
    // A date the stores are shut (a public holiday), whatever the weekday's hours say: `closed` holds YYYY-MM-DD.
    if (closed.includes(new Date((midnight + i * 1440 + 120) * 60_000).toISOString().slice(0, 10))) continue;
    const step = i === 0 ? 30 : 60;
    const from = Math.max(toMin(h[0]), i === 0 ? firstToday(minute) : 0);
    for (let m = Math.ceil(from / step) * step; m + PICKUP_LAST <= closeMin(h); m += step) {
      const name = i === 0 ? "Today" : i === 1 ? "Tomorrow" : DAY_NAME[k];
      out.push({ value: new Date((midnight + i * 1440 + m) * 60_000).toISOString(), label: `${name} ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}` });
    }
  }
  return out;
}

/** "Tue 23 Dec, 14:00" for an agreed pick-up time. */
export const pickupLabel = (at: Date | string) =>
  new Intl.DateTimeFormat("en-ZA", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(at));
