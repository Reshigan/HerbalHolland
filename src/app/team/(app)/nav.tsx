"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardList, Home, PackageCheck, ScanBarcode, UserRound } from "lucide-react";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/team", label: "Today", Icon: Home },
  { href: "/team/lookup", label: "Lookup", Icon: ScanBarcode },
  { href: "/team/orders", label: "Orders", Icon: PackageCheck },
  { href: "/team/count", label: "Count", Icon: ClipboardList },
  { href: "/team/me", label: "Me", Icon: UserRound },
];

/** The bottom tab bar: the current tab in orange with a bar above it (not colour alone). */
export function TeamNav() {
  const path = usePathname();
  return (
    <nav aria-label="Team app" className="fixed inset-x-0 bottom-0 z-30 border-t border-ink-850 bg-ink-950 pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto flex max-w-xl">
        {NAV.map(({ href, label, Icon }) => {
          const on = href === "/team" ? path === "/team" : path.startsWith(href);
          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={on ? "page" : undefined}
                className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium hover:text-brand-500", on ? "text-brand-500" : "text-ink-200")}
              >
                {on && <span aria-hidden className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-brand-500" />}
                <Icon className="h-5 w-5" strokeWidth={1.9} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
