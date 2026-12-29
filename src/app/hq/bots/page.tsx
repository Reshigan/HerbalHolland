import Link from "next/link";
import { ChevronDown, ClipboardCheck, PackageCheck, ReceiptText, ShoppingBag, Truck, type LucideIcon } from "lucide-react";
import { requireStaff, HQ_ROLES } from "@/server/auth";
import { WAITING } from "@/server/bots";
import { db } from "@/server/db";
import { can } from "@/server/hq/guard";
import { scopeOf, scopedStoreIds } from "@/server/scope";
import { getSettings } from "@/server/settings";
import { ALWAYS_ON, BOT_JOB, BOTS, JOB_NAMES, REORDER_SEND, stepState, type BotKey } from "@/lib/bots";
import { timeAgo } from "@/lib/format";
import { inBatches } from "@/lib/json-list";
import { lateJobs } from "@/lib/jobs";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Notice, PageHeader } from "@/components/ui/page";
import { BotSwitch } from "./switch";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { sendDailyReportNow } from "./actions";

export const metadata = { title: "Bots" };

const ICONS: Record<BotKey, LucideIcon> = { reorder: PackageCheck, cashUp: ReceiptText, openingCount: ClipboardCheck, collections: ShoppingBag, stockRequests: Truck };
const SHOWN = 8; // waiting items listed per bot

/** What a bot did last at the stores this person sees. */
async function lastDid(key: BotKey, storeIds: string[] | null) {
  const latest = (where: object) => db.auditLog.findMany({ where: { action: `bot.${key}`, ...where }, orderBy: { at: "desc" }, take: 1, select: { at: true, data: true } });
  const rows = storeIds ? await inBatches(storeIds, (part) => latest({ storeId: { in: part } })) : await latest({});
  const row = rows.sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  return row && { at: row.at, did: String((row.data as { did?: unknown } | null)?.did ?? "") };
}

export default async function BotsPage() {
  const user = await requireStaff(HQ_ROLES);
  const now = new Date();
  const scope = scopeOf(user);
  const admin = can(user, "admin");
  const digestTo = (process.env.MEMBERSHIP_DIGEST_TO ?? "").split(",").filter((x) => x.trim()).length;
  const storeIds = user.role === "AREA_MANAGER" ? await scopedStoreIds(scope) : null;
  const mine = storeIds && new Set(storeIds);
  const [settings, runs, rows] = await Promise.all([
    getSettings(),
    db.jobRun.findMany(),
    Promise.all(BOTS.map(async (b) => {
      const [waiting, last] = await Promise.all([WAITING[b.key](now), lastDid(b.key, storeIds)]);
      return { ...b, last, waiting: waiting.filter((w) => !mine || mine.has(w.store.id)) };
    })),
  ]);
  const run = (job: string) => runs.find((r) => r.job === job);
  // Every scheduled job that failed last time or stopped running, whichever bot or check is in it.
  const trouble = lateJobs(runs, now).map((j) => ({ job: j.job, text: j.state === "failing" ? (run(j.job)?.error ?? "Failed") : j.okAt ? `No clean run since ${timeAgo(j.okAt, now)}` : "Has not run yet" }));
  for (const r of runs) if (r.failedAt && (!r.okAt || r.failedAt > r.okAt) && !trouble.some((t) => t.job === r.job)) trouble.push({ job: r.job, text: r.error ?? "Failed" });

  return (
    <div>
      <PageHeader title="Bots" description="They prepare, remind and flag every morning at 05:00. A person approves and pays; a person sends too, unless auto replenishment is on." />

      {admin && (
        <Card className="mb-5 p-5">
          <h2 className="font-display text-base font-semibold text-ink-950">Daily report email</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-600">Goes at 05:00 to {digestTo} {digestTo === 1 ? "address" : "addresses"}, with the charts and a PDF. Send it now to everyone on the list, for example to review a change.</p>
          <ActionForm action={sendDailyReportNow} className="mt-3">
            <SubmitButton pendingLabel="Sending…" variant="outline">Send it now</SubmitButton>
          </ActionForm>
        </Card>
      )}

      {trouble.length > 0 && (
        <Notice tone="warn" title="Some scheduled work needs a look" className="mb-5">
          <ul className="space-y-0.5">{trouble.map((t) => <li key={t.job}><span className="font-medium">{JOB_NAMES[t.job] ?? t.job}</span>: {t.text}</li>)}</ul>
        </Notice>
      )}

      <Card>
        <ul className="divide-y divide-ink-150">
          {rows.map((b) => {
            const Icon = ICONS[b.key];
            const on = settings.bots[b.key] !== false;
            const s = stepState(run(BOT_JOB), `bots.${b.key}`, now);
            return (
              <li key={b.key} className="flex gap-4 px-4 py-5 sm:px-6">
                <Icon size={22} strokeWidth={1.9} className="mt-0.5 shrink-0 text-ink-500" aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="flex flex-wrap items-center gap-2 font-display text-lg font-semibold text-ink-950">
                        {b.name}
                        {on && s.state === "failed" && <Badge tone="red" dot>Failed {timeAgo(s.at!, now)}</Badge>}
                        {on && s.state === "late" && <Badge tone="amber" dot>Late</Badge>}
                      </h2>
                      <p className="mt-0.5 max-w-xl text-sm text-ink-600">{b.does}</p>
                    </div>
                    {admin ? <BotSwitch bot={b.key} name={b.name} on={on} /> : <Badge tone={on ? "green" : "neutral"}>{on ? "On" : "Off"}</Badge>}
                  </div>
                  <p className="mt-2 text-sm text-ink-500">
                    {b.last ? `${b.last.did}, ${timeAgo(b.last.at, now)}` : !on ? "Switched off" : s.state === "never" ? "Has not run yet" : "Nothing to do so far"}
                  </p>
                  {b.key === "reorder" && (
                    <div className="mt-3 flex items-start justify-between gap-4 rounded-xl bg-ink-50 px-4 py-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-ink-900">Auto replenishment</h3>
                        <p className="mt-0.5 max-w-xl text-sm text-ink-600">The bot sends each order to the warehouse itself. The warehouse still approves and ships it, and the store still receives it.</p>
                      </div>
                      {admin ? <BotSwitch bot={REORDER_SEND} name="Auto replenishment" label="Auto replenishment" on={settings.bots[REORDER_SEND] === true} /> : <Badge tone={settings.bots[REORDER_SEND] === true ? "green" : "neutral"}>{settings.bots[REORDER_SEND] === true ? "On" : "Off"}</Badge>}
                    </div>
                  )}
                  {b.waiting.length > 0 && (
                    <details className="group mt-1">
                      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-brand-700 [&::-webkit-details-marker]:hidden">
                        {b.waiting.length} waiting for a person
                        <ChevronDown size={16} aria-hidden className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                      </summary>
                      <ul className="divide-y divide-ink-100">
                        {b.waiting.slice(0, SHOWN).map((w) => (
                          <li key={w.id}>
                            <Link href={w.url} className="block py-2.5 hover:underline">
                              <span className="block text-sm font-medium text-ink-900">{w.title}</span>
                              <span className="block text-sm text-ink-500">{w.detail}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                      {b.waiting.length > SHOWN && <p className="py-2 text-sm text-ink-500">And {b.waiting.length - SHOWN} more.</p>}
                    </details>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      <h2 className="mt-9 font-display text-lg font-semibold text-ink-950">Always on</h2>
      <p className="mt-0.5 text-sm text-ink-500">Safety and money checks. Nobody can switch these off.</p>
      <ul className="mt-3 grid gap-x-10 sm:grid-cols-2">
        {ALWAYS_ON.map((a) => {
          const s = a.job && a.step ? stepState(run(a.job), a.step, now) : null;
          return (
            <li key={a.name} className="flex items-start justify-between gap-4 border-t border-ink-150 py-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-ink-900">{a.name}</h3>
                <p className="text-sm text-ink-500">{a.does}</p>
              </div>
              {s?.state === "failed" ? <Badge tone="red" dot>Failed</Badge>
                : s?.state === "late" ? <Badge tone="amber" dot>Late</Badge>
                : <span className="shrink-0 pt-0.5 text-xs text-ink-500">{!s ? "Acts at once" : s.state === "never" ? "No run recorded" : `Ran ${timeAgo(s.at!, now)}`}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
