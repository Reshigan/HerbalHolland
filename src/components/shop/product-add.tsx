"use client";
// The product page's own add-to-bag: the same action and fields as AddToBag (variantId, qty), set as the menu board's
// one orange button whose label names what goes in the bag. The price in the label is the price of one, so it shows
// only at quantity one; the bag works out deals on more.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { cn } from "@/lib/cn";
import { zar } from "@/lib/money";
import { useServerForm } from "@/components/ui/use-server-form";
import { addToBag, type BagState } from "@/server/shop/actions";

export function ProductAdd({ variantId, what, dest = "bag", price, disabled, bundles = [], unitGrams }: { variantId: string; what?: string | null; dest?: string; price: string; disabled?: boolean; bundles?: { qty: number; cents: number }[]; unitGrams?: number | null }) {
  const { state, submit, formAction, pending } = useServerForm<BagState>(addToBag);
  const [qty, setQty] = useState(1);
  const [toast, setToast] = useState(false);
  useEffect(() => {
    if (!state.at) return;
    setToast(true);
    const t = setTimeout(() => setToast(false), 3800);
    return () => clearTimeout(t);
  }, [state.at]);
  const bundle = bundles.find((b) => b.qty === qty);
  const n = qty > 1 ? (what ? `${qty} × ${what} ` : `${qty} `) : what ? `${what} ` : "";
  const label = `Add ${n}to ${dest}${qty === 1 ? `, ${price}` : bundle ? `, ${zar(bundle.cents)}` : ""}`;

  return (
    <form action={formAction} onSubmit={(e) => (e.preventDefault(), submit(new FormData(e.currentTarget)))} className="space-y-3">
      <input type="hidden" name="variantId" value={variantId} />
      <input type="hidden" name="qty" value={qty} />
      {bundles.length > 0 && (
        <div role="group" aria-label="Special prices" className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-2">
          {bundles.map((b) => (
            <button key={b.qty} type="button" aria-pressed={qty === b.qty} onClick={() => setQty(b.qty)} className={cn("min-h-14 rounded-[3px] border px-2 py-1.5 text-center", qty === b.qty ? "border-ink-100 bg-ink-100 text-ink-950" : "border-ink-600 text-ink-100 hover:border-ink-100")}>
              <span className="block text-[0.8125rem]">{unitGrams === 1 ? `${b.qty} g` : `Any ${b.qty}`}</span>
              <span className="menu-price block text-lg">{zar(b.cents)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-ink-300">Quantity</span>
        <div className="flex h-11 items-center border border-ink-700" role="group" aria-label="Quantity">
          <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} className="grid h-11 w-11 place-items-center text-ink-100 hover:bg-ink-850 disabled:opacity-40" disabled={qty <= 1} aria-label="One less">
            <Minus className="h-4 w-4" />
          </button>
          <output className="menu-price w-9 text-center text-lg text-ink-100" aria-live="polite">
            {qty}
          </output>
          <button type="button" onClick={() => setQty((q) => Math.min(20, q + 1))} className="grid h-11 w-11 place-items-center text-ink-100 hover:bg-ink-850" aria-label="One more">
            <Plus className="h-4 w-4" />
          </button>
        </div>
      </div>
      <button disabled={pending || disabled} className="block min-h-14 w-full rounded-[3px] bg-brand-500 px-4 py-3 text-center text-[1.1875rem] font-extrabold leading-tight text-ink-950 [font-stretch:80%] hover:bg-brand-400 disabled:opacity-50">
        {pending ? "Adding…" : label}
      </button>
      {state.error && (
        <p className="text-sm font-medium text-rose-100" role="alert">
          {state.error}
        </p>
      )}
      {toast && state.ok && (
        // In the installed app the toast sits above the tab bar (4rem) and the home indicator, at every width.
        <div role="status" className="fixed inset-x-4 bottom-4 z-[60] mx-auto flex max-w-md animate-rise items-center gap-3 rounded-[3px] border border-ink-700 bg-ink-900/95 p-3 pl-4 text-sm text-ink-100 shadow-lift backdrop-blur sm:inset-x-auto sm:right-6 sm:bottom-6 app:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] app:sm:bottom-[calc(4.75rem+env(safe-area-inset-bottom))]">
          <Check className="h-4 w-4 shrink-0 text-brand-500" strokeWidth={2.4} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{state.message}</span>
          <Link href="/cart" className="inline-flex min-h-11 shrink-0 items-center rounded-[3px] border border-ink-100 px-3 text-sm font-semibold text-ink-100 hover:bg-ink-800">
            View bag ({state.count})
          </Link>
        </div>
      )}
    </form>
  );
}
