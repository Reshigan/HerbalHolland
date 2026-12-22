"use client";
// Opening count: a new store counts its shelves once, on the till, before its first sale. Shown on the Stock tab
// while the server says the store hasn't traded yet; afterwards counts are corrected with a stock take.
import { useEffect, useMemo, useState } from "react";
import { ClipboardList, Minus, Plus, Search } from "lucide-react";
import { api, errorText } from "./lib/api";
import { usePos } from "./context";
import { Alert, Confirm, PosButton, Sheet, TextInput } from "./ui";

/** `strip`: the slim bar under the till header, so a new store sees the count from its first login. */
export function OpeningCount({ strip = false }: { strip?: boolean }) {
  const pos = usePos();
  const [open, setOpen] = useState(false); // the store may still take its opening count
  const [show, setShow] = useState(false);
  const [q, setQ] = useState("");
  const [qty, setQty] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (pos.online) api<{ open: boolean }>("/api/pos/stock/opening").then((r) => setOpen(r.open), () => setOpen(false));
  }, [pos.online]);

  const rows = useMemo(() => {
    const cats = new Map(pos.boot.categories.map((c, i) => [c.id, { name: c.name, i }]));
    return pos.boot.products
      .flatMap((p) => p.variants.map((v) => ({ id: v.id, name: p.name, variant: v.name, sku: v.sku, code: v.code, cat: cats.get(p.categoryId) })))
      .sort((a, b) => (a.cat?.i ?? 99) - (b.cat?.i ?? 99) || a.name.localeCompare(b.name));
  }, [pos.boot]);
  const term = q.trim().toLowerCase();
  const shown = term ? rows.filter((r) => `${r.name} ${r.variant} ${r.sku} ${r.code ?? ""}`.toLowerCase().includes(term)) : rows;
  const lines = rows.map((r) => ({ variantId: r.id, qty: Number(qty[r.id] || 0) })).filter((l) => Number.isInteger(l.qty) && l.qty > 0);
  const units = lines.reduce((s, l) => s + l.qty, 0);
  const bump = (id: string, by: number) => setQty((s) => ({ ...s, [id]: String(Math.max(0, Number(s[id] || 0) + by) || "") }));
  // A scanned barcode (or a typed exact code/SKU) counts one unit and clears the box for the next scan.
  function scan() {
    const hit = rows.find((r) => [r.code, r.sku].some((c) => c && c.toLowerCase() === term));
    if (!hit) return;
    bump(hit.id, 1);
    setDone(`+1 ${hit.name} · ${hit.variant}`);
    setQ("");
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ counted: number }>("/api/pos/stock/opening", { method: "POST", body: { lines } });
      setDone(`${r.counted} products counted in. Stock is live on the till and for members.`);
      setQty({});
      setShow(false);
      await pos.refreshBoot();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  if (!open) return null;
  return (
    <>
      {strip ? (
        <div className="flex shrink-0 items-center justify-between gap-3 bg-brand-500/10 px-4 py-2 text-sm text-brand-300">
          <span>New store: count your shelves once before the first sale. Scan each item or type the numbers.</span>
          <button type="button" onClick={() => setShow(true)} className="h-12 shrink-0 rounded-full bg-brand-500 px-5 text-sm font-semibold text-ink-950">
            Count stock
          </button>
        </div>
      ) : (
      <div className="mx-auto mb-3 flex w-full max-w-4xl flex-wrap items-center justify-between gap-3 rounded-3xl bg-brand-500/10 p-4 ring-1 ring-brand-500/30">
        <div className="flex items-center gap-3">
          <ClipboardList className="h-6 w-6 text-brand-500" strokeWidth={1.9} aria-hidden />
          <div>
            <div className="font-semibold text-white">Opening count</div>
            <div className="text-sm text-ink-400">{(!done?.startsWith("+1") && done) || "Count what's on your shelves before your first sale. You can add products in more than one go until the store trades."}</div>
          </div>
        </div>
        <PosButton variant="primary" onClick={() => setShow(true)}>
          Count stock
        </PosButton>
      </div>
      )}
      <Sheet
        open={show}
        onClose={() => setShow(false)}
        title="Opening count"
        subtitle="Scan each item to add one, or type the number on the shelf. Leave blank if none."
        size="full"
        footer={
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-ink-400" aria-live="polite">{lines.length ? `${lines.length} products · ${units} units` : "Nothing counted yet"}{show && done?.startsWith("+1") ? ` · ${done}` : ""}</span>
            <PosButton variant="primary" disabled={!lines.length || !pos.online} onClick={() => setConfirm(true)}>
              Save count
            </PosButton>
          </div>
        }
      >
        {error && <Alert className="mb-3">{error}</Alert>}
        {!pos.online && <Alert tone="warn" className="mb-3">Offline: the count saves once the till is back online.</Alert>}
        <div className="relative mb-3">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-500" aria-hidden />
          <TextInput
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), scan())}
            placeholder="Scan a barcode, or find a product"
            aria-label="Scan or find a product"
            className="rounded-full pl-12"
          />
        </div>
        <ul className="divide-y divide-ink-800">
          {shown.map((r, i) => (
            <li key={r.id}>
              {(i === 0 || shown[i - 1].cat !== r.cat) && <div className="eyebrow pb-1 pt-4">{r.cat?.name}</div>}
              <label className="flex min-h-14 items-center justify-between gap-4 py-1">
                <span className="min-w-0">
                  <span className="block truncate text-white">
                    {r.name} · {r.variant}
                  </span>
                  <span className="font-mono text-xs text-ink-450">{r.code ?? r.sku}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                <button type="button" onClick={() => bump(r.id, -1)} aria-label={`One less ${r.name} ${r.variant}`} className="grid h-12 w-12 place-items-center rounded-full text-ink-300 hover:bg-ink-850">
                  <Minus className="h-5 w-5" />
                </button>
                <TextInput
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={qty[r.id] ?? ""}
                  onChange={(e) => setQty((s) => ({ ...s, [r.id]: e.target.value }))}
                  aria-label={`Units of ${r.name} ${r.variant}`}
                  className="w-20 text-center tnum"
                />
                <button type="button" onClick={() => bump(r.id, 1)} aria-label={`One more ${r.name} ${r.variant}`} className="grid h-12 w-12 place-items-center rounded-full bg-ink-800 text-white hover:bg-ink-700">
                  <Plus className="h-5 w-5" />
                </button>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Sheet>
      <Confirm
        open={confirm}
        title="Save opening count?"
        body={`${lines.length} products, ${units} units go into stock at this store. After the first sale, use a stock take to correct counts.`}
        confirmLabel="Save count"
        busy={busy}
        onConfirm={save}
        onClose={() => setConfirm(false)}
      />
    </>
  );
}
