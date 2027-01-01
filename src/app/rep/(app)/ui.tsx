"use client";
// The rep app's forms: a server-action form with its message underneath, and the check-in / check-out button that
// asks the phone where it is first.
import { useRef, useState } from "react";
import { Loader2, MapPin } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { useServerForm } from "@/components/ui/use-server-form";
import { cn } from "@/lib/cn";
import type { ActionState } from "@/server/hq/guard";

type Action = (state: ActionState, fd: FormData) => Promise<ActionState>;


function Message({ state }: { state: ActionState }) {
  if (!state.error && !state.ok) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cn("mt-3 rounded-xl border px-3 py-2 text-sm", state.error ? "border-rose-500 text-ink-50" : "border-leaf-500 text-ink-50")}>
      {state.error ?? state.ok}
    </p>
  );
}

export function RepForm({ action, children, submit, className, variant = "primary", id, withForm }: { action: Action; children?: React.ReactNode; submit: string; className?: string; variant?: "primary" | "outline-dark"; id?: string; withForm?: string }) {
  const { state, submit: send, formAction, pending } = useServerForm<ActionState>(action);
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        // The quantities as they stand in their own form go along, so none typed but not saved is left out.
        if (withForm) new FormData(document.getElementById(withForm) as HTMLFormElement).forEach((v, k) => fd.set(k, v));
        send(fd);
      }}
      id={id}
      className={className}
    >
      {children}
      <button disabled={pending} className={buttonClass(variant, "lg", "mt-4 w-full")}>
        {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {submit}
      </button>
      <Message state={state} />
    </form>
  );
}

/**
 * Asks the phone for its position (up to 15 seconds), then submits it. When the phone gives none (permission refused,
 * no signal indoors), it says so and offers to go on without one; HQ then sees the visit as "no location".
 */
export function GpsForm({ action, label }: { action: Action; label: string }) {
  const { state, submit, formAction, pending } = useServerForm<ActionState>(action);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const send = (pos?: GeolocationPosition) => {
    const f = form.current!;
    (f.elements.namedItem("lat") as HTMLInputElement).value = pos ? String(pos.coords.latitude) : "";
    (f.elements.namedItem("lng") as HTMLInputElement).value = pos ? String(pos.coords.longitude) : "";
    (f.elements.namedItem("acc") as HTMLInputElement).value = pos ? String(pos.coords.accuracy) : "";
    setBusy(false);
    f.requestSubmit();
  };
  const locate = () => {
    setProblem(null);
    if (!("geolocation" in navigator)) return setProblem("This phone can't share its location.");
    setBusy(true);
    navigator.geolocation.getCurrentPosition(send, (e) => {
      setBusy(false);
      setProblem(e.code === e.PERMISSION_DENIED ? "Location is switched off for this app. Allow it in the phone's settings, then try again." : "The phone couldn't find its location. Step outside or try again.");
    }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 });
  };
  const working = busy || pending;
  return (
    <form ref={form} action={formAction} onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }}>
      <input type="hidden" name="lat" />
      <input type="hidden" name="lng" />
      <input type="hidden" name="acc" />
      <button type="button" onClick={locate} disabled={working} className={buttonClass("primary", "xl", "w-full")}>
        {working ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <MapPin className="h-5 w-5" aria-hidden />}
        {busy ? "Finding your location" : label}
      </button>
      {problem && (
        <div role="alert" className="mt-3 rounded-xl border border-amber-500 px-3 py-2 text-sm text-ink-50">
          <p>{problem}</p>
          <button type="button" onClick={() => send()} className="mt-2 font-semibold underline underline-offset-4">
            {label} without a location
          </button>
        </div>
      )}
      <Message state={state} />
    </form>
  );
}
