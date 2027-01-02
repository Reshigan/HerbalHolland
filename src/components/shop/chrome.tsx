// Storefront chrome (server): announcement bar, header, footer and the 18+ age gate.
// Used by the (shop) route group and Rewards (/club) so the consumer surfaces share one frame.
import { withoutLicensed } from "@/server/shop/stores";
import Link from "next/link";
import { cookies } from "next/headers";
import { getDispensaryAccess } from "@/server/shop/access";
import { Suspense } from "react";
import Form from "next/form";
import { Search, ShoppingBag, UserRound } from "lucide-react";
import { getCustomer } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { activePromotions } from "@/server/pricing";
import { foundingTaken, launchState } from "@/server/launch";
import { foundingLabel, foundingPlaces } from "@/server/shop/launch-rules";
import { deliveryLive } from "@/server/payments";
import { canBuyOnline } from "@/lib/launch-phase";
import { confirmAge, declineAge } from "@/server/shop/actions";
import { getAgeState, getCartCount, getFranchisor, getPreferredStore, getStoreFootprint } from "@/server/shop/context";
import { openState, parseHours } from "@/server/shop/hours";
import { tierMeta } from "@/server/shop/club";
import { Logo, Mark, Wordmark } from "@/components/brand/logo";
import { buttonClass } from "@/components/ui/button";
import { ServiceWorker } from "@/components/ui/service-worker";
import { InstallPrompt } from "@/components/ui/install-prompt";
import { AppGestures } from "./app-gestures";
import { AppTabBar, MobileMenu, NavLinks, StorePicker, type NavItem } from "./nav-client";
import { Container } from "./ui";
import { PROVINCES, type ProvinceCode } from "@/lib/sa";
import { screenCopy } from "@/lib/compliance";
import { zarWhole } from "@/lib/money";
import { fmtDate } from "@/lib/format";
import { tierInfo } from "@/lib/loyalty-rules";
import { plural } from "@/lib/plural";
import { contactEmailOf, legalNameOf } from "@/lib/contact";
import { cn } from "@/lib/cn";
import { PlaySession } from "./play-session";

const SITE = "https://herbalholland.com";

export const NAV: NavItem[] = [
  { href: "/shop", label: "Shop" },
  { href: "/drops", label: "Drops" },
  { href: "/specials", label: "Specials" },
  { href: "/dispensary", label: "Dispensary" },
  { href: "/stores", label: "Stores" },
  { href: "/learn", label: "Learn" },
  { href: "/club", label: "Rewards" },
];
const PLAY_NAV = ["/club", "/stores", "/learn"];

/** Dark page surface for the consumer app (body background, native controls, reduced motion). */
export function ShopSurface() {
  return (
    <style>{`:root{color-scheme:dark}body{background-color:var(--color-ink-950)}@media (prefers-reduced-motion:reduce){.animate-spin-slow,.animate-spin-fast,.animate-rise,.animate-pulse-ring{animation:none!important}}`}</style>
  );
}

export async function ShopChrome({ children, compact = false }: { children: React.ReactNode; compact?: boolean }) {
  const age = await getAgeState();
  if (age === "declined")
    return (
      <>
        <ShopSurface />
        <UnderAge />
      </>
    );

  const [customer, store, count, footprint, company, settings, promos, launch, taken] = await Promise.all([
    getCustomer(),
    getPreferredStore(),
    getCartCount(),
    getStoreFootprint(),
    getFranchisor(),
    getSettings(),
    activePromotions({ channel: "ONLINE" }),
    launchState(),
    foundingTaken(),
  ]);
  // The Google Play build is Rewards only (the proxy keeps it off the shop), so its menus leave the shop out.
  const play = (await cookies()).has("hh_play");
  const nav = play ? NAV.filter((i) => PLAY_NAV.includes(i.href)) : NAV;
  const hours = store && openState(parseHours(store.hours), undefined, settings.ecommerce.closedDates);
  const current = store && hours ? { code: store.code, name: store.name, open: hours.open, openLabel: hours.label } : null;
  // Headline the newest public deal (code-only offers stay private; copy is screened defensively).
  // A THC special names the menu, so it shows only to a signed-in member inside the app.
  const publicPromos = customer && (await cookies()).has("hh_app") ? promos : await withoutLicensed(promos);
  const headline = publicPromos.find((p) => !p.code && !screenCopy(p.name).length);
  const phase = settings.launch.phase;
  const medical = settings.compliance.thcMode === "MEDICAL";
  const buy = canBuyOnline(phase) && !play;
  // While the Founding Members list is open, lead with its closing date.
  const messages = launch.preLaunch && launch.at
    ? [
        { text: `Founding Members close ${fmtDate(launch.at)}. Join free`, href: customer ? "/club" : "/club/join" },
        { text: foundingPlaces({ cap: launch.foundingCap, taken, firstYearMonths: launch.firstYearMonths, tierName: tierInfo(launch.foundingTier).name, closes: fmtDate(launch.at) }).strip, href: customer ? "/club" : "/club/join" },
        { text: "Founding numbers go out in joining order", href: customer ? "/club#founding" : "/club/join" },
      ]
    : phase === "BRAND"
      ? [
          { text: "Shopping in the app opens soon. Join Rewards to hear first", href: customer ? "/club" : "/club/join" },
          { text: "Browse the range: CBD wellness, accessories, grow and apparel", href: "/shop" },
          { text: "Stores opening soon", href: "/stores" },
        ]
      : [
          ...(headline ? [{ text: headline.name, href: "/specials" }] : []),
          // Delivery is only worth saying once it is open.
          ...(deliveryLive() ? [{ text: `Free delivery on orders over ${zarWhole(settings.ecommerce.freeDeliveryOverCents)}`, href: "/shop" }] : []),
          ...(phase === "STORES" ? [{ text: "Click & collect at your nearest store", href: "/stores" }] : [{ text: "Stores opening soon", href: "/stores" }]),
        ];
  const tier = customer ? tierMeta(customer.tier) : null;
  // A member is known here: the strip leads with their name and standing, and goes quiet (black, brand orange; gold is for the Founding card alone).
  const strip = customer && tier && !launch.preLaunch
    ? [{ text: `${customer.firstName} · ${customer.foundingNo ? `Founding member ${foundingLabel(customer.foundingNo)}` : `${tier.name} member`}`, href: "/club" }, ...messages]
    : messages;

  return (
    <>
      <ShopSurface />
      <PlaySession play={play} />
      <a href="#main" className="sr-only z-[70] rounded-[3px] bg-brand-500 px-4 py-2 font-bold text-ink-950 focus:not-sr-only focus:fixed focus:left-4 focus:top-3">
        Skip to content
      </a>
      {/* Side insets: a camera cut-out on the left or right (fold phones, any phone lying down) must not cover the bag or the menu. */}
      <div className="hh-app flex min-h-dvh flex-col bg-ink-950 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] text-ink-100" inert={age === "unknown" || undefined} data-appframe={compact || undefined}>
        {/* iOS draws the status bar over the page in the installed app: this strip keeps its white text on black, and content from sliding under it. */}
        <div aria-hidden className="fixed inset-x-0 top-0 z-50 hidden h-[env(safe-area-inset-top)] bg-ink-950 app:block" />
        <nav aria-label="Offers" className={cn("border-b border-ink-800 bg-ink-950 pt-[env(safe-area-inset-top)]", strip !== messages ? "text-ink-300" : "text-ink-100", compact && "appframe:border-b-0")}>
          <Container className={cn("flex h-8 items-center justify-center gap-6 text-xs font-medium", compact && "appframe:hidden")}>
            {strip.filter((m) => !play || !["/shop", "/specials"].includes(m.href)).map((m, i) => (
              <Link key={m.text} href={m.href} className={cn("truncate hover:underline", i > 0 && "hidden md:inline", i > 1 && "md:hidden lg:inline")}>
                {m.text}
              </Link>
            ))}
            <span className="hidden shrink-0 items-center gap-1.5 xl:inline-flex">
              <span className="rounded-[2px] border border-ink-500 px-1 py-px text-[0.62rem] font-semibold">18+</span>
              Adults only
            </span>
          </Container>
        </nav>

        <header className="sticky top-[env(safe-area-inset-top)] z-40 border-b border-ink-800 bg-ink-950">
          <Container className="flex h-16 items-center gap-2 lg:h-[4.5rem] lg:gap-4">
            <div className={cn("contents", compact && "appframe:hidden")}>
              <MobileMenu
                items={nav}
                footer={
                  <p className="text-center text-xs text-ink-400">Adults 18+ only · Free to join</p>
                }
              />
            </div>
            <Link href="/" className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[3px]" aria-label="Herbal Holland home">
              {/* Under 400px the row (menu, logo, search, profile, bag) is wider than the screen: show the mark alone there. */}
              <Logo markClassName="h-9 w-9 lg:h-10 lg:w-10" className="[&>span]:max-[399px]:hidden" />
            </Link>
            <NavLinks items={nav} className="ml-4 hidden xl:flex" />
            <div className="ml-auto flex items-center gap-1 sm:gap-2">
              {/* Product search from every page: a field in the bar on wide screens, its own row below it on smaller ones. */}
              {!play && <>
              <Form action="/shop" role="search" className="relative hidden 2xl:block">
                <label htmlFor="header-q" className="sr-only">
                  Search products
                </label>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" strokeWidth={1.9} />
                <input
                  id="header-q"
                  name="q"
                  type="search"
                  enterKeyHint="search"
                  maxLength={60}
                  placeholder="Search products"
                  className="h-11 w-48 rounded-[3px] border border-ink-700 bg-ink-950 pl-10 pr-4 text-sm text-ink-100 placeholder:text-ink-400 transition-[width] hover:border-ink-500 focus:w-60 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                />
              </Form>
              </>}
              <StorePicker current={current} className="hidden md:flex" />
              {compact && (
                // iPhone's Add to Home Screen steps open as a panel under the bar, not inside the row.
                <div className="relative hidden appframe:block [&>p]:absolute [&>p]:right-0 [&>p]:top-full [&>p]:z-50 [&>p]:mt-2 [&>p]:w-64 [&>p]:rounded-[4px] [&>p]:border [&>p]:border-ink-600 [&>p]:bg-ink-950 [&>p]:p-4 [&>p]:text-ink-200">
                  <InstallPrompt app="rewards" variant="button" label="Get the app" className="h-11 px-4 text-sm" />
                </div>
              )}
              <Link
                href={customer ? "/club/settings" : "/club/join?next=/club"}
                className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-[3px] px-2 text-sm font-medium text-ink-100 transition-colors hover:text-white sm:px-3"
                aria-label={customer ? `Your profile: ${customer.firstName}` : "Sign in to Herbal Holland Rewards"}
              >
                <span className="relative">
                  <UserRound className="h-[22px] w-[22px]" strokeWidth={1.8} />
                  {tier && <span className={cn("absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-ink-950", TIER_DOT[tier.key] ?? "bg-brand-500")} />}
                </span>
                <span className="hidden max-w-[7rem] truncate sm:inline">{customer ? customer.firstName : "Sign in"}</span>
              </Link>
              {buy && (
              <Link href="/cart" className="flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-[3px] px-2 text-sm font-medium text-ink-100 transition-colors hover:text-white sm:px-3" aria-label={`Bag, ${count} item${count === 1 ? "" : "s"}`}>
                <ShoppingBag className="h-[22px] w-[22px]" strokeWidth={1.8} />
                <span className="hidden sm:inline">Bag</span>
                {count > 0 && (
                  <span className="tnum grid h-6 min-w-6 place-items-center rounded-[2px] border border-ink-100 px-1 text-xs font-bold text-ink-100">{count}</span>
                )}
              </Link>
              )}
            </div>
          </Container>
          {!play && (
            <Form action="/shop" role="search" className={cn("pb-3 2xl:hidden", compact && "appframe:hidden")}>
              <Container className="relative">
                <label htmlFor="header-q-sm" className="sr-only">
                  Search the range
                </label>
                <Search className="pointer-events-none absolute left-8 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400 sm:left-10 lg:left-12" strokeWidth={1.9} />
                <input
                  id="header-q-sm"
                  name="q"
                  type="search"
                  enterKeyHint="search"
                  maxLength={60}
                  placeholder="Search oils, flower, grinders…"
                  className="h-11 w-full rounded-[3px] border border-ink-700 bg-ink-950 pl-11 pr-4 text-base text-ink-100 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                />
              </Container>
            </Form>
          )}
        </header>
        {/* Below the sticky header, so it scrolls away and leaves room for products. */}
        <div className={cn("border-b border-ink-800 md:hidden", compact && "appframe:hidden")}>
          <Container>
            <StorePicker current={current} variant="bar" />
          </Container>
        </div>

        <main id="main" className="flex-1 app:pb-[calc(5rem+env(safe-area-inset-bottom))]">
          {children}
        </main>

        {/* Already-rendered content inside a Suspense boundary hydrates later, in small slices, instead of in the first long task. */}
        <Suspense>
        <footer className={cn("mt-24 border-t border-ink-850 bg-ink-950 app:hidden", compact && "appframe:hidden")}>
          <Container className="grid gap-10 py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)] lg:gap-16 lg:py-16">
            <div className="sm:flex sm:items-end sm:justify-between sm:gap-10 lg:block">
              <div>
                <Link href="/" className="inline-flex items-center gap-3 text-brand-500" aria-label="Herbal Holland home">
                  <Mark className="h-14 w-14" />
                  <Wordmark className="text-xl" />
                </Link>
                <p className="mt-5 font-display text-2xl font-light leading-snug text-ink-200">
                  Dutch heritage. <span className="font-semibold text-white">African soil.</span>
                </p>
                <p className="mt-3 max-w-sm text-sm leading-relaxed text-ink-400">
                  CBD wellness, accessories and gear for adults 18+{footprint.trading ? `, in ${plural(footprint.trading, "store")} across ${plural(footprint.provinces.length, "province")}${canBuyOnline(phase) ? " and online" : ""}.` : canBuyOnline(phase) ? ", online." : "."}
                </p>
              </div>
              <Link href={customer ? "/club" : "/club/join?next=/club"} className={buttonClass("outline-dark", "md", "mt-6 shrink-0")}>
                {customer ? "Your Rewards card" : "Join Herbal Holland Rewards"}
              </Link>
            </div>
            <div className={cn("grid grid-cols-2 gap-x-6 gap-y-8", play ? "sm:grid-cols-3" : "sm:grid-cols-4")}>
              {!play && <FooterCol title="Shop" links={[["CBD wellness", "/shop?category=wellness"], ["Accessories", "/shop?category=accessories"], ["Grow", "/shop?category=grow"], ["Apparel", "/shop?category=apparel"], ["Gift vouchers", "/gift"], [medical ? "Dispensary (patients)" : "Dispensary", "/dispensary"]]} />}
              <FooterCol title="Rewards" links={[...(customer ? [["Your card", "/club"], ["Profile", "/club/settings"]] as [string, string][] : [["Join free", "/club/join"], ["Sign in", "/club"]] as [string, string][]), ["How points work", "/learn/points"], ["Refer a friend", "/club/invite"], ...(play ? [] : [["Wishlist", "/club/wishlist"], ["Reorder reminders", "/club/reminders"]] as [string, string][])]} />
              <FooterCol title="Help" links={[["Store finder", "/stores"], ...(play ? [] : [["Track an order", "/club/orders"]] as [string, string][]), ["Learn", "/learn"], ["Responsible use", "/learn/responsible-use"], ["Contact us", `mailto:${contactEmailOf(company)}`]]} />
              {/* The corporate site (sites/herbalholland.com, on Cloudflare) */}
              <FooterCol title="Company" links={[["About us", `${SITE}/about`], ["Press", `${SITE}/press`], ["Careers", `${SITE}/careers`]]} />
            </div>
          </Container>
          <div className="border-t border-ink-850">
            <Container className="py-3">
              <ul aria-label="Legal" className="grid grid-cols-2 gap-x-6 text-sm sm:flex sm:flex-wrap sm:gap-x-8">
                {([["Membership terms", "/legal/terms"], ["Privacy notice", "/legal/privacy"], ["Returns & refunds", "/legal/returns"], ["Delivery", "/legal/delivery"], ["Referral rules", "/legal/referrals"], ["PAIA manual", `${SITE}/paia`]] as [string, string][]).map(([label, href]) => (
                  <li key={href}>
                    <Link href={href} className={FOOTER_LINK}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </Container>
          </div>
          <div className="border-t border-ink-850">
            <Container className="grid gap-6 py-8 text-xs leading-relaxed text-ink-400 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)] lg:gap-16">
              <div className="flex items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[3px] border border-ink-500 text-[0.7rem] font-bold text-ink-100">18+</span>
                <p className="max-w-prose">
                  For adults 18 and older only. Keep all products out of reach of children and pets.{" "}
                  {medical
                    ? "Licensed medicines are supplied only to registered patients with a valid SAHPRA authorisation, by an authorised dispenser."
                    : "Licensed products are sold only to adults aged 18 and older, with ID checked in store."}{" "}
                  Nothing on this site is medical advice.
                </p>
              </div>
              <div className="space-y-2">
                {footprint.provinces.length > 0 && (
                  <p>
                    <span className="font-semibold text-ink-200">Stores: </span>
                    {footprint.provinces.map((p, i) => (
                      <span key={p.code}>
                        {i > 0 && " · "}
                        {PROVINCES[p.code as ProvinceCode]} <span className="text-ink-450">({p.cities.join(", ")})</span>
                      </span>
                    ))}
                    . Every store is owned and run by Herbal Holland.
                  </p>
                )}
                <p>
                  © {new Date().getFullYear()} {legalNameOf(company)}
                  {company?.regNumber && <> · <span className="whitespace-nowrap">Reg. {company.regNumber}</span></>}
                  {company?.vatNumber && <> · <span className="whitespace-nowrap">VAT {company.vatNumber}</span></>}
                </p>
              </div>
            </Container>
          </div>
        </footer>
        </Suspense>
      </div>
      <div inert={age === "unknown" || undefined}>
        <AppTabBar bag={buy ? count : null} play={play} dispensary={!play && (await getDispensaryAccess()).allowed} />
        <AppGestures />
      </div>
      {age === "unknown" && <AgeGate />}
      {/* The Rewards worker (push only) registers once the page is idle, so the app is installable from any consumer page. */}
      <ServiceWorker src="/rewards-sw.js" scope="/" />
    </>
  );
}

const TIER_DOT: Record<string, string> = { SEED: "bg-ink-300", SPROUT: "bg-leaf-500", BLOOM: "bg-series-4", HARVEST: "bg-brand-500" };

/** A finger-sized row on phones, tighter with a mouse. */
const FOOTER_LINK = "inline-block py-3 text-ink-400 transition hover:text-white sm:py-1.5";

export function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <h2 className="mb-1 text-sm font-semibold text-ink-100 sm:mb-2">{title}</h2>
      <ul className="text-sm">
        {links.map(([label, href]) => (
          <li key={href}>
            <Link href={href} className={FOOTER_LINK}>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Full-screen 18+ confirmation over server-rendered content. Works without JavaScript. */
export function AgeGate() {
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="age-title" aria-describedby="age-desc" className="hh-app fixed inset-0 z-[100] overflow-y-auto bg-ink-950/95">
      <style>{"body{overflow:hidden}"}</style>
      <div className="flex min-h-full items-center justify-center p-4">
        <div className="w-full max-w-md animate-rise rounded-[4px] border border-ink-700 bg-ink-950 px-6 py-10 text-center sm:px-10">
          <Mark spin className="mx-auto h-24 w-24 text-brand-500" />
          <Wordmark className="mt-4 items-center text-xl text-brand-500" />
          <h2 id="age-title" className="mt-8 font-display text-3xl font-semibold text-white">
            Are you 18 or older?
          </h2>
          <p id="age-desc" className="mx-auto mt-3 max-w-xs text-sm leading-relaxed text-ink-300">
            Herbal Holland is for adults only. Please confirm your age to continue.
          </p>
          <div className="mt-8 grid gap-3">
            <form action={confirmAge}>
              <button autoFocus className={buttonClass("primary", "xl", "w-full")}>
                I&apos;m 18 or older
              </button>
            </form>
            <form action={declineAge}>
              <button className={buttonClass("outline-dark", "xl", "w-full")}>I&apos;m under 18</button>
            </form>
          </div>
          <p className="mt-6 text-xs leading-relaxed text-ink-400">
            By entering you agree to our <Link href="/legal/terms" className="underline hover:text-white">terms</Link> and{" "}
            <Link href="/legal/privacy" className="underline hover:text-white">privacy notice</Link>. We remember your answer with a cookie.
          </p>
        </div>
      </div>
    </div>
  );
}

/** Neutral page for visitors who said they're under 18: no products, no promotion. */
export function UnderAge() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-ink-950 p-6 text-center text-ink-100">
      <div className="max-w-md">
        <Mark className="mx-auto h-20 w-20 text-ink-600" />
        <h1 className="mt-8 font-display text-3xl font-semibold text-white">Sorry, this site is for adults</h1>
        <p className="mt-4 leading-relaxed text-ink-300">
          You need to be 18 or older to visit Herbal Holland. Thanks for being honest.
        </p>
        <p className="mt-8 text-sm text-ink-400">
          Looking for support or information for young people? Visit{" "}
          <a href="https://www.sadag.org" className="text-brand-400 underline" rel="noopener noreferrer">
            SADAG
          </a>{" "}
          or{" "}
          <a href="https://www.childline.org.za" className="text-brand-400 underline" rel="noopener noreferrer">
            Childline South Africa
          </a>
          .
        </p>
      </div>
    </main>
  );
}
