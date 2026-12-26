"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { ChartColumn, Check, Copy, CreditCard, History, Image as ImageIcon, Inbox, LifeBuoy, MessageCircle, Package, Receipt, Share2, Store, Users } from "lucide-react";
import { TAB, TAB_OFF, TAB_ON, useTappedPath } from "./nav-client";
import { copyText, whatsappUrl } from "./share";
import { cn } from "@/lib/cn";

const TABS = [
  // First, so the shop is one tap from every Rewards page (it was only in the menu). Members who may see the dispensary land on it, as on the app's own bar.
  { href: "/shop", label: "Shop", icon: Store },
  { href: "/club", label: "Card", icon: CreditCard },
  { href: "/club/inbox", label: "Inbox", icon: Inbox },
  { href: "/club/orders", label: "Orders", icon: Package },
  { href: "/club/points", label: "Points", icon: History },
  { href: "/club/invoices", label: "Purchases", icon: Receipt },
  { href: "/club/support", label: "Help", icon: LifeBuoy },
];
// Links only: /insights asks for a staff sign-in of its own.
const OWNER_TABS = [
  { href: "/insights/sales", label: "Sales", icon: ChartColumn },
  { href: "/insights/members", label: "Members", icon: Users },
];

/**
 * Rewards section nav: tabs on larger screens, an app-style bottom bar on phones. Seven tabs don't fit below lg, and
 * the owner's two would sit past the scroll edge, so there they get a row of their own. On larger screens one underline
 * slides between the tabs (a 1px bar, moved and stretched with a transform only); until it has been measured, and
 * without html.motion, each tab underlines itself.
 */
export function ClubNav({ owner = false, play = false, dispensary = false, unread = 0 }: { owner?: boolean; play?: boolean; dispensary?: boolean; unread?: number }) {
  // The Play build has no shop and no online orders (src/proxy.ts closes both there).
  const tabs = (play ? TABS.filter((t) => t.href !== "/club/orders" && t.href !== "/shop") : TABS).map((t) => (t.href === "/shop" && dispensary ? { ...t, href: "/dispensary" } : t));
  const [path, setTap] = useTappedPath();
  const bar = useRef<HTMLElement>(null);
  const [slide, setSlide] = useState<string | null>(null);
  const hidden = path.startsWith("/club/join");
  useLayoutEffect(() => {
    const nav = bar.current;
    if (hidden || !nav) return;
    const motion = document.documentElement.classList.contains("motion");
    // Tabs share the row on phones, so a rotation moves them: the underline follows, and a narrow phone scrolls the tab into view.
    const place = () => {
      const on = nav.querySelector<HTMLElement>("a[aria-current]");
      if (on) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2;
      if (motion) setSlide(on ? `translateX(${on.offsetLeft}px) scaleX(${on.offsetWidth})` : null);
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(nav);
    return () => watch.disconnect();
  }, [path, hidden]);
  if (hidden) return null;
  // Pages without a tab of their own (Profile, Vouchers, Addresses) light Card, which is the way back.
  const active = (href: string) => (href === "/club" ? ![...tabs, ...OWNER_TABS].some((t) => t.href !== "/club" && path.startsWith(t.href)) : path.startsWith(href));
  return (
    <>
      <nav ref={bar} aria-label="Rewards" data-slide={slide ? "" : undefined} className="scrollbar-none group/nav relative -mx-4 hidden gap-0 overflow-x-auto border-b border-ink-800 px-4 app:flex sm:mx-0 sm:flex sm:gap-1 sm:px-0">
        {/* No Shop here: this row shows in the app and on wide screens, where the app bar or the header already has it. */}
        {(owner ? [...tabs, ...OWNER_TABS] : tabs).filter((t) => t.icon !== Store).map((t) => (
          <Link key={t.href} href={t.href} onClick={() => setTap(t.href)} aria-current={active(t.href) ? "page" : undefined} className={cn("relative flex min-h-11 flex-1 shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap border-b-2 px-1.5 py-3 text-[0.8rem] font-medium transition-colors active:text-white sm:flex-none sm:justify-start sm:px-4 sm:text-sm", OWNER_TABS.includes(t) && "max-lg:hidden", active(t.href) ? "border-brand-500 font-semibold text-ink-100 group-data-[slide]/nav:border-transparent" : "border-transparent text-ink-400 hover:text-ink-100")}>
            {t.label}
            {t.href === "/club/inbox" && unread > 0 && <span className="tnum grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-[2px] border border-ink-400 px-0.5 text-[0.68rem] font-bold leading-none text-ink-100" aria-label={`${unread} unread`}>{unread}</span>}
          </Link>
        ))}
        {slide && <span aria-hidden className="pointer-events-none absolute bottom-0 left-0 h-0.5 w-px origin-left bg-brand-500 transition-transform duration-[var(--dur)] ease-[var(--ease-out-expo)] motion-reduce:transition-none" style={{ transform: slide }} />}
      </nav>
      <nav aria-label="Rewards" className="fixed inset-x-0 bottom-0 z-40 pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] border-t border-ink-700 bg-ink-950 pb-[env(safe-area-inset-bottom)] app:hidden sm:hidden">
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((t) => (
            <li key={t.href}>
              <Link href={t.href} onClick={() => setTap(t.href)} aria-current={active(t.href) ? "page" : undefined} className={cn(TAB, active(t.href) ? TAB_ON : TAB_OFF)}>
                <span className="relative">
                  <t.icon className="h-[22px] w-[22px]" strokeWidth={1.6} />
                  {t.href === "/club/inbox" && unread > 0 && <span aria-label={`${unread} unread`} className="absolute -right-1.5 -top-1 h-2 w-2 bg-ink-100 ring-2 ring-ink-950" />}
                </span>
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {owner && (
        <div className="mt-4 grid grid-cols-2 gap-2 lg:hidden">
          {OWNER_TABS.map((t) => (
            <Link key={t.href} href={t.href} className="flex h-12 items-center justify-center gap-2 rounded-[3px] border border-ink-600 text-sm font-semibold text-ink-100 transition-colors hover:border-ink-400">
              <t.icon className="h-4 w-4 text-ink-400" aria-hidden /> {t.label}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

/** Invite link: the link itself with copy, the phone's share sheet where there is one, and WhatsApp. */
/** Shares the 9:16 Status card as a file where the phone allows it (straight into WhatsApp Status), else opens it to save. */
async function shareStatus(src: string, text: string, url: string) {
  const type = "image/png";
  // Checked before any await: a browser that can't share files opens the card inside the click, past popup blockers.
  if (!navigator.canShare?.({ files: [new File([], "card.png", { type })] })) return void window.open(src, "_blank", "noopener");
  try {
    const blob = await (await fetch(src)).blob();
    await navigator.share({ files: [new File([blob], "herbal-holland-rewards.png", { type })], text: `${text} ${url}` });
  } catch (e) {
    if ((e as Error).name !== "AbortError") window.location.assign(src);
  }
}

export function ShareLink({ url, text, shareLabel = "Share your invite", status }: { url: string; text: string; shareLabel?: string; status?: string }) {
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const [sharing, setSharing] = useState(false); // the card takes a moment to fetch: the button says so
  useEffect(() => setCanShare(typeof navigator !== "undefined" && "share" in navigator), []);
  const copy = async () => {
    if (!(await copyText(url))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };
  return (
    <div>
      <div className="flex items-center gap-2 rounded-[3px] border border-ink-700 bg-ink-950 p-1 pl-4">
        <span className="min-w-0 flex-1 truncate font-mono text-sm text-ink-200">{url.replace(/^https?:\/\//, "")}</span>
        <button type="button" onClick={copy} className="flex h-11 shrink-0 items-center gap-1.5 rounded-[2px] border-l border-ink-700 px-3 text-sm font-semibold text-ink-100 transition-colors hover:text-white" aria-live="polite">
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {canShare && (
          <button type="button" onClick={() => navigator.share({ title: "Herbal Holland Rewards", text, url }).catch(() => undefined)} className="flex h-11 items-center gap-2 rounded-[3px] bg-brand-500 px-5 text-sm font-bold text-ink-950 transition-colors hover:bg-brand-400">
            <Share2 className="h-4 w-4" /> {shareLabel}
          </button>
        )}
        <a href={whatsappUrl(text, url)} target="_blank" rel="noopener noreferrer" className="flex h-11 items-center gap-2 rounded-[3px] border border-ink-600 px-5 text-sm font-semibold text-ink-100 transition-colors hover:border-ink-400">
          <MessageCircle className="h-4 w-4" /> WhatsApp
        </a>
        {status && (
          <button type="button" disabled={sharing} onClick={() => (setSharing(true), shareStatus(status, text, url).finally(() => setSharing(false)))} className="flex h-11 items-center gap-2 rounded-[3px] border border-ink-600 px-5 text-sm font-semibold text-ink-100 transition-colors hover:border-ink-400 disabled:opacity-60">
            <ImageIcon className="h-4 w-4" /> {sharing ? "Opening…" : "Status card"}
          </button>
        )}
      </div>
    </div>
  );
}

type Channel = "WHATSAPP" | "SMS" | "EMAIL" | "PUSH";
export function ConsentToggles({ channels, action }: { channels: { key: Channel; label: string; on: boolean; note: string; disabled?: string }[]; action: (channel: Channel, granted: boolean) => Promise<{ error?: string } | void> }) {
  const [state, setState] = useState(() => Object.fromEntries(channels.map((c) => [c.key, c.on])) as Record<Channel, boolean>);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div>
      <ul className="divide-y divide-ink-800">
        {channels.map((c) => {
          const on = state[c.key];
          return (
            <li key={c.key} className="flex items-center justify-between gap-4 py-3.5">
              <div className="min-w-0">
                <div className="font-medium text-white">{c.label}</div>
                <div className="text-xs text-ink-400">{c.disabled ?? c.note}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={`${c.label} marketing messages`}
                disabled={pending || !!c.disabled}
                onClick={() =>
                  start(async () => {
                    setError(null);
                    setState((s) => ({ ...s, [c.key]: !on }));
                    const r = await action(c.key, !on);
                    if (r && "error" in r && r.error) {
                      setState((s) => ({ ...s, [c.key]: on }));
                      setError(r.error);
                    }
                  })
                }
                className={cn("relative h-7 w-12 shrink-0 rounded-full transition after:absolute after:-inset-2 disabled:opacity-40", on ? "bg-brand-500" : "bg-ink-700")}
              >
                <span className={cn("absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-[left]", on ? "left-6" : "left-1")} />
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p className="mt-2 text-sm text-rose-100" role="alert">{error}</p>}
    </div>
  );
}

/** Sign-out submit button that first deletes the offline member card (/club/card, saved by /rewards-sw.js). */
export function SignOutButton({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button className={className} onClick={() => void globalThis.caches?.delete("hh-card")}>
      {children}
    </button>
  );
}
