"use client";
// Which notifications this person gets: a switch per category, saved at once (optimistic, put back if it fails).
import { useState, useTransition } from "react";
import { TEAM_CATEGORIES, TEAM_CATEGORY_INFO, type TeamCategory } from "@/lib/team";
import { cn } from "@/lib/cn";
import { setTeamNotify } from "../../actions";

export function NotifyToggles({ off }: { off: TeamCategory[] }) {
  const [state, setState] = useState(() => new Set(off));
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const flip = (c: TeamCategory) => {
    const on = state.has(c); // switched off now, so this turns it on
    const next = new Set(state);
    if (on) next.delete(c);
    else next.add(c);
    setState(next);
    setError(null);
    start(async () => {
      const r = await setTeamNotify(c, on);
      if (r.error) (setState(state), setError(r.error));
    });
  };
  return (
    <>
      <ul className="divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
        {TEAM_CATEGORIES.map((c) => {
          const on = !state.has(c);
          return (
            <li key={c}>
              <button type="button" role="switch" aria-checked={on} onClick={() => flip(c)} className="flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left" data-testid={`notify-${c}`}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-white">{TEAM_CATEGORY_INFO[c].label}</span>
                  <span className="block text-xs text-ink-300">{TEAM_CATEGORY_INFO[c].hint}</span>
                </span>
                <span className="sr-only">{on ? "On" : "Off"}</span>
                <span aria-hidden className={cn("relative h-7 w-12 shrink-0 rounded-full transition", on ? "bg-brand-500" : "bg-ink-700")}>
                  <span className={cn("absolute top-1 h-5 w-5 rounded-full bg-white transition-all", on ? "left-6" : "left-1")} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="mt-2 rounded-xl border border-rose-500 px-3 py-2 text-sm text-ink-50">{error}</p>}
    </>
  );
}
