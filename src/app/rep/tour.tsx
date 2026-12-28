"use client";
// The first-run tour: a few cards over the app the first time a rep opens it on this phone. Help can show it again.
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { REP_TOUR } from "@/lib/rep-help";

const KEY = "hh-rep-tour-seen";
const EVENT = "hh-rep-tour";

/** Opens the tour again (the Help page's button). */
export function TourButton() {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(EVENT))} className={buttonClass("outline-dark", "lg", "w-full")}>
      Show the tour again
    </button>
  );
}

export function Tour() {
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const open = () => setAt(0);
    try {
      if (!localStorage.getItem(KEY)) open();
    } catch {} // private mode: no tour, Help still has it
    window.addEventListener(EVENT, open);
    return () => window.removeEventListener(EVENT, open);
  }, []);
  if (at == null) return null;
  const close = () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
    setAt(null);
  };
  const step = REP_TOUR[at];
  const last = at === REP_TOUR.length - 1;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="tour-title" className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:items-center">
      <div className="w-full max-w-md rounded-2xl border border-ink-700 bg-ink-900 p-5">
        <p className="tnum text-xs text-ink-300">{at + 1} of {REP_TOUR.length}</p>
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
