// Today: the rep's sales against their targets (today, this week, this month), the incentive so far, and the day's
// visits in the order they happened. Other days by the arrows.
import { InstallPrompt } from "@/components/ui/install-prompt";
import Link from "next/link";
import { ChevronLeft, ChevronRight, MapPin, Plus } from "lucide-react";
import { requireRep, repSales, visitsOn } from "@/server/trade/visits";
import { buttonClass } from "@/components/ui/button";
import { addDays, dayKey, fmtDay, fmtTime } from "@/lib/format";
import { zarWhole, bps } from "@/lib/money";
import { INTERESTS, isDay, REP_PAY, type Progress } from "@/lib/rep";

export const metadata = { title: "Today" };

function Target({ label, p }: { label: string; p: Progress }) {
  return (
    <div className="rounded-2xl border border-ink-800 bg-ink-900 p-4">
      <p className="text-sm text-ink-300">{label}</p>
      {/* Whole rands: three tiles share a phone's width, and cents would be cut off. */}
      <p className="tnum mt-1 truncate font-display text-base font-semibold text-white min-[420px]:text-2xl" title={zarWhole(p.salesCents)}>{zarWhole(Math.round(p.salesCents / 100) * 100)}</p>
      {p.targetCents > 0 ? (
        <>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-800" role="progressbar" aria-valuenow={Math.min(100, p.pct ?? 0)} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} against target`}>
            <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, p.pct ?? 0)}%` }} />
          </div>
          <p className="tnum mt-2 text-xs text-ink-300">
            {p.pct}% of {zarWhole(p.targetCents)}
          </p>
        </>
      ) : (
        <p className="mt-2 text-xs text-ink-450">{p.orders} {p.orders === 1 ? "order" : "orders"}</p>
      )}
    </div>
  );
}

export default async function RepToday({ searchParams }: { searchParams: Promise<{ day?: string }> }) {
  const user = await requireRep();
  const today = dayKey(new Date());
  const sp = await searchParams;
  const day = isDay(sp.day) ? sp.day : today;
  const at = new Date(`${day}T12:00:00+02:00`);
  const [sales, visits] = await Promise.all([repSales(user.id), visitsOn(user.id, day)]);
  const step = (n: number) => `/rep?day=${dayKey(addDays(at, n))}`;
  return (
    <>
      <h1 className="sr-only">Today</h1>
      <section aria-label="Sales, ex VAT" className="grid grid-cols-3 gap-2">
        <Target label="Today" p={sales.day} />
        <Target label="This week" p={sales.week} />
        <Target label="This month" p={sales.month} />
      </section>
      <p className="mt-2 text-xs text-ink-450">Orders you took and sales from your stock, ex VAT. Cancelled orders are left out.</p>
      <InstallPrompt app="trade" className="mt-4" />
      {(sales.plan.pay !== "SALARY" || sales.plan.bonusCents > 0) && (
        <section className="mt-4 rounded-2xl border border-ink-800 bg-ink-900 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-sm text-ink-300">Incentive this month, so far</h2>
            <p className="tnum font-display text-xl font-semibold text-brand-500">{zarWhole(sales.incentiveCents)}</p>
          </div>
          <p className="mt-2 text-xs text-ink-300">
            {REP_PAY[sales.plan.pay]}
            {sales.plan.pay !== "SALARY" && `: ${bps(sales.plan.commissionBps)} of invoiced sales that are paid, less credits`}
            {sales.plan.bonusCents > 0 && sales.plan.monthTargetCents > 0 && `. ${zarWhole(sales.plan.bonusCents)} bonus at ${zarWhole(sales.plan.monthTargetCents)} for the month${sales.bonusCents ? " (reached)" : ""}`}
            . An estimate: HQ confirms what is paid.
          </p>
          <dl className="tnum mt-3 grid grid-cols-3 gap-2 text-xs">
            <div><dt className="text-ink-450">Invoiced</dt><dd className="text-ink-50">{zarWhole(sales.invoicedCents)}</dd></div>
            <div><dt className="text-ink-450">Paid</dt><dd className="text-ink-50">{zarWhole(sales.paidCents)}</dd></div>
            <div><dt className="text-ink-450">Not paid yet</dt><dd className="text-ink-50">{zarWhole(sales.awaitingCents)}</dd></div>
          </dl>
        </section>
      )}

      {sales.cashCents > 0 && <p className="mt-3 rounded-xl border border-amber-500 px-3 py-2 text-sm text-ink-50">Cash you took this month: {zarWhole(sales.cashCents)}. Hand it in to HQ.</p>}
      <div className="mt-8 flex items-center gap-2">
        <Link href={step(-1)} aria-label="The day before" className="flex h-11 w-11 items-center justify-center rounded-full border border-ink-700 text-ink-200">
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </Link>
        <h2 className="flex-1 text-center font-display text-lg font-semibold text-white">{day === today ? "Today's visits" : fmtDay(at)}</h2>
        <Link href={step(1)} aria-label="The day after" className="flex h-11 w-11 items-center justify-center rounded-full border border-ink-700 text-ink-200">
          <ChevronRight className="h-5 w-5" aria-hidden />
        </Link>
      </div>
      <ul className="mt-4 space-y-2">
        {visits.map((v) => (
          <li key={v.id}>
            <Link href={`/rep/visits/${v.id}`} className="block rounded-2xl border border-ink-800 bg-ink-900 p-4 hover:border-brand-500">
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold text-white">{v.storeName}</p>
                <p className="tnum shrink-0 text-sm text-ink-300">{v.arrivedAt ? `${fmtTime(v.arrivedAt)}${v.leftAt ? ` to ${fmtTime(v.leftAt)}` : ""}` : "Planned"}</p>
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-300">
                {v.city && <span>{v.city}</span>}
                {v.arrivedAt && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" aria-hidden />
                    {v.arrivedLat != null ? "Located" : "No location"}
                  </span>
                )}
                {v.interest && <span>{INTERESTS[v.interest]}</span>}
                {v.order && <span className="tnum text-brand-500">{v.order.number} · {zarWhole(v.order.subtotalCents)}</span>}
              </p>
            </Link>
          </li>
        ))}
        {!visits.length && <li className="rounded-2xl border border-dashed border-ink-700 p-6 text-center text-sm text-ink-300">No visits on this day yet.</li>}
      </ul>
      <Link href={`/rep/visits/new?day=${day}`} className={buttonClass("primary", "xl", "mt-5 w-full")}>
        <Plus className="h-5 w-5" aria-hidden />
        Add a visit
      </Link>
    </>
  );
}
