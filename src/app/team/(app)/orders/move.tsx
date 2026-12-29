"use client";
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { moveOrder, type TeamResult } from "../../actions";

/** Start packing / ready for collection: the server action, its answer underneath (errors stay; the list refreshes). */
export function MoveButton({ kind, id, to, label, disabled, hint }: { kind: "online" | "trade"; id: string; to: "PICKING" | "READY"; label: string; disabled?: boolean; hint?: string }) {
  const [state, setState] = useState<TeamResult>({});
  const [pending, start] = useTransition();
  return (
    <div className="mt-3">
      <button
        type="button"
        disabled={disabled || pending}
        onClick={() => start(async () => setState(await moveOrder(kind, id, to)))}
        className={buttonClass(to === "READY" ? "primary" : "outline-dark", "lg", "w-full")}
      >
        {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {label}
      </button>
      {hint && <p className="mt-2 text-xs text-ink-300">{hint}</p>}
      {(state.error || state.ok) && (
        <p role={state.error ? "alert" : "status"} className={`mt-2 rounded-xl border px-3 py-2 text-sm text-ink-50 ${state.error ? "border-rose-500" : "border-leaf-500"}`}>
          {state.error ?? state.ok}
        </p>
      )}
    </div>
  );
}
