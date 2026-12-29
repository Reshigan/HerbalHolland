// The rep app: a sales rep's day on their phone. Visits (with the phone's location at check-in), what each shop needs,
// trade orders and their invoices, and the rep's sales against targets. Dark, one hand, large targets.
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { CalendarCheck, CircleHelp, LogOut, ReceiptText, Store } from "lucide-react";
import { Mark } from "@/components/brand/logo";
import { requireRep } from "@/server/trade/visits";
import { Tour } from "./tour";

export const metadata: Metadata = { title: { default: "Herbal Holland Trade rep", template: "%s · Trade rep" }, robots: { index: false, follow: false },
  manifest: "/rep/manifest.webmanifest",
  appleWebApp: { capable: true, title: "HH Trade", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#0c0a09" };

const NAV = [
  { href: "/rep", label: "Today", Icon: CalendarCheck },
  { href: "/rep/customers", label: "Customers", Icon: Store },
  { href: "/rep/orders", label: "Orders", Icon: ReceiptText },
  { href: "/rep/help", label: "Help", Icon: CircleHelp },
];

export default async function RepLayout({ children }: { children: React.ReactNode }) {
  const user = await requireRep();
  return (
    <div className="flex min-h-dvh flex-col bg-ink-950 text-ink-100">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink-850 bg-ink-950 px-4">
        <Mark className="h-8 w-8 text-brand-500" />
        <p className="min-w-0 flex-1 truncate font-display text-base font-semibold text-white">{user.name}</p>
        <form action="/logout?rep" method="post">
          <button className="flex h-11 w-11 items-center justify-center rounded-full text-ink-300 hover:bg-ink-850" aria-label="Sign out">
            <LogOut className="h-5 w-5" strokeWidth={1.9} aria-hidden />
          </button>
        </form>
      </header>
      <Tour />
      <main id="main" className="mx-auto w-full max-w-xl flex-1 px-4 pb-28 pt-5">{children}</main>
      <nav aria-label="Rep app" className="fixed inset-x-0 bottom-0 z-30 border-t border-ink-850 bg-ink-950 pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto flex max-w-xl">
          {NAV.map(({ href, label, Icon }) => (
            <li key={href} className="flex-1">
              <Link href={href} className="flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium text-ink-200 hover:text-brand-500">
                <Icon className="h-5 w-5" strokeWidth={1.9} aria-hidden />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
