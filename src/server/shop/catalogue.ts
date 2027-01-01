// Storefront catalogue: product cards with display prices (price lists and member
// prices, exactly as quote() resolves them online), live deal badges, stock at the
// shopper's store or across the network, and verified-review ratings.
import { GRADES, gradeOf, gradeRank } from "@/lib/grades";
import { SHOWN_RANGE } from "@/lib/range";
import { cache } from "react";
import { db } from "@/server/db";
import { activePriceLists, activePromotions, priceContext, type PromotionRow } from "@/server/pricing";
import { asList } from "@/lib/json-list";
import { availability, availKey } from "@/server/inventory";
import { getClasses } from "./access";
import { getSettings } from "@/server/settings";
import { mainImages, type ProductPhoto } from "./images";
import { STORE_SELECT } from "./context";
import { resolvePrice, type Tier } from "@/lib/pricing-rules";
import { tierInfo, type TierKey } from "@/lib/loyalty-rules";
import { describePromo } from "@/lib/promotions";
import { didYouMean, parseQuery, rankSearch, type SearchDoc } from "@/lib/search";
import { similarProducts } from "./search";
import { distanceKm } from "@/lib/routing";
import type { RegClass } from "@/lib/compliance";
import type { Prisma } from "@/generated/prisma/client";

export const PRODUCT_INCLUDE = {
  category: { select: { id: true, slug: true, name: true, sortOrder: true, icon: true } },
  variants: { where: { active: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, sku: true, grams: true, priceCents: true, podSku: true } },
} satisfies Prisma.ProductInclude;
export type CatalogueProduct = Prisma.ProductGetPayload<{ include: typeof PRODUCT_INCLUDE }>;

/** Products with their active variants. The variants are read by their own filter, not as an ordered include: that binds
 *  one parameter per product and can't be split, and D1 allows 100 a statement (the shop went blank past 100 products). */
async function productsWithVariants(where: Prisma.ProductWhereInput, orderBy?: Prisma.ProductOrderByWithRelationInput[]): Promise<CatalogueProduct[]> {
  const [products, variants] = await Promise.all([
    db.product.findMany({ where, include: { category: PRODUCT_INCLUDE.category }, orderBy }),
    db.variant.findMany({ where: { active: true, product: where }, orderBy: { sortOrder: "asc" }, select: { ...PRODUCT_INCLUDE.variants.select, productId: true } }),
  ]);
  return products.map((p) => ({ ...p, variants: variants.filter((v) => v.productId === p.id) }));
}

export type Shopper = { tier: string | null; storeId?: string | null; storeName?: string | null };

// ── Pricing & deals ──────────────────────────────────────────────────────────
/**
 * Price lists, live online deals and price contexts for a shopper (memoised per request).
 * Members get their instant tier price; guests also get the Seed price so we can show
 * "Rewards R…": what joining would save them today.
 */
export const getPricing = cache(async (tier: string | null) => {
  const t = (tier ?? null) as Tier | null;
  const [lists, promos, classes, ctx, rewardsCtx, settings] = await Promise.all([
    activePriceLists(),
    activePromotions({ channel: "ONLINE" }),
    getClasses(),
    priceContext({ channel: "ONLINE", tier: t }),
    t ? null : priceContext({ channel: "ONLINE", tier: "SEED" }),
    getSettings(),
  ]);
  // Code-only promotions are private to the people who were given the code.
  return { lists, promos: promos.filter((p) => !p.code), ctx, rewardsCtx, tierName: t ? tierInfo(t as TierKey).name : null, noIncentives: classes.noIncentives, noStack: settings.loyalty.noStackOnSpecials };
});
export type Pricing = Awaited<ReturnType<typeof getPricing>>;

export function variantPrice(v: { id: string; priceCents: number }, regClass: RegClass, pr: Pricing) {
  return resolvePrice({ variantId: v.id, rrpCents: v.priceCents, qty: 1, incentives: !pr.noIncentives.includes(regClass) }, pr.lists, pr.ctx);
}

/** Guests only: the instant Rewards (Seed) price, when it's lower than what they'd pay today. */
export function rewardsPrice(v: { id: string; priceCents: number }, regClass: RegClass, pr: Pricing) {
  if (!pr.rewardsCtx) return null;
  const p = resolvePrice({ variantId: v.id, rrpCents: v.priceCents, qty: 1, incentives: !pr.noIncentives.includes(regClass) }, pr.lists, pr.rewardsCtx);
  return p.unitCents < p.shelfCents ? p.unitCents : null;
}

const qualifies = (d: PromotionRow, p: { id: string; categoryId: string }) => d.productIds.includes(p.id) || d.categoryIds.includes(p.categoryId);
const rewards = (d: PromotionRow, p: { id: string; categoryId: string }) => d.rewardProductIds.includes(p.id) || d.rewardCategoryIds.includes(p.categoryId);

/** Targeted, live online deals that involve a product. Medicines never carry deals (s18A). */
export function dealsFor(p: { id: string; categoryId: string; regClass: string }, pr: Pricing) {
  if (pr.noIncentives.includes(p.regClass as RegClass)) return [];
  return pr.promos.filter((d) => d.kind !== "MULTIPLIER" && (qualifies(d, p) || rewards(d, p)));
}

/** On a multi-buy or bonus buy, one unit is the walk-in price: no member price, whatever the quantity (applyGuarded's rule). */
export const comboDeal = (p: { id: string; categoryId: string; regClass: string }, pr: Pricing) =>
  pr.noStack && dealsFor(p, pr).some((d) => (d.kind === "MULTIBUY" || d.kind === "BUY_X_GET_Y") && qualifies(d, p));

/** A single-unit line deal (x% or Rx off, no minimum spend) that applies straight to the shelf price. */
export const directDeal = (p: { id: string; categoryId: string; regClass: string }, pr: Pricing) =>
  dealsFor(p, pr).find((d) => (d.kind === "PERCENT" || d.kind === "FIXED") && !d.minSpendCents && qualifies(d, p));
export const withDeal = (cents: number, d?: PromotionRow | null) => (!d ? cents : cents - (d.kind === "PERCENT" ? Math.round((cents * d.value) / 100) : Math.min(cents, d.value)));

/** Plain headline for a deal; bonus buys with a different reward item read better by name. */
export const dealHeadline = (d: PromotionRow) =>
  d.kind === "BUY_X_GET_Y" && (d.rewardProductIds.length || d.rewardCategoryIds.length) ? d.name : describePromo(d);

export const dealLabel = (d: PromotionRow) => (d.kind === "BUY_X_GET_Y" ? "Bonus buy" : describePromo(d));

// ── Stock ────────────────────────────────────────────────────────────────────
export const getNetwork = cache(async () => {
  const rows = await db.store.findMany({ where: { status: "ACTIVE" }, select: { id: true, kind: true } });
  return { all: rows.map((r) => r.id), dcs: rows.filter((r) => r.kind === "WAREHOUSE").map((r) => r.id) };
});

// Listing badges read stock across the whole network (~60k rows at 1,000 stores), so one read is shared for 30 seconds
// per isolate. Badges only: the product page, cart and checkout read live stock. Only the finished result is kept at
// module scope: on Workers a promise awaited by a request other than the one that made it is cancelled as hung, so a
// read in flight is shared within one request (`cache`) and never across requests.
let networkStock: { at: number; stock: Awaited<ReturnType<typeof availability>> } | null = null;
const networkAvailability = cache(async () => {
  if (networkStock && Date.now() - networkStock.at <= 30_000) return networkStock.stock;
  const stock = await availability((await getNetwork()).all);
  networkStock = { at: Date.now(), stock };
  return stock;
});

export type StockBadge =
  | { kind: "made" } // made to order by the merch partner: always available, ships by courier
  | { kind: "store"; store: string; low: boolean }
  | { kind: "ships"; low: boolean }
  | { kind: "collect"; store: string | null; stores: number }
  | { kind: "out" };

// ── Cards ────────────────────────────────────────────────────────────────────
export type ProductCard = {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  regClass: RegClass;
  strain: string | null;
  heritage: boolean;
  featured: boolean;
  category: { slug: string; name: string; sortOrder: number };
  /** Flower and pre-rolls: Greenhouse, Indoor, Exotics or HH Craft (the product line). */
  grade: { key: string; name: string } | null;
  effects: string[];
  priceCents: number;
  wasCents: number | null;
  priceNote: string | null;
  /** Guests: the price a Rewards member pays (before any deal). */
  rewardsCents: number | null;
  variantCount: number;
  firstVariantId: string;
  deal: { name: string; label: string } | null;
  stock: StockBadge;
  rating: { avg: number; count: number } | null;
  photo: ProductPhoto | null;
  createdAt: Date;
  search: string;
};

async function ratingsFor(productIds: string[]) {
  if (!productIds.length) return new Map<string, { avg: number; count: number }>();
  // The whole range at once: the id list goes as one JSON parameter (D1 binds at most 100).
  const rows = await db.$queryRaw<{ productId: string; avg: number | null; count: number | bigint }[]>`
    SELECT "productId", AVG(rating) AS avg, COUNT(*) AS count FROM "Review"
    WHERE "productId" IN (SELECT value FROM json_each(${JSON.stringify(productIds)})) AND verified AND NOT hidden
    GROUP BY 1`;
  return new Map(rows.map((r) => [r.productId, { avg: Number(r.avg ?? 0), count: Number(r.count) }]));
}

/** What every card needs whatever the products are, so a listing can read it at the same time as its products. */
const cardReads = (who: Shopper) => Promise.all([getPricing(who.tier), getNetwork(), networkAvailability(), getClasses()]);

export async function buildCards(products: CatalogueProduct[], who: Shopper, reads?: Awaited<ReturnType<typeof cardReads>>): Promise<ProductCard[]> {
  if (!products.length) return [];
  const ids = products.map((p) => p.id);
  const [[pr, net, avail, classes], ratings, photos] = await Promise.all([reads ?? cardReads(who), ratingsFor(ids), mainImages(ids)]);
  const qty = (storeId: string, variantId: string) => Math.max(0, avail.get(availKey(storeId, variantId))?.available ?? 0);

  return products
    .filter((p) => p.variants.length > 0)
    .map((p) => {
      const priced = p.variants.map((v) => ({ v, price: variantPrice(v, p.regClass, pr) })).sort((a, b) => a.price.unitCents - b.price.unitCents);
      const cheapest = priced[0];
      let priceCents = cheapest.price.unitCents;
      // Members: their tier price against the walk-in shelf price ("Bloom price").
      let wasCents: number | null = cheapest.price.shelfCents > priceCents ? cheapest.price.shelfCents : null;
      let priceNote = wasCents ? (pr.tierName && cheapest.price.rule?.startsWith(pr.tierName) ? `${pr.tierName} price` : cheapest.price.rule) : null;
      const combo = comboDeal(p, pr);
      const rewardsCents = combo ? null : rewardsPrice(cheapest.v, p.regClass, pr);
      if (combo) (priceCents = Math.min(...priced.map((x) => x.price.shelfCents))), (wasCents = null), (priceNote = null);
      const deals = dealsFor(p, pr);
      const direct = directDeal(p, pr);
      if (direct) {
        // No member price on a deal line: the deal comes off the shelf price, as the bag charges it.
        if (pr.noStack) (priceCents = cheapest.price.shelfCents), (wasCents = null), (priceNote = null);
        wasCents = wasCents ?? priceCents;
        priceCents = withDeal(priceCents, direct);
        priceNote = priceNote ?? direct.name;
      }
      const deal = direct ?? deals[0];

      const licensed = classes.licensed.includes(p.regClass);
      let stock: StockBadge;
      const atStore = who.storeId ? p.variants.reduce((s, v) => s + qty(who.storeId!, v.id), 0) : 0;
      if (p.variants.every((v) => v.podSku)) stock = { kind: "made" };
      // With a store chosen, the shop is that store's shelf: what it has none of is left out, whoever else has it.
      else if (who.storeId && atStore <= 0) stock = { kind: "out" };
      else if (licensed) {
        const stores = net.all.filter((id) => !net.dcs.includes(id) && p.variants.some((v) => qty(id, v.id) > 0)).length;
        stock = atStore > 0 ? { kind: "collect", store: who.storeName ?? null, stores } : stores ? { kind: "collect", store: null, stores } : { kind: "out" };
      } else if (atStore > 0) stock = { kind: "store", store: who.storeName ?? "your store", low: atStore <= 3 };
      else {
        const network = p.variants.reduce((s, v) => s + net.all.reduce((t, id) => t + qty(id, v.id), 0), 0);
        stock = network > 0 ? { kind: "ships", low: network <= 5 } : { kind: "out" };
      }

      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        tagline: p.tagline,
        regClass: p.regClass,
        strain: p.strain,
        heritage: p.heritage,
        featured: p.featured,
        category: { slug: p.category.slug, name: p.category.name, sortOrder: p.category.sortOrder },
        grade: gradeOf(p.line),
        effects: asList<string>(p.effects).map((e) => e.toLowerCase()),
        priceCents,
        wasCents: wasCents && wasCents > priceCents ? wasCents : null,
        priceNote,
        rewardsCents: rewardsCents == null || (direct && pr.noStack) ? null : withDeal(rewardsCents, direct),
        variantCount: p.variants.length,
        firstVariantId: cheapest.v.id,
        deal: deal ? { name: deal.name, label: dealLabel(deal) } : null,
        stock,
        rating: ratings.get(p.id) ?? null,
        photo: photos.get(p.id) ?? null,
        createdAt: p.createdAt,
        search: [p.name, p.tagline, p.description, p.category.name, ...asList<string>(p.effects), ...asList<string>(p.flavours), p.origin, p.lineage].filter(Boolean).join(" ").toLowerCase(),
      };
    });
}

/** Online we only show what we can sell: nothing with no stock anywhere (made-to-order merch always counts). */
const sellable = (c: ProductCard) => c.stock.kind !== "out";

/** Cards for arbitrary products, restricted to the given classes. Out-of-stock products are left out unless `withOut`
 *  (the wishlist keeps them, so a saved item can say it is back). */
export async function cardsWhere(where: Prisma.ProductWhereInput, classes: RegClass[], who: Shopper, take?: number, withOut = false) {
  const [products, reads] = await Promise.all([
    productsWithVariants({ AND: [where, { status: "ACTIVE", regClass: { in: classes }, ...SHOWN_RANGE }] }, [{ featured: "desc" }, { heritage: "desc" }, { name: "asc" }]),
    cardReads(who),
  ]);
  const cards = await buildCards(products, who, reads);
  // The limit counts what is shown, so out-of-stock products never use up a place.
  return (withOut ? cards : cards.filter(sellable)).slice(0, take);
}

/** How many of these cards carry each mood, the most common first. */
export function moodCounts(cards: ProductCard[]) {
  const counts = new Map<string, number>();
  for (const c of cards) for (const e of c.effects) counts.set(e, (counts.get(e) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([key, count]) => ({ key, count }));
}

// ── Listing ──────────────────────────────────────────────────────────────────
export const SORTS = [
  { key: "relevance", label: "Best match" },
  { key: "featured", label: "Featured" },
  { key: "price-asc", label: "Price: low to high" },
  { key: "price-desc", label: "Price: high to low" },
  { key: "rating", label: "Top rated" },
  { key: "new", label: "Newest" },
] as const;
export type SortKey = (typeof SORTS)[number]["key"];

export type ListQuery = { category?: string; grade?: string; mood?: string; sort?: SortKey; min?: number; max?: number; q?: string; page: number };
export const PAGE_SIZE = 36;

export async function listCatalogue(scope: "public" | "licensed", q: ListQuery, who: Shopper) {
  const classes = await getClasses();
  const [products, reads] = await Promise.all([
    productsWithVariants({ status: "ACTIVE", regClass: { in: scope === "public" ? classes.public : classes.licensed }, ...SHOWN_RANGE }),
    cardReads(who),
  ]);
  const all = (await buildCards(products, who, reads)).filter(sellable);

  const categories = [...new Map(all.map((c) => [c.category.slug, c.category])).values()]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((c) => ({ ...c, count: all.filter((x) => x.category.slug === c.slug).length }));
  const moods = moodCounts(all);

  let rows = all;
  if (q.category) rows = rows.filter((c) => c.category.slug === q.category);
  // The grades in what is listed so far (the chosen category, or everything), in shop order.
  const grades = GRADES.map((g) => ({ ...g, count: rows.filter((c) => c.grade?.key === g.key).length })).filter((g) => g.count);
  if (q.grade) rows = rows.filter((c) => c.grade?.key === q.grade);
  if (q.mood) rows = rows.filter((c) => c.effects.includes(q.mood!));
  if (q.min != null) rows = rows.filter((c) => c.priceCents >= q.min! * 100);
  if (q.max != null) rows = rows.filter((c) => c.priceCents <= q.max! * 100);
  // Search: words, measures ("600mg", "30ml", "3.5g") and class words, plus trigram similarity for typos; ranked by
  // relevance unless another sort is chosen. "Did you mean…" when the best hit was found only by similarity.
  let suggestion: string | null = null;
  let relevance: Map<string, number> | null = null;
  if (q.q) {
    const parsed = parseQuery(q.q);
    const sims = await similarProducts(parsed.norm, scope === "public" ? classes.public : classes.licensed);
    const byId = new Map(products.map((p) => [p.id, p]));
    const docs: SearchDoc[] = rows.map((c) => {
      const p = byId.get(c.id)!;
      return {
        id: c.id, name: c.name, tagline: c.tagline, description: p.description, category: c.category.name, words: [...asList<string>(p.effects), ...asList<string>(p.flavours), p.origin ?? "", p.lineage ?? ""], effects: asList<string>(p.effects),
        netContent: p.netContent, netUnit: p.netUnit, cbdMgPerPack: p.cbdMgPerPack, variants: p.variants.map((v) => ({ name: v.name, grams: v.grams })), sim: sims.get(c.id) ?? 0,
      };
    });
    const ranked = rankSearch(parsed, docs);
    suggestion = didYouMean(ranked, docs, parsed);
    relevance = new Map(ranked.map((r, i) => [r.id, i]));
    rows = rows.filter((c) => relevance!.has(c.id));
  }
  const byName = (a: ProductCard, b: ProductCard) => a.name.localeCompare(b.name);
  const sorters: Record<SortKey, (a: ProductCard, b: ProductCard) => number> = {
    relevance: (a, b) => (relevance ? relevance.get(a.id)! - relevance.get(b.id)! : 0) || byName(a, b),
    featured: (a, b) => Number(!!b.deal) - Number(!!a.deal) || Number(b.featured) - Number(a.featured) || Number(b.heritage) - Number(a.heritage) || a.category.sortOrder - b.category.sortOrder || gradeRank(a.grade?.key) - gradeRank(b.grade?.key) || byName(a, b),
    "price-asc": (a, b) => a.priceCents - b.priceCents || byName(a, b),
    "price-desc": (a, b) => b.priceCents - a.priceCents || byName(a, b),
    rating: (a, b) => (b.rating?.avg ?? 0) - (a.rating?.avg ?? 0) || (b.rating?.count ?? 0) - (a.rating?.count ?? 0) || byName(a, b),
    new: (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || byName(a, b),
  };
  // Best match is the default with a search, Featured without one (there is nothing to match then).
  const sortKey: SortKey = q.sort && (q.sort !== "relevance" || relevance) ? q.sort : relevance ? "relevance" : "featured";
  rows = [...rows].sort(sorters[sortKey]);
  const prices = all.map((c) => c.priceCents);
  const page = Math.min(q.page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE))); // past the end: the last page
  return {
    items: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: rows.length,
    categories,
    grades,
    moods,
    priceBounds: { min: prices.length ? Math.floor(Math.min(...prices) / 100) : 0, max: prices.length ? Math.ceil(Math.max(...prices) / 100) : 0 },
    suggestion,
  };
}

// ── Product detail helpers ───────────────────────────────────────────────────
export async function getProductBySlug(slug: string) {
  return db.product.findUnique({
    where: { slug },
    include: { category: true, variants: { where: { active: true }, orderBy: { sortOrder: "asc" } } },
  });
}

/** The lot a shopper is most likely to receive: next-to-sell (FEFO) at their store, else at the DCs. */
export async function currentBatch(variantId: string, storeId?: string | null) {
  const net = await getNetwork();
  const lot = await db.stockLevel.findFirst({
    where: { variantId, storeId: { in: storeId ? [storeId] : net.dcs }, onHand: { gt: 0 }, batch: { status: "RELEASED", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } }, // an expired lot is not sold
    orderBy: [{ batch: { expiresAt: "asc" } }, { batch: { packedAt: "asc" } }],
    select: { batch: true },
  });
  return lot?.batch ?? db.batch.findFirst({ where: { variantId, status: "RELEASED" }, orderBy: { packedAt: "desc" } });
}

/** Trading stores with sellable stock of a variant, nearest to the reference point first. */
export async function storesWithStock(variantIds: string[], from?: { lat: number | null; lng: number | null } | null) {
  const stores = await db.store.findMany({ where: { kind: "RETAIL", status: "ACTIVE" }, select: STORE_SELECT });
  const avail = variantIds.length ? await availability(stores.map((s) => s.id), variantIds) : new Map();
  const origin = from?.lat != null && from?.lng != null ? { lat: from.lat, lng: from.lng } : null;
  return stores
    .map((s) => ({
      store: s,
      qty: Object.fromEntries(variantIds.map((v) => [v, Math.max(0, avail.get(availKey(s.id, v))?.available ?? 0)])) as Record<string, number>,
      km: origin && s.lat != null && s.lng != null ? distanceKm(origin, { lat: s.lat, lng: s.lng }) : null,
    }))
    .sort((a, b) => {
      if (a.km != null || b.km != null) return (a.km ?? 1e9) - (b.km ?? 1e9);
      const stock = (x: typeof a) => variantIds.reduce((s, v) => s + x.qty[v], 0);
      return Number(stock(b) > 0) - Number(stock(a) > 0) || a.store.city.localeCompare(b.store.city) || a.store.name.localeCompare(b.store.name);
    });
}

export async function productReviews(productId: string, take: number) {
  const where = { productId, verified: true, hidden: false }; // hidden reviews never show or count (nor in the structured data)
  const [agg, rows, dist] = await Promise.all([
    db.review.aggregate({ where, _avg: { rating: true }, _count: true }),
    db.review.findMany({ where, orderBy: { createdAt: "desc" }, take, include: { customer: { select: { firstName: true, lastName: true } } } }),
    db.review.groupBy({ by: ["rating"], where, _count: true }),
  ]);
  return {
    avg: agg._avg.rating ?? 0,
    count: agg._count,
    rows,
    distribution: [5, 4, 3, 2, 1].map((r) => ({ rating: r, count: dist.find((d) => d.rating === r)?._count ?? 0 })),
  };
}
