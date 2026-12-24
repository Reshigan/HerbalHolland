"use client";
// Opening count: a new store counts each item on its shelves once, on the till. Selling can start before it is finished:
// items stay on the list until they are counted. Afterwards counts are corrected with a stock take.
import { useEffect, useMemo, useState } from "react";
import { ClipboardList, Minus, Plus, Search } from "lucide-react";
import { zar, parseRand } from "@/lib/money";
import { CATEGORY_RULES } from "@/lib/new-item";
import { api, errorText } from "./lib/api";
import { usePos } from "./context";
import { Alert, Confirm, Field, PosButton, SelectInput, Sheet, TextInput } from "./ui";

/** `strip`: the slim bar under the till header, so a new store sees the count from its first login. */
export function OpeningCount({ strip = false }: { strip?: boolean }) {
  const pos = usePos();
  const [open, setOpen] = useState(false); // the store may still take its opening count
  const [closed, setClosed] = useState<Set<string>>(new Set()); // items counted already, or received another way
  const [show, setShow] = useState(false);
  const [q, setQ] = useState("");
  const [qty, setQty] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ name: string } | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null); // the item just added: its quantity gets the cursor

  const load = () =>
    api<{ open: boolean; closed: string[] }>("/api/pos/stock/opening").then(
      (r) => {
        setClosed(new Set(r.closed));
        setOpen(r.open);
      },
      () => setOpen(false),
    );
  useEffect(() => {
    if (pos.online) load();
  }, [pos.online]);

  const rows = useMemo(() => {
    const cats = new Map(pos.boot.categories.map((c, i) => [c.id, { name: c.name, i }]));
    return pos.boot.products
      .flatMap((p) => p.variants.map((v) => ({ id: v.id, name: p.name, variant: v.name, sku: v.sku, code: v.code, cat: cats.get(p.categoryId) })))
      .filter((r) => !closed.has(r.id))
      .sort((a, b) => (a.cat?.i ?? 99) - (b.cat?.i ?? 99) || a.name.localeCompare(b.name));
  }, [pos.boot, closed]);
  useEffect(() => {
    if (!focusId || adding || !rows.some((r) => r.id === focusId)) return;
    const t = setTimeout(() => {
      const el = document.getElementById(`count-${focusId}`);
      el?.scrollIntoView({ block: "center" });
      el?.focus({ preventScroll: true });
      setFocusId(null);
    }, 50); // after the closed sheet has handed focus back
    return () => clearTimeout(t);
  }, [focusId, adding, rows]);
  const term = q.trim().toLowerCase();
  const shown = term ? rows.filter((r) => `${r.name} ${r.variant} ${r.sku} ${r.code ?? ""}`.toLowerCase().includes(term)) : rows;
  const lines = rows.filter((r) => qty[r.id]).map((r) => ({ variantId: r.id, qty: Number(qty[r.id]) })).filter((l) => Number.isInteger(l.qty) && l.qty >= 0); // a typed 0 counts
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
      await Promise.all([load(), pos.refreshBoot()]);
    } catch (e) {
      setError(errorText(e));
      await load(); // another till may have counted some of these
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  if (!open || (strip && !rows.length && !show)) return null;
  return (
    <>
      {strip ? (
        <div className="flex shrink-0 items-center justify-between gap-3 bg-brand-500/10 px-4 py-2 text-sm text-brand-300">
          <span>{rows.length} products not counted yet. Scan each item or type the number on the shelf.</span>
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
            <div className="text-sm text-ink-400">{(!done?.startsWith("+1") && done) || "Count what's on your shelves. You can stop and carry on later, and sell in between: each item is counted once."}</div>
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
        subtitle="Scan each item to add one, or type the number on the shelf. Leave blank what you have not counted."
        size="full"
        footer={
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-ink-400" aria-live="polite">{lines.length ? `${lines.length} ${lines.length === 1 ? "product" : "products"} · ${units} ${units === 1 ? "unit" : "units"}` : "Nothing counted yet"}{show && done?.startsWith("+1") ? ` · ${done}` : ""}</span>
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
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="text-sm text-ink-400">{term && !shown.length ? `Nothing found for "${q.trim()}".` : "Not on the list?"}</span>
          <PosButton disabled={!pos.online} onClick={() => setAdding({ name: q.trim() })}>
            <Plus className="h-5 w-5" aria-hidden /> Add item
          </PosButton>
        </div>
        <ul className="divide-y divide-ink-800">
          {shown.map((r, i) => (
            <li key={r.id}>
              {(i === 0 || shown[i - 1].cat !== r.cat) && <div className="eyebrow pb-1 pt-4">{r.cat?.name}</div>}
              <label className="flex min-h-14 items-center justify-between gap-4 py-1">
                <span className="min-w-0">
                  <span className="block text-white">
                    {r.name} · {r.variant}
                  </span>
                  <span className="font-mono text-xs text-ink-450">{r.code ?? r.sku}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                <button type="button" onClick={() => bump(r.id, -1)} aria-label={`One less ${r.name} ${r.variant}`} className="grid h-12 w-12 place-items-center rounded-full text-ink-300 hover:bg-ink-850">
                  <Minus className="h-5 w-5" />
                </button>
                <TextInput
                  id={`count-${r.id}`}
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
      {adding && (
        <NewItem
          name={adding.name}
          onClose={() => setAdding(null)}
          onReady={(variantId) => {
            setQ("");
            setFocusId(variantId);
            setAdding(null);
          }}
        />
      )}
      <Confirm
        open={confirm}
        title="Save opening count?"
        body={`${lines.length} products, ${units} units go into stock at this store. Each item is counted once: use a stock take to correct it later.`}
        confirmLabel="Save count"
        busy={busy}
        onConfirm={save}
        onClose={() => setConfirm(false)}
      />
    </>
  );
}

type Checked = {
  name: string; variant: string; sku: string; errors: string[]; warnings: string[]; newSize: boolean;
  similar: { variantId: string; label: string }[];
  exact: { variantId: string; label: string; priceCents: number; usable: boolean } | null;
};

/** Adds an item the catalogue doesn't have: fill in, see it tidied and checked by the server, then create it. */
function NewItem({ name, onClose, onReady }: { name: string; onClose: () => void; onReady: (variantId: string) => void }) {
  const pos = usePos();
  const categories = pos.boot.categories.filter((c) => c.slug in CATEGORY_RULES);
  const [f, setF] = useState({ name, variant: "", category: "", price: "", dealQty: "", dealPrice: "" });
  const [checked, setChecked] = useState<Checked | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const priceCents = parseRand(f.price);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const dealQty = f.dealQty.trim() ? Number(f.dealQty) : null;
  const dealCents = f.dealPrice.trim() ? parseRand(f.dealPrice) : null;
  const item = { name: f.name, variant: f.variant, category: f.category, priceCents, dealQty, dealCents };

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const check = () =>
    run(async () => {
      if (priceCents === null) throw new Error("Type the price in rand, for example 120 or 120.50");
      if (f.dealQty.trim() && !(Number.isInteger(dealQty) && dealQty! >= 2)) throw new Error("For a deal, type how many are bought together, 2 or more");
      if (f.dealPrice.trim() && dealCents === null) throw new Error("Type the deal price in rand, for example 90");
      setChecked(await api<Checked>("/api/pos/stock/opening/item", { method: "POST", body: item }));
    });
  const save = (body: object) =>
    run(async () => {
      const r = await api<{ variantId: string }>("/api/pos/stock/opening/item", { method: "POST", body });
      await pos.refreshBoot();
      onReady(r.variantId);
    });

  const exact = checked?.exact;
  const canCreate = checked && !exact && !checked.errors.length;
  return (
    <Sheet
      open
      onClose={onClose}
      title={checked ? "Check the item" : "Add an item"}
      subtitle={checked ? undefined : "For stock on your shelf that is not on the list. We check it before it is added."}
      size="md"
      footer={
        // The keys keep these as separate buttons. Reusing one would turn "Change it" into a submit button in mid-click and check again.
        checked ? (
          <div key="checked" className="flex justify-end gap-3">
            <PosButton onClick={() => (setChecked(null), setError(null))} disabled={busy}>Change it</PosButton>
            {canCreate && (
              <PosButton variant="primary" busy={busy} disabled={busy} onClick={() => save({ ...item, confirm: true })}>
                Add item
              </PosButton>
            )}
          </div>
        ) : (
          <div key="form" className="flex justify-end">
            <PosButton type="submit" form="new-item" variant="primary" busy={busy} disabled={busy}>Check item</PosButton>
          </div>
        )
      }
    >
      {error && <Alert className="mb-4">{error}</Alert>}
      {!checked ? (
        <form id="new-item" className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => (e.preventDefault(), void check())}>
          <Field label="Name" htmlFor="ni-name" className="sm:col-span-2">
            <TextInput id="ni-name" autoFocus required maxLength={200} value={f.name} onChange={set("name")} autoComplete="off" />
          </Field>
          <Field label="Category" htmlFor="ni-cat" className="sm:col-span-2">
            <SelectInput id="ni-cat" required value={f.category} onChange={set("category")}>
              <option value="" disabled>Choose a category</option>
              {categories.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
            </SelectInput>
          </Field>
          <Field label="Size" htmlFor="ni-size" hint={f.category ? `For example ${CATEGORY_RULES[f.category].units}` : "As printed on the pack"}>
            <TextInput id="ni-size" required maxLength={100} value={f.variant} onChange={set("variant")} autoComplete="off" />
          </Field>
          <Field label="Shelf price, VAT included" htmlFor="ni-price" hint="In rand">
            <TextInput id="ni-price" required inputMode="decimal" value={f.price} onChange={set("price")} autoComplete="off" />
          </Field>
          <Field label="Deal: how many together" htmlFor="ni-deal-qty" hint="Leave empty if there is no deal. For example 2">
            <TextInput id="ni-deal-qty" inputMode="numeric" value={f.dealQty} onChange={set("dealQty")} autoComplete="off" />
          </Field>
          <Field label="Deal: price for them together" htmlFor="ni-deal-price" hint="In rand. For example 90">
            <TextInput id="ni-deal-price" inputMode="decimal" value={f.dealPrice} onChange={set("dealPrice")} autoComplete="off" />
          </Field>
        </form>
      ) : (
        <div className="space-y-4">
          {exact ? (
            <Alert tone={exact.usable ? "info" : "danger"}>
              {exact.usable ? `We already have ${exact.label} at ${zar(exact.priceCents)}. Use that one.` : `${exact.label} is in the catalogue but switched off. Ask HQ to switch it on.`}
            </Alert>
          ) : (
            <>
              <div className="rounded-2xl bg-ink-850 p-4">
                <div className="text-lg font-semibold text-white">{checked.name} · {checked.variant}</div>
                <div className="mt-1 text-sm text-ink-300">
                  {categories.find((c) => c.slug === f.category)?.name} · {zar(priceCents ?? 0)}
                  {dealQty && dealCents ? ` · ${dealQty} for ${zar(dealCents)}` : ""}
                </div>
                {!checked.errors.length && <div className="mt-1 font-mono text-xs text-ink-400">{checked.sku}</div>}
                {checked.newSize && <div className="mt-2 text-sm text-ink-300">New size of a product we already have.</div>}
              </div>
              {checked.errors.map((m) => <Alert key={m}>{m}</Alert>)}
              {checked.warnings.map((m) => <Alert key={m} tone="warn">{m}</Alert>)}
            </>
          )}
          {(exact?.usable ? [exact] : checked.similar).length > 0 && (
            <div>
              {!exact && <h3 className="mb-1 text-sm font-semibold text-ink-300">Is it one of these?</h3>}
              <ul className="divide-y divide-ink-800">
                {(exact?.usable ? [exact] : checked.similar).map((s) => (
                  <li key={s.variantId} className="flex min-h-14 items-center justify-between gap-3 py-1">
                    <span className="min-w-0 text-white">{s.label}</span>
                    <PosButton className="shrink-0" disabled={busy} onClick={() => save({ variantId: s.variantId })}>Use this one</PosButton>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
