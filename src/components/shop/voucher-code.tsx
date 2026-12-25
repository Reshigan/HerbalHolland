"use client";
import { useActionState } from "react";
import { applyVoucherCode, removeVoucherCode, type VoucherState } from "@/server/shop/feature-actions";
import { slipButtonQuiet, slipInput, slipLink } from "./slip-parts";
import { inputClass } from "./ui";
import { zar } from "@/lib/money";
import { cn } from "@/lib/cn";

/**
 * The gift voucher field beside the promo code. `applied` says what the voucher will pay on this order.
 * `payAtCounter`: online payment is off, so the voucher is taken at the till when the order is collected.
 */
export function VoucherCode({ code, applied, error, payAtCounter }: { code: string | null; applied: { balanceCents: number; appliedCents: number } | null; error?: string | null; payAtCounter?: boolean }) {
  const [state, action, pending] = useActionState<VoucherState, FormData>(applyVoucherCode, {});
  if (code && applied && !error)
    return (
      <div className="flex items-center justify-between gap-3 border-t border-ink-700 py-1 text-sm">
        <span className="min-w-0">
          <span className="block truncate font-semibold text-leaf-100">Gift voucher {code}</span>
          <span className="block text-xs text-ink-300">
            {payAtCounter
              ? `Keep this code and pay with it at the counter when you collect. ${zar(applied.balanceCents)} on the voucher.`
              : `${applied.appliedCents > 0 ? `${zar(applied.appliedCents)} will come off this order` : "Applies once you continue to checkout"} · ${zar(applied.balanceCents)} on the voucher`}
          </span>
        </span>
        <form action={removeVoucherCode}>
          <button className={cn(slipLink, "h-11 shrink-0 text-sm")} aria-label={`Remove voucher ${code}`}>
            Remove
          </button>
        </form>
      </div>
    );
  return (
    <div>
      <form action={action} className="flex gap-2">
        <label htmlFor="voucher" className="sr-only">
          Gift voucher code
        </label>
        <input id="voucher" name="code" defaultValue={state.code ?? code ?? ""} placeholder="Gift voucher code" autoCapitalize="characters" autoComplete="off" className={cn(inputClass, slipInput, "h-11 min-w-0 uppercase placeholder:normal-case")} aria-invalid={!!(state.error || error)} />
        <button disabled={pending} className={slipButtonQuiet}>
          {pending ? "Checking…" : "Redeem"}
        </button>
      </form>
      {(state.error || error) && (
        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-rose-100" role="alert">
          <span>{state.error || error}</span>
          {error && code && (
            <form action={removeVoucherCode}>
              <button className={cn(slipLink, "min-h-11 shrink-0 text-rose-100")}>Remove voucher</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
