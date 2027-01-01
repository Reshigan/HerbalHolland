"use client";
// The sticky buy bar on phones: slides up once the buy box has scrolled off the top, and adds the chosen variant
// (quantity one) to the bag. Hidden and inert until then, so it never doubles the page's own "Add to bag".
import Link from "next/link";
import { useEffect, useState } from "react";
import { addToBag, type BagState } from "@/server/shop/actions";
import { zar } from "@/lib/money";
import { useServerForm } from "@/components/ui/use-server-form";
import { cn } from "@/lib/cn";

export function BuyBar({ variantId, name, priceCents, wasCents, note, anchor = "buy-box" }: { variantId: string; name: string; priceCents: number; wasCents?: number | null; note?: string | null; anchor?: string }) {
  const [show, setShow] = useState(false);
  const { state, submit, formAction, pending } = useServerForm<BagState>(addToBag);
  useEffect(() => {
    const el = document.getElementById(anchor);
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setShow(!e.isIntersecting && e.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [anchor]);
  return (
    <>
    {/* In the installed app the bar sits on the tab bar, so the page ends one bar-height lower. */}
    <div aria-hidden className="hidden h-[4.5rem] app:block lg:hidden" />
    <form
      action={formAction} onSubmit={(e) => (e.preventDefault(), submit(new FormData(e.currentTarget)))}
      aria-hidden={!show}
      inert={!show}
      className={cn(
        "hh-buybar fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-ink-700 bg-ink-950/95 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur app:bottom-[calc(4rem+env(safe-area-inset-bottom))] app:z-30 app:pb-3 lg:hidden",
        show ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-full opacity-0",
      )}
    >
      <input type="hidden" name="variantId" value={variantId} />
      <input type="hidden" name="qty" value={1} />
      <div className="min-w-0 flex-1">
        <div className="menu-name truncate text-base text-ink-100">{name}</div>
        <div className="flex items-baseline gap-2 text-xs text-ink-400">
          <span className="menu-price text-base text-ink-100">{zar(priceCents)}</span>
          {wasCents != null && wasCents > priceCents && <s className="tnum">{zar(wasCents)}</s>}
          {note && <span className="truncate">{note}</span>}
        </div>
      </div>
      {state.ok ? (
        <Link href="/cart" className="inline-flex h-12 shrink-0 items-center rounded-[3px] border border-ink-100 px-5 text-base font-extrabold text-ink-100 [font-stretch:80%]">
          View bag{state.count ? ` (${state.count})` : ""}
        </Link>
      ) : (
        <button disabled={pending} aria-label={`Add ${name} to bag for ${zar(priceCents)}`} className="inline-flex h-12 shrink-0 items-center rounded-[3px] bg-brand-500 px-6 text-base font-extrabold text-ink-950 [font-stretch:80%] hover:bg-brand-400 disabled:opacity-60">
          {pending ? "Adding…" : "Add"}
        </button>
      )}
      {state.error && <span className="absolute inset-x-0 bottom-full bg-ink-800 px-4 py-2 text-sm text-rose-100" role="alert">{state.error}</span>}
    </form>
    </>
  );
}
