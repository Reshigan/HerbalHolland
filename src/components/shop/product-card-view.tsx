"use client";
// The product row is a client component on purpose: a catalogue page shows dozens of rows, and shipping each one
// to the browser as a small product record plus its server-rendered art (instead of the whole rendered row tree in
// the RSC payload) roughly halves what the browser has to parse and hydrate. The markup is still server-rendered.
import Link from "next/link";
import { Truck, Store, Package, CircleOff, Shirt, Info } from "lucide-react";
import { AddToBag } from "./add-to-bag";
import { WishlistButton } from "./wishlist-button";
import { cn } from "@/lib/cn";
import { zar } from "@/lib/money";
import type { ProductCard as Card } from "@/server/shop/catalogue";

/** `delivers={false}`: online payment is off, so nothing ships yet and the line says collect in store. */
export function StockLine({ stock, online = true, delivers = true, className }: { stock: Card["stock"]; online?: boolean; delivers?: boolean; className?: string }) {
  const [icon, text, tone] =
    !online && stock.kind !== "out"
      ? [<Info key="i" className="h-3.5 w-3.5" />, "Online shopping opens soon", "text-ink-300"]
      : stock.kind === "made"
      ? [<Shirt key="i" className="h-3.5 w-3.5" />, delivers ? "Made to order · ships nationwide" : "Made to order", "text-ink-300"]
      : stock.kind === "store"
      ? [<Store key="i" className="h-3.5 w-3.5" />, `In stock at ${stock.store}`, "text-leaf-100"]
      : stock.kind === "ships"
        ? delivers
          ? [<Truck key="i" className="h-3.5 w-3.5" />, "Ships nationwide", "text-ink-300"]
          : [<Store key="i" className="h-3.5 w-3.5" />, "In stock · collect in store", "text-ink-300"]
        : stock.kind === "collect"
          ? [<Package key="i" className="h-3.5 w-3.5" />, stock.store ? `Collect at ${stock.store}` : `Collect from ${stock.stores} store${stock.stores === 1 ? "" : "s"}`, "text-leaf-100"]
          : [<CircleOff key="i" className="h-3.5 w-3.5" />, "Out of stock", "text-ink-400"];
  return <p className={cn("flex items-center gap-1.5 text-xs font-medium", tone, className)}>{icon}{text}</p>;
}

/**
 * One row of the price list: a small photo, the name, one quiet line (the deal, else stock), and the price in a strict
 * column on the right. The whole row is the link; the heart and the quick-add sit above it, between name and price.
 * `art` is the server-rendered picture; `buyable={false}` drops the quick-add (e.g. a limited drop that isn't open to
 * this shopper yet); `wished` (a member's wishlist state for the first variant) shows the heart (null for guests).
 */
export function ProductCardView({ p, art, buyable = true, online = true, delivers = true, wished = null }: { p: Card; art: React.ReactNode; buyable?: boolean; online?: boolean; delivers?: boolean; wished?: boolean | null }) {
  const low = (p.stock.kind === "store" || p.stock.kind === "ships") && p.stock.low;
  const out = p.stock.kind === "out";
  // A cut that is not the deal's is the shopper's own price (their tier or a member list): the menu marks it in orange.
  const own = p.wasCents != null && p.priceNote !== p.deal?.name;
  return (
    <article className="@container relative border-b border-ink-800 hover:bg-ink-900/50">
      {/* Under 21rem (a 320px phone) the row tightens: smaller photo, name and gaps, so the name keeps two readable lines. */}
      <div className="flex min-h-16 items-center gap-3 py-2 @max-[21rem]:gap-2">
      <div className={cn("h-12 w-12 shrink-0 overflow-hidden rounded bg-ink-900 @max-[21rem]:h-10 @max-[21rem]:w-10", out && "opacity-50")}>{art}</div>
      <div className="min-w-0 flex-1">
        <h3 className={cn("menu-name line-clamp-2 break-words text-xl @max-[21rem]:text-lg", out ? "text-ink-400" : "text-ink-100")}>
          <Link href={`/p/${p.slug}`} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-500">
            {p.name}
          </Link>
        </h3>
        <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs leading-snug text-ink-400">
          {p.deal && !out && online ? <span>{p.deal.label}</span> : <StockLine stock={p.stock} online={online} delivers={delivers} className="font-normal text-ink-400 [&>svg]:hidden" />}
          {low && <span className="font-medium text-ink-200">Low stock</span>}
          {p.heritage && <span>Heritage</span>}
          {own && p.priceNote && <span className="sr-only">{p.priceNote}</span>}
        </div>
      </div>
      {wished != null && <WishlistButton compact variantId={p.firstVariantId} on={wished} signedIn name={p.name} next={`/p/${p.slug}`} className="-mx-2.5 shrink-0 [&_button]:bg-transparent [&_button]:text-ink-400 [&_button]:hover:bg-transparent [&_button]:hover:text-ink-100" />}
      {buyable && p.variantCount === 1 && !out && (
        <AddToBag compact variantId={p.firstVariantId} name={p.name} className="-mx-2.5 shrink-0 [&>button]:rounded [&>button]:bg-transparent [&>button]:text-ink-300 [&>button]:shadow-none [&>button]:hover:bg-transparent [&>button]:hover:text-ink-100" />
      )}
      <div className="shrink-0 text-right">
        <div className="flex items-baseline justify-end gap-1">
          {p.variantCount > 1 && <span className="text-xs text-ink-400">from</span>}
          <span className={cn("menu-price text-[1.4375rem] @max-[21rem]:text-xl", out ? "text-ink-400" : own ? "text-brand-500" : "text-ink-100")}>{zar(p.priceCents)}</span>
        </div>
        {p.wasCents != null && p.wasCents > p.priceCents && (
          <s className="tnum mt-0.5 block text-xs text-ink-400">
            <span className="sr-only">was </span>
            {zar(p.wasCents)}
          </s>
        )}
        {p.rewardsCents != null && (
          <p className="mt-0.5 text-[0.7rem] text-ink-300">
            Rewards <span className="tnum">{zar(p.rewardsCents)}</span>
          </p>
        )}
      </div>
      </div>
    </article>
  );
}
