"use client";
// Native gestures for the installed app (display-mode standalone only; a browser tab keeps the browser's own):
// - Pull to refresh. The app turns off overscroll, so without this there is no way to reload a screen. Pulling down
//   from the top re-renders the page on the server (router.refresh), keeping scroll and client state.
// - Tapping the tab you are already on scrolls back to the top, as iOS and Android apps do.
// - Swipe back from the left edge (iPhone and iPad only: an installed web app there has no back gesture; Android has
//   the system one).
// - Page direction: <html data-nav> is "push" after a link, "tab" after a tab-bar link and "back" after going back, so
//   globals.css slides the new page in from the right, fades it, or slides it in from the left.
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, RotateCw } from "lucide-react";
import { cn } from "@/lib/cn";

const TRIGGER = 72; // px of pull (after damping) that refreshes on release
const MAX = 110;
const EDGE = 24; // px from the left edge where a back swipe may start
const BACK = 80; // px of horizontal drag that goes back on release
const TABS = 'nav[aria-label="App"] a, nav[aria-label="Rewards"] a, [role="tablist"] a';

export function AppGestures() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [swipe, setSwipe] = useState(0);
  const [pending, start] = useTransition();
  const from = useRef<number | null>(null);

  useEffect(() => {
    if (!matchMedia("(display-mode: standalone)").matches) return;
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    let dy = 0;
    let edge: { x: number; y: number } | null = null;
    let dx = 0;
    const down = (e: TouchEvent) => {
      const t = e.target as Element;
      const p = e.touches[0];
      edge = ios && e.touches.length === 1 && p.clientX < EDGE && history.length > 1 && !t.closest("dialog") ? { x: p.clientX, y: p.clientY } : null;
      // Only a pull from the very top of the page, never inside a sheet, menu or something that scrolls itself.
      from.current = !edge && window.scrollY <= 0 && e.touches.length === 1 && !t.closest("dialog, [data-no-pull], input, textarea, select") ? p.clientY : null;
      dy = dx = 0;
    };
    const move = (e: TouchEvent) => {
      if (edge) {
        const p = e.touches[0];
        // A mostly vertical drag is a scroll, not a back swipe.
        if (Math.abs(p.clientY - edge.y) > Math.max(30, p.clientX - edge.x)) return setSwipe((dx = 0)), void (edge = null);
        const next = Math.max(0, p.clientX - edge.x);
        if (dx < BACK && next >= BACK) navigator.vibrate?.(8);
        return setSwipe((dx = next));
      }
      if (from.current === null) return;
      const raw = e.touches[0].clientY - from.current;
      if (raw <= 0 || window.scrollY > 0) return setPull((dy = 0));
      const next = Math.min(MAX, raw * 0.5);
      if (dy < TRIGGER && next >= TRIGGER) navigator.vibrate?.(8);
      setPull((dy = next));
    };
    const up = () => {
      if (edge && dx >= BACK) history.back();
      if (from.current !== null && dy >= TRIGGER) start(() => router.refresh());
      from.current = edge = null;
      setPull((dy = 0));
      setSwipe((dx = 0));
    };
    const html = document.documentElement;
    const tap = (e: MouseEvent) => {
      const link = (e.target as Element).closest<HTMLAnchorElement>("a[href]");
      if (!link) return;
      const tab = link.matches(TABS);
      html.dataset.nav = tab ? "tab" : "push";
      // Re-tap the current tab: scroll to the top instead of reloading the same screen.
      if (!tab || new URL(link.href).pathname !== location.pathname || window.scrollY <= 0) return;
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };
    const back = () => (html.dataset.nav = "back");
    addEventListener("touchstart", down, { passive: true });
    addEventListener("touchmove", move, { passive: true });
    addEventListener("touchend", up);
    addEventListener("touchcancel", up);
    document.addEventListener("click", tap, true);
    addEventListener("popstate", back);
    return () => {
      removeEventListener("popstate", back);
      removeEventListener("touchstart", down);
      removeEventListener("touchmove", move);
      removeEventListener("touchend", up);
      removeEventListener("touchcancel", up);
      document.removeEventListener("click", tap, true);
    };
  }, [router]);

  if (swipe)
    return (
      <div aria-hidden className="pointer-events-none fixed left-0 top-1/2 z-[60] -translate-y-1/2" style={{ transform: `translate(${Math.min(swipe, BACK + 20) - 44}px, -50%)` }}>
        <span className={cn("grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-ink-900 shadow-lg", swipe >= BACK ? "text-brand-400" : "text-ink-400")}>
          <ChevronLeft className="h-5 w-5" />
        </span>
      </div>
    );
  const shown = pending ? TRIGGER : pull;
  if (!shown) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-[60] flex justify-center" style={{ transform: `translateY(${shown - 40}px)`, transition: pull ? "none" : "transform 200ms ease-out" }}>
      <span className={cn("grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-ink-900 shadow-lg", shown >= TRIGGER ? "text-brand-400" : "text-ink-400")}>
        <RotateCw className={cn("h-5 w-5", pending && "animate-spin")} style={pending ? undefined : { transform: `rotate(${(shown / TRIGGER) * 270}deg)`, opacity: Math.min(1, shown / TRIGGER) }} />
      </span>
    </div>
  );
}
