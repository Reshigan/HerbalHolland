import { hourSA } from "@/lib/format";
import { cache } from "react";
import { notFound } from "next/navigation";
import { isHiddenCategory } from "@/lib/range";
import Link from "next/link";
import { categoryImage } from "@/lib/category-images";
import Form from "next/form";
import type { Metadata } from "next";
import { ArrowRight, BookOpen, Leaf, Search, ShieldCheck, SlidersHorizontal, Store, X } from "lucide-react";
import { getCustomer } from "@/server/auth";
import { listCatalogue, PAGE_SIZE, SORTS, type SortKey } from "@/server/shop/catalogue";
import { getPreferredStore, getStoreFootprint } from "@/server/shop/context";
import { getClasses, getDispensaryAccess } from "@/server/shop/access";
import { deliveryLive } from "@/server/payments";
import { momentChip, momentLabel } from "@/components/shop/home-copy";
import { dispensaryHasMatch, storeMatching } from "@/server/shop/search";
import { db } from "@/server/db";
import { ProductGrid } from "@/components/shop/product-card";
import { AutoSubmitSelect } from "@/components/shop/auto-submit";
import { RecentSearches } from "@/components/shop/recent-searches";
import { MenuTabs, MenuTierNote } from "@/components/shop/menu-parts";
import { Callout, Container, Pager, inputClass } from "@/components/shop/ui";
import { JsonLd } from "@/components/shop/json-ld";
import { articleBySlug } from "@/components/shop/learn/articles";
import { buttonClass } from "@/components/ui/button";
import { pageParam } from "@/components/ui/pagination";
import { breadcrumbJsonLd, LOCALE, metaDescription, pageTitle, SITE_NAME, siteUrl } from "@/lib/seo";
import { zarWhole } from "@/lib/money";
import { cn } from "@/lib/cn";
import type { RegClass } from "@/lib/compliance";

type SP = { category?: string; mood?: string; sort?: string; min?: string; max?: string; q?: string; page?: string };

const num = (v?: string) => (v && /^\d{1,6}$/.test(v) ? Number(v) : undefined);
// Delivery opens with online payment: until then orders are placed in the app, then paid for and collected in store.
const range = () => `CBD wellness, accessories, grow and apparel, ${deliveryLive() ? "delivered nationwide or ready to collect in store" : "ordered in the app, then paid for and collected in store"}. Free to join Herbal Holland Rewards. Adults 18+.`;

// Why this category: one plain sentence per class in it (approved facts, never a health claim), and the guide to read.
const CLASS_STORY: Partial<Record<RegClass, string>> = {
  CBD: "CBD supplements are Schedule 0: at most 20 mg of CBD a day and 600 mg in a pack, with the legal basis and the daily serving on every product page.",
  CBD_FOOD: "CBD food and drink carries only the CBD naturally in its hemp ingredients (under 0.0075%), with ingredients and allergens on every pack.",
  CBD_TOPICAL: "Creams and balms are for the skin only. Patch-test first.",
  HEMP: "Hemp products for adults 18+.",
  SUPPLEMENT: "Supplements carry no cannabis: the serving is on the label, and they work alongside a varied diet.",
  ACCESSORY: "Tools and storage that last. Where the law asks, tobacco-related items are sold in store only.",
  APPAREL: "In stock: delivered to your door, or collect it in store.",
  GROW: "Soil, pots and tools for growing at home, within the law.",
};
const CLASS_GUIDE: Partial<Record<RegClass, string>> = { CBD: "cbd-schedule-0", CBD_FOOD: "cbd-schedule-0", CBD_TOPICAL: "cbd-schedule-0", HEMP: "reading-lab-results", SUPPLEMENT: "reading-lab-results", GROW: "responsible-use" };

// generateMetadata and the page share one lookup per request.
const categoryBySlug = cache((slug: string) => db.category.findUnique({ where: { slug } }));

/** One indexable URL per category (or mood); searches and filtered/sorted views canonicalise to it and stay out of the index. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<SP> }): Promise<Metadata> {
  const sp = await searchParams;
  if (sp.category && isHiddenCategory(sp.category)) notFound();
  const cat = sp.category ? await categoryBySlug(sp.category) : null;
  const mood = !cat && sp.mood && /^[a-z]{1,20}$/.test(sp.mood) ? sp.mood : null;
  const RANGE = range();
  const title = cat ? cat.name : mood ? momentChip(mood) : "Shop the range";
  const description = cat ? metaDescription(cat.blurb, `${cat.name} from ${SITE_NAME}: ${RANGE}`) : mood ? metaDescription(`${momentChip(mood)}: everyday CBD and hemp products, grouped by the moment they're made for.`, RANGE) : RANGE;
  const path = cat ? `/shop?category=${sp.category}` : mood ? `/shop?mood=${mood}` : "/shop";
  const filtered = !!(sp.q || sp.min || sp.max || sp.sort || (sp.category && !cat));
  return {
    title: pageTitle(title),
    description,
    alternates: { canonical: path },
    openGraph: { title: `${title} · ${SITE_NAME}`, description, type: "website", url: path, siteName: SITE_NAME, locale: LOCALE },
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function ShopPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const [customer, store, footprint] = await Promise.all([getCustomer(), getPreferredStore(), getStoreFootprint()]);
  const q = (sp.q ?? "").trim().slice(0, 60);
  // A search is ranked by best match unless another sort is chosen; without one there is nothing to match.
  const defaultSort: SortKey = q ? "relevance" : "featured";
  const sort = (SORTS.find((s) => s.key === sp.sort && (q || s.key !== "relevance"))?.key ?? defaultSort) as SortKey;
  const query = { category: sp.category || undefined, mood: sp.mood || undefined, sort, min: num(sp.min), max: num(sp.max), q: q || undefined, page: pageParam(sp.page) };
  if (query.category && isHiddenCategory(query.category)) notFound();
  const [res, cat, classes] = await Promise.all([
    listCatalogue("public", query, { tier: customer?.tier ?? null, storeId: store?.id, storeName: store?.name }),
    query.category ? categoryBySlug(query.category) : null,
    getClasses(),
  ]);
  const medical = classes.thcMode === "MEDICAL";
  // Nothing found: perhaps it's a licensed medicine (said without naming it), or a store's name.
  const [inDispensary, storeHit] = q && !res.total ? await Promise.all([dispensaryHasMatch(q, classes), storeMatching(q)]) : [false, null];
  // A member who may see the dispensary gets its matches here, rather than a pointer to it.
  const fromDispensary = inDispensary && customer && (await getDispensaryAccess()).allowed ? (await listCatalogue("licensed", { ...query, category: undefined, page: 1 }, { tier: customer.tier, storeId: store?.id, storeName: store?.name })).items : [];
  const licensedCategory = !!cat && !res.categories.some((c) => c.slug === cat.slug);
  const crumbs = cat && !licensedCategory ? [{ name: "Shop", path: "/shop" }, { name: cat.name, path: `/shop?category=${cat.slug}` }] : null;
  const catCount = cat ? (res.categories.find((c) => c.slug === cat.slug)?.count ?? 0) : 0;

  const href = (o: Partial<Record<keyof SP, string | undefined>>) => {
    const p = new URLSearchParams();
    const merged = { category: query.category, mood: query.mood, sort: sort === defaultSort ? undefined : sort, min: sp.min, max: sp.max, q: q || undefined, ...o };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, String(v));
    const s = p.toString();
    return s ? `/shop?${s}` : "/shop";
  };
  const active = [
    query.category && { label: cat?.name ?? query.category, clear: href({ category: undefined }) },
    query.mood && { label: momentLabel(query.mood), clear: href({ mood: undefined }) },
    (query.min != null || query.max != null) && { label: `R${query.min ?? 0} – ${query.max != null ? `R${query.max}` : "any"}`, clear: href({ min: undefined, max: undefined }) },
    q && { label: `“${q}”`, clear: href({ q: undefined }) },
  ].filter(Boolean) as { label: string; clear: string }[];
  // No products are live at all, as before HQ loads the range: there is nothing to filter, so nothing to clear.
  const emptyRange = !res.total && !active.length;

  // The editorial block for a category: its line, what its classes are (in plain words), the range, and the guide to read.
  const catClasses = cat && !licensedCategory && !q && !query.mood && query.page === 1 ? [...new Set(res.items.map((i) => i.regClass as RegClass))] : [];
  // Delivery opens with online payment; until then apparel is collected in store like everything else.
  const story = catClasses.map((c) => (c === "APPAREL" && !deliveryLive() ? "In stock: order it here, then pay and collect in store." : CLASS_STORY[c])).filter((s): s is string => !!s);
  const guide = catClasses.map((c) => CLASS_GUIDE[c]).find(Boolean);
  const article = guide ? articleBySlug(guide) : null;
  const prices = res.items.map((i) => i.priceCents);
  const front = !q && !(cat && !licensedCategory) && !query.mood;
  const hour = hourSA(new Date());
  const heroTitle = q ? `Results for “${q}”` : cat && !licensedCategory ? cat.name : query.mood ? momentChip(query.mood) : customer ? `Good ${hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}, ${customer.firstName}` : "The range";
  const heroLine = cat && !licensedCategory ? cat.blurb : query.mood ? "Everyday CBD and hemp products, grouped by the moment they're made for." : "CBD wellness, accessories, grow and apparel for adults 18+.";

  return (
    <>
      {crumbs && <JsonLd data={breadcrumbJsonLd(siteUrl(), crumbs)} />}
      {/* The menu board's heading: plain type on black, compact, so the list starts above the fold on a phone. */}
      <Container className="pt-5 sm:pt-8">
        <h1 className="menu-name break-words text-[1.75rem] text-ink-100 sm:text-4xl">{heroTitle}</h1>
        <p className="mt-0.5 text-xs text-ink-400">{cat && !licensedCategory ? "Shop · category" : query.mood ? "Shop · by moment" : front && customer ? "The range, at your member price" : "Shop"}</p>
        <p className={cn("mt-2 max-w-xl text-sm leading-relaxed text-ink-300", q ? "hidden" : "max-sm:hidden")}>
          {heroLine}
          {store && (
            <>
              {" "}
              Showing stock at <strong className="font-semibold text-ink-100">{store.name}</strong>.
            </>
          )}
        </p>
      </Container>

      <Container className="pt-3">
        {/* Recent searches stay in the member's browser; visitors get none (nothing to remember them by). */}
        {customer && <RecentSearches current={q} className="flex flex-wrap items-center gap-2" />}
        {res.suggestion && (
          <p className="mt-4 text-sm text-ink-300" data-testid="did-you-mean">
            Did you mean{" "}
            <Link href={href({ q: res.suggestion, page: undefined })} className="font-semibold text-brand-300 underline">
              {res.suggestion}
            </Link>
            ?
          </p>
        )}

        {/* Categories */}
        <div className="sticky top-[calc(env(safe-area-inset-top)+7.5rem)] z-30 -mx-4 mt-2 bg-ink-950 px-4 py-2 lg:top-32 2xl:top-[4.5rem]">
          <MenuTabs
            label="Categories"
            items={[
              { key: "all", href: href({ category: undefined, page: undefined }), label: "All", active: !query.category },
              { key: "dispensary", href: "/dispensary", label: <><ShieldCheck className="h-4 w-4 text-brand-500" /> Dispensary</> },
              { key: "specials", href: "/specials", label: "Specials" },
              ...res.categories.map((c) => ({ key: `c-${c.slug}`, href: href({ category: c.slug, page: undefined }), label: c.name, active: query.category === c.slug, count: c.count })),
            ]}
          />
        </div>
        {customer && <MenuTierNote items={res.items} className="mt-1" />}

        {/* Mood, price, sort */}
        {!emptyRange && <details className="group mt-2 border-y border-ink-800 lg:hidden" open={!!(query.mood || query.min || query.max)}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-ink-100 [&::-webkit-details-marker]:hidden">
            <SlidersHorizontal className="h-4 w-4 text-ink-300" /> Mood, price &amp; sort
            <span className="ml-auto text-xs font-medium text-ink-400 group-open:hidden">Show</span>
          </summary>
          <div className="border-t border-ink-800 py-3">
            <Filters />
          </div>
        </details>}
        {!emptyRange && <div className="mt-2 hidden lg:block">
          <Filters />
        </div>}

        {active.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-ink-400">
              {res.total} result{res.total === 1 ? "" : "s"} for
            </span>
            {active.map((a) => (
              <Link key={a.label} href={a.clear} scroll={false} className="inline-flex min-h-11 items-center gap-1.5 border border-ink-700 py-1 pl-3 pr-2.5 text-ink-100 hover:border-ink-100" aria-label={`Remove filter ${a.label}`}>
                {a.label} <X className="h-3.5 w-3.5 text-ink-400" />
              </Link>
            ))}
            <Link href="/shop" scroll={false} className="ml-1 inline-flex min-h-11 items-center px-2 text-xs font-semibold text-ink-100 underline">
              Clear all
            </Link>
          </div>
        )}

        <div className="mt-3">
          {licensedCategory ? (
            <Callout tone="brand" icon={<ShieldCheck className="h-5 w-5" />} title={`${cat!.name} is in the dispensary`}>
              {medical ? "Licensed products are medicines and are only available to registered patients with a SAHPRA authorisation." : "Licensed products are for members aged 18 and older, and are collected in store with an ID check."}{" "}
              <Link href="/dispensary" className="font-semibold text-white underline">
                How the dispensary works
              </Link>
            </Callout>
          ) : res.items.length ? (
            <>
              <h2 className="sr-only">Products</h2>
              <ProductGrid items={res.items} eager menu={sort === "featured" && !q} />
              <Pager page={Math.min(query.page, Math.max(1, Math.ceil(res.total / PAGE_SIZE)))} pageSize={PAGE_SIZE} total={res.total} href={(p) => href({ page: String(p) })} noun="products" />
            </>
          ) : (
            <>
            {fromDispensary.length > 0 && (
              <section aria-label="In the dispensary" className="mb-4">
                <h2 className="menu-name text-2xl text-ink-100">In the dispensary</h2>
                <ProductGrid items={fromDispensary} eager className="mt-3" />
              </section>
            )}
            {inDispensary && !fromDispensary.length && (
              <Callout tone="brand" icon={<ShieldCheck className="h-5 w-5" />} title="This may be in the dispensary" className="mb-4">
                {medical ? "Licensed medicines are for registered patients with a SAHPRA authorisation, so they aren't listed in the shop." : "Licensed products are for signed-in members aged 18 and older, so they aren't listed in the shop."}{" "}
                <Link href="/dispensary" className="font-semibold text-white underline">
                  How the dispensary works
                </Link>
              </Callout>
            )}
            {storeHit && (
              <Callout tone="info" icon={<Store className="h-5 w-5" />} className="mb-4">
                <Link href={`/stores/${storeHit.slug}`} className="font-semibold text-white underline">
                  Looking for our {storeHit.name} store?
                </Link>
              </Callout>
            )}
            {fromDispensary.length > 0 ? null : emptyRange ? (
            <div className="mt-6 border-y border-ink-800 px-6 py-16 text-center">
              <Leaf className="mx-auto h-8 w-8 text-ink-600" />
              <h2 className="menu-name mt-4 text-2xl text-ink-100">The range lands soon</h2>
              <p className="mx-auto mt-2 max-w-sm text-sm text-ink-400">{customer ? "We're stocking the shelves. We'll tell you the day it opens." : "We're stocking the shelves. Join Rewards and we'll tell you the day it opens."}</p>
              <Link href={customer ? "/stores" : "/club"} className={buttonClass("outline-dark", "md", "mt-6")}>
                {customer ? "Find a store" : "Join free"}
              </Link>
            </div>
            ) : (
            <div className="border-y border-ink-800 px-6 py-16 text-center">
              <Search className="mx-auto h-8 w-8 text-ink-600" />
              <h2 className="menu-name mt-4 text-2xl text-ink-100">{q ? `Nothing matches “${q}”` : "Nothing matches those filters"}</h2>
              <p className="mx-auto mt-2 max-w-sm text-sm text-ink-400">{q ? "Check the spelling, try fewer words, or search by what it is (oil, cream, coffee, grinder) and its size, like 600mg or 30ml." : "Try a different moment or price range, or ask the team at your store; they're happy to help."}</p>
              <Link href="/shop" className={buttonClass("outline-dark", "md", "mt-6")}>
                Clear filters
              </Link>
            </div>
            )}
            </>
          )}
        </div>

        {/* Why this category */}
        {cat && !licensedCategory && cat.blurb && catClasses.length > 0 && (
          <section aria-labelledby="why" className="mt-8 border-y border-ink-800">
            {categoryImage(cat.slug) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={categoryImage(cat.slug)!} alt={`${cat.name} from Herbal Holland`} width={1440} height={900} loading="lazy" decoding="async" className="aspect-[16/7] w-full object-cover" />
            )}
            <div className="grid grid-cols-1 gap-6 py-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
              <div>
                <div className="text-xs text-ink-400">Why {cat.name.toLowerCase()}</div>
                <h2 id="why" className="menu-name mt-1 text-2xl text-ink-100 sm:text-3xl">
                  {cat.blurb}
                </h2>
                <ul className="mt-4 space-y-2 text-[0.95rem] leading-relaxed text-ink-300">
                  {story.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </div>
              <div className="grid grid-cols-2 content-start gap-3 text-sm">
                <dl className="contents">
                <div className="border border-ink-800 p-4">
                  <dt className="text-xs font-semibold text-ink-400">Products</dt>
                  <dd className="menu-price mt-1 text-2xl text-ink-100">{catCount}</dd>
                </div>
                {prices.length > 0 && (
                  <div className="border border-ink-800 p-4">
                    <dt className="text-xs font-semibold text-ink-400">Prices</dt>
                    <dd className="menu-price mt-1 text-2xl text-ink-100">
                      {zarWhole(Math.min(...prices))}
                      {prices.length > 1 && Math.min(...prices) !== Math.max(...prices) ? ` – ${zarWhole(Math.max(...prices))}` : ""}
                    </dd>
                  </div>
                )}
                <div className="border border-ink-800 p-4">
                  <dt className="text-xs font-semibold text-ink-400">Collect</dt>
                  <dd className="menu-name mt-1 flex items-center gap-1.5 text-xl text-ink-100">
                    <Store className="h-4 w-4 text-ink-300" /> {footprint.trading} stores
                  </dd>
                </div>
                </dl>
                {article && (
                  <Link href={`/learn/${article.slug}`} className="group col-span-2 flex items-center gap-3 border border-ink-800 p-4 transition hover:border-ink-100 sm:col-span-1">
                    <BookOpen className="h-5 w-5 shrink-0 text-ink-300" />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-ink-400">Read first</span>
                      <span className="block truncate font-semibold text-white ">{article.title}</span>
                    </span>
                    <ArrowRight className="ml-auto h-4 w-4 shrink-0 text-ink-400 " />
                  </Link>
                )}
              </div>
            </div>
          </section>
        )}
      </Container>
    </>
  );

  function Filters() {
    return (
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <span className="shrink-0 text-xs font-semibold text-ink-400">Moment</span>
          <MenuTabs quiet label="Moment" className="min-w-0" items={res.moods.map((m) => ({ key: m.key, href: href({ mood: query.mood === m.key ? undefined : m.key, page: undefined }), label: momentLabel(m.key), active: query.mood === m.key }))} />
        </div>
        <Form action="/shop" scroll={false} className="flex flex-wrap items-center gap-2">
          {query.category && <input type="hidden" name="category" value={query.category} />}
          {query.mood && <input type="hidden" name="mood" value={query.mood} />}
          {q && <input type="hidden" name="q" value={q} />}
          <details className="group relative" open={!!(sp.min || sp.max)}>
            <summary className="flex h-11 cursor-pointer list-none items-center gap-1.5 border border-ink-700 px-4 text-sm font-medium text-ink-100 transition hover:border-ink-100 group-open:border-ink-100 [&::-webkit-details-marker]:hidden">
              Price{sp.min || sp.max ? `: R${sp.min || res.priceBounds.min}–R${sp.max || res.priceBounds.max}` : ""}
            </summary>
            <div className="mt-2 flex items-end gap-2 lg:absolute lg:right-0 lg:z-20 lg:border lg:border-ink-700 lg:bg-ink-950 lg:p-3">
              <label className="flex w-24 flex-col text-xs font-semibold text-ink-400">
                From R
                <input name="min" type="number" inputMode="numeric" min={0} step={10} defaultValue={sp.min} placeholder={String(res.priceBounds.min)} className={cn(inputClass, "mt-1 h-11")} />
              </label>
              <label className="flex w-24 flex-col text-xs font-semibold text-ink-400">
                To R
                <input name="max" type="number" inputMode="numeric" min={0} step={10} defaultValue={sp.max} placeholder={String(res.priceBounds.max)} className={cn(inputClass, "mt-1 h-11")} />
              </label>
              <button className={buttonClass("primary", "md", "h-11")}>Show</button>
            </div>
          </details>
          <label className="sr-only" htmlFor="shop-sort">Sort</label>
          <AutoSubmitSelect id="shop-sort" name="sort" defaultValue={sort} className={cn(inputClass, "h-11 w-auto cursor-pointer rounded-none pr-9 text-sm")}>
            {SORTS.filter((s) => q || s.key !== "relevance").map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </AutoSubmitSelect>
        </Form>
      </div>
    );
  }
}
