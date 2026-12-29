"use client";
// Lock screen: store name, staff tiles (role + dispenser badge) and a PIN pad.
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, CloudOff, Delete, ShieldCheck, Store, Wifi } from "lucide-react";
import { Mark } from "@/components/brand/logo";
import { Scene } from "@/components/brand/scene";
import { cn } from "@/lib/cn";
import { fmtTime } from "@/lib/format";
import { isTillManager } from "@/lib/pos-refund";
import { ordersWaitingText } from "./lib/rules";
import { Alert, Chip, UnsavedSales } from "./ui";
import type { SessionInfo, StaffTile } from "@/server/pos/types";

const ROLE: Record<string, string> = { MANAGER: "Store manager", OWNER: "Owner", BUDTENDER: "Member advisor" };

export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}

export function LockScreen({
  session,
  online,
  queued,
  unsaved = false,
  waiting = 0,
  reason,
  preselect,
  onUnlock,
  onCancel,
  app = "till",
}: {
  /** "team": the Team app's lock screen on a staff phone (same PINs; the phone never sells). */
  app?: "till" | "team";
  session: SessionInfo;
  online: boolean;
  queued: number;
  /** Queued sales the tablet could not save: staff must keep the till open and get it online. */
  unsaved?: boolean;
  /** New online orders waiting at this store: a count only (no names, contents or money on a locked till). */
  waiting?: number;
  reason?: "dispenser" | "manager" | "expired" | null;
  preselect?: string | null;
  onUnlock: (staff: StaffTile, pin: string) => Promise<string | null>; // returns an error message or null
  onCancel?: () => void;
}) {
  const [picked, setPicked] = useState<StaffTile | null>(() => session.staff.find((s) => s.id === preselect) ?? null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);

  const eligible = (s: StaffTile) => (reason === "dispenser" ? s.canDispense : reason === "manager" ? isTillManager(s.role) : true);

  const submit = useCallback(
    async (code: string) => {
      if (!picked || busy) return;
      setBusy(true);
      setError(null);
      const err = await onUnlock(picked, code);
      setBusy(false);
      if (err) {
        setError(err);
        setCode("");
      }
    },
    [picked, busy, onUnlock],
  );

  const pinRef = useRef("");
  const setCode = (v: string) => {
    pinRef.current = v;
    setPin(v);
  };
  const press = useCallback(
    (d: string) => {
      if (busy) return;
      const p = pinRef.current;
      const next = d === "back" ? p.slice(0, -1) : d === "clear" ? "" : p.length < 4 ? p + d : p;
      setError(null);
      setCode(next);
      if (next.length === 4 && p.length === 3) void submit(next);
    },
    [busy, submit],
  );

  // Physical keyboards: digits, Backspace, Escape.
  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => {
    if (!picked) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) pressRef.current(e.key);
      else if (e.key === "Backspace") pressRef.current("back");
      else if (e.key === "Escape") (setPicked(null), setCode(""), setError(null));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picked]);

  return (
    <div className="fixed inset-0 z-[55] flex flex-col overflow-y-auto hh-metal pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-ink-100 print:hidden lg:flex-row">
      {/* Brand + store panel */}
      <section className="relative isolate flex shrink-0 flex-col justify-between gap-6 overflow-hidden border-b border-ink-850 bg-[radial-gradient(120%_70%_at_0%_100%,color-mix(in_oklab,var(--color-brand-500)_16%,transparent),transparent_70%)] px-6 py-6 short:hidden lg:w-[38%] lg:border-b-0 lg:border-r lg:px-10 lg:py-10">
        <Scene src="/pos/lock" eager widths={[720, 1200]} sizes="(min-width: 1024px) 38vw, 100vw" scrim="bg-gradient-to-b from-ink-950/85 via-ink-950/70 to-ink-950/90" />
        <div aria-hidden className="hh-beads absolute inset-x-0 bottom-0 hidden opacity-70 lg:block" />
        <div className="relative flex items-center gap-3 text-brand-500">
          <Mark className="h-11 w-11" />
          <div>
            <div className="eyebrow text-[0.65rem] text-brand-500">{app === "team" ? "Herbal Holland Team" : "Herbal Holland till"}</div>
            <div className="font-display text-lg font-semibold leading-tight text-white">{session.store.name}</div>
          </div>
        </div>
        <div className="relative hidden lg:block">
          <div className="text-sm font-medium text-brand-500" suppressHydrationWarning>
            {now ? now.toLocaleDateString("en-ZA", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Johannesburg" }) : "\u00a0"}
          </div>
          <div className="mt-1 font-display text-8xl font-light tracking-tight text-white tnum" suppressHydrationWarning>
            {now ? fmtTime(now) : "--:--"}
          </div>
          <div className="mt-2 text-ink-400">
            {session.store.suburb}, {session.store.city} · {session.device.name} ({session.store.code}-{session.device.prefix})
          </div>
        </div>
        <div className="relative flex flex-wrap items-center gap-2 pb-3 text-sm">
          {online ? (
            <Chip tone="green" icon={<Wifi className="h-3.5 w-3.5" />}>
              Online
            </Chip>
          ) : (
            <Chip tone="amber" icon={<CloudOff className="h-3.5 w-3.5" />}>
              Offline
            </Chip>
          )}
          {queued > 0 && <Chip tone="amber">{queued} sale{queued === 1 ? "" : "s"} waiting to sync</Chip>}
          <span className="text-ink-450 lg:hidden">
            {session.device.name} · {session.store.code}-{session.device.prefix}
          </span>
        </div>
      </section>

      {/* Staff + PIN */}
      <section className="flex flex-1 flex-col px-5 py-6 short:py-3 lg:px-12 lg:py-10">
        {unsaved && <UnsavedSales className="mb-4 rounded-2xl" />}
        {waiting > 0 && (
          <div role="status" data-testid="orders-waiting" className="mb-4 flex items-center gap-3 rounded-2xl bg-brand-500 px-4 py-3 font-semibold text-ink-950">
            <Store className="h-5 w-5 shrink-0" />
            <span>
              <span className="tnum">{ordersWaitingText(waiting)}</span>. Sign in to pack {waiting === 1 ? "it" : "them"}.
            </span>
          </div>
        )}
        {!picked ? (
          <>
            <h1 className="font-display text-2xl font-semibold text-white lg:text-3xl">{reason === "dispenser" ? "Switch to a dispenser" : reason === "manager" ? "Manager sign-in" : app === "team" ? "Who's signing in?" : "Who's at the till?"}</h1>
            <p className="mt-1 text-ink-400">
              {reason === "dispenser"
                ? "An authorised dispenser must complete this sale. Your basket is kept."
                : reason === "expired"
                  ? "Your session ended. Sign in again with your PIN."
                  : app === "team" ? "Tap your name, then enter the PIN you use on the till." : "Tap your name, then enter your PIN."}
            </p>
            {!online && (
              <Alert tone="warn" className="mt-4">
                Offline: only staff who signed in on this till in the last 12 hours can unlock it until the connection is back.
              </Alert>
            )}
            <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {session.staff.map((s) => {
                const ok = eligible(s);
                return (
                  <button
                    key={s.id}
                    type="button"
                    disabled={!ok}
                    onClick={() => (setPicked(s), setCode(""), setError(null))}
                    className={cn(
                      "group flex min-h-44 flex-col items-center justify-start gap-3 rounded-3xl bg-gradient-to-b from-ink-900 to-ink-950 p-5 text-center shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] ring-1 ring-ink-800 transition duration-200 hover:-translate-y-0.5 hover:ring-brand-500/60 active:scale-[0.98]",
                      !ok && "opacity-35",
                    )}
                  >
                    <span className="grid h-16 w-16 place-items-center rounded-full bg-brand-500 font-display text-xl font-semibold text-ink-950 ring-4 ring-brand-500/15 transition group-hover:ring-brand-500/30">{initials(s.name)}</span>
                    <span>
                      <span className="block font-semibold text-white">{s.name}</span>
                      <span className="mt-0.5 block text-[0.8rem] text-ink-400">{ROLE[s.role] ?? s.role}</span>
                    </span>
                    {session.medical && s.canDispense && (
                      <Chip tone="orange" icon={<ShieldCheck className="h-3.5 w-3.5" />}>
                        Dispenser
                      </Chip>
                    )}
                  </button>
                );
              })}
            </div>
            {session.staff.length === 0 && <Alert tone="warn" className="mt-6">No staff at this store have a till PIN yet. A manager can set PINs in the back office.</Alert>}
            {onCancel && (
              <button type="button" onClick={onCancel} className="mt-6 inline-flex h-12 items-center gap-2 self-start rounded-full px-4 text-sm font-semibold text-ink-300 hover:bg-ink-850">
                <ArrowLeft className="h-4 w-4" /> Back to the sale
              </button>
            )}
          </>
        ) : (
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center short:grid short:max-w-2xl short:grid-cols-2 short:content-center short:justify-items-center short:gap-x-10 short:[&>*]:col-start-1">
            <button type="button" onClick={() => (setPicked(null), setCode(""), setError(null))} className="mb-6 inline-flex h-12 items-center gap-2 self-start short:mb-2 short:justify-self-start rounded-full px-3 text-sm font-semibold text-ink-300 hover:bg-ink-850">
              <ArrowLeft className="h-4 w-4" /> Not you?
            </button>
            <span className="grid h-20 w-20 place-items-center rounded-full bg-brand-500 short:h-14 short:w-14 font-display text-2xl font-semibold text-ink-950">{initials(picked.name)}</span>
            <div className="mt-3 font-display text-2xl font-semibold text-white">{picked.name}</div>
            <div className="mt-1 text-sm text-ink-400">Enter your 4-digit PIN</div>
            <div className={cn("mt-6 flex gap-4", error && "animate-[shake_0.35s]")} aria-live="polite" aria-label={`${pin.length} of 4 digits entered`}>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={cn("h-4 w-4 rounded-full ring-2 transition", i < pin.length ? "bg-brand-500 ring-brand-500" : "ring-ink-600")} />
              ))}
            </div>
            <div className="mt-3 min-h-6 text-center text-sm font-medium text-rose-400" role="alert">
              {error}
            </div>
            <div className="mt-3 grid w-full grid-cols-3 gap-3 short:!col-start-2 short:row-span-7 short:row-start-1 short:mt-0 short:gap-2" role="group" aria-label="PIN pad">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "back"].map((k) => (
                <button
                  key={k}
                  type="button"
                  disabled={busy}
                  onClick={() => press(k)}
                  aria-label={k === "back" ? "Delete digit" : k === "clear" ? "Clear PIN" : k}
                  className={cn(
                    "grid h-[4.25rem] short:h-[3.6rem] place-items-center rounded-2xl text-2xl font-semibold transition active:scale-95 disabled:opacity-50",
                    k === "clear" || k === "back" ? "bg-transparent text-base text-ink-300 hover:bg-ink-850" : "bg-ink-900 font-display text-white ring-1 ring-ink-800 hover:bg-ink-850",
                  )}
                >
                  {k === "back" ? <Delete className="h-6 w-6" /> : k === "clear" ? "Clear" : k}
                </button>
              ))}
            </div>
            <p className="mt-6 text-center text-xs text-ink-500 short:mt-3">Forgotten your PIN? Your store manager can reset it in the back office.</p>
          </div>
        )}
      </section>
      <style>{`@keyframes shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-8px)}75%{transform:translateX(8px)}}`}</style>
    </div>
  );
}
