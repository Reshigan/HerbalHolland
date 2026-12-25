"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Check, ChevronDown, CreditCard, LocateFixed, MapPin, Menu, Search, ShoppingBag, Store, Tag, X } from "lucide-react";
import { choosePreferredStore, pickerStores } from "@/server/shop/actions";
import { cn } from "@/lib/cn";

export type NavItem = { href: string; label: string };
export type PickerStore = {
  code: string;
  name: string;
  suburb: string;
  city: string;
  province: string;
  lat: number | null;
  lng: number | null;
  status: string;
  open: boolean;
  openLabel: string;
  sameDay: boolean;
};

const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

/** The path a tab bar should show: the tab just tapped, ahead of the route, so the marker moves with the finger and not when the server answers. */
export function useTappedPath() {
  const path = usePathname();
  const [tap, setTap] = useState<string | null>(null);
  useEffect(() => setTap(null), [path]);
  return [tap ?? path, setTap] as const;
}

/**
 * The installed app's tab bar (display-mode standalone only; a browser tab keeps the website footer). `bag` is the
 * item count while online shopping is open (a badge on Shop), or null. Five tabs: Shop, Deals, My card, Orders, Stores.
 */
export function AppTabBar({ bag, play = false, dispensary = false }: { bag: number | null; play?: boolean; dispensary?: boolean }) {
  const [path, setTap] = useTappedPath();
  const tabs = [
    // Members who may see the dispensary land on it first; the rest of the range is one tap away from there.
    { href: dispensary ? "/dispensary" : "/shop", label: "Shop", icon: Store, also: ["/shop", "/dispensary", "/p", "/cart", "/checkout"] },
    { href: "/specials", label: "Specials", icon: Tag },
    { href: "/club", label: "My card", icon: CreditCard },
    { href: "/club/orders", label: "Orders", icon: ShoppingBag },
    { href: "/stores", label: "Stores", icon: MapPin },
  ].filter((t) => !play || t.label === "My card" || t.label === "Stores") as { href: string; label: string; icon: typeof Store; also?: string[] }[];
  // The longest matching tab wins, so /club/orders lights Orders and not My card.
  const current = tabs.filter((t) => [t.href, ...(t.also ?? [])].some((h) => isActive(path, h))).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label="App" className="fixed inset-x-0 bottom-0 z-40 hidden pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] border-t border-ink-700 bg-ink-950 pb-[env(safe-area-inset-bottom)] app:block">
      <ul className="mx-auto grid max-w-xl auto-cols-fr grid-flow-col">
        {tabs.map((t) => {
          const on = t.href === current;
          return (
            <li key={t.href}>
              <Link href={t.href} onClick={() => setTap(t.href)} aria-current={on ? "page" : undefined} className={cn(TAB, on ? TAB_ON : TAB_OFF)}>
                <t.icon className="h-[22px] w-[22px]" strokeWidth={1.6} />
                {t.label}
                {t.label === "Shop" && !!bag && <span className="tnum absolute left-1/2 top-2 ml-2.5 grid h-4 min-w-4 place-items-center rounded-[2px] border border-current bg-ink-950 px-0.5 text-[0.62rem] font-bold leading-none">{bag}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** One cell of a bottom tab bar (the installed app's, and Rewards' on a phone browser): icon over label, and on the current tab a 2px orange line on the bar's top edge. */
export const TAB = "relative flex h-16 select-none flex-col items-center justify-center gap-1.5 text-[0.7rem] font-medium transition-colors";
export const TAB_ON = "font-bold text-brand-500 before:absolute before:inset-x-0 before:-top-px before:h-0.5 before:bg-brand-500";
export const TAB_OFF = "text-ink-400 active:text-ink-200";

export function NavLinks({ items, className }: { items: NavItem[]; className?: string }) {
  const path = usePathname();
  return (
    <nav className={cn("items-center gap-1", className)} aria-label="Main">
      {items.map((i) => {
        const active = isActive(path, i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cn("relative inline-flex min-h-11 items-center rounded-[3px] px-3.5 text-[0.9rem] font-medium transition-colors", active ? "text-ink-100" : "text-ink-400 hover:text-ink-100")}
          >
            {i.label}
            {active && <span className="absolute inset-x-3.5 bottom-0 h-0.5 bg-brand-500" />}
          </Link>
        );
      })}
    </nav>
  );
}

export function MobileMenu({ items, footer }: { items: NavItem[]; footer?: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  useEffect(() => ref.current?.close(), [path]);
  return (
    <>
      <button onClick={() => ref.current?.showModal()} className="-ml-2 grid h-11 w-11 shrink-0 place-items-center rounded-[3px] text-ink-100 transition-colors hover:text-white xl:hidden" aria-label="Open menu">
        <Menu className="h-6 w-6" strokeWidth={1.6} />
      </button>
      <dialog
        ref={ref}
        aria-label="Menu"
        className="m-0 h-dvh max-h-none w-[min(22rem,88vw)] max-w-none bg-ink-950 p-0 text-ink-100 backdrop:bg-ink-950/80 open:animate-rise"
        onClick={(e) => e.target === ref.current && ref.current?.close()}
      >
        <div className="flex h-full flex-col p-5">
          <div className="mb-6 flex items-center justify-between">
            <span className="text-sm font-semibold text-ink-400">Menu</span>
            <button onClick={() => ref.current?.close()} className="grid h-11 w-11 place-items-center rounded-[3px] text-ink-300 transition-colors hover:text-white" aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
          </div>
          <nav className="flex flex-col" aria-label="Main">
            {items.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                aria-current={isActive(path, i.href) ? "page" : undefined}
                className={cn("menu-name border-b border-ink-800 py-4 text-2xl", isActive(path, i.href) ? "text-brand-500" : "text-ink-100")}
              >
                {i.label}
              </Link>
            ))}
          </nav>
          <div className="mt-auto pt-6">{footer}</div>
        </div>
      </dialog>
    </>
  );
}

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** The store finder's "Near me": asks for the device's position and lists stores nearest to it (rounded to ~100 m). */
export function NearMeButton() {
  const router = useRouter();
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locate = () => {
    if (!navigator.geolocation) return setError("Location isn't available on this device");
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        router.push(`/stores?near=${p.coords.latitude.toFixed(3)},${p.coords.longitude.toFixed(3)}`);
      },
      () => {
        setLocating(false);
        setError("We couldn't get your location, so search by suburb or city instead");
      },
      { timeout: 8000, maximumAge: 600_000 },
    );
  };
  return (
    <div className="shrink-0">
      <button type="button" onClick={locate} disabled={locating} className="flex h-12 items-center gap-2 rounded-[3px] border border-ink-600 px-4 text-sm font-semibold text-ink-100 transition-colors hover:border-ink-400 disabled:opacity-60">
        <LocateFixed className="h-4 w-4" />
        {locating ? "Locating…" : "Near me"}
      </button>
      {error && (
        <p className="mt-2 max-w-[14rem] text-xs font-medium text-rose-100" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

const OPEN_PICKER = "hh:choose-store";

/**
 * Opens the header's store picker in place (the one on screen: the pill on wide screens, the bar on phones); falls
 * back to the store finder if no picker is on the page.
 */
export function ChooseStoreButton({ className, children }: { className?: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      className={className}
      onClick={() => {
        const e = new Event(OPEN_PICKER, { cancelable: true });
        window.dispatchEvent(e);
        if (!e.defaultPrevented) router.push("/stores");
      }}
    >
      {children}
    </button>
  );
}

/** Preferred-store selector: a searchable dialog of stores (nearest first with location). */
export function StorePicker({ current, variant = "pill", className }: { current: { code: string; name: string; openLabel: string; open: boolean } | null; variant?: "pill" | "bar"; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const [q, setQ] = useState("");
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // The dialog's contents are rendered on first open (two pickers sit in the header of every page).
  const [opened, setOpened] = useState(false);
  // The list is fetched on first hover/open rather than shipped with every page (the network can be 1,000 stores).
  const [stores, setStores] = useState<PickerStore[] | null>(null);
  const loading = useRef(false);
  const load = () => {
    if (stores || loading.current) return;
    loading.current = true;
    pickerStores()
      .then(setStores)
      .catch(() => setError("We couldn't load the stores. Try again."))
      .finally(() => (loading.current = false));
  };

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const rows = (stores ?? []).filter((x) => !s || `${x.name} ${x.suburb} ${x.city} ${x.province}`.toLowerCase().includes(s));
    return here
      ? rows.map((x) => ({ ...x, km: x.lat != null && x.lng != null ? km(here, { lat: x.lat, lng: x.lng }) : null })).sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9))
      : rows.map((x) => ({ ...x, km: null as number | null }));
  }, [stores, q, here]);

  const pick = (code: string) =>
    start(async () => {
      const r = await choosePreferredStore(code);
      if ("error" in r && r.error) return setError(r.error);
      ref.current?.close();
      router.refresh();
    });

  const locate = () => {
    if (!navigator.geolocation) return setError("Location isn't available on this device");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
        setLocating(false);
      },
      () => {
        setError("We couldn't get your location, so search by suburb or city instead");
        setLocating(false);
      },
      { timeout: 8000, maximumAge: 600_000 },
    );
  };

  const open = () => {
    setError(null);
    setOpened(true);
    load();
    if (!ref.current?.open) ref.current?.showModal();
  };
  // ChooseStoreButton elsewhere on the page opens whichever picker is visible (the other is display: none).
  useEffect(() => {
    const onOpen = (e: Event) => {
      if (e.defaultPrevented || !button.current?.getClientRects().length) return;
      e.preventDefault();
      open();
    };
    window.addEventListener(OPEN_PICKER, onOpen);
    return () => window.removeEventListener(OPEN_PICKER, onOpen);
  });

  return (
    <>
      <button
        ref={button}
        onPointerEnter={load}
        onFocus={load}
        onClick={open}
        className={cn(
          variant === "pill"
            ? "flex h-11 max-w-[14rem] items-center gap-2 rounded-[3px] border border-ink-700 pl-3 pr-2.5 text-sm text-ink-200 transition-colors hover:border-ink-500 hover:text-white"
            : "flex min-h-11 w-full items-center gap-2 py-2 text-left text-[0.8rem] text-ink-300",
          className,
        )}
        aria-haspopup="dialog"
      >
        <MapPin className="h-4 w-4 shrink-0 text-ink-400" strokeWidth={1.6} />
        {current ? (
          <span className="min-w-0 truncate">
            <span className="font-semibold text-white">{current.name}</span>
            {variant === "bar" && <span className={cn("ml-2", current.open ? "text-leaf-100" : "text-ink-400")}>· {current.openLabel}</span>}
          </span>
        ) : (
          <span className="whitespace-nowrap font-medium">Choose your store</span>
        )}
        <ChevronDown className="ml-auto h-4 w-4 shrink-0 text-ink-400" />
      </button>
      <dialog
        ref={ref}
        aria-label="Choose your store"
        className="m-auto max-h-[min(40rem,90dvh)] w-[min(34rem,calc(100vw-2rem))] overflow-hidden rounded-[4px] border border-ink-600 bg-ink-950 p-0 text-ink-100 backdrop:bg-ink-950/80"
        onClick={(e) => e.target === ref.current && ref.current?.close()}
      >
        {opened && (
        <div className="flex max-h-[min(40rem,90dvh)] flex-col">
          <div className="border-b border-ink-800 p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="menu-name text-2xl text-ink-100">Choose your store</h2>
                <p className="mt-1 text-sm text-ink-400">We&apos;ll show what&apos;s in stock there and use it for click &amp; collect.</p>
              </div>
              <button onClick={() => ref.current?.close()} className="grid h-11 w-11 shrink-0 place-items-center rounded-[3px] text-ink-300 transition-colors hover:text-white" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 flex gap-2">
              <label className="relative flex-1">
                <span className="sr-only">Search stores</span>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Suburb or city"
                  className="h-11 w-full rounded-[3px] border border-ink-700 bg-ink-950 pl-10 pr-4 text-base text-ink-100 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                />
              </label>
              <button onClick={locate} disabled={locating} aria-label={locating ? "Locating…" : "Near me"} className="flex h-11 shrink-0 items-center gap-2 rounded-[3px] border border-ink-600 px-4 text-sm font-semibold text-ink-100 transition-colors hover:border-ink-400 disabled:opacity-60">
                <LocateFixed className="h-4 w-4" />
                <span className="hidden sm:inline">{locating ? "Locating…" : "Near me"}</span>
              </button>
            </div>
            {error && <p className="mt-2 text-xs font-medium text-rose-100" role="alert">{error}</p>}
          </div>
          <ul className="flex-1 divide-y divide-ink-800 overflow-y-auto px-5" aria-busy={pending}>
            {list.map((s) => {
              const soon = s.status !== "ACTIVE";
              const selected = current?.code === s.code;
              return (
                <li key={s.code}>
                  <button
                    disabled={soon || pending}
                    onClick={() => pick(s.code)}
                    className={cn("group flex min-h-14 w-full items-center gap-3 py-3 text-left", soon && "cursor-not-allowed opacity-60")}
                  >
                    <span className="grid h-5 w-5 shrink-0 place-items-center text-ink-100">{selected && <Check className="h-4 w-4" strokeWidth={2.4} />}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-ink-100 group-hover:underline">{s.name}</span>
                      <span className="block truncate text-xs text-ink-400">
                        {s.suburb}, {s.city}
                        {s.km != null && ` · ${s.km < 10 ? s.km.toFixed(1) : Math.round(s.km)} km`}
                      </span>
                    </span>
                    <span className={cn("shrink-0 text-right text-xs", soon ? "text-amber-100" : s.open ? "text-leaf-100" : "text-ink-400")}>{soon ? "Opening soon" : s.openLabel}</span>
                  </button>
                </li>
              );
            })}
            {!stores && <li className="px-4 py-10 text-center text-sm text-ink-400">Loading stores…</li>}
            {stores && !list.length && <li className="px-4 py-10 text-center text-sm text-ink-400">No stores match “{q}”.</li>}
          </ul>
        </div>
        )}
      </dialog>
    </>
  );
}
