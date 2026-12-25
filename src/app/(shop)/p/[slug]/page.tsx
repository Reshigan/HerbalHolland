// The product page: a selling page. Gallery (real photos when the catalogue has them, else the drawn art), the buy
// box with member prices, the variant picker, availability per way of getting it, "how to use" and "what's in it"
// from the product's facts, the batch's certificate of analysis as a panel, delivery and returns in one glance,
// verified reviews with members' photos, related products, and a sticky buy bar on phones. Licensed medicines
// stay behind the dispensary gate, without reviews, promotions or structured data.
import { gradeOf } from "@/lib/grades";
import { effectNotes } from "@/lib/effect-notes";
import { isHiddenCategory } from "@/lib/range";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AlertTriangle, ArrowRight, BadgeCheck, ChevronDown, ChevronRight, Info, Leaf, MapPin, Package, ShieldCheck, Sparkles, Store, Truck } from "lucide-react";
import { db } from "@/server/db";
import { getCustomer } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { canBuyOnline, PHASE_CLOSED } from "@/lib/launch-phase";
import { quote } from "@/server/pricing";
import { availability, availKey } from "@/server/inventory";
import { getClasses, getDispensaryAccess } from "@/server/shop/access";
import { deliveryLive, onlinePaymentLive } from "@/server/payments";
import { cardsWhere, currentBatch, dealsFor, directDeal, getNetwork, getPricing, getProductBySlug, productReviews, rewardsPrice, storesWithStock, withDeal } from "@/server/shop/catalogue";
import { getPreferredStore } from "@/server/shop/context";
import { tierMeta } from "@/server/shop/club";
import { collectReady, openState, parseHours } from "@/server/shop/hours";
import { productImages, productImageUrl } from "@/server/shop/images";
import { wishlistVariantIds } from "@/server/shop/wishlist";
import { REMINDER_CHANNELS, REMINDER_DAYS, reminderFor } from "@/server/shop/reminders";
import { dropsFor } from "@/server/drops";
import { activeOffers, isOffer, offerPromo } from "@/server/offers";
import { getDrop, isWatching } from "@/server/shop/launch";
import { requestStockAlert, submitReview } from "./actions";
import { watchDropAction } from "../../drops/actions";
import { ProductArt } from "@/components/product/art";
import { AddToBag } from "@/components/shop/add-to-bag";
import { BuyBar } from "@/components/shop/buy-bar";
import { DeliveryReturns } from "@/components/shop/delivery-returns";
import { DispensaryGate } from "@/components/shop/dispensary-gate";
import { LabCertificate } from "@/components/shop/lab-certificate";
import { ProductGallery } from "@/components/shop/product-gallery";
import { ProductGrid } from "@/components/shop/product-card";
import { NotifyMe, ReviewForm } from "@/components/shop/product-forms";
import { asLab, asTerps, range, TerpeneBars } from "@/components/shop/product-parts";
import { RemindMe } from "@/components/shop/remind-me";
import { WishlistButton } from "@/components/shop/wishlist-button";
import { ChooseStoreButton } from "@/components/shop/nav-client";
import { Countdown } from "@/components/shop/countdown";
import { DropFacts, DropStatus, fmtWhen } from "@/components/shop/launch-cards";
import { WatchDrop } from "@/components/shop/launch-forms";
import { Callout, Container, Fold, Panel, Price, Stars, Tag } from "@/components/shop/ui";
import { JsonLd } from "@/components/shop/json-ld";
import { ButtonLink } from "@/components/ui/button";
import { breadcrumbJsonLd, LOCALE, metaDescription, pageTitle, productJsonLd, SITE_NAME, siteUrl, type Availability } from "@/lib/seo";
import { describePromo } from "@/lib/promotions";
import { PRODUCT_FACTS, REG_CLASS_LABEL, CBD_CLASSES, THC_CAP_PCT, allergenStatement, cbdFoodLimitMg, declaresAllergens, netContentLabel, type RegClass } from "@/lib/compliance";
import { deliveryEstimate } from "@/lib/delivery";
import { fmtDate, fmtDay } from "@/lib/format";
import { zar } from "@/lib/money";
import { MADE_TO_ORDER_LEAD } from "@/lib/merch";
import type { TierKey } from "@/lib/loyalty-rules";
import type { ProvinceCode } from "@/lib/sa";
import { cn } from "@/lib/cn";
import { momentChip } from "@/components/shop/home-copy";
import { asList } from "@/lib/json-list";

type Params = { slug: string };
type SP = { v?: string; reviews?: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params;
  const [p, classes] = await Promise.all([getProductBySlug(slug), getClasses()]);
  if (!p || p.status !== "ACTIVE" || isHiddenCategory(p.category.slug)) return { title: "Not found" };
  // Licensed medicines are never advertised: generic title, kept out of search.
  if (classes.licensed.includes(p.regClass)) return { title: "Dispensary", robots: { index: false, follow: false } };
  const description = metaDescription(p.tagline, p.description, `${p.category.name} from ${SITE_NAME}: ${deliveryLive() ? "click & collect in store or delivered nationwide" : "click & collect in store"}. Adults 18+.`, "Free to join Herbal Holland Rewards.");
  const path = `/p/${p.slug}`;
  const photos = await productImages(p.id);
  return {
    title: pageTitle(p.name),
    description,
    alternates: { canonical: path },
    openGraph: { title: `${p.name} · ${SITE_NAME}`, description, type: "website", url: path, siteName: SITE_NAME, locale: LOCALE, ...(photos[0] ? { images: [{ url: productImageUrl(photos[0].id), width: 1200, height: 1200, alt: photos[0].alt || p.name }] } : {}) },
  };
}

/** What to do with it, from the class and the label. Never a health claim. */
function howToUse(p: { regClass: RegClass; cbdMgPerDay: number | null; netContent: number | null; netUnit: string | null }, licensed: boolean, medical: boolean): string[] {
  if (licensed && !medical) return ["Keep it sealed in its original pack, locked away and out of reach of children and pets.", "Collect in store. We check your ID (18+) and the daily limit when you collect."];
  if (licensed) return ["Use only as directed by your prescriber, and keep it in its original pack.", "Handed over by an authorised dispenser after an ID check, within your authorised monthly quantity."];
  switch (p.regClass) {
    case "CBD":
      return [p.cbdMgPerDay != null ? `Take as directed on the label: up to ${p.cbdMgPerDay} mg of CBD a day, the maximum daily serving.` : "Take as directed on the label, and don't exceed the daily serving.", "If you're pregnant, breastfeeding or take medication, speak to a pharmacist or doctor first.", "Store cool and dark, out of reach of children. Adults 18+."];
    case "CBD_FOOD":
      return ["Enjoy it as part of a varied diet. It's a food, not a medicine.", "The CBD in it is only what's naturally in its hemp ingredients; nothing is added.", "Keep it sealed and out of reach of children. Adults 18+."];
    case "CBD_TOPICAL":
      return ["For the skin only: apply a small amount and patch-test first.", "Stop if irritation develops. Keep out of eyes and away from broken skin.", "Adults 18+."];
    case "SUPPLEMENT":
      return ["Follow the serving on the label, and don't take more than it says.", "A food supplement works alongside a varied diet, not instead of one.", "If you're pregnant, breastfeeding or take medication, speak to a pharmacist or doctor first."];
    case "HEMP":
      return ["Use as described on the pack.", "Adults 18+. Keep out of reach of children."];
    case "GROW":
      return ["Follow the instructions on the pack.", "Keep out of reach of children and pets."];
    default:
      return [];
  }
}

export default async function ProductPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<SP> }) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  // None of these depend on the product, so they go out in one round trip with it (D1 is a network hop per query).
  const [product, classes, settings, customer, store, net] = await Promise.all([getProductBySlug(slug), getClasses(), getSettings(), getCustomer(), getPreferredStore(), getNetwork()]);
  if (!product || product.status !== "ACTIVE" || !product.variants.length || isHiddenCategory(product.category.slug)) notFound();
  const licensed = classes.licensed.includes(product.regClass);
  const medical = classes.thcMode === "MEDICAL";
  // Delivery needs online payment: until it is on, the page offers collection only (pay in store).
  const delivers = deliveryLive();
  const access = licensed ? await getDispensaryAccess() : null;
  if (access && !access.allowed) return <DispensaryGate access={access} next={`/p/${slug}`} />;

  const variant = product.variants.find((v) => v.id === sp.v) ?? product.variants[0];
  const variantIds = product.variants.map((v) => v.id);
  const path = `/p/${product.slug}${sp.v ? `?v=${variant.id}` : ""}`;
  const [quotes, batch, stores, reviews, networkAvail, pricing, alert, bought, reviewed, photos, wished, reminder, devices] = await Promise.all([
    Promise.all(product.variants.map((v) => quote({ channel: "ONLINE", items: [{ variantId: v.id, qty: 1 }], customerId: customer?.id }))),
    currentBatch(variant.id, store?.id),
    storesWithStock([variant.id], store),
    // No testimonials for medicines (Medicines Act advertising rules): licensed products show no reviews.
    licensed ? { avg: 0, count: 0, rows: [], distribution: [] } : productReviews(product.id, sp.reviews === "all" ? 60 : 6),
    // Every variant, so the structured data's availability comes from real network stock too.
    availability(net.all, variantIds),
    getPricing(customer?.tier ?? null),
    customer ? db.stockAlert.findUnique({ where: { customerId_variantId: { customerId: customer.id, variantId: variant.id } } }) : null,
    customer ? db.saleLine.findFirst({ where: { sale: { customerId: customer.id, kind: "SALE" }, variant: { productId: product.id } }, select: { id: true } }) : null,
    customer ? db.review.findUnique({ where: { productId_customerId: { productId: product.id, customerId: customer.id } }, select: { id: true } }) : null,
    productImages(product.id),
    customer ? wishlistVariantIds(customer.id) : null,
    customer && !licensed ? reminderFor(customer.id, variant.id) : null,
    customer ? db.pushSubscription.count({ where: { customerId: customer.id } }) : 0,
  ]);

  // Limited drops (never medicines) and the member's own My Deals offer for this product.
  const tier = (customer?.tier ?? null) as TierKey | null;
  const [dropRows, offers] = await Promise.all([licensed ? [] : dropsFor([variant.id]), customer && !licensed ? activeOffers(customer.id) : []]);
  const [drop, watching] = await Promise.all([dropRows[0] ? getDrop(dropRows[0].slug, tier) : null, dropRows[0] && customer ? isWatching(dropRows[0].id, customer.id) : false]);
  const dropGated = !!drop && drop.membersOnly && !customer;
  const dropWaiting = !!drop && drop.phase === "upcoming";
  const myDeal = offers.find((o) => asList(o.productIds).includes(product.id) || asList(o.categoryIds).includes(product.categoryId));

  const q = quotes[product.variants.indexOf(variant)];
  const line = q.lines[0];
  // Members pay their instant tier price; the walk-in shelf price is shown struck through.
  const walkIn = Math.max(line.shelfCents, line.unitPriceCents);
  const was = walkIn > line.totalCents ? walkIn : null;
  const tierName = customer ? tierMeta(customer.tier).name : null;
  const priceNote = [
    line.memberSavingsCents > 0 && tierName ? `${tierName} price` : !customer ? null : line.priceRule,
    line.discountCents ? q.applied.find((a) => a.discountCents > 0 && !isOffer(a.id))?.name : null, // My Deals show as their own badge
  ]
    .filter(Boolean)
    .join(" · ");
  const guestRewards = customer ? null : rewardsPrice(variant, product.regClass, pricing);
  const direct = directDeal(product, pricing);
  const rewardsCents = guestRewards == null || (direct && pricing.noStack) ? null : withDeal(guestRewards, direct);
  const channels = settings.compliance.channels;
  const inStoreOnly = settings.compliance.tobaccoBillMode && product.tobaccoRelated;
  // Made-to-order merch is printed by our partner for each order: always available, courier only.
  const made = !!variant.podSku;
  const canShip = !licensed && !inStoreOnly && (made || channels.COURIER.includes(product.regClass));
  const canCollect = !made && !inStoreOnly && channels.COLLECT.includes(product.regClass);
  const stockOf = (variantId: string) => net.all.reduce((s, id) => s + Math.max(0, networkAvail.get(availKey(id, variantId))?.available ?? 0), 0);
  const networkQty = made ? 99 : stockOf(variant.id);
  const here = store ? stores.find((x) => x.store.id === store.id) : undefined;
  const hereQty = here?.qty[variant.id] ?? 0;
  const withStock = stores.filter((x) => (x.qty[variant.id] ?? 0) > 0);
  const open = canBuyOnline(settings.launch.phase);
  // Made-to-order merch ships by courier only: while delivery is closed it can't be ordered, so it isn't offered.
  const buyable = open && !inStoreOnly && !(made && !deliveryLive()) && (licensed ? withStock.length > 0 : networkQty > 0);
  const sameDayHere = !!store?.sameDay && hereQty > 0 && channels.SAME_DAY.includes(product.regClass);
  const eco = settings.ecommerce;
  const estimate = deliveryEstimate({ fulfilment: "COURIER", province: (store?.province as ProvinceCode | undefined) ?? null, days: eco.deliveryDays, cutoffHour: eco.sameDayCutoffHour });

  // "Ready within 2 hours" only while the store is open long enough; otherwise when it opens.
  const collectLine = (hours: unknown) => {
    const state = openState(parseHours(hours));
    const ready = collectReady(parseHours(hours));
    return ready.soon ? `Click & collect, usually ready within 2 hours. ${state.label}.` : `Click & collect. ${ready.label}.`;
  };
  // Below lg, the nearest stores with stock sit right under the Collect row: `lead` of them in view, the rest folded
  // (the side panel has them on a wide screen). The stores are already loaded, nearest first when we know the
  // shopper's store, so no extra query.
  const nearby = withStock.filter((x) => x.store.id !== store?.id).slice(0, 6);
  const stockRow = (x: (typeof nearby)[number]) => {
    const n = x.qty[variant.id] ?? 0;
    return (
      <li key={x.store.id}>
        <Link href={`/stores/${x.store.slug}`} className="flex min-h-11 items-center justify-between gap-3 py-1.5">
          <span className="min-w-0">
            <span className="block truncate font-medium text-ink-100">{x.store.name}</span>
            <span className="block truncate text-xs text-ink-450">
              {x.store.city}
              {x.km != null && ` · ${x.km < 10 ? x.km.toFixed(1) : Math.round(x.km)} km`}
            </span>
          </span>
          <span className={cn("shrink-0 text-xs font-semibold", n > 3 ? "text-leaf-100" : "text-amber-100")}>{n > 3 ? "In stock" : `${n} left`}</span>
        </Link>
      </li>
    );
  };
  function NearbyStock({ lead = 2 }: { lead?: number }) {
    if (!nearby.length) return null;
    const rest = nearby.slice(lead);
    return (
      <div className="mt-2 lg:hidden">
        {lead > 0 && <ul className="divide-y divide-ink-800">{nearby.slice(0, lead).map(stockRow)}</ul>}
        {rest.length > 0 ? (
          <details className="group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-xs font-semibold text-brand-400 hover:underline [&::-webkit-details-marker]:hidden">
              {lead > 0 ? "More stores with stock" : "Other stores with stock"} <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <ul className="divide-y divide-ink-800">{rest.map(stockRow)}</ul>
            <Link href="/stores" className="inline-flex min-h-11 items-center text-xs font-semibold text-brand-400 hover:underline">
              All stores →
            </Link>
          </details>
        ) : (
          <Link href="/stores" className="inline-flex min-h-11 items-center text-xs font-semibold text-brand-400 hover:underline">
            All stores →
          </Link>
        )}
      </div>
    );
  }

  const deals = licensed ? [] : dealsFor(product, pricing);
  // Deal nudges for this product only: never on medicines, and a multi-buy is only suggested when this product counts towards it.
  const suggestions = licensed
    ? []
    : q.suggestions.filter((s) => {
        const promo = pricing.promos.find((x) => x.id === s.promoId);
        if (promo?.kind !== "MULTIBUY") return true;
        return (!s.productIds.length && !s.categoryIds.length) || s.productIds.includes(product.id) || s.categoryIds.includes(product.categoryId);
      });
  const suggestionIds = suggestions.flatMap((s) => s.productIds);
  const suggestionCats = suggestions.flatMap((s) => s.categoryIds);
  const who = { tier: customer?.tier ?? null, storeId: store?.id, storeName: store?.name };
  const complete = !licensed && (suggestionIds.length || suggestionCats.length) ? (await cardsWhere({ OR: [{ id: { in: suggestionIds } }, { categoryId: { in: suggestionCats } }], NOT: { id: product.id } }, classes.public, who)).slice(0, 4) : [];
  const related = complete.length ? [] : (await cardsWhere({ categoryId: product.categoryId, NOT: { id: product.id } }, licensed ? classes.licensed : classes.public, who)).slice(0, 4);

  const lab = asLab(batch?.labResults);
  const terps = lab?.terpenes?.length ? lab.terpenes : asTerps(product.terpenes);
  const tested = !!batch?.labName;
  // CBD classes show their THC cap rather than a batch reading.
  const thcCapped = CBD_CLASSES.includes(product.regClass);
  const potency = [
    { label: "THC", value: thcCapped ? `≤ ${product.thcMax ?? THC_CAP_PCT}%` : batch?.thc != null ? `${batch.thc}%` : range(product.thcMin, product.thcMax) },
    { label: "CBD", value: batch?.cbd != null ? `${batch.cbd}%` : range(product.cbdMin, product.cbdMax) },
  ].filter((p) => p.value);

  // Product facts (food, supplements, skin care, CBD supplements): what's in it and the allergens it declares.
  const facts = PRODUCT_FACTS[product.regClass];
  const netLabel = netContentLabel(product.netContent, product.netUnit);
  const allergens = asList(product.allergens);
  const effects = asList(product.effects);
  const feel = effectNotes(effects);
  const flavours = asList(product.flavours);
  const claims = asList(product.claims);
  const allergenText = allergenStatement(allergens);
  const cbdPackNote =
    product.cbdMgPerPack == null
      ? null
      : product.regClass === "CBD"
        ? `${product.cbdMgPerPack} mg (Schedule 0 limit: 600 mg)`
        : product.regClass === "CBD_FOOD" && product.netContent
          ? `${product.cbdMgPerPack} mg in ${netLabel} (limit: ${Math.round(cbdFoodLimitMg(product.netContent) * 100) / 100} mg, 0.0075%)`
          : `${product.cbdMgPerPack} mg`;
  const usage = howToUse(product, licensed, medical);
  const steps = [...new Set([...(product.usage ?? "").split("\n").map((s) => s.trim()).filter(Boolean), ...usage])]; // the product's own steps, then its class's
  const contents: [string, string][] = [
    ...(netLabel ? [["Net content", netLabel] as [string, string]] : []),
    ...(cbdPackNote ? [["CBD per pack", cbdPackNote] as [string, string]] : []),
    ...(product.cbdMgPerDay != null ? [["Maximum daily serving", `${product.cbdMgPerDay} mg CBD (limit: 20 mg)`] as [string, string]] : []),
    ...(thcCapped ? [["THC", "No more than 0.001%"] as [string, string]] : []),
    ...(variant.grams && licensed ? [["Dried-flower equivalent", `${variant.grams} g`] as [string, string]] : []),
  ];
  const showContents = !!(product.ingredients || contents.length || allergenText);

  // Structured data (never for licensed medicines, which are also noindex and out of the sitemap): prices as shown on
  // this page, availability from real network stock, ratings and reviews only from verified member reviews, photos only
  // when real ones exist.
  const base = siteUrl();
  const reviewRows = reviews.rows;
  // Members' photos, newest first, at most eight in the gallery (every review keeps its own underneath).
  const reviewPhotos = reviewRows.flatMap((r) => asList(r.photoUploadIds).map((id) => ({ id, by: r.customer.firstName }))).slice(0, 8);
  const availabilityOf = (v: (typeof product.variants)[number]): Availability => (inStoreOnly ? "InStoreOnly" : v.podSku || stockOf(v.id) > 0 ? "InStock" : "OutOfStock");
  const jsonLd = !licensed && [
    productJsonLd({
      base,
      slug: product.slug,
      name: product.name,
      description: product.description,
      brand: product.brand,
      category: product.category.name,
      image: photos.map((p) => `${base}${productImageUrl(p.id)}`),
      variants: product.variants.map((v, i) => ({ id: v.id, sku: v.sku, name: v.name, barcode: v.barcode, priceCents: quotes[i].lines[0]?.totalCents ?? v.priceCents, availability: availabilityOf(v), priceValidUntil: quotes[i].lines[0]?.priceValidUntil ?? null })),
      rating: reviews.count > 0 ? { avg: reviews.avg, count: reviews.count } : null,
      reviews: reviewRows.map((r) => ({ rating: r.rating, title: r.title, body: r.body, createdAt: r.createdAt, author: `${r.customer.firstName} ${r.customer.lastName ? `${r.customer.lastName[0]}.` : ""}`.trim() })),
    }),
    breadcrumbJsonLd(base, [
      { name: "Shop", path: "/shop" },
      { name: product.category.name, path: `/shop?category=${product.category.slug}` },
      { name: product.name, path: `/p/${product.slug}` },
    ]),
  ];
  const badges = (
    <>
      {product.heritage && (
        <Tag tone="orange" className="bg-ink-950/85">
          Heritage
        </Tag>
      )}
      {product.line && product.line !== "HERITAGE" && <Tag className="bg-ink-950/85">{gradeOf(product.line)?.name ?? `${product.line.charAt(0) + product.line.slice(1).toLowerCase()} line`}</Tag>}
    </>
  );
  const reminderChannels = REMINDER_CHANNELS.map((c) => ({ ...c, disabled: c.key === "EMAIL" && !customer?.email ? "add an email in Settings" : c.key === "PUSH" && !devices ? "turn on app notifications" : undefined }));

  // Two reviews in view; the rest of the loaded page opens in place, and "all" (the link) shows everything.
  const reviewLead = sp.reviews === "all" ? reviews.rows : reviews.rows.slice(0, 2);
  const reviewRest = reviews.rows.slice(reviewLead.length);
  const reviewCard = (r: (typeof reviews.rows)[number]) => (
    <li key={r.id} className="flex flex-col hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Stars value={r.rating} />
        <span className="text-xs text-ink-450">{fmtDate(r.createdAt)}</span>
      </div>
      {r.title && <h3 className="mt-2 font-semibold text-white">{r.title}</h3>}
      {r.body && <p className="mt-1 text-sm leading-relaxed text-ink-300">{r.body}</p>}
      {asList(r.photoUploadIds).length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label="Photos with this review">
          {asList(r.photoUploadIds).map((id) => (
            <li key={id}>
              <a href={`/media/${id}`} target="_blank" rel="noreferrer" className="block h-16 w-16 overflow-hidden rounded-lg bg-ink-900 ring-1 ring-ink-700 transition hover:ring-brand-500">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/media/${id}`} alt="" width={64} height={64} loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-auto flex items-center gap-1.5 pt-3 text-xs text-ink-400">
        <BadgeCheck className="h-3.5 w-3.5 text-leaf-500" /> {r.customer.firstName} {r.customer.lastName ? `${r.customer.lastName[0]}.` : ""} · Verified purchase
      </p>
    </li>
  );
  const showAllReviews = reviews.count > reviews.rows.length && (
    <Link href={`/p/${product.slug}?${new URLSearchParams({ ...(sp.v ? { v: sp.v } : {}), reviews: "all" })}#reviews`} scroll={false} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-400 hover:underline">
      Show all {reviews.count} reviews
    </Link>
  );

  return (
    <>
      {jsonLd && <JsonLd data={jsonLd} />}
      <Container className="pt-6">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-ink-400">
          <Link href={licensed ? "/dispensary" : "/shop"} className="hover:text-white">
            {licensed ? "Dispensary" : "Shop"}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <Link href={licensed ? `/dispensary?category=${product.category.slug}` : `/shop?category=${product.category.slug}`} className="hover:text-white">
            {product.category.name}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="truncate text-ink-200" aria-current="page">
            {product.name}
          </span>
        </nav>

        <div className="mt-4 grid grid-cols-1 gap-6 sm:mt-6 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-14">
          {/* Pictures + potency */}
          <div className="max-sm:mx-auto max-sm:w-full max-sm:max-w-md sm:top-28 sm:self-start sm:[@media(min-height:44rem)]:sticky lg:sticky">
            <ProductGallery photos={photos} name={product.name} badges={badges} art={<ProductArt slug={product.slug} strain={product.strain} regClass={product.regClass} label={product.name} className="aspect-square w-full" />} />
            {(potency.length > 0 || product.cbdMgPerPack != null) && (
              <dl className="mt-4 hidden grid-cols-2 lg:grid gap-3 sm:grid-cols-4">
                {potency.map((p) => (
                  <div key={p.label} className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-3">
                    <dt className="text-xs font-semibold text-ink-400">{p.label}</dt>
                    <dd className="tnum mt-1 font-display text-lg font-semibold text-white">{p.value}</dd>
                  </div>
                ))}
                {product.strain && product.regClass === "THC" && (
                  <div className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-3">
                    <dt className="text-xs font-semibold text-ink-400">Type</dt>
                    <dd className="mt-1 font-display text-lg font-semibold capitalize text-white">{product.strain.toLowerCase()}</dd>
                  </div>
                )}
                {product.cbdMgPerPack != null && (
                  <div className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-3">
                    <dt className="text-xs font-semibold text-ink-400">CBD per pack</dt>
                    <dd className="tnum mt-1 font-display text-lg font-semibold text-white">{product.cbdMgPerPack} mg</dd>
                  </div>
                )}
                {tested && batch && (
                  <div className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-3">
                    <dt className="text-xs font-semibold text-ink-400">Batch</dt>
                    <dd className="mt-1 break-all font-display text-base font-semibold text-white">
                      <a href="#lab" className="hover:text-brand-300">
                        {batch.code}
                      </a>
                    </dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          {/* Buy box */}
          <div id="buy-box">
            <div className="eyebrow text-brand-500">
              {product.category.name}
              {product.origin && <span className="text-ink-400"> · {product.origin}</span>}
            </div>
            <h1 className="mt-2 font-display text-3xl font-semibold leading-[1.05] tracking-tight text-white md:text-4xl lg:mt-3 lg:text-5xl">{product.name}</h1>
            {product.tagline && <p className="mt-2 text-base text-ink-300 lg:mt-3 lg:text-lg">{product.tagline}</p>}
            {reviews.count > 0 && (
              <a href="#reviews" className="mt-2 inline-flex min-h-11 lg:mt-4 items-center gap-2 text-sm text-ink-300 hover:text-white">
                <Stars value={reviews.avg} /> <span className="tnum font-semibold text-white">{reviews.avg.toFixed(1)}</span> · {reviews.count} verified review{reviews.count === 1 ? "" : "s"}
              </a>
            )}

            <div className="mt-4 lg:mt-7">
              <Price cents={line.totalCents} was={was} size="lg" />
              {myDeal && (
                <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-400">
                  <Tag tone="orange" className="text-[0.75rem]">
                    Your deal: {describePromo(offerPromo(myDeal))}
                  </Tag>
                  {line.offerCents > 0 ? "Already in this price" : "Applies automatically"} · one use · ends {fmtDay(myDeal.endsAt)}
                </p>
              )}
              <p className="mt-1.5 text-sm text-ink-400">
                {priceNote ? <span className="font-semibold text-brand-300">{priceNote} · </span> : null}
                {variant.name} · incl. VAT
                {variant.grams && licensed ? ` · ${variant.grams} g dried-flower equivalent` : ""}
              </p>
              {rewardsCents != null && (
                <Link href={`/club/join?next=${encodeURIComponent(`/p/${product.slug}?v=${variant.id}`)}`} className="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-brand-500/40 bg-brand-500/10 px-3.5 py-2 text-sm text-brand-100 hover:border-brand-500">
                  <span>
                    <strong className="tnum text-white">{zar(rewardsCents)}</strong> with Herbal Holland Rewards
                  </span>
                  <span className="font-semibold text-brand-300">Join free →</span>
                </Link>
              )}
            </div>

            {product.variants.length > 1 && (
              <fieldset className="mt-6">
                <legend className="mb-2 text-[0.8rem] font-semibold text-ink-200">{product.category.slug === "apparel" ? "Size" : "Size / pack"}</legend>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((v, i) => {
                    const on = v.id === variant.id;
                    const out = !v.podSku && stockOf(v.id) <= 0;
                    return (
                      <Link
                        key={v.id}
                        href={`/p/${product.slug}?v=${v.id}`}
                        scroll={false}
                        replace
                        aria-current={on ? "true" : undefined}
                        className={cn("flex min-h-12 flex-col justify-center rounded-2xl border px-4 py-2 transition", on ? "border-brand-500 bg-brand-500/10" : "border-ink-700 hover:border-ink-500", out && "opacity-60")}
                      >
                        <span className={cn("text-sm font-semibold", on ? "text-white" : "text-ink-100")}>{v.name}</span>
                        <span className="tnum text-xs text-ink-400">
                          {zar(quotes[i].lines[0]?.totalCents ?? v.priceCents)}
                          {out ? " · out of stock" : ""}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </fieldset>
            )}

            {drop && (
              <Link href={`/drops/${drop.slug}`} className="group mt-6 block rounded-2xl border border-brand-500/40 bg-brand-500/[0.06] p-4 transition hover:border-brand-500">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="eyebrow text-brand-500">Limited drop</span>
                  {!dropWaiting && <DropStatus d={drop} />}
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 font-display text-lg font-semibold text-white group-hover:text-brand-100">
                  {drop.name} <ChevronRight className="h-4 w-4 text-brand-400" />
                </div>
                {dropWaiting && (
                  <p className="mt-1 text-sm text-ink-300">
                    Opens for you {fmtWhen(drop.opensAt)} · <Countdown to={drop.opensAt} label={`Opens ${fmtWhen(drop.opensAt)}`} className="font-semibold text-white" />
                  </p>
                )}
                <DropFacts d={drop} className="mt-3" />
              </Link>
            )}

            <div className="mt-6">
              {!open ? (
                <Callout tone="info" icon={<Sparkles className="h-5 w-5" />} title="Online shopping opens soon">
                  {PHASE_CLOSED} <Link href={customer ? "/club" : "/club/join"} className="font-semibold text-brand-300 underline-offset-2 hover:underline">{customer ? "Your Rewards" : "Join free"}</Link>
                </Callout>
              ) : inStoreOnly ? (
                <Callout tone="warn" icon={<Store className="h-5 w-5" />} title="In-store only">
                  Under current tobacco-products rules this item can only be bought in store.
                </Callout>
              ) : drop && dropGated && buyable && !dropWaiting ? (
                <ButtonLink href={`/club/join?next=${encodeURIComponent(`/p/${product.slug}?v=${variant.id}`)}`} size="xl" className="w-full">
                  Join free to buy (members-only drop)
                </ButtonLink>
              ) : drop && dropWaiting ? (
                <WatchDrop action={watchDropAction.bind(null, drop.id)} signedIn={!!customer} next={`/p/${product.slug}?v=${variant.id}`} already={watching} reach={devices ? "push" : customer?.consentSms ? "sms" : "none"} />
              ) : buyable ? (
                <>
                  <AddToBag variantId={variant.id} name={`${product.name} · ${variant.name}`} label={licensed && medical ? "Add to dispensary order" : "Add to bag"} />
                  {drop && drop.phase !== "ended" && <p className="mt-2 text-center text-xs text-ink-450">Limit {drop.perMemberLimit} per member from this drop, checked at checkout.</p>}
                </>
              ) : (
                <NotifyMe action={requestStockAlert.bind(null, variant.id)} signedIn={!!customer} next={`/p/${product.slug}?v=${variant.id}`} already={!!alert && !alert.notifiedAt} />
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <WishlistButton variantId={variant.id} on={!!wished?.has(variant.id)} signedIn={!!customer} next={path} />
                {!licensed && !made && usage.length > 0 && <RemindMe variantId={variant.id} signedIn={!!customer} next={path} existing={reminder ? { id: reminder.id, everyDays: reminder.everyDays, channel: reminder.channel } : null} days={REMINDER_DAYS} channels={reminderChannels} className="min-w-0 flex-1" />}
              </div>
            </div>

            {(potency.length > 0 || product.cbdMgPerPack != null) && (
              <dl className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4 lg:hidden">
                {potency.map((p) => (
                  <div key={p.label} className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-3">
                    <dt className="text-xs font-semibold text-ink-400">{p.label}</dt>
                    <dd className="tnum mt-1 font-display text-lg font-semibold text-white">{p.value}</dd>
                  </div>
                ))}
                {product.strain && product.regClass === "THC" && (
                  <div className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-3">
                    <dt className="text-xs font-semibold text-ink-400">Type</dt>
                    <dd className="mt-1 font-display text-lg font-semibold capitalize text-white">{product.strain.toLowerCase()}</dd>
                  </div>
                )}
                {product.cbdMgPerPack != null && (
                  <div className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-3">
                    <dt className="text-xs font-semibold text-ink-400">CBD per pack</dt>
                    <dd className="tnum mt-1 font-display text-lg font-semibold text-white">{product.cbdMgPerPack} mg</dd>
                  </div>
                )}
                {tested && batch && (
                  <div className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-3">
                    <dt className="text-xs font-semibold text-ink-400">Batch</dt>
                    <dd className="mt-1 break-all font-display text-base font-semibold text-white">
                      <a href="#lab" className="hover:text-brand-300">
                        {batch.code}
                      </a>
                    </dd>
                  </div>
                )}
              </dl>
            )}
            {/* Availability per way of getting it (once online shopping is open) */}
            {open && <Panel className="mt-6 divide-y divide-ink-800">
              {canCollect && (
                <div className="flex items-start gap-3 p-4">
                  <Store className={cn("mt-0.5 h-5 w-5 shrink-0", hereQty > 0 ? "text-leaf-500" : "text-ink-450")} />
                  <div className="min-w-0 flex-1 text-sm">
                    {store ? (
                      hereQty > 0 ? (
                        <>
                          <div className="font-semibold text-white">
                            In stock at {store.name}
                            {hereQty <= 3 && <span className="ml-2 font-medium text-amber-100">· only {hereQty} left</span>}
                          </div>
                          <div className="text-ink-400">{collectLine(store.hours)}</div>
                          <NearbyStock lead={0} />
                        </>
                      ) : (
                        <>
                          <div className="font-semibold text-white">Not in stock at {store.name}</div>
                          <div className="text-ink-400">{withStock.length ? `Available to collect from ${withStock.length} other store${withStock.length === 1 ? "" : "s"}.` : "Not available to collect right now."}</div>
                          <NearbyStock />
                        </>
                      )
                    ) : (
                      <>
                        <div className="font-semibold text-white">{withStock.length ? `Collect from ${withStock.length} store${withStock.length === 1 ? "" : "s"}` : "Not available to collect right now"}</div>
                        <div className="text-ink-400">
                          <ChooseStoreButton className="-my-2 inline-flex min-h-11 items-center font-medium text-brand-400 hover:underline">Choose your store</ChooseStoreButton> to see what&apos;s on the shelf.
                        </div>
                        <NearbyStock />
                      </>
                    )}
                  </div>
                </div>
              )}
              {canShip && delivers && (
                <div className="flex items-start gap-3 p-4">
                  <Truck className={cn("mt-0.5 h-5 w-5 shrink-0", networkQty > 0 ? "text-leaf-500" : "text-ink-450")} />
                  <div className="text-sm">
                    <div className="font-semibold text-white">{made ? "Made to order · ships nationwide" : networkQty > 0 ? `Delivery · arrives ${estimate.label}` : "Out of stock for delivery"}</div>
                    <div className="text-ink-400">
                      {made && `Made for you in South Africa and couriered to your door in ${MADE_TO_ORDER_LEAD}. Courier ${zar(eco.merchCourierCents)}, added at checkout; it ships on its own. ${eco.merchNotice}`}
                      {sameDayHere ? `Same-day from ${store!.name} when you order by ${eco.sameDayCutoffHour}:00. ` : ""}
                      {!made && `Courier ${zar(eco.courierFeeCents)}, free over ${zar(eco.freeDeliveryOverCents)}. ID (18+) checked on delivery.`}
                    </div>
                  </div>
                </div>
              )}
              {licensed && (
                <div className="flex items-start gap-3 p-4">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" />
                  <div className="text-sm">
                    <div className="font-semibold text-white">{medical ? "Collect only · from an authorised dispenser" : "Collect only · in store"}</div>
                    <div className="text-ink-400">
                      {medical
                        ? `Handed over after an ID check, within your authorised monthly quantity${access?.allowed && access.mode === "MEDICAL" ? ` (${Math.round(access.remainingGrams * 10) / 10} g left in the last 30 days)` : ""}. No promotions or points apply to medicines.`
                        : "We check your ID (18+) and the daily limit when you collect."}
                    </div>
                  </div>
                </div>
              )}
            </Panel>}

            {deals.length > 0 && (
              <div className="mt-6 space-y-2">
                {deals.map((d) => (
                  <div key={d.id} className="flex items-start gap-3 rounded-2xl border border-brand-500/35 bg-brand-500/[0.06] p-4">
                    <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-brand-400" />
                    <div className="text-sm">
                      <div className="font-semibold text-white">{d.name}</div>
                      <div className="text-ink-300">
                        {describePromo(d)}
                        {d.description && ` · ${d.description}`}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-8 border-b border-ink-800">
            <Fold open title={<h2 className="eyebrow text-brand-500">About</h2>}>
              <p className="text-[1.02rem] leading-relaxed text-ink-300">{product.description}</p>
              {effects.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {effects.map((e) => (
                    <Link key={e} href={`/shop?mood=${e}`} className={cn("rounded-full border border-ink-700 px-3 py-1 text-sm text-ink-100 hover:border-brand-500", licensed && "capitalize")}>
                      {licensed ? e : momentChip(e)}
                    </Link>
                  ))}
                </div>
              )}
              {licensed && feel.length > 0 && (
                <div className="mt-6">
                  <h3 className="font-display text-lg font-semibold text-white">What you might feel</h3>
                  <dl className="mt-3 divide-y divide-ink-800 rounded-2xl border border-ink-800">
                    {feel.map((n) => (
                      <div key={n.effect} className="grid grid-cols-[6.5rem_1fr] gap-3 px-4 py-3 text-sm">
                        <dt className="font-semibold capitalize text-brand-500">{n.effect}</dt>
                        <dd className="text-ink-100">
                          {n.feel} <span className="block text-ink-400">Members reach for it: {n.when.charAt(0).toLowerCase() + n.when.slice(1)}</span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-2 text-xs text-ink-450">How members describe it. Everyone responds differently, so start low and go slow. Not medical advice.</p>
                </div>
              )}
            </Fold>

                {steps.length > 0 && (
                  <Fold title={<h2 className="eyebrow text-brand-500">How to use</h2>}>
                    <ul className="space-y-2 text-sm leading-relaxed text-ink-200">
                      {steps.map((u) => (
                        <li key={u} className="flex gap-2">
                          <Leaf className="mt-1 h-3.5 w-3.5 shrink-0 text-brand-500" aria-hidden /> {u}
                        </li>
                      ))}
                    </ul>
                  </Fold>
                )}
                {showContents && (
                  <Fold title={<h2 className="eyebrow text-brand-500">What&apos;s in it</h2>}>
                    <dl className="space-y-2 text-sm">
                      {product.ingredients && facts?.includes("ingredients") && (
                        <div>
                          <dt className="text-ink-400">Ingredients</dt>
                          <dd className="leading-relaxed text-ink-100">{product.ingredients}</dd>
                        </div>
                      )}
                      {contents.map(([k, v]) => (
                        <div key={k} className="flex justify-between gap-4">
                          <dt className="text-ink-400">{k}</dt>
                          <dd className="tnum text-right font-medium text-ink-100">{v}</dd>
                        </div>
                      ))}
                      {product.regClass === "CBD_FOOD" && product.naturalCbd && (
                        <div>
                          <dt className="text-ink-400">CBD source</dt>
                          <dd className="text-ink-100">Only what&apos;s naturally in its hemp ingredients, none added</dd>
                        </div>
                      )}
                    </dl>
                    {allergenText && (
                      <p className={cn("mt-3 flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm font-medium", declaresAllergens(allergens) ? "bg-amber-500/10 text-amber-100" : "bg-ink-850 text-ink-200")}>
                        {declaresAllergens(allergens) ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" aria-hidden />}
                        <span>
                          <span className="sr-only">Allergens: </span>
                          {allergenText}
                        </span>
                      </p>
                    )}
                  </Fold>
                )}

            {open && <DeliveryReturns
              f={{
                regClass: product.regClass, licensed, medical, payInStore: !onlinePaymentLive(), made, canCollect, canShip: canShip && delivers,
                sameDay: sameDayHere && store ? { store: store.name, feeCents: eco.sameDayFeeCents, cutoffHour: eco.sameDayCutoffHour } : null,
                courier: { feeCents: eco.courierFeeCents, freeOverCents: eco.freeDeliveryOverCents, merchCents: eco.merchCourierCents, estimate: estimate.label, note: estimate.note },
              }}
            />}
            </div>
          </div>
        </div>

        {/* Details: each block is its own Suspense boundary so it hydrates in slices, after the buy box (see ProductGrid). */}
        <div className="mt-10 grid grid-cols-1 gap-8 lg:mt-20 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-14">
          <div className="space-y-10 lg:space-y-14">
            {tested && batch && (
              <Suspense>
                <LabCertificate batch={batch} lab={lab} potency={potency} />
              </Suspense>
            )}

            {(terps.length > 0 || flavours.length > 0 || product.lineage || product.origin) && (
              <Suspense>
                <section aria-labelledby="profile" className="grid grid-cols-1 gap-8 md:grid-cols-2">
                  {terps.length > 0 && (
                    <div>
                      <div className="eyebrow text-brand-500">Terpenes</div>
                      <h2 id="profile" className="mt-2 font-display text-2xl font-semibold text-white">
                        Aroma profile
                      </h2>
                      <p className="mt-1 text-sm text-ink-400">{lab?.terpenes?.length ? `Measured in batch ${batch?.code}` : "Typical profile"} · % by weight</p>
                      <TerpeneBars terps={terps} className="mt-5" />
                    </div>
                  )}
                  <div className="space-y-6">
                    {flavours.length > 0 && (
                      <div>
                        <h3 className="text-sm font-semibold text-ink-200">Flavours</h3>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {flavours.map((f) => (
                            <span key={f} className="rounded-full bg-ink-850 px-3 py-1 text-sm text-ink-100">
                              {f}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {(product.lineage || product.origin) && (
                      <dl className="space-y-2 text-sm">
                        {product.lineage && (
                          <div>
                            <dt className="font-semibold text-ink-200">Lineage</dt>
                            <dd className="text-ink-300">{product.lineage}</dd>
                          </div>
                        )}
                        {product.origin && (
                          <div>
                            <dt className="font-semibold text-ink-200">Origin</dt>
                            <dd className="text-ink-300">{product.origin}</dd>
                          </div>
                        )}
                      </dl>
                    )}
                  </div>
                </section>
              </Suspense>
            )}

            {(product.legalBasis || claims.length > 0) && (
              <Suspense>
                <section aria-labelledby="legal">
                  <div className="eyebrow text-brand-500">Legal basis</div>
                  <h2 id="legal" className="mt-2 font-display text-2xl font-semibold text-white">
                    What this product is, and isn&apos;t
                  </h2>
                  <Panel className="mt-5 p-5">
                    <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-ink-400">Classification</dt>
                        <dd className="mt-0.5 font-medium text-ink-100">{REG_CLASS_LABEL[product.regClass]}</dd>
                      </div>
                      {product.legalBasis && (
                        <div>
                          <dt className="text-ink-400">Legal basis</dt>
                          <dd className="mt-0.5 font-medium text-ink-100">{product.legalBasis}</dd>
                        </div>
                      )}
                    </dl>
                    {claims.length > 0 && (
                      <div className="mt-5 border-t border-ink-800 pt-5">
                        <h3 className="text-sm font-semibold text-ink-200">Approved claims</h3>
                        <ul className="mt-2 space-y-1.5">
                          {claims.map((c) => (
                            <li key={c} className="flex items-center gap-2 text-sm text-ink-100">
                              <BadgeCheck className="h-4 w-4 shrink-0 text-leaf-500" /> {c}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <p className="mt-5 flex gap-2 border-t border-ink-800 pt-4 text-xs leading-relaxed text-ink-400">
                      <Info className="mt-px h-3.5 w-3.5 shrink-0" />
                      {product.regClass === "CBD"
                        ? "Use as directed and don't exceed the daily serving. Not intended to diagnose, treat, cure or prevent any disease. If you're pregnant, breastfeeding or take medication, speak to a pharmacist or doctor first. Adults 18+."
                        : product.regClass === "CBD_FOOD"
                          ? "A food, not a medicine: it holds only the CBD naturally present in its hemp ingredients. Not intended to diagnose, treat, cure or prevent any disease. If you're pregnant, breastfeeding or take medication, speak to a pharmacist or doctor first. Adults 18+."
                          : product.regClass === "CBD_TOPICAL"
                            ? "For use on the skin only. Patch-test first and stop if irritation develops. Not intended to diagnose, treat, cure or prevent any disease. Adults 18+."
                            : product.regClass === "SUPPLEMENT"
                              ? "A food supplement: don't take more than the serving on the label, and use it alongside a varied diet. If you're pregnant, breastfeeding or take medication, speak to a pharmacist or doctor first."
                              : licensed
                                ? medical
                                  ? "A medicine supplied on a SAHPRA Section 21 authorisation. Use only as directed by your prescriber."
                                  : "For adults 18+. Keep sealed, locked away and out of reach of children and pets."
                                : "For adults 18+. Keep out of reach of children."}
                    </p>
                  </Panel>
                </section>
              </Suspense>
            )}

            {/* Reviews */}
            {!licensed && (
              <section id="reviews" aria-labelledby="reviews-title" className="scroll-mt-28">
                <div className="eyebrow text-brand-500">Verified reviews</div>
                <h2 id="reviews-title" className="mt-2 font-display text-2xl font-semibold text-white">
                  What members say
                </h2>
                {reviews.count > 0 ? (
                  <div className="mt-6 grid grid-cols-1 gap-8 md:grid-cols-[14rem_minmax(0,1fr)]">
                    <div className="md:sticky md:top-28 md:self-start">
                      <div className="tnum font-display text-5xl font-semibold text-white">{reviews.avg.toFixed(1)}</div>
                      <Stars value={reviews.avg} className="mt-2" />
                      <p className="mt-1 text-sm text-ink-400">
                        {reviews.count} verified review{reviews.count === 1 ? "" : "s"}
                      </p>
                      <ul className="mt-5 space-y-1.5" aria-label="Rating distribution">
                        {reviews.distribution.map((d) => (
                          <li key={d.rating} className="flex items-center gap-2 text-xs text-ink-400">
                            <span className="tnum w-3">{d.rating}</span>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-800">
                              <div className="h-full rounded-full bg-brand-500" style={{ width: `${reviews.count ? (d.count / reviews.count) * 100 : 0}%` }} />
                            </div>
                            <span className="tnum w-6 text-right">{d.count}</span>
                          </li>
                        ))}
                      </ul>
                      {reviewPhotos.length > 0 && (
                        <div className="mt-6">
                          <h3 className="text-sm font-semibold text-ink-200">Photos from members</h3>
                          <ul className="mt-2 grid grid-cols-4 gap-2 md:grid-cols-3" aria-label="Members' photos">
                            {reviewPhotos.map((ph) => (
                              <li key={ph.id}>
                                <a href={`/media/${ph.id}`} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-xl bg-ink-900 ring-1 ring-ink-700 transition hover:ring-brand-500">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={`/media/${ph.id}`} alt={`Photo from ${ph.by}`} width={160} height={160} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                                </a>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                    <div>
                      <ul className="grid grid-cols-1 gap-4 xl:grid-cols-2">{reviewLead.map(reviewCard)}</ul>
                      {reviewRest.length > 0 ? (
                        <details className="group">
                          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 pt-2 text-sm font-semibold text-brand-400 hover:underline group-open:hidden [&::-webkit-details-marker]:hidden">
                            Show {reviewRest.length} more review{reviewRest.length === 1 ? "" : "s"} <ChevronDown className="h-4 w-4" aria-hidden />
                          </summary>
                          <ul className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">{reviewRest.map(reviewCard)}</ul>
                          {showAllReviews}
                        </details>
                      ) : (
                        showAllReviews
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-ink-400">No reviews yet. Reviews come only from members who bought the product.</p>
                )}
                <div className="mt-8 max-w-2xl">
                  {customer && bought && !reviewed ? (
                    <ReviewForm action={submitReview.bind(null, product.id)} />
                  ) : customer && reviewed ? (
                    <p className="text-sm text-ink-400">You&apos;ve reviewed this product. Thank you.</p>
                  ) : !customer ? (
                    <p className="text-sm text-ink-400">
                      Bought this?{" "}
                      <Link href={`/club/join?next=${encodeURIComponent(`/p/${product.slug}#reviews`)}`} className="font-semibold text-brand-400 hover:underline">
                        Sign in
                      </Link>{" "}
                      to leave a verified review.
                    </p>
                  ) : null}
                </div>
              </section>
            )}
          </div>

          {/* Side: stores + complete the deal */}
          <Suspense>
            <aside className="space-y-6 lg:sticky lg:top-28 lg:self-start">
              {canCollect && open && (
                <Panel className="p-5 max-lg:hidden">
                  <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-white">
                    <MapPin className="h-5 w-5 text-brand-500" /> {store ? "Stock near you" : "Stock in stores"}
                  </h2>
                  <p className="mt-1 text-xs text-ink-400">{variant.name} · live, less open online orders</p>
                  <ul className="mt-4 divide-y divide-ink-800">
                    {stores.slice(0, 6).map((x) => {
                      const n = x.qty[variant.id] ?? 0;
                      return (
                        <li key={x.store.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                          <Link href={`/stores/${x.store.slug}`} className="min-w-0 hover:text-white">
                            <span className={cn("block truncate font-medium", x.store.id === store?.id ? "text-brand-300" : "text-ink-100")}>{x.store.name}</span>
                            <span className="block truncate text-xs text-ink-450">
                              {x.store.city}
                              {x.km != null && ` · ${x.km < 10 ? x.km.toFixed(1) : Math.round(x.km)} km`}
                            </span>
                          </Link>
                          <span className={cn("shrink-0 text-xs font-semibold", n > 3 ? "text-leaf-100" : n > 0 ? "text-amber-100" : "text-ink-450")}>{n > 3 ? "In stock" : n > 0 ? `${n} left` : "Out of stock"}</span>
                        </li>
                      );
                    })}
                  </ul>
                  <Link href="/stores" className="mt-3 inline-flex min-h-11 items-center text-xs font-semibold text-brand-400 hover:underline">
                    All stores →
                  </Link>
                </Panel>
              )}
              {suggestions.length > 0 && (
                <Panel className="border-brand-500/40 p-5">
                  <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-white">
                    <Package className="h-5 w-5 text-brand-500" /> Complete the deal
                  </h2>
                  <ul className="mt-3 space-y-2.5 text-sm text-ink-300">
                    {suggestions.map((s) => (
                      <li key={s.promoId + s.message}>
                        {!s.message.includes(s.name) && <span className="block font-semibold text-white">{s.name}</span>}
                        {s.message}
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </aside>
          </Suspense>
        </div>

        {complete.length > 0 && (
          <section className="mt-10 lg:mt-20" aria-labelledby="complete">
            <div className="eyebrow text-brand-500">Complete the deal</div>
            <h2 id="complete" className="mb-6 mt-2 font-display text-2xl font-semibold text-white">
              Goes well with
            </h2>
            <ProductGrid items={complete} row />
          </section>
        )}
        {related.length > 0 && (
          <section className="mt-10 lg:mt-20" aria-labelledby="related">
            <div className="eyebrow text-brand-500">{product.category.name}</div>
            <h2 id="related" className="mb-6 mt-2 font-display text-2xl font-semibold text-white">
              You might also like
            </h2>
            <ProductGrid items={related} row />
          </section>
        )}
        <p className="mt-8 flex items-center gap-2 text-xs text-ink-450 lg:mt-16">
          <ArrowRight className="h-3.5 w-3.5" />
          <Link href={licensed ? "/dispensary" : `/shop?category=${product.category.slug}`} className="underline hover:text-white">
            More in {product.category.name}
          </Link>
        </p>
      </Container>
      {buyable && !inStoreOnly && !(drop && (dropGated || dropWaiting)) && <BuyBar variantId={variant.id} name={`${product.name} · ${variant.name}`} priceCents={line.totalCents} wasCents={was} note={priceNote || null} />}
    </>
  );
}
