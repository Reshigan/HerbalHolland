"use client";
import { useActionState } from "react";
import { applyPromoCode, removePromoCode, type PromoState } from "@/server/shop/actions";
import { slipButtonQuiet, slipInput, slipLink } from "./slip-parts";
import { inputClass } from "./ui";
import { cn } from "@/lib/cn";

export function PromoCode({ code, error }: { code: string | null; error?: string | null }) {
  const [state, action, pending] = useActionState<PromoState, FormData>(applyPromoCode, {});
  if (code && !error)
    return (
      <div className="flex items-center justify-between gap-3 border-t border-ink-700 py-1 text-sm">
        <span className="font-semibold text-leaf-100">{code} applied</span>
        <form action={removePromoCode}>
          <button className={cn(slipLink, "h-11 shrink-0 text-sm")} aria-label={`Remove code ${code}`}>
            Remove
          </button>
        </form>
      </div>
    );
  return (
    <div>
      <form action={action} className="flex gap-2">
        <label htmlFor="promo" className="sr-only">
          Promo code
        </label>
        <input id="promo" name="code" defaultValue={state.code ?? code ?? ""} placeholder="Promo code" autoCapitalize="characters" autoComplete="off" className={cn(inputClass, slipInput, "h-11 min-w-0 uppercase placeholder:normal-case")} aria-invalid={!!(state.error || error)} />
        <button disabled={pending} className={slipButtonQuiet}>
          {pending ? "Checking…" : "Apply"}
        </button>
      </form>
      {(state.error || error) && (
        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-rose-100" role="alert">
          <span>{state.error || error}</span>
          {error && code && (
            <form action={removePromoCode}>
              <button className={cn(slipLink, "min-h-11 shrink-0 text-rose-100")}>Remove code</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
