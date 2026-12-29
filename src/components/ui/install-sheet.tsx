"use client";
// The staff apps ask to be installed as soon as they open in a phone's browser: a sheet over the screen with the one
// step this browser needs (its Install button, Safari's Share steps, or "open in Chrome/Safari" from a chat app). No
// browser installs an app without a tap, so this is as automatic as it gets. "Not now" rests it for a day.
import { useEffect, useState } from "react";
import { InstallPrompt } from "./install-prompt";
import { detectPlatform, dismissedUntil, installKey, parseDismissal, type InstallApp } from "@/lib/install";

const KEY = (app: InstallApp) => `${installKey(app)}:sheet`;

export function InstallSheet({ app }: { app: Exclude<InstallApp, "rewards"> }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || !!(navigator as { standalone?: boolean }).standalone;
    const { platform } = detectPlatform(navigator.userAgent, navigator.maxTouchPoints);
    let rested = false;
    try {
      const d = parseDismissal(localStorage.getItem(KEY(app)));
      rested = !!d && Date.now() < dismissedUntil(d.at, d.kind);
    } catch {} // storage blocked: ask each visit
    setShow(!standalone && !rested && (platform === "android" || platform === "ios"));
  }, [app]);
  if (!show) return null;
  const later = () => {
    try {
      localStorage.setItem(KEY(app), JSON.stringify({ at: Date.now(), kind: "later" }));
    } catch {}
    setShow(false);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/70 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" onKeyDown={(e) => e.key === "Escape" && later()} data-testid="install-now">
      <div ref={(el) => el?.focus()} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Install the app" className="w-full max-w-md rounded-2xl bg-ink-900 p-3 outline-none">
        <InstallPrompt app={app} required />
        <button type="button" onClick={later} className="mt-2 h-12 w-full rounded-full text-sm font-semibold text-ink-300 hover:bg-ink-850 hover:text-white">
          Not now
        </button>
      </div>
    </div>
  );
}
