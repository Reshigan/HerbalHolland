"use client";
// The phone's count sheet: find a line by name, SKU, barcode or batch, type the count, and save what changed. Only the
// first 40 matches render, so a full-store count with hundreds of lines stays quick on a phone.
import { typedQty } from "@/lib/cn";
import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { saveTeamCounts, type TeamResult } from "../../actions";

type Line = { id: string; name: string; variant: string; sku: string; barcode: string | null; batch: string | null; counted: number | null; expected: number | null };
const SHOWN = 40;

export function CountSheet({ takeId, lines }: { takeId: string; lines: Line[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [typed, setTypedState] = useState<Record<string, string>>({});
  // Counts typed but not saved stay on the phone: another tab, a call or a reload must not mean counting again.
  const kept = `hh-team-count-${takeId}`;
  useEffect(() => {
    try {
      setTypedState(JSON.parse(sessionStorage.getItem(kept) ?? "{}"));
    } catch {}
  }, [kept]);
  const setTyped = (t: Record<string, string>) => {
    setTypedState(t);
    try {
      sessionStorage.setItem(kept, JSON.stringify(t));
    } catch {}
  };
  const [state, setState] = useState<TeamResult>({});
  const [pending, start] = useTransition();
  const term = q.trim().toLowerCase();
  const matches = useMemo(
    () => (term ? lines.filter((l) => [l.name, l.variant, l.sku, l.barcode ?? "", l.batch ?? ""].some((x) => x.toLowerCase().includes(term))) : lines),
    [lines, term],
  );
  const changed = Object.entries(typed).filter(([id, v]) => {
    const l = lines.find((x) => x.id === id);
    const qty = v.trim() === "" ? null : Number(v);
    return l && qty !== l.counted;
  });
  const bad = changed.some(([, v]) => v.trim() !== "" && !/^\d{1,6}$/.test(v.trim()));
  const save = () =>
    start(async () => {
      const r = await saveTeamCounts(takeId, changed.map(([lineId, v]) => ({ lineId, qty: v.trim() === "" ? null : Number(v) })));
      setState(r);
      if (r.ok) sessionStorage.removeItem(kept);
      if (r.ok) router.refresh(); // what was typed stays shown; once refreshed it matches what is saved
    });
  return (
    <>
      <label className="relative mt-4 block">
        <span className="sr-only">Find a line</span>
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-450" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, SKU, barcode or batch" autoComplete="off" className="h-12 w-full rounded-full border border-ink-700 bg-ink-900 pl-12 pr-4 text-base text-ink-50 placeholder:text-ink-450 focus:border-brand-500 focus:outline-none" />
      </label>
      {!matches.length && <p className="mt-4 rounded-2xl border border-dashed border-ink-700 p-6 text-center text-sm text-ink-300">No line matches &ldquo;{q}&rdquo;. An item on the shelf that isn&apos;t on the list: tell your manager.</p>}
      <ul className="mt-4 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
        {matches.slice(0, SHOWN).map((l) => {
          const v = typed[l.id] ?? (l.counted == null ? "" : String(l.counted));
          return (
            <li key={l.id} className="flex items-center gap-3 px-4 py-3">
              <label htmlFor={`c-${l.id}`} className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-white">{l.name}</span>
                <span className="block truncate text-xs text-ink-300">
                  {l.variant} · {l.sku}{l.expected != null ? ` · system ${l.expected}` : ""}
                </span>
                {l.batch && <span className="block break-all text-xs text-ink-300">Batch {l.batch}</span>}
              </label>
              <input
                id={`c-${l.id}`}
                inputMode="numeric"
                pattern="[0-9]*"
                value={v}
                onChange={(e) => setTyped({ ...typed, [l.id]: typedQty(e.target.value, 6) })}
                placeholder="–"
                aria-label={`Count for ${l.name} ${l.variant}`}
                className="tnum h-12 w-20 shrink-0 rounded-xl border border-ink-700 bg-ink-950 text-center text-lg text-white focus:border-brand-500 focus:outline-none"
              />
            </li>
          );
        })}
      </ul>
      {matches.length > SHOWN && <p className="mt-2 text-xs text-ink-450">Showing {SHOWN} of {matches.length}. Search to find the rest.</p>}
      <div className="sticky bottom-20 mt-4 rounded-2xl bg-ink-950/95 pb-2 pt-2">
        <button type="button" onClick={save} disabled={!changed.length || bad || pending} className={buttonClass("primary", "xl", "w-full")} data-testid="team-save-counts">
          {pending && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
          {changed.length ? `Save ${changed.length} ${changed.length === 1 ? "count" : "counts"}` : "Save counts"}
        </button>
        {(state.error || state.ok) && (
          <p role={state.error ? "alert" : "status"} className={`mt-2 rounded-xl border px-3 py-2 text-sm text-ink-50 ${state.error ? "border-rose-500" : "border-leaf-500"}`}>
            {state.error ?? state.ok}
          </p>
        )}
      </div>
    </>
  );
}
