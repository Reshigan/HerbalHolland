"use client";
// The confirmation of an action whose own form is gone by the time it answers: handing an order over, say, takes the
// button away with the message on it. Says nothing when the page already shows the message.
import { useEffect, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { SAVED_EVENT } from "@/components/ui/use-server-form";

export function SavedToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const show = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      if (document.getElementById("main")?.textContent?.includes(text)) return;
      setMsg(text);
      clearTimeout(t);
      t = setTimeout(() => setMsg(null), 10_000);
    };
    window.addEventListener(SAVED_EVENT, show);
    return () => (clearTimeout(t), window.removeEventListener(SAVED_EVENT, show));
  }, []);
  return (
    <div role="status" className="no-print pointer-events-none fixed inset-x-4 bottom-4 z-50 flex justify-center">
      {msg && (
        <div className="pointer-events-auto flex max-w-xl items-start gap-3 rounded-2xl bg-ink-950 py-3 pl-4 pr-2 text-sm text-white shadow-lg">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-leaf-500" aria-hidden />
          <span className="py-0.5">{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-300 hover:text-white" aria-label="Close message">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}
