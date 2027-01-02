"use client";
import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity, ArrowLeftRight, BadgePercent, Banknote, Bell, BookOpen, Boxes, Briefcase, Building2, CalendarCheck, CalendarDays, ChartColumn, Circle, ClipboardCheck, Crown, FileSpreadsheet, FileText, FlaskConical, Gift, History, Landmark,
  HandCoins, Handshake, Layers, LayoutDashboard, LifeBuoy, ListTree, Megaphone, Menu, MessageSquare, Nfc, NotebookPen, Package, PackageCheck, Percent, PiggyBank, Receipt, Rocket, Scale, Settings, ShieldAlert, ShieldCheck, ShoppingBag, Sparkles, Target,
  Repeat, Star, Stethoscope, Store, Tag, Tags,
  Truck, Tv, Undo2, Users, UsersRound, Wallet, Warehouse, X, type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { switchStorePath } from "@/lib/admin-ui";
import type { NavGroup } from "./nav-config";
import { NAVIGATE_EVENT } from "./nav-progress";

// Explicit map (not `import *`) so the client bundle carries only the icons the nav uses.
const ICONS: Record<string, LucideIcon> = {
  Activity, ArrowLeftRight, BadgePercent, Banknote, Bell, BookOpen, Boxes, Briefcase, Building2, CalendarCheck, CalendarDays, ChartColumn, ClipboardCheck, Crown, FileSpreadsheet, FileText, FlaskConical, Gift, History, Landmark,
  HandCoins, Handshake, Layers, LayoutDashboard, LifeBuoy, ListTree, Megaphone, MessageSquare, Nfc, NotebookPen, Package, PackageCheck, Percent, PiggyBank, Receipt, Rocket, Scale, Settings, ShieldAlert, ShieldCheck, ShoppingBag, Sparkles, Target,
  Repeat, Star, Stethoscope, Store, Tag, Tags,
  Truck, Tv, Undo2, Users, UsersRound, Wallet, Warehouse,
};

function Icon({ name, className }: { name: string; className?: string }) {
  const C = ICONS[name] ?? Circle;
  return <C className={className} strokeWidth={1.9} />;
}

/** A dot on the link just tapped, until its page arrives. Always in the layout, so nothing shifts; the short delay keeps fast pages quiet. */
function LinkPending() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={cn("ml-auto h-2 w-2 shrink-0 rounded-full bg-current transition-opacity", pending ? "animate-pulse opacity-100 delay-100 motion-reduce:animate-none" : "opacity-0")}
    />
  );
}

export function SideNav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  const ref = useRef<HTMLElement>(null);
  // The most specific match wins (Supplier invoices, not Finance, on /finance/supplier-invoices).
  const activeHref = groups
    .flatMap((g) => g.items)
    .filter((i) => (i.exact ? path === i.href : path === i.href || path.startsWith(`${i.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  // Keep the current section in view in a long sidebar.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ block: "nearest" });
  }, [activeHref]);
  return (
    <nav ref={ref} className="space-y-4" aria-label="Sections">
      {groups.map((g, gi) => {
        const list = (
          <ul className="space-y-0.5">
            {g.items.map((i) => {
              const active = i.href === activeHref;
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    prefetch={false} // these pages are dynamic with no loading.tsx, so a prefetch renders nothing yet costs the Worker one request per link
                    aria-current={active ? "page" : undefined}
                    {...(i.external && { target: "_blank", rel: "noopener" })}
                    className={cn(
                      "group flex items-center gap-3 rounded-xl px-3 py-1.5 max-lg:min-h-11 text-[0.84rem] font-medium transition-colors",
                      active ? "bg-brand-500 text-ink-950" : "text-ink-300 hover:bg-ink-850 hover:text-white",
                    )}
                  >
                    <Icon name={i.icon} className={cn("h-[18px] w-[18px]", active ? "text-ink-950" : "text-ink-400 group-hover:text-brand-400")} />
                    {i.label}
                    <LinkPending />
                  </Link>
                </li>
              );
            })}
          </ul>
        );
        // "More" holds the screens people rarely need: folded away unless one of them is open.
        if (g.title === "More")
          return (
            <details key={gi} open={g.items.some((i) => i.href === activeHref)} className="group/more">
              <summary className="eyebrow mb-1.5 flex min-h-11 cursor-pointer list-none items-center justify-between rounded-xl px-3 text-[0.62rem] text-ink-450 hover:text-ink-200">
                More
                <span aria-hidden className="transition-transform group-open/more:rotate-90">›</span>
              </summary>
              {list}
            </details>
          );
        return (
          <div key={gi}>
            {g.title && <div className="eyebrow mb-1.5 px-3 text-[0.62rem] text-ink-450">{g.title}</div>}
            {list}
          </div>
        );
      })}
    </nav>
  );
}

/** Jumps between stores while keeping the current section (e.g. /store/PTA01/inventory → /store/PTA02/inventory). */
export function StoreSwitcher({ current, stores }: { current: string; stores: { code: string; name: string }[] }) {
  const router = useRouter();
  const path = usePathname();
  if (stores.length < 2) return null;
  return (
    <select
      aria-label="Switch store"
      value={current}
      onChange={(e) => {
        window.dispatchEvent(new Event(NAVIGATE_EVENT));
        router.push(switchStorePath(path, window.location.search, e.target.value));
      }}
      className="h-11 w-full cursor-pointer lg:h-9 rounded-xl border border-ink-700 bg-ink-900 px-3 text-sm font-medium text-ink-100 focus:border-brand-500 focus:outline-none"
    >
      {stores.map((s) => (
        <option key={s.code} value={s.code}>
          {s.name} · {s.code}
        </option>
      ))}
    </select>
  );
}

/** Mobile drawer toggle for the sidebar. */
export function MobileNav({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  useEffect(() => setOpen(false), [path]);
  return (
    <>
      <button onClick={() => setOpen(true)} className="grid h-11 w-11 place-items-center rounded-xl text-ink-200 hover:bg-ink-800 lg:hidden" aria-label="Open menu">
        <Menu className="h-5 w-5" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink-950/70" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 overflow-y-auto hh-metal p-4 shadow-lift">
            <button onClick={() => setOpen(false)} className="mb-3 ml-auto grid h-11 w-11 place-items-center rounded-xl text-ink-300 hover:bg-ink-800" aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            {children}
          </div>
        </div>
      )}
    </>
  );
}
