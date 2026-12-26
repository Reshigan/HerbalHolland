"use client";
// App notifications for this device: registers the Rewards service worker (/rewards-sw.js, scope "/"), subscribes
// with the VAPID key and hands the subscription to the server. Each browser/phone is its own subscription.
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { BellOff, BellRing, Smartphone } from "lucide-react";
import { cn } from "@/lib/cn";
import { useNative } from "./use-native";

type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };
type Mode = "checking" | "soon" | "ios" | "unsupported" | "denied" | "off" | "on";

const key = (b64url: string) => {
  const raw = atob((b64url + "=".repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || !!(navigator as { standalone?: boolean }).standalone;

type Fn = (x: string) => Promise<{ error?: string }>;
type AppPush = { state: "granted" | "denied" | "undetermined" | "unavailable"; token?: string };
/** Asks the phone app for this phone's notification token; `ask` lets it show the system's permission prompt. An app too old to answer counts as unavailable. */
const askApp = (ask: boolean) =>
  new Promise<AppPush>((done) => {
    const got = (e: Event) => { clearTimeout(t); done((e as CustomEvent<AppPush>).detail); };
    const t = setTimeout(() => { removeEventListener("hh-push", got); done({ state: "unavailable" }); }, ask ? 60_000 : 3_000);
    addEventListener("hh-push", got, { once: true });
    (window as { ReactNativeWebView?: { postMessage: (m: string) => void } }).ReactNativeWebView?.postMessage(JSON.stringify({ t: "push", ask }));
  });

const rest = (a: AppPush) => (a.state === "denied" || a.state === "unavailable" ? a.state : "off");

/** The phone app's switch: the phone gives its token, the server keeps it. */
function AppPushToggle({ enable, disable, isOn }: { enable: Fn; disable: (endpoint: string | null) => Promise<{ error?: string }>; isOn: (token: string) => Promise<boolean> }) {
  const router = useRouter();
  const [state, setState] = useState<"checking" | "on" | "off" | "denied" | "unavailable">("checking");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    void askApp(false).then(async (a) => setState(a.state === "granted" && a.token ? ((await isOn(a.token)) ? "on" : "off") : rest(a)));
  }, [isOn]);
  const flip = () =>
    start(async () => {
      setError(null);
      const a = await askApp(state !== "on");
      if (state === "on") {
        const r = await disable(a.token ?? null);
        if (r.error) return setError(r.error);
        setState("off");
      } else {
        if (a.state !== "granted" || !a.token) return setState(rest(a));
        const r = await enable(a.token);
        if (r.error) return setError(r.error);
        setState("on");
      }
      router.refresh();
    });
  const on = state === "on";
  const note = {
    checking: "Checking this phone…",
    on: "On for this phone",
    off: "Off on this phone",
    denied: "Notifications are blocked for Herbal Holland. Allow them in your phone's settings, then come back here.",
    unavailable: "Update the app to get notifications on this phone.",
  }[state];
  return (
    <div>
      <div className="flex items-center justify-between gap-4 py-2">
        <div className="min-w-0">
          <div className="font-medium text-white">This phone</div>
          <div className="text-xs text-ink-400" aria-live="polite">{note}</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="App notifications on this phone"
          disabled={pending || (state !== "on" && state !== "off")}
          onClick={flip}
          className={cn("relative h-7 w-12 shrink-0 rounded-full transition after:absolute after:-inset-2 disabled:opacity-40", on ? "bg-brand-500" : "bg-ink-700")}
        >
          <span className={cn("absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-[left]", on ? "left-6" : "left-1")} />
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-rose-100" role="alert">{error}</p>}
    </div>
  );
}

export function PushToggle({ vapidKey, devices, enable, disable, enableApp, appOn }: { vapidKey: string | null; devices: number; enable: (sub: Sub) => Promise<{ error?: string }>; disable: (endpoint: string | null) => Promise<{ error?: string }>; enableApp: Fn; appOn: (token: string) => Promise<boolean> }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(vapidKey ? "checking" : "soon");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const native = useNative();

  useEffect(() => {
    if (!vapidKey) return;
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setMode(isIos() && !isStandalone() ? "ios" : "unsupported");
      if (Notification.permission === "denied") return setMode("denied");
      const reg = await navigator.serviceWorker.getRegistration("/");
      setMode((await reg?.pushManager.getSubscription()) ? "on" : "off");
    })().catch(() => setMode("unsupported"));
  }, [vapidKey]);

  const turnOn = () =>
    start(async () => {
      setError(null);
      try {
        const perm = await Notification.requestPermission();
        if (perm !== "granted") return setMode(perm === "denied" ? "denied" : "off");
        await navigator.serviceWorker.register("/rewards-sw.js", { scope: "/" });
        const reg = await navigator.serviceWorker.ready;
        const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(vapidKey!) }));
        const j = sub.toJSON();
        const r = await enable({ endpoint: sub.endpoint, keys: { p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "" } });
        if (r.error) {
          await sub.unsubscribe().catch(() => undefined);
          return setError(r.error);
        }
        setMode("on");
        router.refresh();
      } catch {
        setError("We couldn't turn on notifications on this device. Please try again.");
      }
    });

  const turnOff = () =>
    start(async () => {
      setError(null);
      try {
        const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
        const r = await disable(sub?.endpoint ?? null);
        if (r.error) return setError(r.error);
        await sub?.unsubscribe().catch(() => undefined);
        setMode("off");
        router.refresh();
      } catch {
        setError("We couldn't turn notifications off just now. Please try again.");
      }
    });

  // The phone app's web view has no web push: the phone's own notifications take its place.
  if (native) return <AppPushToggle enable={enableApp} disable={disable} isOn={appOn} />;
  const on = mode === "on";
  const usable = mode === "on" || mode === "off";
  const others = Math.max(0, devices - (on ? 1 : 0));
  const note: Record<Mode, string> = {
    checking: "Checking this device…",
    soon: "App notifications are almost ready. We'll switch them on here soon.",
    ios: "On iPhone, add Herbal Holland to your Home Screen first.",
    unsupported: "This browser can't show notifications. Try Chrome, Edge, Firefox or Safari on a recent device.",
    denied: "Notifications are blocked for this site. Allow them in your browser's site settings, then come back here.",
    off: "Off on this device",
    on: "On for this device",
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-4 py-2">
        <div className="flex min-w-0 items-start gap-3">
          <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", on ? "bg-brand-500 text-ink-950" : "bg-ink-850 text-ink-300")}>
            {on ? <BellRing className="h-5 w-5" strokeWidth={1.9} /> : <BellOff className="h-5 w-5" strokeWidth={1.9} />}
          </span>
          <div className="min-w-0">
            <div className="font-medium text-white">This device</div>
            <div className="text-xs text-ink-400" aria-live="polite">
              {note[mode]}
              {others > 0 && ` · also on for ${others} other device${others === 1 ? "" : "s"}`}
            </div>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="App notifications on this device"
          disabled={pending || !usable}
          onClick={on ? turnOff : turnOn}
          className={cn("relative h-7 w-12 shrink-0 rounded-full transition after:absolute after:-inset-2 disabled:opacity-40", on ? "bg-brand-500" : "bg-ink-700")}
        >
          <span className={cn("absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-[left]", on ? "left-6" : "left-1")} />
        </button>
      </div>
      {error && (
        <p className="mt-2 text-sm text-rose-100" role="alert">
          {error}
        </p>
      )}
      {mode === "ios" && (
        <p className="mt-3 flex gap-2.5 rounded-xl border border-brand-500/35 bg-brand-500/10 px-3.5 py-3 text-xs leading-relaxed text-brand-100">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" />
          <span>Needs iOS 16.4 or later and the app on your Home Screen: tap Share, then “Add to Home Screen”, open HH Rewards from there and switch them on here.</span>
        </p>
      )}
    </div>
  );
}
