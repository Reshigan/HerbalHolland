"use client";
// The product card is a client component on purpose: a catalogue page shows dozens of cards, and shipping each one
// to the browser as a small product record plus its server-rendered art (instead of the whole rendered card tree in
// the RSC payload) roughly halves what the browser has to parse and hydrate. The markup is still server-rendered.
import Link from "next/link";
import { Truck, Store, Package, CircleOff, ChevronRight, Shirt, Sparkles } from "lucide-react";
import { AddToBag } from "./add-to-bag";
import { WishlistButton } from "./wishlist-button";
import { Price, Stars, Tag } from "./ui";
import { cn } from "@/lib/cn";
import { zar } from "@/lib/money";
import type { ProductCard as Card } from "@/server/shop/catalogue";

/** `delivers={false}`: online payment is off, so nothing ships yet and the line says collect in store. */
export function StockLine({ stock, online = true, delivers = true, className }: { stock: Card["stock"]; online?: boolean; delivers?: boolean; className?: string }) {
  const [icon, text, tone] =
    !online && stock.kind !== "out"
      ? [<Sparkles key="i" className="h-3.5 w-3.5" />, "Online shopping opens soon", "text-ink-300"]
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
 * The card is a container: under 14rem wide (two-up on a phone, three-up on a fold) it keeps to name, price and stock;
 * wider, it adds the category, tagline and rating.
 * `art` is the server-rendered picture; `buyable={false}` drops the quick-add (e.g. a limited drop that isn't open to
 * this shopper yet); `wished` (a member's wishlist state for the first variant) shows the heart (null for guests).
 */
export function ProductCardView({ p, art, buyable = true, online = true, delivers = true, wished = null }: { p: Card; art: React.ReactNode; buyable?: boolean; online?: boolean; delivers?: boolean; wished?: boolean | null }) {
  const low = (p.stock.kind === "store" || p.stock.kind === "ships") && p.stock.low;
  return (
    <article className="@container hh-surface hh-lift hh-press group relative flex flex-col overflow-hidden hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 hover:border-ink-600">
      <div className="relative aspect-square overflow-hidden">
        {art}
        <div className="absolute left-2 top-2 flex flex-wrap gap-1.5 @[14rem]:left-3 @[14rem]:top-3">
          {p.deal && <Tag tone="solid">{p.deal.label}</Tag>}
          {p.heritage && <Tag tone="orange" className="bg-ink-950/85">Heritage</Tag>}
          {low && <Tag tone="amber" className="bg-ink-950/85">Low stock</Tag>}
        </div>
        {wished != null && <WishlistButton compact variantId={p.firstVariantId} on={wished} signedIn name={p.name} next={`/p/${p.slug}`} className="absolute right-2 top-2" />}
      </div>
      <div className="flex flex-1 flex-col p-3 @[14rem]:p-4">
        <div className="eyebrow hidden text-[0.62rem] text-ink-400 @[14rem]:block">{p.category.name}{p.grade ? ` · ${p.grade.name}` : ""}</div>
        <h3 className="line-clamp-2 font-display text-[0.95rem] font-semibold leading-snug text-white @[14rem]:mt-1 @[14rem]:text-[1.05rem]">
          <Link href={`/p/${p.slug}`} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
            {p.name}
          </Link>
        </h3>
        {p.tagline && <p className="mt-1 line-clamp-2 text-sm leading-snug text-ink-400 @max-[14rem]:hidden">{p.tagline}</p>}
        {p.rating && p.rating.count > 0 && (
          <div className="mt-2 hidden items-center gap-1.5 text-xs text-ink-400 @[14rem]:flex">
            <Stars value={p.rating.avg} />
            <span className="tnum">({p.rating.count})</span>
          </div>
        )}
        <div className="mt-auto pt-2 @[14rem]:pt-4">
          <div className="flex items-center justify-between gap-2">
            <Price cents={p.priceCents} was={p.wasCents} from={p.variantCount > 1} className="min-w-0" />
            {buyable && p.variantCount === 1 && p.stock.kind !== "out" ? (
              <AddToBag compact variantId={p.firstVariantId} name={p.name} className="shrink-0" />
            ) : (
              // Not interactive on its own: clicks fall through to the card link underneath.
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-ink-700 text-xs font-semibold text-ink-200 transition group-hover:border-brand-500 group-hover:text-brand-300 @[14rem]:flex @[14rem]:h-auto @[14rem]:w-auto @[14rem]:px-3 @[14rem]:py-1.5">
                <ChevronRight className="h-5 w-5 @[14rem]:hidden" aria-hidden />
                <span className="sr-only @[14rem]:not-sr-only">{p.stock.kind === "out" || p.variantCount === 1 ? "View" : `${p.variantCount} options`}</span>
              </span>
            )}
          </div>
          {p.priceNote && p.wasCents && p.priceNote !== p.deal?.name && <p className="mt-1 truncate text-[0.7rem] font-semibold text-brand-300 @max-[14rem]:hidden">{p.priceNote}</p>}
          {p.rewardsCents != null && (
            <p className="mt-1 flex w-fit max-w-full items-center gap-1 rounded-md bg-brand-500/15 px-1.5 py-0.5 text-[0.7rem] font-semibold text-brand-200 @[14rem]:mt-1.5">
              Rewards <span className="tnum truncate">{zar(p.rewardsCents)}</span>
            </p>
          )}
        </div>
        <StockLine stock={p.stock} online={online} delivers={delivers} className="mt-2 @[14rem]:mt-3 @[14rem]:border-t @[14rem]:border-ink-800 @[14rem]:pt-3" />
      </div>
    </article>
  );
}
