// The wholesale price list: every product the rep may sell, at the price an order uses, with the stock at one of the
// rep's stores. Reading only; quantities go in on a visit.
import Link from "next/link";
import { Search } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Pager } from "@/components/shop/ui";
import { pageParam } from "@/components/ui/pagination";
import { cn } from "@/lib/cn";
import { vatOnExcl, zar } from "@/lib/money";
import { tradeRange } from "@/server/pricing";
import { getSettings } from "@/server/settings";
import { storeVatBps } from "@/server/trade/orders";
import { repShelves, requireRep, visitBuyer } from "@/server/trade/visits";
import { inputClass } from "../styles";

export const metadata = { title: "Prices" };

export default async function RepPrices({ searchParams }: { searchParams: Promise<{ q?: string; store?: string; page?: string }> }) {
  const user = await requireRep();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 60);
  const [{ stores }, { trade }] = await Promise.all([repShelves(user.id), getSettings()]);
  const store = stores.find((s) => s.code === sp.store) ?? stores[0];
  const list = store ? await tradeRange(store.id, visitBuyer(null), { q, page: pageParam(sp.page), pageSize: 50 }) : null;
  const vat = store ? (await storeVatBps(store)) > 0 : false;
  const href = (o: { store?: string; page?: string }) => {
    const p = new URLSearchParams({ ...(q && { q }), ...(store && { store: store.code }), ...o });
    return `/rep/prices?${p}`;
  };
  return (
    <>
      <h1 className="font-display text-2xl font-semibold text-white">Wholesale prices</h1>
      <p className="mt-1 text-sm text-ink-300">
        Minimum order {zar(trade.minOrderCents)} ex VAT{trade.minGrams ? `, and ${trade.minGrams} g for flower` : ""}.
      </p>
      {!store || !list ? (
        <p className="mt-5 rounded-xl border border-amber-500 px-3 py-2 text-sm text-ink-50">HQ has not linked you to a trading store yet. Ask HQ.</p>
      ) : (
        <>
          {stores.length > 1 && (
            <nav aria-label="Store" className="mt-4 flex flex-wrap gap-2">
              {stores.map((s) => (
                <Link key={s.id} href={href({ store: s.code })} aria-current={s.id === store.id ? "page" : undefined} className={cn("flex min-h-11 items-center rounded-full border px-4 text-sm font-medium", s.id === store.id ? "border-brand-500 text-white" : "border-ink-700 text-ink-300 hover:text-white")}>
                  {s.name}
                </Link>
              ))}
            </nav>
          )}
          <form className="mt-4 flex gap-2" role="search">
            <input type="hidden" name="store" value={store.code} />
            <label htmlFor="q" className="sr-only">Find a product</label>
            <input id="q" name="q" type="search" defaultValue={q} placeholder="Find a product" className={inputClass} />
            <button className={buttonClass("outline-dark", "lg", "shrink-0 px-4")} aria-label="Search">
              <Search className="h-5 w-5" aria-hidden />
            </button>
          </form>
          <ul className="mt-4 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900" data-testid="rep-prices">
            {list.rows.map((r) => (
              <li key={r.variantId} className="flex items-start justify-between gap-4 px-4 py-3">
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-white">{r.productName}</p>
                  <p className="text-ink-300">{r.variantName}{r.caseQty > 1 ? `, cases of ${r.caseQty}` : ""}</p>
                  <p className="tnum text-ink-300">{r.available > 0 ? `${r.available} in stock at ${store.name}` : `None in stock at ${store.name}`}</p>
                  {r.breaks.filter((b) => b.minQty > 1).map((b) => (
                    <p key={b.minQty} className="tnum text-ink-300">{b.minQty} or more: {zar(b.unitCents)} ex VAT</p>
                  ))}
                </div>
                <div className="tnum shrink-0 text-right text-sm">
                  <p className="font-display text-lg font-semibold text-white">{zar(r.unitCents)}</p>
                  <p className="text-ink-300">{vat ? "ex VAT" : "no VAT charged"}</p>
                  {vat && <p className="text-ink-300">{zar(r.unitCents + vatOnExcl(r.unitCents))} incl.</p>}
                </div>
              </li>
            ))}
            {!list.rows.length && <li className="px-4 py-6 text-center text-sm text-ink-300">{q ? `Nothing in the wholesale range matches “${q}”.` : `Nothing is on the wholesale list at ${store.name} yet. Ask HQ.`}</li>}
          </ul>
          <Pager page={list.page} pageSize={list.pageSize} total={list.total} href={(p) => href({ page: String(p) })} noun="products" />
        </>
      )}
    </>
  );
}
