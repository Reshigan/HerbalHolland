"use client";
// "Notifications on this phone" for the Team app: registers /team-sw.js (scope /team), subscribes with the VAPID key and
// saves the subscription for the person signed in (/api/team/push). A shared phone notifies whoever turned it on last.
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { BellOff, BellRing, Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";

type Mode = "checking" | "soon" | "ios" | "unsupported" | "denied" | "off" | "other" | "on";
const SCOPE = "/team";

const key = (b64url: string) => {
  const raw = atob((b64url + "=".repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || !!(navigator as { standalone?: boolean }).standalone;
const send = (method: "POST" | "DELETE", body: unknown) => fetch("/api/team/push", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const NOTE: Record<Mode, string> = {
  checking: "Checking this phone…",
  soon: "Notifications aren't set up on this server yet. Ask HQ.",
  ios: "On an iPhone, add HH Team to your home screen first (Share, then Add to Home Screen), and open it from there.",
  unsupported: "This browser can't show notifications. Use Chrome on Android, or Safari from the home screen on an iPhone.",
  denied: "Notifications are blocked for this app. Allow them in the phone's settings, then come back here.",
  off: "Off on this phone.",
  other: "This phone notifies someone else who works here. Turn them on to get them yourself.",
  on: "On for you on this phone.",
};

export function TeamPush({ vapidKey, mine }: { vapidKey: string | null; mine: string[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(vapidKey ? "checking" : "soon");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!vapidKey) return;
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setMode(isIos() && !isStandalone() ? "ios" : "unsupported");
      if (Notification.permission === "denied") return setMode("denied");
      const sub = await (await navigator.serviceWorker.getRegistration(SCOPE))?.pushManager.getSubscription();
      setMode(!sub ? "off" : mine.includes(sub.endpoint) ? "on" : "other");
    })().catch(() => setMode("unsupported"));
  }, [vapidKey, mine]);

  const turnOn = () =>
    start(async () => {
      setError(null);
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") return setMode(perm === "denied" ? "denied" : "off");
        const reg = await navigator.serviceWorker.register("/team-sw.js", { scope: SCOPE });
        await navigator.serviceWorker.ready.catch(() => undefined);
        const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(vapidKey!) }));
        const r = await send("POST", { old: null, sub: sub.toJSON() });
        if (!r.ok) return setError(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "We couldn't switch notifications on. Try again.");
        setMode("on");
        router.refresh();
      } catch {
        setError("We couldn't switch notifications on here. Check the phone's settings for this app and try again.");
      }
    });

  const turnOff = () =>
    start(async () => {
      setError(null);
      try {
        const sub = await (await navigator.serviceWorker.getRegistration(SCOPE))?.pushManager.getSubscription();
        if (sub) await send("DELETE", { endpoint: sub.endpoint });
        await sub?.unsubscribe().catch(() => undefined);
        setMode("off");
        router.refresh();
      } catch {
        setError("We couldn't switch notifications off just now. Try again.");
      }
    });

  const on = mode === "on";
  return (
    <div>
      <div className="flex items-start gap-3">
        {on ? <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" aria-hidden /> : <BellOff className="mt-0.5 h-5 w-5 shrink-0 text-ink-300" aria-hidden />}
        <p className="text-sm text-ink-100" role="status">{NOTE[mode]}</p>
      </div>
      {(mode === "off" || mode === "other" || on) && (
        <button type="button" onClick={on ? turnOff : turnOn} disabled={pending} className={buttonClass(on ? "outline-dark" : "primary", "lg", "mt-3 w-full")} data-testid="team-push-toggle">
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {on ? "Turn off notifications" : "Turn on notifications"}
        </button>
      )}
      {error && <p role="alert" className="mt-2 rounded-xl border border-rose-500 px-3 py-2 text-sm text-ink-50">{error}</p>}
    </div>
  );
}
