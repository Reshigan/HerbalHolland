"use client";
// A first-run tour for the phone apps (the rep app, the Team app): a few cards over the app the first time it opens on
// this phone. Help can show it again. `name` keeps each app's "seen" mark and reopen event apart.
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/button";

export type TourStep = { readonly title: string; readonly body: string };

const key = (name: string) => `hh-${name}-tour-seen`;
const event = (name: string) => `hh-${name}-tour`;

/** Opens the tour again (the Help page's button). */
export function TourButton({ name }: { name: string }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(event(name)))} className={buttonClass("outline-dark", "lg", "w-full")}>
      Show the tour again
    </button>
  );
}

export function AppTour({ name, steps }: { name: string; steps: readonly TourStep[] }) {
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const open = () => setAt(0);
    try {
      if (!localStorage.getItem(key(name))) open();
    } catch {} // private mode: no tour, Help still has it
    window.addEventListener(event(name), open);
    return () => window.removeEventListener(event(name), open);
  }, [name]);
  if (at == null) return null;
  const close = () => {
    try {
      localStorage.setItem(key(name), "1");
    } catch {}
    setAt(null);
  };
  const step = steps[at];
  const last = at === steps.length - 1;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="tour-title" className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:items-center">
      <div className="w-full max-w-md rounded-2xl border border-ink-700 bg-ink-900 p-5">
        <p className="tnum text-xs text-ink-300">{at + 1} of {steps.length}</p>
        <h2 id="tour-title" className="mt-1 font-display text-xl font-semibold text-white">{step.title}</h2>
        <p className="mt-2 text-sm text-ink-100">{step.body}</p>
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={close} className={buttonClass("ghost-dark", "lg", "flex-1")}>{last ? "Close" : "Skip"}</button>
          {at > 0 && <button type="button" onClick={() => setAt(at - 1)} className={buttonClass("outline-dark", "lg", "flex-1")}>Back</button>}
          {!last && <button type="button" autoFocus onClick={() => setAt(at + 1)} className={buttonClass("primary", "lg", "flex-1")}>Next</button>}
        </div>
      </div>
    </div>
  );
}
