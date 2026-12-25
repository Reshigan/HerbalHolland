// A product's picture wherever a small one is shown (bag, orders, wishlist, specials): the real photo when the
// catalogue has one, else the generated art. Takes the same props as ProductArt, so either can stand in for the other.
import { cache } from "react";
import { db } from "@/server/db";
import { productImageUrl } from "@/server/shop/images";
import { ProductArt } from "@/components/product/art";
import { cn } from "@/lib/cn";

// ponytail: one read of every product's main photo per request (a few hundred rows). Look up by id list if the range grows past a few thousand.
const photosBySlug = cache(async () => {
  const rows = await db.$queryRaw<{ slug: string; uploadId: string; alt: string }[]>`
    SELECT p.slug, i."uploadId", i.alt FROM "ProductImage" i JOIN "Product" p ON p.id = i."productId" ORDER BY i."sortOrder" DESC`;
  return new Map(rows.map((r) => [r.slug, { id: r.uploadId, alt: r.alt }])); // sorted last-to-first, so the main photo wins
});

export async function ProductThumb(props: React.ComponentProps<typeof ProductArt>) {
  const photo = (await photosBySlug()).get(props.slug);
  if (!photo) return <ProductArt {...props} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={productImageUrl(photo.id)} alt={photo.alt || props.label || ""} loading="lazy" decoding="async" className={cn("object-cover", props.className)} />;
}
