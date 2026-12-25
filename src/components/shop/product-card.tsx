import { getCustomer } from "@/server/auth";
import { productImageUrl } from "@/server/shop/images";
import { wishlistVariantIds } from "@/server/shop/wishlist";
import { shopPhase } from "@/server/shop/context";
import { canBuyOnline } from "@/lib/launch-phase";
import { deliveryLive } from "@/server/payments";
import { ProductArt } from "@/components/product/art";
import { ProductCardView } from "./product-card-view";
import { Reveal } from "./motion";
import { cn } from "@/lib/cn";
import { gradeRank } from "@/lib/grades";
import type { ProductCard as Card } from "@/server/shop/catalogue";

export { ProductCardView, StockLine } from "./product-card-view";

/**
 * Server-rendered price list: product rows under hairlines, one column on a phone, two from 768px, three from 1280px
 * (narrower columns than that squeeze the name out).
 * The row markup is a client component (ProductCardView), which keeps it out of the RSC payload; the picture stays a
 * server component (a real photo when the catalogue has one, else the generated art), so the merch mockups never reach
 * the browser bundle. Members see a heart on each row for their wishlist.
 */
const LIST = "grid grid-cols-1 gap-x-8 md:grid-cols-2 xl:grid-cols-3";
const groupKey = (p: Card) => `${p.category.slug}/${p.grade?.key ?? ""}`;

/**
 * `eager`: the list is the page's main content (the shop listing), so its first pictures load at once; elsewhere every picture waits its turn.
 * `menu`: the list is a menu board: rows are gathered by category and grade (in shelf order) under a heading bar each.
 * `row`: kept for callers that asked for a swipe shelf of cards; rows always stack, so it changes nothing now.
 */
export async function ProductGrid({ items, buyable, className, eager = false, menu = false }: { items: Card[]; buyable?: boolean; className?: string; eager?: boolean; row?: boolean; menu?: boolean }) {
  const online = canBuyOnline(await shopPhase());
  if (buyable !== false && !online) buyable = false;
  const customer = await getCustomer();
  const wished = customer ? await wishlistVariantIds(customer.id) : null;
  // Array.sort is stable: inside a group the rows keep the order the catalogue gave them (deals first).
  const list = menu ? [...items].sort((a, b) => a.category.sortOrder - b.category.sortOrder || a.category.slug.localeCompare(b.category.slug) || gradeRank(a.grade?.key) - gradeRank(b.grade?.key)) : items;
  const manyCategories = new Set(items.map((p) => p.category.slug)).size > 1;
  return (
    <Reveal stagger className={cn(LIST, !menu && "border-t border-ink-800", className)}>
      {list.flatMap((p, i) => {
        const photo = p.photo;
        const bar = menu && (i === 0 || groupKey(list[i - 1]) !== groupKey(p)) && (
          <h3 key={`bar ${groupKey(p)}`} className="menu-bar col-span-full -mx-4">
            {p.grade ? (manyCategories ? `${p.category.name} · ${p.grade.name}` : p.grade.name) : p.category.name}
          </h3>
        );
        const card = (
          <ProductCardView
            key={p.id}
            p={p}
            buyable={buyable}
            online={online}
            delivers={deliveryLive()}
            wished={wished ? wished.has(p.firstVariantId) : null}
            art={
              photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img key="art" src={productImageUrl(photo.id)} alt={photo.alt || p.name} width={96} height={96} loading={eager && i < 8 ? "eager" : "lazy"} fetchPriority={eager && i === 0 ? "high" : undefined} decoding="async" className="h-full w-full object-cover" />
              ) : (
                <ProductArt key="art" slug={p.slug} strain={p.strain} regClass={p.regClass} label={p.name} className="h-full w-full" />
              )
            }
          />
        );
        return bar ? [bar, card] : [card];
      })}
    </Reveal>
  );
}
