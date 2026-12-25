"use client";
// The product page's variant chooser as the menu board's price table: one row per variant, each a real radio named
// `v` (the page's own search parameter). Choosing one swaps the page to that variant in place, like the links it
// replaces; without script the form posts the same address. The check mark and the inverted row are CSS (:checked),
// so they move at once; the fieldset is keyed by the variant shown so back and forward put the mark where the page is.
import { useRouter } from "next/navigation";

export type PriceRow = { id: string; name: string; usual: string | null; struck: boolean; price: string; member: boolean; out: boolean };

export function ProductPriceTable({ slug, current, label, yours, rows, className }: { slug: string; current: string; label: string; yours: boolean; rows: PriceRow[]; className?: string }) {
  const router = useRouter();
  return (
    <form action={`/p/${slug}`} method="get" className={className}>
      <fieldset key={current} className="min-w-0">
        <legend className="sr-only">{label}</legend>
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto]">
          <div aria-hidden className="col-span-full grid grid-cols-subgrid gap-x-3 bg-ink-900 px-4 py-1.5 text-xs text-ink-300 sm:px-3">
            <span className="w-3.5" />
            <span>{label}</span>
            <span className="text-right">{yours ? "Usual" : ""}</span>
            <span className="min-w-20 text-right">{yours ? "Your price" : "Price"}</span>
          </div>
          {rows.map((r) => (
            <label
              key={r.id}
              className="group col-span-full grid min-h-12 cursor-pointer grid-cols-subgrid items-center gap-x-3 border-b border-ink-700 px-4 py-1.5 text-ink-100 has-[:checked]:border-ink-100 has-[:checked]:bg-ink-100 has-[:checked]:text-ink-950 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-500 sm:px-3"
            >
              <input type="radio" name="v" value={r.id} defaultChecked={r.id === current} onChange={() => router.replace(`/p/${slug}?v=${r.id}`, { scroll: false })} className="sr-only" />
              <span aria-hidden className="grid h-3.5 w-3.5 place-items-center rounded-full border-[1.5px] border-current">
                <span className="hidden h-1.5 w-1.5 rounded-full bg-current group-has-[:checked]:block" />
              </span>
              <span className={r.out ? "opacity-60" : undefined}>
                <span className="menu-name block text-xl">{r.name}</span>
                {r.out && <span className="block text-xs">Out of stock</span>}
              </span>
              <span className={r.out ? "text-right opacity-60" : "text-right"}>
                {r.usual &&
                  (r.struck ? (
                    <s className="tnum text-[0.9375rem] text-ink-400 group-has-[:checked]:text-ink-600">
                      <span className="sr-only">usual </span>
                      {r.usual}
                    </s>
                  ) : (
                    <span className="tnum text-[0.9375rem] text-ink-400 group-has-[:checked]:text-ink-600">{r.usual}</span>
                  ))}
              </span>
              <span className={`menu-price text-right text-[1.3125rem] group-has-[:checked]:text-ink-950 ${r.member ? "text-brand-500" : "text-ink-100"} ${r.out ? "opacity-60" : ""}`}>{r.price}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <noscript>
        <button className="mt-2 min-h-11 px-4 text-sm font-semibold text-ink-100 underline sm:px-3">Show this option</button>
      </noscript>
    </form>
  );
}
