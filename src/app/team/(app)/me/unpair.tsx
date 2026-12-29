"use client";
import { useState, useTransition } from "react";
import { Loader2, Unlink } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { unpairPhone } from "../../actions";

/** Unpair this phone (managers): asks once, drops this phone's notifications, then the server unpairs and signs out. */
export function Unpair() {
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = () =>
    start(async () => {
      try {
        const sub = await (await navigator.serviceWorker?.getRegistration("/team"))?.pushManager.getSubscription();
        if (sub) {
          await fetch("/api/team/push", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
          await sub.unsubscribe();
        }
      } catch {} // no service worker here: nothing to drop
      const r = await unpairPhone();
      if (r?.error) setError(r.error);
    });
  return (
    <div className="mt-3">
      {!sure ? (
        <button type="button" onClick={() => setSure(true)} className={buttonClass("outline-dark", "lg", "w-full")}>
          <Unlink className="h-5 w-5" aria-hidden /> Unpair this phone
        </button>
      ) : (
        <div className="rounded-2xl border border-rose-500 p-4">
          <p className="text-sm text-ink-50">Unpair this phone from the store? Nobody can sign in on it until it is paired again.</p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => setSure(false)} className={buttonClass("ghost-dark", "lg", "flex-1")}>Keep it</button>
            <button type="button" onClick={go} disabled={pending} className={buttonClass("danger", "lg", "flex-1")} data-testid="team-unpair">
              {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Unpair
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 rounded-xl border border-rose-500 px-3 py-2 text-sm text-ink-50">{error}</p>}
    </div>
  );
}
