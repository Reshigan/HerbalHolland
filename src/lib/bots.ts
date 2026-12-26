// The back-office bots: what each one does, in words, and what a finished job keeps of its steps' results. The bots
// themselves are in src/server/bots.ts. They prepare, remind and flag; a person sends, approves and pays.
import { scrubAlert } from "./alerts";
import { JOB_WINDOWS } from "./jobs";

export const BOTS = [
  { key: "reorder", name: "Reorder", does: "Works out what each store needs from its own sales and writes the stock order when it runs low. A manager checks it and sends it, unless auto replenishment is on." },
  { key: "cashUp", name: "Cash-up", does: "Closes a shift left open overnight, without a count, and flags a till that closed with too much cash." },
  { key: "openingCount", name: "Opening count", does: "Reminds a new store to finish counting its first stock on the till." },
  { key: "collections", name: "Collections", does: "Reminds a store about paid orders nobody has collected after a day." },
  { key: "stockRequests", name: "Stock requests", does: "Flags orders that wait more than a day for an answer, and deliveries nobody has received." },
] as const;
export type BotKey = (typeof BOTS)[number]["key"];
export const isBot = (k: string): k is BotKey => BOTS.some((b) => b.key === k);
/** Auto replenishment: the reorder bot sends its order to the warehouse itself, for the warehouse to approve. Off until HQ switches it on. */
export const REORDER_SEND = "reorderSend";
export const DEFAULT_BOTS = { ...Object.fromEntries(BOTS.map((b) => [b.key, true])), [REORDER_SEND]: false } as Record<BotKey | typeof REORDER_SEND, boolean>;

/** The job the bots run in, at 05:00, so their work is ready at opening. */
export const BOT_JOB = "morning";

/** The scheduled jobs in words, for the page's warning. */
export const JOB_NAMES: Record<string, string> = {
  frequent: "Every 15 minutes", "staff-push": "Staff phone alerts", daily: "Nightly work", operations: "Daily store checks", morning: "Morning bots and reports",
};

/** Checks that nobody can switch off; `step` is where their last run is kept (none: they act at once, not on a schedule). */
export const ALWAYS_ON: { name: string; does: string; job?: string; step?: string }[] = [
  { name: "Batch recalls", does: "A recalled batch stops selling at once, in every store." },
  { name: "Batch expiry", does: "Warns a store before a batch expires.", job: "operations", step: "batches" },
  { name: "Low stock", does: "Tells a store each day what is running low.", job: "operations", step: "lowStock" },
  { name: "Cash to bank", does: "Reminds a store when cash is due at the bank.", job: "operations", step: "deposits" },
  { name: "Cash shortages and losses", does: "Sends an alert when a till is short or something looks wrong.", job: "staff-push", step: "alerts" },
  { name: "New online orders", does: "Tells the store when an order comes in.", job: "staff-push", step: "orders" },
  { name: "Monthly bills", does: "Books rent and other repeating bills when they fall due.", job: "daily", step: "bills" },
];

/** What JobRun keeps of a job's results: counts, flags and short lines (personal details out); a list becomes its length. */
export function briefResult(v: unknown): unknown {
  if (v == null || typeof v === "number" || typeof v === "boolean") return v ?? null;
  if (typeof v === "string") return scrubAlert(v).slice(0, 200);
  if (Array.isArray(v)) return v.length;
  if (v instanceof Date) return v.toISOString();
  if (typeof v !== "object") return null;
  return Object.fromEntries(Object.entries(v).slice(0, 40).map(([k, x]) => [k, briefResult(x)]));
}

type Run = { job: string; okAt: Date | null; failedAt: Date | null; result: unknown };

/** How one step's last run went, from its job's row: "late" when it is older than the job's window, so nothing stale looks well. */
export function stepState(run: Run | undefined, path: string, now: Date): { state: "ok" | "failed" | "late" | "never"; at: Date | null } {
  const at = [run?.okAt, run?.failedAt].reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null);
  const step = path.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), run?.result);
  if (!run || !at || step === undefined) return { state: "never", at: null };
  // A step that carries on past a failure counts it in `failed` (the monthly bills do).
  if (step && typeof step === "object" && ("error" in step || Number((step as { failed?: unknown }).failed) > 0)) return { state: "failed", at };
  return { state: now.getTime() - at.getTime() > JOB_WINDOWS[run.job] ? "late" : "ok", at };
}
