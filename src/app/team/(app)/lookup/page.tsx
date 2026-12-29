// Lookup and price check: search (name, brand, SKU, code or barcode) or scan with the camera, then one item's prices
// (walk-in, member, any special), stock here and at stores nearby, and the product's facts. Facts only, no claims.
import Link from "next/link";
import { ArrowLeft, MapPin, Search } from "lucide-react";
import { ProductArt } from "@/components/product/art";
import { requireTeam, teamItem, teamSearch } from "@/server/team";
import { fmtDay } from "@/lib/format";
import { zar } from "@/lib/money";
import { Scan } from "./scan";

export const metadata = { title: "Lookup" };
export const dynamic = "force-dynamic";

const STRAIN: Record<string, string> = { INDICA: "Indica", SATIVA: "Sativa", HYBRID: "Hybrid", CBD: "CBD-dominant" };
const range = (min: number | null, max: number | null) => (min == null && max == null ? null : min === max || max == null ? `${min}%` : min == null ? `up to ${max}%` : `${min}–${max}%`);

function Stock({ n, label }: { n: number; label: string }) {
  return (
    <div className="rounded-2xl border border-ink-800 bg-ink-900 p-3">
      <p className="text-xs text-ink-300">{label}</p>
      <p className={`tnum mt-1 font-display text-2xl font-semibold ${n > 0 ? "text-white" : "text-ink-300"}`}>{n}</p>
    </div>
  );
}

export default async function TeamLookup({ searchParams }: { searchParams: Promise<{ q?: string; v?: string }> }) {
  const t = await requireTeam();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80);
  if (sp.v) {
    const item = await teamItem(t.store.id, sp.v);
    if (item) return <Item item={item} back={q ? `/team/lookup?q=${encodeURIComponent(q)}` : "/team/lookup"} />;
  }
  const hits = q.length >= 2 ? await teamSearch(t.store.id, q) : null;
  // A scanned or typed barcode that finds exactly one item goes straight to it.
  if (hits?.length === 1 && hits[0].barcode === q) {
    const item = await teamItem(t.store.id, hits[0].variantId);
    if (item) return <Item item={item} back="/team/lookup" />;
  }
  return (
    <>
      <h1 className="font-display text-2xl font-semibold text-white">Lookup</h1>
      <p className="mt-1 text-sm text-ink-300">Prices, specials and stock, here and nearby.</p>
      <form action="/team/lookup" className="mt-4 flex gap-2" role="search">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Product, brand, SKU, code or barcode</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-450" aria-hidden />
          <input name="q" defaultValue={q} autoComplete="off" enterKeyHint="search" placeholder="Product, SKU or barcode" className="h-12 w-full rounded-full border border-ink-700 bg-ink-900 pl-12 pr-4 text-base text-ink-50 placeholder:text-ink-450 focus:border-brand-500 focus:outline-none" />
        </label>
        <button className="h-12 rounded-full bg-brand-500 px-5 font-semibold text-ink-950">Find</button>
      </form>
      <Scan />
      {hits === null ? (
        <p className="mt-6 rounded-2xl border border-dashed border-ink-700 p-6 text-center text-sm text-ink-300">{q ? "Type at least two letters." : "Search or scan to check a price."}</p>
      ) : !hits.length ? (
        <p className="mt-6 rounded-2xl border border-dashed border-ink-700 p-6 text-center text-sm text-ink-300">Nothing matches &ldquo;{q}&rdquo;. Try fewer letters, or the number under the barcode.</p>
      ) : (
        <ul className="mt-5 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
          {hits.map((h) => (
            <li key={h.variantId}>
              <Link href={`/team/lookup?v=${h.variantId}&q=${encodeURIComponent(q)}`} className="flex min-h-16 items-center gap-3 px-3 py-2 hover:bg-ink-850">
                <ProductArt slug={h.slug} strain={h.strain} regClass={h.regClass} className="h-12 w-12 shrink-0 overflow-hidden rounded-xl" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-white">{h.name}</span>
                  <span className="block truncate text-xs text-ink-300">{h.variantName} · {h.sku}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="tnum block font-semibold text-white">{zar(h.priceCents)}</span>
                  <span className="tnum block text-xs text-ink-300">{h.here.available > 0 ? `${h.here.available} here` : "None here"}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {hits && hits.length >= 12 && <p className="mt-2 text-xs text-ink-450">Showing the first 12. Type more to narrow it down.</p>}
    </>
  );
}

function Item({ item, back }: { item: NonNullable<Awaited<ReturnType<typeof teamItem>>>; back: string }) {
  const p = item.product;
  const thc = range(p.thcMin, p.thcMax);
  const cbd = range(p.cbdMin, p.cbdMax);
  const facts = [
    ["Category", p.category],
    ["Brand", p.brand],
    ["Strain type", p.strain ? `${STRAIN[p.strain] ?? p.strain}${p.indicaPct != null && p.strain === "HYBRID" ? ` (${p.indicaPct}% indica)` : ""}` : null],
    ["THC", thc],
    ["CBD", cbd],
    ["Pack", p.netContent ? `${p.netContent} ${p.netUnit ?? ""}`.trim() : null],
    ["SKU", item.sku],
    ["Barcode", item.barcode],
  ].filter((f): f is [string, string] => !!f[1]);
  return (
    <>
      <Link href={back} className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-sm font-semibold text-ink-200 hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Back to search
      </Link>
      <div className="mt-2 flex gap-4">
        <ProductArt slug={p.slug} strain={p.strain} regClass={p.regClass} className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl" />
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold leading-tight text-white">{p.name}</h1>
          <p className="mt-1 text-sm text-ink-300">{item.variant}{p.tagline ? ` · ${p.tagline}` : ""}</p>
          {!item.ranged && <p className="mt-2 text-xs font-semibold text-amber-300">Not on this store&apos;s list</p>}
        </div>
      </div>

      <section aria-label="Prices" className="mt-5 rounded-2xl border border-ink-800 bg-ink-900 p-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm text-ink-300">Walk-in price</p>
          <p className="tnum font-display text-3xl font-semibold text-white">
            {item.wasCents != null && <span className="mr-2 text-base font-normal text-ink-300 line-through">{zar(item.wasCents)}</span>}
            {zar(item.priceCents)}
          </p>
        </div>
        {item.saleUntil && <p className="mt-1 text-right text-xs text-brand-500">On special until {fmtDay(item.saleUntil)}</p>}
        <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-ink-800 pt-3">
          <p className="text-sm text-ink-300">Member price</p>
          <p className="tnum text-xl font-semibold text-brand-500">{item.memberCents != null ? zar(item.memberCents) : "Same"}</p>
        </div>
        {item.noIncentives && <p className="mt-2 text-xs text-ink-300">No member discounts or deals on this item, by law.</p>}
        {item.deals.length > 0 && (
          <ul className="mt-3 space-y-1 border-t border-ink-800 pt-3 text-sm">
            {item.deals.map((d) => (
              <li key={d.name}>
                <span className="font-semibold text-white">{d.name}</span>
                <span className="text-ink-300">{d.description ? ` · ${d.description}` : ""} · until {fmtDay(d.endsAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Stock" className="mt-4 grid grid-cols-3 gap-2">
        <Stock n={item.here.available} label="Available here" />
        <Stock n={item.here.onHand} label="On hand" />
        <Stock n={item.here.reserved} label="For orders" />
      </section>
      <section className="mt-4">
        <h2 className="font-display text-lg font-semibold text-white">Nearby</h2>
        {item.nearby.length ? (
          <ul className="mt-2 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
            {item.nearby.map((n) => (
              <li key={n.code} className="flex min-h-12 items-center gap-3 px-4 py-2 text-sm">
                <MapPin className="h-4 w-4 shrink-0 text-ink-300" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-white">{n.name}<span className="text-ink-300"> · {n.suburb}{n.distanceKm != null ? ` · ${n.distanceKm} km` : ""}</span></span>
                <span className="tnum shrink-0 font-semibold text-white">{n.available}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink-300">No other store in the region has it available.</p>
        )}
      </section>

      <section className="mt-6">
        <h2 className="font-display text-lg font-semibold text-white">Product info</h2>
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border border-ink-800 bg-ink-900 p-4 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-ink-300">{k}</dt>
              <dd className="break-words text-white">{v}</dd>
            </div>
          ))}
        </dl>
        {(p.effects.length > 0 || p.flavours.length > 0) && (
          <div className="mt-3 space-y-2 text-sm">
            {p.effects.length > 0 && <p><span className="text-ink-300">Effects: </span><span className="text-white">{p.effects.join(", ")}</span></p>}
            {p.flavours.length > 0 && <p><span className="text-ink-300">Flavours: </span><span className="text-white">{p.flavours.join(", ")}</span></p>}
          </div>
        )}
        {p.description && <p className="mt-3 whitespace-pre-line text-sm text-ink-100">{p.description}</p>}
        {p.ingredients && <p className="mt-3 text-sm text-ink-100"><span className="text-ink-300">Ingredients: </span>{p.ingredients}</p>}
        <p className="mt-4 text-xs text-ink-450">Share the facts on the pack. Don&apos;t promise what a product will do for someone&apos;s health.</p>
        {p.variants.length > 1 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {p.variants.map((v) => (
              <Link key={v.id} href={`/team/lookup?v=${v.id}`} aria-current={v.id === item.variantId ? "page" : undefined} className={`inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold ${v.id === item.variantId ? "border-brand-500 text-brand-500" : "border-ink-700 text-ink-100"}`}>
                {v.name}
              </Link>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
