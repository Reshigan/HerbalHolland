"use client";
import { useState, useTransition } from "react";
import { Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { generateComp, type CompResult } from "./actions";

export function CompButton({ code }: { code: string }) {
  const [res, setRes] = useState<CompResult | null>(null);
  const [pending, start] = useTransition();
  const time = res && "code" in res ? new Date(res.expiresAt).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" }) : null;
  return (
    <div className="flex flex-col items-center gap-4 py-2 text-center">
      {res && "code" in res && (
        <div aria-live="polite" data-testid="comp-code">
          <p className="font-display text-5xl font-semibold tracking-[0.2em] tnum text-ink-950 sm:text-6xl">{res.code}</p>
          <p className="mt-2 text-sm text-ink-600">Read it to the counter. Works once, on one sale, until {time}.</p>
        </div>
      )}
      {res && "error" in res && <p role="alert" className="text-sm text-red-700">{res.error}</p>}
      <Button size="lg" disabled={pending} onClick={() => start(async () => setRes(await generateComp(code)))}>
        <Gift className="h-5 w-5" strokeWidth={1.9} /> {pending ? "Making a code…" : res ? "New code" : "Get a comp code"}
      </Button>
    </div>
  );
}
