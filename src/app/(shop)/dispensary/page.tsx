import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { getCustomer } from "@/server/auth";
import { getClasses, getDispensaryAccess } from "@/server/shop/access";
import { listCatalogue, PAGE_SIZE } from "@/server/shop/catalogue";
import { getPreferredStore } from "@/server/shop/context";
import { DispensaryGate } from "@/components/shop/dispensary-gate";
import { ProductGrid } from "@/components/shop/product-card";
import { MenuTabs, MenuTierNote } from "@/components/shop/menu-parts";
import { Container, Meter, Pager } from "@/components/shop/ui";
import { pageParam } from "@/components/ui/pagination";
import { fmtDate } from "@/lib/format";

export async function generateMetadata(): Promise<Metadata> {
  const medical = (await getClasses()).thcMode === "MEDICAL";
  return {
    title: "Dispensary",
    description: medical
      ? "Licensed cannabis medicines for registered patients with a SAHPRA Section 21 authorisation, collected in store from an authorised dispenser."
      : "Licensed cannabis for members aged 18 and older, collected in store with an ID check.",
    robots: { index: false, follow: true },
  };
}

export default async function DispensaryPage({ searchParams }: { searchParams: Promise<{ category?: string; grade?: string; page?: string }> }) {
  const sp = await searchParams;
  const access = await getDispensaryAccess();
  if (!access.allowed) return <DispensaryGate access={access} />;
  const [customer, store] = await Promise.all([getCustomer(), getPreferredStore()]);
  const page = pageParam(sp.page);
  const res = await listCatalogue("licensed", { category: sp.category || undefined, grade: sp.grade || undefined, page, sort: "featured" }, { tier: customer?.tier ?? null, storeId: store?.id, storeName: store?.name });
  const href = (o: { category?: string; grade?: string; page?: number }) => {
    const p = new URLSearchParams();
    const category = "category" in o ? o.category : sp.category;
    if (category) p.set("category", category);
    // A grade belongs to the category it was chosen in: changing category clears it.
    const grade = "grade" in o ? o.grade : "category" in o ? undefined : sp.grade;
    if (grade) p.set("grade", grade);
    if (o.page && o.page > 1) p.set("page", String(o.page));
    const s = p.toString();
    return s ? `/dispensary?${s}` : "/dispensary";
  };

  return (
    <Container className="pt-5 sm:pt-8">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-end">
        <div>
          {/* The menu board's heading: the store whose shelf this is. */}
          <h1 className="menu-name text-[1.75rem] text-ink-100 sm:text-4xl">{store?.name ?? "Your dispensary"}</h1>
          {store && <p className="mt-0.5 text-xs text-ink-400">On the shelf today</p>}
          <p className="mt-2 max-w-2xl text-xs leading-relaxed text-ink-400">
            {access.mode === "MEDICAL"
              ? "Medicines are collect-only and handed over by an authorised dispenser after an ID check. Prices are the same for every patient: no promotions, member prices or points apply."
              : "Collect in store. We check your ID (18+) and the daily limit when you collect."}
          </p>
        </div>
        {access.mode === "MEDICAL" && (
          <div className="border border-ink-800 p-4">
            <div className="flex items-center gap-3">
              <ShieldCheck className="h-5 w-5 shrink-0 text-leaf-100" />
              <div className="min-w-0">
                <div className="text-sm font-semibold text-ink-100">Authorisation {access.auth.authNumber}</div>
                <div className="text-xs text-ink-400">Valid until {fmtDate(access.auth.validTo)}</div>
              </div>
            </div>
            <div className="mt-4 flex items-baseline justify-between text-sm">
              <span className="text-ink-300">Left in the last 30 days</span>
              <span className="tnum font-semibold text-ink-100">
                {Math.round(access.remainingGrams * 10) / 10} g <span className="font-normal text-ink-450">/ {access.auth.monthlyLimitGrams} g</span>
              </span>
            </div>
            <Meter value={access.remainingGrams} max={access.auth.monthlyLimitGrams} className="mt-2" label="Authorised quantity remaining" />
          </div>
        )}
      </div>

      <MenuTabs
        label="Categories"
        className="mt-4"
        items={[
          { key: "all", href: href({ category: undefined }), label: "All", active: !sp.category },
          ...res.categories.map((c) => ({ key: c.slug, href: href({ category: c.slug }), label: c.name, active: sp.category === c.slug, count: c.count })),
          // The Shop tab lands here for members, so the rest of the range is always one tap away.
          { key: "shop", href: "/shop", label: <>CBD, accessories &amp; more</> },
        ]}
      />
      {res.grades.length > 1 && (
        <MenuTabs
          quiet
          label="Grades"
          className="mt-1"
          items={[
            { key: "all", href: href({ grade: undefined }), label: "All grades", active: !sp.grade },
            ...res.grades.map((g) => ({ key: g.key, href: href({ grade: g.key }), label: g.name, active: sp.grade === g.key, count: g.count })),
          ]}
        />
      )}
      {customer && <MenuTierNote items={res.items} className="mt-2" />}

      <div className="mt-3">
        {res.items.length ? (
          <>
            <h2 className="sr-only">Products</h2>
            <ProductGrid items={res.items} menu eager />
            <Pager page={page} pageSize={PAGE_SIZE} total={res.total} href={(p) => href({ page: p })} noun="products" />
          </>
        ) : (
          <div className="border-y border-ink-800 px-6 py-16 text-center text-sm text-ink-400">
            <p>Nothing in this category right now.</p>
            <Link href="/dispensary" className="mt-3 inline-flex min-h-11 items-center font-semibold text-ink-100 underline">
              All dispensary products
            </Link>
          </div>
        )}
      </div>
    </Container>
  );
}
