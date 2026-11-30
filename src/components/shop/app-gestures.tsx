"use client";
// Native gestures for the installed app (display-mode standalone only; a browser tab keeps the browser's own):
// - Pull to refresh. The app turns off overscroll, so without this there is no way to reload a screen. Pulling down
//   from the top re-renders the page on the server (router.refresh), keeping scroll and client state.
// - Tapping the tab you are already on scrolls back to the top, as iOS and Android apps do.
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";
import { cn } from "@/lib/cn";

const TRIGGER = 72; // px of pull (after damping) that refreshes on release
const MAX = 110;

export function AppGestures() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [pending, start] = useTransition();
  const from = useRef<number | null>(null);

  useEffect(() => {
    if (!matchMedia("(display-mode: standalone)").matches) return;
    let dy = 0;
    const down = (e: TouchEvent) => {
      const t = e.target as Element;
      // Only a pull from the very top of the page, never inside a sheet, menu or something that scrolls itself.
      from.current = window.scrollY <= 0 && e.touches.length === 1 && !t.closest("dialog, [data-no-pull], input, textarea, select") ? e.touches[0].clientY : null;
      dy = 0;
    };
    const move = (e: TouchEvent) => {
      if (from.current === null) return;
      const raw = e.touches[0].clientY - from.current;
      if (raw <= 0 || window.scrollY > 0) return setPull((dy = 0));
      const next = Math.min(MAX, raw * 0.5);
      if (dy < TRIGGER && next >= TRIGGER) navigator.vibrate?.(8);
      setPull((dy = next));
    };
    const up = () => {
      if (from.current !== null && dy >= TRIGGER) start(() => router.refresh());
      from.current = null;
      setPull((dy = 0));
    };
    // Re-tap the current tab: scroll to the top instead of reloading the same screen.
    const tap = (e: MouseEvent) => {
      const a = (e.target as Element).closest<HTMLAnchorElement>('nav[aria-label="App"] a, nav[aria-label="Rewards"] a');
      if (!a || new URL(a.href).pathname !== location.pathname || window.scrollY <= 0) return;
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };
    addEventListener("touchstart", down, { passive: true });
    addEventListener("touchmove", move, { passive: true });
    addEventListener("touchend", up);
    addEventListener("touchcancel", up);
    document.addEventListener("click", tap, true);
    return () => {
      removeEventListener("touchstart", down);
      removeEventListener("touchmove", move);
      removeEventListener("touchend", up);
      removeEventListener("touchcancel", up);
      document.removeEventListener("click", tap, true);
    };
  }, [router]);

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
