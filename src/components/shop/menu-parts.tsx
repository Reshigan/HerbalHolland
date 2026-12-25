// Parts of the price list ("menu board") that the shop and the dispensary share: the category tabs and the tier line.
import Link from "next/link";
import { cn } from "@/lib/cn";

export type MenuTab = { key: string; href: string; label: React.ReactNode; active?: boolean; count?: number };

/**
 * A row of links to choose from. The default is the menu's segmented control (the chosen one filled, one outline round
 * the rest); `quiet` is a plain text row for a second choice under it. Either scrolls sideways when it runs out of room.
 */
export function MenuTabs({ label, items, quiet = false, className }: { label: string; items: MenuTab[]; quiet?: boolean; className?: string }) {
  return (
    <nav aria-label={label} className={cn("scrollbar-none flex overflow-x-auto", quiet ? "gap-x-5" : "border border-ink-100", className)}>
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          scroll={false}
          aria-current={t.active ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap",
            quiet
              ? cn("text-sm", t.active ? "font-bold text-ink-100 underline decoration-2 underline-offset-8" : "text-ink-300 hover:text-ink-100")
              : cn("flex-1 px-4 text-[0.9375rem] [font-stretch:85%]", t.active ? "bg-ink-100 font-extrabold text-ink-950" : "font-medium text-ink-100 hover:bg-ink-900"),
          )}
        >
          {t.label}
          {t.count != null && <span className={cn("tnum text-xs font-normal", t.active && !quiet ? "text-ink-700" : "text-ink-400")}>{t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/**
 * One line under the tabs when the list shows the member's own tier price (a card's price note reads "<Tier> price").
 * Nothing when no item on the page carries one: guests, medical mode, a page of deals.
 */
export function MenuTierNote({ items, className }: { items: { wasCents: number | null; priceNote: string | null; deal: { name: string } | null }[]; className?: string }) {
  const note = items.find((i) => i.wasCents != null && i.priceNote !== i.deal?.name && i.priceNote?.endsWith(" price"))?.priceNote;
  if (!note) return null;
  return (
    <p className={cn("text-xs text-ink-400", className)}>
      Prices in <span className="font-bold text-brand-500">orange</span> are your {note}. Deals stay as marked.
    </p>
  );
}
