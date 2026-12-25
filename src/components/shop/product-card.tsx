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
import type { ProductCard as Card } from "@/server/shop/catalogue";

export { ProductCardView, StockLine } from "./product-card-view";

/**
 * Server-rendered grid of product cards. The card markup is a client component (ProductCardView), which keeps it out of
 * the RSC payload; the picture stays a server component (a real photo when the catalogue has one, else the generated
 * art), so the merch mockups never reach the browser bundle. (One boundary per card was tried and dropped: the swaps
 * cost more blocking time than they saved.) Members see a heart on each card for their wishlist.
 */
// A short shelf of suggestions: one row to swipe below 900px instead of a second grid to scroll past.
const ROW = "scrollbar-none max-[899px]:-mx-4 max-[899px]:flex max-[899px]:snap-x max-[899px]:scroll-px-4 max-[899px]:overflow-x-auto max-[899px]:px-4 max-[899px]:*:w-[44%] max-[899px]:*:shrink-0 max-[899px]:*:snap-start min-[600px]:max-[899px]:*:w-[30%] 2xl:grid-cols-4";

/**
 * `eager`: the grid is the page's main content (the shop listing), so its first row loads at once; elsewhere every picture waits its turn.
 * `row`: a handful of suggestions under something else (a product, the bag).
 */
export async function ProductGrid({ items, buyable, className, eager = false, row = false }: { items: Card[]; buyable?: boolean; className?: string; eager?: boolean; row?: boolean }) {
  const online = canBuyOnline(await shopPhase());
  if (buyable !== false && !online) buyable = false;
  const customer = await getCustomer();
  const wished = customer ? await wishlistVariantIds(customer.id) : null;
  return (
    <Reveal stagger className={cn("grid grid-cols-2 gap-3 min-[600px]:grid-cols-3 sm:gap-4 min-[900px]:grid-cols-4 2xl:grid-cols-5", row && ROW, className)}>
      {items.map((p, i) => {
        const photo = p.photo;
        return (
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
                <img key="art" src={productImageUrl(photo.id)} alt={photo.alt || p.name} width={600} height={600} loading={eager && i < 4 ? "eager" : "lazy"} fetchPriority={eager && i === 0 ? "high" : undefined} decoding="async" className="h-full w-full object-cover transition duration-700 group-hover:scale-[1.04]" />
              ) : (
                <ProductArt key="art" slug={p.slug} strain={p.strain} regClass={p.regClass} label={p.name} className="h-full w-full transition duration-700 group-hover:scale-[1.04]" />
              )
            }
          />
        );
      })}
    </Reveal>
  );
}
