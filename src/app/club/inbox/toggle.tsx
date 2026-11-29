"use client";
import { useOptimistic, useTransition } from "react";
import { setInboxKind } from "./actions";

export function InboxToggle({ kind, label, on }: { kind: string; label: string; on: boolean }) {
  const [state, setState] = useOptimistic(on);
  const [, start] = useTransition();
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-sm text-ink-200">
      {label}
      <input
        type="checkbox"
        role="switch"
        checked={state}
        onChange={(e) => {
          const next = e.target.checked;
          start(async () => {
            setState(next);
            await setInboxKind(kind, next);
          });
        }}
        className="h-5 w-9 cursor-pointer accent-brand-500"
      />
    </label>
  );
}
