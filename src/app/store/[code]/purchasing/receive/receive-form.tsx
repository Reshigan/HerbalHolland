"use client";
import { useId, useMemo, useState } from "react";
import { Minus, Plus, Search, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { parseRand, zar } from "@/lib/money";
import { Field, Input, Label } from "@/components/ui/form";
import { ActionForm, FieldError, SubmitButton, type FormAction } from "@/components/ui/action-form";
import type { AdjustItem } from "@/server/store/adjustments";

type Line = { variantId: string; qty: string; cost: string; batch: string; expires: string };

/** Last cost this store paid for the item, as rands for the cost box. */
const lastCost = (i: AdjustItem) => {
  const c = i.batches.find((b) => b.unitCostCents > 0)?.unitCostCents;
  return c ? (c / 100).toFixed(2) : "";
};

export function ReceiveForm({ items, action }: { items: AdjustItem[]; action: FormAction }) {
  const uid = useId();
  const [supplier, setSupplier] = useState("");
  const [ref, setRef] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return items.slice(0, 8);
    return items.filter((i) => { const hay = `${i.name} ${i.code ?? ""} ${i.sku} ${i.barcode ?? ""}`.toLowerCase(); return words.every((w) => hay.includes(w)); }).slice(0, 8);
  }, [items, query]);

  const add = (i: AdjustItem) => {
    // Scanning an item already on the list adds one to it, so a box of 12 is 12 scans or one typed number.
    setLines((ls) =>
      ls.some((l) => l.variantId === i.id)
        ? ls.map((l) => (l.variantId === i.id ? { ...l, qty: String((Number(l.qty) || 0) + 1) } : l))
        : [...ls, { variantId: i.id, qty: "1", cost: lastCost(i), batch: "", expires: "" }],
    );
    setQuery("");
    setOpen(false);
  };
  const set = (idx: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === idx ? { ...l, ...patch } : l)));
  const total = lines.reduce((s, l) => s + (Number(l.qty) || 0) * Math.max(0, parseRand(l.cost) ?? 0), 0);
  const units = lines.reduce((s, l) => s + (Number(l.qty) || 0), 0);

  return (
    <ActionForm action={action} className="space-y-5" onDone={(s) => s.ok && (setLines([]), setRef(""))}>
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Supplier" htmlFor={`${uid}-sup`} hint="Who delivered it, as on their delivery note.">
          <Input id={`${uid}-sup`} name="supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} maxLength={80} placeholder="e.g. Green Leaf Wholesale" required />
          <FieldError name="supplier" />
        </Field>
        <Field label="Delivery note or invoice number" htmlFor={`${uid}-ref`} hint="Used to stop the same delivery being booked twice.">
          <Input id={`${uid}-ref`} name="ref" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={40} placeholder="e.g. INV-20431" required />
          <FieldError name="ref" />
        </Field>
      </div>

      <div>
        <Label htmlFor={`${uid}-item`}>Add an item</Label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" aria-hidden />
          <Input
            id={`${uid}-item`}
            role="combobox"
            aria-expanded={open}
            aria-controls={`${uid}-list`}
            aria-activedescendant={open && results[active] ? `${uid}-opt-${active}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            className="pl-9"
            placeholder="Search by name, code, SKU or scan a barcode"
            value={query}
            onChange={(e) => (setQuery(e.target.value), setOpen(true), setActive(0))}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") (e.preventDefault(), setOpen(true), setActive((a) => Math.min(results.length - 1, a + 1)));
              if (e.key === "ArrowUp") (e.preventDefault(), setActive((a) => Math.max(0, a - 1)));
              if (e.key === "Enter") {
                e.preventDefault();
                const q = query.trim();
                const pick = items.find((i) => i.barcode === q || i.code === q || i.sku.toLowerCase() === q.toLowerCase()) ?? results[active];
                if (pick) add(pick);
              }
              if (e.key === "Escape") setOpen(false);
            }}
          />
          {open && (
            <ul id={`${uid}-list`} role="listbox" className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-ink-150 bg-white p-1 shadow-lift">
              {results.length === 0 && <li className="px-3 py-2 text-sm text-ink-500">No items match “{query}”</li>}
              {results.map((i, idx) => (
                <li
                  key={i.id}
                  id={`${uid}-opt-${idx}`}
                  role="option"
                  aria-selected={idx === active}
                  onMouseDown={(e) => (e.preventDefault(), add(i))}
                  onMouseEnter={() => setActive(idx)}
                  className={cn("flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm", idx === active ? "bg-brand-50 text-ink-950" : "text-ink-800")}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{i.name}</span>
                    <span className="font-mono text-xs text-ink-500">{i.code && `#${i.code} `}{i.sku}</span>
                  </span>
                  <span className="tnum shrink-0 text-xs text-ink-500">{i.onHand} on hand</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {lines.length === 0 ? (
        <p className="rounded-xl bg-ink-50 px-3 py-6 text-center text-sm text-ink-500">Scan or search each item on the delivery note to add it here.</p>
      ) : (
        <ol className="space-y-3">
          {lines.map((l, idx) => {
            const it = byId.get(l.variantId);
            return (
              <li key={idx} className="rounded-xl border border-ink-150 p-3">
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-ink-900">{idx + 1}. {it?.name}</div>
                    <div className="font-mono text-xs text-ink-500">{it?.sku} · {it?.onHand ?? 0} on hand now</div>
                  </div>
                  <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== idx))} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-500 hover:bg-ink-100 hover:text-rose-600" aria-label={`Remove ${it?.name ?? "line"}`}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Field label="Quantity" htmlFor={`${uid}-q${idx}`}>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => set(idx, { qty: String(Math.max(1, (Number(l.qty) || 0) - 1)) })} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-ink-150 text-ink-700 hover:bg-ink-50" aria-label="One less">
                        <Minus className="h-4 w-4" aria-hidden />
                      </button>
                      <Input id={`${uid}-q${idx}`} inputMode="numeric" value={l.qty} onFocus={(e) => e.target.select()} onChange={(e) => set(idx, { qty: e.target.value.replace(/[^\d]/g, "").slice(0, 6) })} className="tnum min-w-0 text-center" />
                      <button type="button" onClick={() => set(idx, { qty: String((Number(l.qty) || 0) + 1) })} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-ink-150 text-ink-700 hover:bg-ink-50" aria-label="One more">
                        <Plus className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                  </Field>
                  <Field label="Cost each, ex-VAT (R)" htmlFor={`${uid}-c${idx}`}>
                    <Input id={`${uid}-c${idx}`} inputMode="decimal" value={l.cost} onChange={(e) => set(idx, { cost: e.target.value })} className="tnum" placeholder="0.00" />
                  </Field>
                  <Field label="Batch / lot (optional)" htmlFor={`${uid}-b${idx}`}>
                    <Input id={`${uid}-b${idx}`} value={l.batch} onChange={(e) => set(idx, { batch: e.target.value.toUpperCase() })} maxLength={40} placeholder="From the label" className="font-mono" />
                  </Field>
                  <Field label="Expiry (optional)" htmlFor={`${uid}-e${idx}`}>
                    <Input id={`${uid}-e${idx}`} type="date" value={l.expires} onChange={(e) => set(idx, { expires: e.target.value })} />
                  </Field>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <FieldError name="lines" />

      {lines.length > 0 && (
        <div className="rounded-xl bg-ink-950 px-4 py-3 text-sm text-ink-200" aria-live="polite">
          {lines.length} item{lines.length === 1 ? "" : "s"}, {units} unit{units === 1 ? "" : "s"} · <b className="text-white">{zar(total)}</b> ex-VAT at cost
        </div>
      )}

      <SubmitButton pendingLabel="Booking in…" disabled={!lines.length || !supplier.trim() || !ref.trim()}>
        Book in delivery
      </SubmitButton>
    </ActionForm>
  );
}
