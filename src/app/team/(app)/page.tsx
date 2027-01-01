// Today: built from the data each time (nothing stored per person). What needs doing now (orders to pack, wholesale
// pre-orders and their DC deliveries, an open stock take), then what changed this week (prices, new products, HQ news).
import Link from "next/link";
import { ChevronRight, ClipboardList, Megaphone, PackageCheck, Sparkles, Tag, Truck } from "lucide-react";
import { InstallPrompt } from "@/components/ui/install-prompt";
import { requireTeam, teamToday, FEED_DAYS } from "@/server/team";
import { fmtDay, timeAgo } from "@/lib/format";
import { zar } from "@/lib/money";
import { count, lateToPack } from "@/lib/team";

export const metadata = { title: "Today" };
export const dynamic = "force-dynamic";

const DC_STATUS: Record<string, string> = { DRAFT: "Not sent to the DC yet", SUBMITTED: "Waiting for the DC", APPROVED: "The DC is packing it", SHIPPED: "On its way from the DC", RECEIVED: "Received from the DC", REJECTED: "The DC turned it down: ask your manager", CANCELLED: "DC order cancelled: ask your manager" };

function Section({ id, title, Icon, children, empty, more }: { id: string; title: string; Icon: typeof Tag; children: React.ReactNode; empty?: string | null; more?: { href: string; label: string } }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="mt-6 scroll-mt-20">
      <div className="flex items-center gap-2">
        <Icon className="h-5 w-5 text-brand-500" strokeWidth={1.9} aria-hidden />
        <h2 id={`${id}-h`} className="flex-1 font-display text-lg font-semibold text-white">{title}</h2>
        {more && (
          <Link href={more.href} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-500">
            {more.label} <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </div>
      {empty ? <p className="mt-2 rounded-2xl border border-dashed border-ink-700 px-4 py-4 text-sm text-ink-300">{empty}</p> : <div className="mt-2">{children}</div>}
    </section>
  );
}

const card = "block rounded-2xl border border-ink-800 bg-ink-900 p-4";

export default async function TeamToday() {
  const t = await requireTeam();
  const f = await teamToday(t.store.id);
  const now = new Date();
  const first = t.user.name.split(/\s+/)[0];
  return (
    <>
      <h1 className="font-display text-2xl font-semibold text-white">Hi {first}</h1>
      <p className="mt-1 text-sm text-ink-300">
        {f.toPack.length || f.preorders.length || f.takes.length
          ? [f.toPack.length && count(f.toPack.length, "order") + " to pack", f.preorders.length && count(f.preorders.length, "pre-order"), f.takes.length && "a stock take open"].filter(Boolean).join(", ") + "."
          : "Nothing waiting right now."}
      </p>
      <InstallPrompt app="team" className="mt-4" />

      <Section id="orders" title="Orders to pack" Icon={PackageCheck} empty={f.toPack.length ? null : "No online orders waiting. New ones show here and on the till."} more={{ href: "/team/orders", label: "All orders" }}>
        <ul className="space-y-2">
          {f.toPack.map((o) => {
            const late = lateToPack(o, now);
            return (
              <li key={o.id}>
                <Link href={`/team/orders#o-${o.id}`} className={`${card} hover:border-brand-500`}>
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="font-semibold text-white">{o.code} · {o.firstName}</p>
                    <p className="shrink-0 text-sm text-ink-300">{timeAgo(o.createdAt, now)}</p>
                  </div>
                  <p className="mt-1 text-sm text-ink-300">
                    {count(o.items, "item")} · {o.fulfilment === "COLLECT" ? "click & collect" : "delivery"} · {o.status === "PICKING" ? "being packed" : "not started"}
                    {late && <span className="ml-2 font-semibold text-amber-300">Late</span>}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section id="preorders" title="Wholesale pre-orders" Icon={Truck} empty={f.preorders.length ? null : "No wholesale pre-orders to collect here."}>
        <ul className="space-y-2">
          {f.preorders.map((o) => (
            <li key={o.id}>
              <Link href={`/team/orders#t-${o.id}`} className={`${card} hover:border-brand-500`}>
                <p className="font-semibold text-white">{o.number} · {o.account}</p>
                <p className="mt-1 text-sm text-ink-300">
                  {o.status === "READY" ? "Ready for the shop to collect" : o.status === "PICKING" ? "Being packed" : "To pack"}
                  {o.dc ? ` · ${o.dc.number}: ${DC_STATUS[o.dc.status] ?? o.dc.status}` : " · from stock here"}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      {f.takes.length > 0 && (
        <Section id="stocktake" title="Stock take open" Icon={ClipboardList}>
          <ul className="space-y-2">
            {f.takes.map((s) => (
              <li key={s.id}>
                <Link href={`/team/count?take=${s.id}`} className={`${card} hover:border-brand-500`}>
                  <p className="font-semibold text-white">{s.number} · {s.scope === "FULL" ? "whole store" : "cycle count"}</p>
                  <p className="mt-1 text-sm text-ink-300">{count(s._count.lines, "line")}{s.blind ? " · blind count" : ""} · started {timeAgo(s.createdAt, now)}</p>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section id="prices" title="Price changes" Icon={Tag} empty={f.prices.length ? null : `No price changes on this store's items in the last ${FEED_DAYS} days.`}>
        <ul className="divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
          {f.prices.map((p) => (
            <li key={p.variantId}>
              <Link href={`/team/lookup?v=${p.variantId}`} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-ink-850">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-white">{p.name}</span>
                  <span className="block text-xs text-ink-300">{p.variant} · {fmtDay(p.at)}{p.shelfCents != null && ` · this store sells at ${zar(p.shelfCents)}`}</span>
                </span>
                <span className="tnum shrink-0 text-right text-sm">
                  <span className="block text-ink-300 line-through">{zar(p.beforeCents)}</span>
                  <span className="block font-semibold text-white">{zar(p.afterCents)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="products" title="New products" Icon={Sparkles} empty={f.products.length ? null : `Nothing new in the range in the last ${FEED_DAYS} days.`}>
        <ul className="divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
          {f.products.map((p) => (
            <li key={p.variantId}>
              <Link href={`/team/lookup?v=${p.variantId}`} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-ink-850">
                <span className="min-w-0 flex-1 truncate font-semibold text-white">{p.name}</span>
                <span className="shrink-0 text-xs text-ink-300">{fmtDay(p.at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="news" title="From HQ" Icon={Megaphone} empty={f.news.length ? null : "No new updates from HQ."}>
        <ul className="space-y-2">
          {f.news.map((a) => (
            <li key={a.id}>
              <details className="group rounded-2xl border border-ink-800 bg-ink-900 px-4">
                <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-white">{a.kind === "RECALL" && <span className="mr-2 rounded-full bg-rose-500 px-2 py-0.5 text-xs text-white">Recall</span>}{a.title}</span>
                    <span className="block text-xs text-ink-300">{fmtDay(a.createdAt)}</span>
                  </span>
                  <span aria-hidden className="text-ink-300 group-open:rotate-45">+</span>
                </summary>
                <p className="whitespace-pre-line pb-4 text-sm text-ink-100">{a.body}</p>
              </details>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
