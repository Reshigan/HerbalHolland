"use client";
// Catalogue: category rail, instant search + barcode entry, camera scan, product grid
// (with licensed / markdown / deal / limited-drop badges).
import { forwardRef, memo, useCallback, useDeferredValue, useMemo, useState } from "react";
import { Camera, Pill, Search, Sparkles, Tag, X, LayoutGrid } from "lucide-react";
import { ProductArt } from "@/components/product/art";
import { incentiveExcluded } from "@/lib/compliance";
import { wedgeBurst } from "../lib/wedge";
import { categoryIcon } from "@/components/product/category-icons";
import { cn } from "@/lib/cn";
import { zarWhole, zar } from "@/lib/money";
import { livePromotions } from "../lib/pricing";
import { Chip, PosButton, Sheet } from "../ui";
import { DropChip } from "./cart-panel";
import { factsLine } from "./facts-sheet";
import type { BootData, BootDrop, BootProduct, BootVariant } from "@/server/pos/types";

export type Filter = { kind: "all" } | { kind: "category"; id: string } | { kind: "deals" } | { kind: "suggestion"; label: string; productIds: string[]; categoryIds: string[] };

export const shelfPrice = (v: BootVariant) => v.shelfCents ?? v.rrpCents;

export function StockChip({ v }: { v: BootVariant }) {
  if (v.available <= 0) return <Chip tone="red">{v.available < 0 ? `${v.available}` : "0"} here</Chip>;
  if (v.available <= 3) return <Chip tone="amber">{v.available} here</Chip>;
  return <Chip tone="neutral">{v.available} here</Chip>;
}

const NO_CLASSES: string[] = []; // adult use: no "Licensed" pill, so a deal, markdown or drop on flower shows instead

type Props = {
  boot: BootData;
  filter: Filter;
  setFilter: (f: Filter) => void;
  query: string;
  setQuery: (q: string) => void;
  /** viaScanner: the text arrived as a keyboard-wedge burst (same timing rule as the till-wide listener). */
  onSubmitSearch: (viaScanner: boolean) => void;
  onAdd: (variantId: string) => void;
  onScanCamera?: () => void;
  licensedClasses: string[];
  drops: Map<string, BootDrop>; // variant id → the drop governing it
  notice?: React.ReactNode; // phones / portrait: a prompt under the search (e.g. a welcome gift)
  /** The till's product search (lib/pos-search: typos, plurals, category and class words), shared with Enter-to-add. */
  search: (q: string) => BootProduct[];
};

type GridProps = { products: BootProduct[]; licensedClasses: string[]; drops: Map<string, BootDrop>; isDeal: (p: BootProduct) => boolean; onPick: (p: BootProduct) => void };

/** Memoised: a tap, a quote or a background refresh changes the basket or the header, not these tiles. Keep the props stable. */
const ProductGrid = memo(function ProductGrid({ products, licensedClasses, drops, isDeal, onPick }: GridProps) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5" aria-label="Products">
      {products.map((p) => {
        const prices = p.variants.map(shelfPrice);
        const min = Math.min(...prices);
        const stock = p.variants.reduce((s, v) => s + Math.max(0, v.available), 0);
        const markdown = p.variants.some((v) => v.markdownPct > 0);
        const licensed = licensedClasses.includes(p.regClass);
        const deal = isDeal(p);
        const drop = p.variants.map((v) => drops.get(v.id)).find(Boolean);
        return (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onPick(p)}
              className="group flex h-full w-full flex-col overflow-hidden rounded-2xl bg-ink-900 text-left ring-1 ring-ink-800 transition hover:ring-brand-500/60 active:scale-[0.98]"
              aria-label={`${p.name}, ${p.variants.length > 1 ? `from ${zar(min)}` : zar(min)}, ${stock} in stock${drop ? `, limited drop, ${drop.perMemberLimit} per member` : ""}`}
            >
              <div className="relative aspect-[16/10] w-full overflow-hidden">
                {p.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- cached till, plain img keeps working offline from the HTTP cache
                  <img src={p.image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                ) : (
                  <ProductArt slug={p.slug} strain={p.strain} regClass={p.regClass} className="h-full w-full transition duration-300 group-hover:scale-105" label="" />
                )}
                <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                  {licensed && (
                    <Chip tone="orange" className="bg-ink-950/85" icon={<Pill className="h-3 w-3" />}>
                      Licensed
                    </Chip>
                  )}
                  {/* One badge per tile, most important first: a busy tile is a slow tile. */}
                  {!licensed && drop && <DropChip drop={drop} className="bg-ink-950/85" />}
                  {!licensed && !drop && markdown && <Chip tone="amber" className="bg-ink-950/85">Markdown</Chip>}
                  {!licensed && !drop && !markdown && deal && <Chip tone="green" className="bg-ink-950/85">Deal</Chip>}
                </div>
              </div>
              <div className="flex flex-1 flex-col gap-1.5 p-3">
                <div className="line-clamp-2 font-display text-[1rem] font-semibold leading-snug text-white">{p.name}</div>
                <div className="mt-auto flex items-end justify-between gap-2">
                  <div className="font-display text-lg font-semibold leading-none text-white tnum">
                    {p.variants.length > 1 && <span className="mr-1 text-xs font-medium text-ink-400">from</span>}
                    {zarWhole(min)}
                  </div>
                  {stock <= 3 && <span className={cn("text-[0.72rem] font-semibold tnum", stock <= 0 ? "text-[#f29b9b]" : "text-[#f3c65a]")}>{stock <= 0 ? "None here" : `${stock} left`}</span>}
                </div>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
});

export const Catalog = forwardRef<HTMLInputElement, Props>(function Catalog({ boot, filter, setFilter, query, setQuery, onSubmitSearch, onAdd, onScanCamera, licensedClasses, drops, notice, search }, searchRef) {
  const [wedge] = useState(wedgeBurst);
  const [picking, setPicking] = useState<BootProduct | null>(null);

  const deals = useMemo(() => {
    const live = livePromotions(boot.promotions, new Date());
    const products = new Set(live.flatMap((p) => p.productIds));
    const cats = new Set(live.flatMap((p) => p.categoryIds));
    // Medicines never carry a deal (s18A: licensed products, and CBD supplements by default), even in a deal's category.
    const excluded = incentiveExcluded(boot.settings.compliance);
    const has = (p: BootProduct) => !excluded.includes(p.regClass) && (products.has(p.id) || cats.has(p.categoryId));
    return { has, any: boot.products.some(has) };
  }, [boot.promotions, boot.products, boot.settings.compliance]);

  // The search box and the rail answer at once; the grid follows as soon as the tablet has time. Enter uses the real query.
  const shownQuery = useDeferredValue(query);
  const shownFilter = useDeferredValue(filter);
  const products = useMemo(() => {
    if (shownQuery.trim()) return search(shownQuery);
    return boot.products.filter((p) => {
      if (shownFilter.kind === "category") return p.categoryId === shownFilter.id;
      if (shownFilter.kind === "deals") return deals.has(p);
      if (shownFilter.kind === "suggestion") return shownFilter.productIds.includes(p.id) || shownFilter.categoryIds.includes(p.categoryId);
      return true;
    });
  }, [boot.products, shownQuery, shownFilter, deals, search]);

  const pick = useCallback((p: BootProduct) => (p.variants.length === 1 ? onAdd(p.variants[0].id) : setPicking(p)), [onAdd]);

  const railItem = (active: boolean, onClick: () => void, icon: React.ReactNode, label: string, key: string) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-2xl text-[0.8rem] font-semibold transition lg:w-full lg:flex-col lg:justify-center lg:gap-1.5 lg:px-1 lg:py-3",
        "h-12 px-4 short:h-11 short:w-full lg:h-auto lg:min-h-[4.5rem]",
        active ? "bg-brand-500 text-ink-950" : "bg-ink-900 text-ink-300 ring-1 ring-ink-800 hover:text-white lg:bg-transparent lg:ring-0 lg:hover:bg-ink-900",
      )}
    >
      {icon}
      <span className="lg:text-center lg:leading-tight">{label}</span>
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col short:flex-row lg:flex-row">
      {/* Category rail (vertical on tablet, chips on phone) */}
      <nav className="scrollbar-none flex shrink-0 gap-2 overflow-x-auto px-3 pt-3 short:w-40 short:flex-col short:gap-1.5 short:overflow-y-auto short:border-r short:border-ink-850 short:pb-3 lg:w-[5.75rem] lg:flex-col lg:gap-1 lg:overflow-y-auto lg:border-r lg:border-ink-850 lg:px-2 lg:py-3" aria-label="Categories">
        {railItem(filter.kind === "all" && !query, () => (setFilter({ kind: "all" }), setQuery("")), <LayoutGrid className="h-5 w-5" />, "All", "all")}
        {deals.any && railItem(filter.kind === "deals" && !query, () => (setFilter({ kind: "deals" }), setQuery("")), <Tag className="h-5 w-5" />, "Deals", "deals")}
        {boot.categories
          .filter((c) => boot.products.some((p) => p.categoryId === c.id))
          .map((c) => {
            const Icon = categoryIcon(c.icon, Sparkles);
            return railItem(filter.kind === "category" && filter.id === c.id && !query, () => (setFilter({ kind: "category", id: c.id }), setQuery("")), <Icon className="h-5 w-5" />, c.name.replace("CBD ", ""), c.id);
          })}
      </nav>

      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 px-3 pb-2 pt-3 short:pb-1.5 short:pt-2 lg:px-4">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-500" />
            <input
              ref={searchRef}
              type="search"
              inputMode="search"
              enterKeyHint="go"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                const scanned = wedge(e);
                if (scanned !== null) {
                  e.preventDefault();
                  onSubmitSearch(scanned);
                }
              }}
              placeholder="Search or scan a barcode"
              aria-label="Search products or scan a barcode (F2)"
              className="h-12 w-full rounded-full border border-ink-800 bg-ink-900 pl-12 pr-12 short:h-11 lg:pr-16 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none text-base text-white placeholder:text-ink-500 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/20"
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-0 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full text-ink-400 hover:bg-ink-800">
                <X className="h-4 w-4" />
              </button>
            ) : (
              <kbd className="absolute right-4 top-1/2 hidden -translate-y-1/2 rounded-md border border-ink-700 px-1.5 py-0.5 text-[0.65rem] font-semibold text-ink-400 pointer-fine:lg:block">F2</kbd>
            )}
          </div>
          {onScanCamera && (
            <button type="button" onClick={onScanCamera} aria-label="Scan with the camera" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink-900 short:h-11 short:w-11 text-ink-200 ring-1 ring-ink-800 hover:text-white">
              <Camera className="h-5 w-5" />
            </button>
          )}
        </div>

        {notice && <div className="mx-3 mb-2 lg:hidden">{notice}</div>}

        {filter.kind === "suggestion" && !query && (
          <div className="mx-3 mb-2 flex items-center justify-between gap-3 rounded-2xl bg-brand-500/10 px-4 py-1 text-sm text-brand-200 ring-1 ring-brand-500/30 lg:mx-4">
            <span>
              <b className="text-brand-300">Complete the deal:</b> {filter.label}
            </span>
            <button type="button" onClick={() => setFilter({ kind: "all" })} className="h-12 shrink-0 rounded-full px-4 font-semibold text-brand-300 hover:bg-brand-500/10">
              Show all
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 lg:px-4">
          {products.length === 0 ? (
            <div className="py-16 text-center text-ink-400">
              <p className="font-semibold text-ink-200">{shownQuery ? <>No products match “{shownQuery}”.</> : "Nothing here on this till right now."}</p>
              <p className="mt-1 text-sm">{shownQuery ? "Check the spelling, or scan the barcode." : "Try another category, or search the whole range."}</p>
              {(query || filter.kind !== "all") && (
                <PosButton variant="secondary" className="mt-4" onClick={() => (setFilter({ kind: "all" }), setQuery(""))}>
                  Show everything
                </PosButton>
              )}
            </div>
          ) : (
            <ProductGrid products={products} licensedClasses={boot.settings.compliance.thcMode === "MEDICAL" ? licensedClasses : NO_CLASSES} drops={drops} isDeal={deals.has} onPick={pick} />
          )}
        </div>
      </div>

      <Sheet open={!!picking} onClose={() => setPicking(null)} title={picking?.name ?? ""} subtitle={["Choose a size", picking && factsLine(picking)].filter(Boolean).join(" · ")} size="sm">
        {picking && (
          <ul className="space-y-2">
            {picking.variants.map((v) => (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => (onAdd(v.id), setPicking(null))}
                  className="flex min-h-16 w-full items-center justify-between gap-3 rounded-2xl bg-ink-850 px-4 py-3 text-left ring-1 ring-ink-800 transition hover:ring-brand-500/60 active:scale-[0.99]"
                >
                  <span>
                    <span className="block text-base font-semibold text-white">{v.name}</span>
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-400">
                      <StockChip v={v} />
                      {drops.get(v.id) && <DropChip drop={drops.get(v.id)!} detail />}
                      {v.markdownPct > 0 && <Chip tone="amber">Near expiry −{v.markdownPct}%</Chip>}
                      {v.code && <span className="font-mono text-ink-300">#{v.code}</span>}
                      <span className="font-mono">{v.sku}</span>
                    </span>
                  </span>
                  <span className="font-display text-xl font-semibold text-white tnum">{zar(shelfPrice(v))}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </div>
  );
});
