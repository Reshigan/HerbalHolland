"use client";
import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { placeOrderAction, type CheckoutState } from "@/app/(shop)/checkout/actions";
import { SlipLine, SlipNote, slipButton, slipLeader, slipInput, slipLink } from "./slip-parts";
import { VoucherCode } from "./voucher-code";
import { FieldRow, SelectInput, TextInput, inputClass } from "./ui";
import { fmtPoints, POINT_VALUE_CENTS } from "@/lib/loyalty-rules";
import { zar } from "@/lib/money";
import { cn } from "@/lib/cn";

export type Fulfil = "COLLECT" | "SAME_DAY" | "COURIER";
export type FulfilOption = { key: Fulfil; ok: boolean; reason?: string; feeCents: number; maxPoints: number };
export type CollectStore = { id: string; slots: { value: string; label: string }[]; name: string; suburb: string; city: string; hasAll: boolean; missing: number; km: number | null; openLabel: string; open: boolean; ready?: string /* "Usually ready within 2 hours", "Ready tomorrow from 09:00" */ };
export type SummaryLine = { variantId: string; name: string; variant: string; qty: number; grossCents: number };
export type AddressFields = { addressLine: string; suburb: string; city: string; province: string; postalCode: string; notes?: string };
export type SavedAddress = AddressFields & { id: string; label: string; isDefault: boolean };

const LABEL: Record<Fulfil, string> = { COLLECT: "Click & collect", SAME_DAY: "Same-day delivery", COURIER: "Courier delivery" };
const SECTION = "border-t border-ink-100 pb-8 pt-5";
const HEAD = "menu-name text-2xl text-ink-100";
const EMPTY: AddressFields = { addressLine: "", suburb: "", city: "", province: "", postalCode: "", notes: "" };

export function CheckoutForm(props: {
  options: FulfilOption[]; // only what some store can serve (never an empty list: courier is always there)
  deliveryOnly: boolean; // no store trading yet
  collectOnly?: boolean; // delivery is not open yet: /legal/delivery is the collection policy
  payInStoreOnly?: boolean; // online payment is off, or (medical mode) licensed medicines are in the bag
  onlineOff?: boolean; // no live payment keys yet: every order is paid at the counter
  medical?: boolean; // THC mode: "medicines" wording is for medical mode only
  onlineNote: string; // how "Pay online now" pays
  stores: CollectStore[];
  defaultStoreId: string | null;
  lines: SummaryLine[];
  subtotalCents: number;
  discounts: { name: string; cents: number }[];
  totalCents: number;
  vatCents: number;
  memberSavingsCents: number;
  tierName: string;
  balance: number;
  minRedeem: number;
  address: AddressFields | null; // the last order's address, when the member has none saved
  addresses: SavedAddress[]; // the member's saved addresses (default first)
  estimates: { collect: string; sameDay: string; courier: Record<string, string> }; // when it arrives, by province code ("" = anywhere)
  voucher: { code: string; balanceCents: number } | null; // a valid gift voucher in the bag
  voucherError: string | null;
  voucherCode: string | null;
  provinces: [string, string][];
  sameDayNote: string;
  courierNote: string;
  blocked: string | null;
}) {
  const [state, action, pending] = useActionState<CheckoutState, FormData>(placeOrderAction, {});
  const typed = state.values; // the address as typed, after an error (the form resets once the action returns)
  const first = props.options.find((o) => o.ok)?.key ?? props.options[0].key;
  const canCollect = props.options.some((o) => o.key === "COLLECT");
  const [fulfilment, setFulfilment] = useState<Fulfil>(first);
  const [storeId, setStoreId] = useState(props.defaultStoreId ?? props.stores.find((s) => s.hasAll)?.id ?? "");
  const [picked, setPickupAt] = useState(""); // held here, or the form's reset after a server error would lose it
  const [pay, setPay] = useState<"ONLINE" | "IN_STORE">(props.payInStoreOnly ? "IN_STORE" : "ONLINE");
  const [usePts, setUsePts] = useState(false);
  const opt = props.options.find((o) => o.key === fulfilment)!;
  const [points, setPoints] = useState(opt.maxPoints);
  const pts = usePts ? Math.min(points, opt.maxPoints) : 0;
  const total = props.totalCents + opt.feeCents;
  const payIn = fulfilment === "COLLECT" ? pay : "ONLINE";
  const afterPoints = total - pts * POINT_VALUE_CENTS;
  // A gift voucher pays after points with online payment; a pay-in-store order keeps the code for the counter, where the till takes it.
  const voucherCents = props.voucher && payIn === "ONLINE" ? Math.min(props.voucher.balanceCents, afterPoints) : 0;
  const due = afterPoints - voucherCents;
  const storesSorted = useMemo(() => props.stores, [props.stores]);
  const chosen = props.stores.find((s) => s.id === storeId);
  // The earliest time until the member picks another; a time this store doesn't offer falls back to its earliest too.
  const pickupAt = chosen?.slots.some((t) => t.value === picked) ? picked : (chosen?.slots[0]?.value ?? "");
  const [allStores, setAllStores] = useState(!chosen);
  // Why Place order is off when it's about the store: said in one line under the button's own alerts.
  const noStore = fulfilment === "COLLECT" && !storeId;
  const whyOff = !noStore ? null : !props.stores.length ? "No store can take this order for collection right now." : props.stores.some((s) => s.hasAll) ? "Choose a store to collect from." : "No store has everything in your bag. Choose a store to see what is short, or change your bag.";
  // The delivery address: the default saved address, else the last order's; a chip fills the fields, which stay editable.
  const initial = useMemo<AddressFields>(() => {
    if (typed) return { addressLine: typed.addressLine, suburb: typed.suburb, city: typed.city, province: typed.province, postalCode: typed.postalCode, notes: typed.notes };
    const d = props.addresses.find((a) => a.isDefault) ?? props.addresses[0];
    return d ? { addressLine: d.addressLine, suburb: d.suburb, city: d.city, province: d.province, postalCode: d.postalCode, notes: d.notes ?? "" } : props.address ? { ...props.address, notes: "" } : EMPTY;
  }, [typed, props.addresses, props.address]);
  const [addr, setAddr] = useState<AddressFields>(initial);
  const [label, setLabel] = useState(typed?.addressLabel ?? props.addresses.find((a) => a.isDefault)?.label ?? "Home");
  const usingId = props.addresses.find((a) => a.addressLine === addr.addressLine && a.postalCode === addr.postalCode)?.id ?? null;
  const set = (k: keyof AddressFields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setAddr((a) => ({ ...a, [k]: e.target.value }));
  const arrives = fulfilment === "COLLECT" ? props.estimates.collect : fulfilment === "SAME_DAY" ? props.estimates.sameDay : (props.estimates.courier[addr.province] ?? props.estimates.courier[""]);

  // The voucher and promo forms live in the summary, outside the checkout form (a form can't hold another form);
  // the submit button targets the checkout form by id.
  return (
    <div className="grid grid-cols-1 gap-8 min-[660px]:grid-cols-[minmax(0,1fr)_20rem] min-[660px]:gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-14">
      {/* The form is a container: its own width, not the screen's, decides when fields sit side by side. */}
      <form id="checkout-form" action={action} className="@container">
        <input type="hidden" name="fulfilment" value={fulfilment} />
        <input type="hidden" name="payMethod" value={payIn} />
        <input type="hidden" name="points" value={pts} />
        {/* 1. Fulfilment */}
        <section aria-labelledby="co-how" className={SECTION}>
          <h2 id="co-how" className={HEAD}>
            <span className="mr-2 text-ink-400">1</span>How would you like it?
          </h2>
          {props.deliveryOnly && <p className="mt-1 text-sm text-ink-300">Delivery only for now. Our stores open soon.</p>}
          <div className="mt-3 border-t border-ink-700" role="radiogroup" aria-labelledby="co-how">
            {props.options.map((o) => {
              const on = o.key === fulfilment;
              const when = o.key === "COLLECT" ? props.estimates.collect : o.key === "SAME_DAY" ? props.estimates.sameDay : (props.estimates.courier[addr.province] ?? props.estimates.courier[""]);
              // After the cut-off, "same-day" arrives the next working day: say so.
              const name = o.key === "SAME_DAY" && props.estimates.sameDay !== "Today" ? "Next-day delivery" : LABEL[o.key];
              return (
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  key={o.key}
                  disabled={!o.ok}
                  onClick={() => {
                    setFulfilment(o.key);
                    setPoints(o.maxPoints);
                  }}
                  className={row(on, !o.ok)}
                >
                  <Dot on={on} />
                  <span className="min-w-0 flex-1">
                    <span className="menu-name block text-xl">{name}</span>
                    <span className={cn("mt-0.5 block text-[0.8125rem]", on ? "text-ink-700" : "text-ink-300")}>{!o.ok ? o.reason : o.key === "COLLECT" ? (chosen?.ready ?? `Ready ${when.toLowerCase()}`) : `Arrives ${when}`}</span>
                  </span>
                  {o.ok && <span className="menu-price shrink-0 text-xl">{o.feeCents ? zar(o.feeCents) : "Free"}</span>}
                </button>
              );
            })}
          </div>
          {fulfilment !== "COLLECT" && (
            <p className="mt-3 text-sm leading-relaxed text-ink-300">
              ID (18+) checked on delivery. {fulfilment === "SAME_DAY" ? props.sameDayNote : props.courierNote}
            </p>
          )}
        </section>

        {/* 2. Where */}
        {fulfilment === "COLLECT" ? (
          <section aria-labelledby="co-where" className={SECTION}>
            <h2 id="co-where" className={HEAD}>
              <span className="mr-2 text-ink-400">2</span>Collect from
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-300">Bring your ID (18+) and your collection code.</p>
            <input type="hidden" name="storeId" value={storeId} />
            <ul className="mt-3 max-h-[26rem] overflow-y-auto border-t border-ink-700" role="radiogroup" aria-labelledby="co-where">
              {(allStores ? storesSorted : storesSorted.filter((s) => s.id === storeId)).map((s) => {
                const on = s.id === storeId;
                return (
                  <li key={s.id}>
                    <button type="button" role="radio" aria-checked={on} onClick={() => (setStoreId(s.id), setAllStores(false))} className={row(on)}>
                      <Dot on={on} />
                      <span className="min-w-0 flex-1">
                        <span className="menu-name block text-xl">{s.name}</span>
                        <span className={cn("mt-0.5 block text-[0.8125rem]", on ? "text-ink-700" : "text-ink-300")}>
                          {s.suburb}, {s.city}
                          {s.km != null && (s.km < 0.05 ? " · Your store" : ` · ${s.km < 10 ? s.km.toFixed(1) : Math.round(s.km)} km away`)} · <span className={s.open && !on ? "text-leaf-100" : undefined}>{s.openLabel}</span>
                        </span>
                        <span className={cn("mt-0.5 block text-[0.8125rem] font-semibold", on ? "text-ink-950" : s.hasAll ? "text-leaf-100" : "text-amber-100")}>{s.hasAll ? "Everything in stock" : `${s.missing} item${s.missing === 1 ? "" : "s"} short`}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {!allStores && storesSorted.length > 1 && (
              <button type="button" onClick={() => setAllStores(true)} className="inline-flex min-h-11 items-center text-sm font-semibold text-ink-100 underline underline-offset-4">
                Change store
              </button>
            )}
            {state.fields?.storeId && <p className="mt-2 text-sm text-rose-100">{state.fields.storeId}</p>}
            {!!chosen?.slots.length && (
              <div className="mt-5">
                <FieldRow label="Pick-up time" htmlFor="co-pickup" error={state.fields?.pickupAt}>
                  <SelectInput id="co-pickup" name="pickupAt" required value={pickupAt} onChange={(e) => setPickupAt(e.target.value)} aria-invalid={!!state.fields?.pickupAt} className={slipInput}>
                    {chosen.slots.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </SelectInput>
                </FieldRow>
              </div>
            )}
          </section>
        ) : (
          <section aria-labelledby="co-where" className={SECTION}>
            <h2 id="co-where" className={HEAD}>
              <span className="mr-2 text-ink-400">2</span>Deliver to
            </h2>
            {props.addresses.length > 0 && (
              <div className="mt-3">
                <p className="text-[0.8125rem] font-semibold text-ink-300">Your addresses</p>
                <ul className="mt-2 flex flex-wrap gap-2" aria-label="Saved addresses">
                  {props.addresses.map((a) => {
                    const on = a.id === usingId;
                    return (
                      <li key={a.id} className="max-w-full">
                        <button
                          type="button"
                          aria-pressed={on}
                          onClick={() => {
                            setAddr({ addressLine: a.addressLine, suburb: a.suburb, city: a.city, province: a.province, postalCode: a.postalCode, notes: a.notes ?? "" });
                            setLabel(a.label);
                          }}
                          className={cn("inline-flex min-h-11 max-w-full items-center rounded-[3px] border px-3.5 py-2 text-left text-sm transition-colors", on ? "border-ink-100 bg-ink-100 text-ink-950" : "border-ink-600 text-ink-100 hover:border-ink-100")}
                        >
                          <span className="min-w-0 truncate">
                            <span className="font-semibold">{a.label}</span> · {a.addressLine}, {a.suburb}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setAddr(EMPTY);
                        setLabel("Other");
                      }}
                      className="inline-flex min-h-11 items-center rounded-[3px] border border-dashed border-ink-600 px-3.5 py-2 text-sm text-ink-300 hover:border-ink-100 hover:text-ink-100"
                    >
                      New address
                    </button>
                  </li>
                </ul>
                <p className="mt-2 text-[0.8125rem] text-ink-400">{usingId ? "Using this address. Edit anything below." : "Fill in the address below; we'll save it for next time."}</p>
              </div>
            )}
            <div className="mt-4 grid grid-cols-1 gap-4 @md:grid-cols-2">
              <FieldRow label="Street address" htmlFor="co-line" error={state.fields?.addressLine} className="@md:col-span-2">
                <TextInput id="co-line" name="addressLine" autoComplete="address-line1" value={addr.addressLine} onChange={set("addressLine")} required aria-invalid={!!state.fields?.addressLine} className={slipInput} />
              </FieldRow>
              <FieldRow label="Suburb" htmlFor="co-suburb" error={state.fields?.suburb}>
                <TextInput id="co-suburb" name="suburb" autoComplete="address-level3" value={addr.suburb} onChange={set("suburb")} required aria-invalid={!!state.fields?.suburb} className={slipInput} />
              </FieldRow>
              <FieldRow label="Town or city" htmlFor="co-city" error={state.fields?.city}>
                <TextInput id="co-city" name="city" autoComplete="address-level2" value={addr.city} onChange={set("city")} required aria-invalid={!!state.fields?.city} className={slipInput} />
              </FieldRow>
              <FieldRow label="Province" htmlFor="co-prov" error={state.fields?.province}>
                <SelectInput id="co-prov" name="province" value={addr.province} onChange={set("province")} required aria-invalid={!!state.fields?.province} className={slipInput}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {props.provinces.map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </SelectInput>
              </FieldRow>
              <FieldRow label="Postal code" htmlFor="co-post" error={state.fields?.postalCode}>
                <TextInput id="co-post" name="postalCode" inputMode="numeric" autoComplete="postal-code" maxLength={4} value={addr.postalCode} onChange={set("postalCode")} required aria-invalid={!!state.fields?.postalCode} className={slipInput} />
              </FieldRow>
              <FieldRow label="Delivery notes (optional)" htmlFor="co-notes" className="@md:col-span-2" hint="Gate code, complex name, where to leave the driver's details…">
                <textarea id="co-notes" name="notes" rows={2} maxLength={200} value={addr.notes ?? ""} onChange={set("notes")} className={cn(inputClass, slipInput, "py-3")} />
              </FieldRow>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 @md:col-span-2">
                <label className="flex min-h-11 items-center gap-2 text-sm text-ink-100">
                  <input type="checkbox" name="saveAddress" value="yes" defaultChecked className="h-5 w-5 accent-brand-500" /> Save this address
                </label>
                <label className="flex items-center gap-2 text-sm text-ink-100">
                  as
                  <select name="addressLabel" value={label} onChange={(e) => setLabel(e.target.value)} className={cn(inputClass, slipInput, "h-11 w-28 cursor-pointer")} aria-label="Address label">
                    {["Home", "Work", "Other"].map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <input type="hidden" name="saveAddress" value="no" />
              </div>
            </div>
            <p className="mt-3 text-sm text-ink-300">
              Arrives <strong className="text-ink-100">{arrives}</strong>
              {fulfilment === "COURIER" && !addr.province ? " (choose your province for a closer estimate)" : ""}
            </p>
          </section>
        )}

        {/* 3. Payment */}
        <section aria-labelledby="co-pay" className={cn(SECTION, "pb-0")}>
          <h2 id="co-pay" className={HEAD}>
            <span className="mr-2 text-ink-400">3</span>Payment
          </h2>
          <div className="mt-3 border-t border-ink-700" role="radiogroup" aria-labelledby="co-pay">
            {(
              [
                ["ONLINE", "Pay online now", props.onlineNote],
                ["IN_STORE", "Pay when you collect", "Card or cash at the counter"],
              ] as const
            ).filter(([k]) => k === "ONLINE" || canCollect).map(([k, l, sub]) => {
              const disabled = (k === "IN_STORE" && fulfilment !== "COLLECT") || (k === "ONLINE" && !!props.payInStoreOnly);
              const on = payIn === k;
              return (
                <button type="button" role="radio" aria-checked={on} key={k} disabled={disabled} onClick={() => setPay(k)} className={row(on, disabled)}>
                  <Dot on={on} />
                  <span className="min-w-0 flex-1">
                    <span className="menu-name block text-xl">{l}</span>
                    <span className={cn("mt-0.5 block text-[0.8125rem]", on ? "text-ink-700" : "text-ink-300")}>{disabled ? (k === "ONLINE" ? props.onlineOff ? "Not open yet: order now, pay at the store" : props.medical ? "Licensed medicines are paid for at the counter" : "Licensed products are paid for at the counter" : "Only for click & collect") : sub}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {props.balance > 0 && (
            <div className="border-b border-ink-700 py-3.5">
              <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4">
                <span>
                  <span className="menu-name block text-xl text-ink-100">Use my points</span>
                  <span className="mt-0.5 block text-[0.8125rem] text-ink-300">
                    You have {fmtPoints(props.balance)}
                    {opt.maxPoints ? ` · up to ${fmtPoints(opt.maxPoints)} on this order` : props.balance < props.minRedeem ? ` · redeem from ${props.minRedeem}` : " · not available on this order"}
                  </span>
                </span>
                <input type="checkbox" checked={usePts} disabled={!opt.maxPoints} onChange={(e) => setUsePts(e.target.checked)} className="h-6 w-6 shrink-0 cursor-pointer accent-brand-500 disabled:cursor-not-allowed" />
              </label>
              {usePts && opt.maxPoints > 0 && (
                <div className="mt-3 flex items-center gap-4">
                  <input type="range" min={props.minRedeem} max={opt.maxPoints} value={Math.max(props.minRedeem, Math.min(points, opt.maxPoints))} onChange={(e) => setPoints(Number(e.target.value))} className="h-11 flex-1 accent-brand-500" aria-label="Points to redeem" />
                  <span className="menu-price w-24 text-right text-xl text-ink-100">−{zar(pts * POINT_VALUE_CENTS)}</span>
                </div>
              )}
            </div>
          )}

        </section>
      </form>

      {/* Summary: the till slip */}
      <aside className="lg:sticky lg:top-28 lg:self-start">
        <h2 className={cn(HEAD, "border-t border-ink-100 pt-5")}>Order summary</h2>
        <div className="mt-3 space-y-2">
          {props.lines.map((l) => (
            <SlipLine
              key={l.variantId}
              label={
                <>
                  <span className="tnum text-ink-400">{l.qty}×</span> {l.name}, {l.variant}
                </>
              }
              amount={zar(l.grossCents)}
            />
          ))}
        </div>
        <div className="mt-3 space-y-2 border-t border-ink-700 pt-3">
          {props.discounts.map((d) => (
            <SlipLine key={d.name} tone="saving" label={d.name} amount={`−${zar(d.cents)}`} />
          ))}
          <SlipLine label={fulfilment === "COLLECT" ? "Collection" : "Delivery"} amount={opt.feeCents ? zar(opt.feeCents) : "Free"} />
          {pts > 0 && <SlipLine tone="saving" label={`Points (${fmtPoints(pts)})`} amount={`−${zar(pts * POINT_VALUE_CENTS)}`} />}
          {voucherCents > 0 && <SlipLine tone="saving" label={<span className="block truncate">Gift voucher {props.voucher!.code}</span>} amount={`−${zar(voucherCents)}`} />}
          <div className="flex items-baseline pt-2 text-ink-100">
            <span className="menu-name text-2xl font-black">{payIn === "IN_STORE" ? "To pay in store" : "To pay"}</span>
            <span aria-hidden className={slipLeader} />
            <span className="menu-price shrink-0 text-[2.5rem] font-black">{zar(due)}</span>
          </div>
          {props.vatCents > 0 && <p className="text-right text-xs text-ink-400">Prices include VAT</p>}
        </div>

        <div className="mt-5">
          {props.memberSavingsCents > 0 && (
            <SlipNote>
              <span className="font-semibold text-brand-500">
                Includes {zar(props.memberSavingsCents)} off with your {props.tierName} price.
              </span>
            </SlipNote>
          )}
          <div className="border-t border-ink-700 py-3.5">
            <p className="mb-2 text-sm font-semibold text-ink-100">Gift voucher</p>
            <VoucherCode code={props.voucherCode} applied={props.voucher ? { balanceCents: props.voucher.balanceCents, appliedCents: voucherCents } : null} error={props.voucherError} payAtCounter={props.onlineOff} />
            {props.voucher && payIn === "IN_STORE" && !props.onlineOff && <p className="mt-2 text-[0.8125rem] leading-relaxed text-amber-100">Paying in store? Keep the code: the counter takes gift vouchers when you collect. To use it on this order now, choose Pay online.</p>}
          </div>

          {props.blocked && (
            <SlipNote tone="warn" role="alert">
              {props.blocked}
            </SlipNote>
          )}
          {state.error && (
            <SlipNote tone="danger" role="alert">
              <p>{state.error}</p>
              {!!state.alternatives?.length && (
                <div className="mt-2.5">
                  <p className="text-[0.8125rem] text-ink-300">These stores have everything:</p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {state.alternatives.map((a) => (
                      <button key={a.id} type="button" onClick={() => setStoreId(a.id)} className={cn("min-h-11 rounded-[3px] border px-3.5 text-sm font-semibold", a.id === storeId ? "border-ink-100 bg-ink-100 text-ink-950" : "border-ink-600 text-ink-100 hover:border-ink-100")}>
                        {a.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </SlipNote>
          )}
          {whyOff && !props.blocked && (
            <SlipNote id="co-why-off" tone="warn" role="status">
              {whyOff}
            </SlipNote>
          )}
        </div>

        <p className="mt-3 text-center text-[0.8125rem] leading-relaxed text-ink-300">{fulfilment === "COLLECT" && chosen ? `Collect at ${chosen.name} · ID (18+) required` : fulfilment === "COLLECT" ? "ID (18+) required on collection" : "Secure checkout · ID (18+) checked on delivery"}</p>
        <button form="checkout-form" disabled={pending || !!props.blocked || !opt.ok || noStore} aria-describedby={whyOff && !props.blocked ? "co-why-off" : undefined} className={cn(slipButton, "mt-3")}>
          {pending ? "Placing your order…" : payIn === "ONLINE" && due > 0 ? `Continue to payment · ${zar(due)}` : `Place order · ${zar(due)}`}
        </button>
        <p className="mt-1 text-center text-[0.8125rem] text-ink-300">
          <Link href="/legal/returns" target="_blank" rel="noopener" className={cn(slipLink, "inline-flex min-h-11 items-center px-1 font-normal text-ink-300")}>
            Returns &amp; refunds
          </Link>
          {" · "}
          <Link href="/legal/delivery" target="_blank" rel="noopener" className={cn(slipLink, "inline-flex min-h-11 items-center px-1 font-normal text-ink-300")}>
            {props.collectOnly ? "Collection policy" : "Delivery policy"}
          </Link>
        </p>
      </aside>
    </div>
  );
}

/** A choice row: a real radio (role) that inverts when chosen. */
const row = (on: boolean, off = false) =>
  cn("flex min-h-14 w-full items-center gap-3 border-b border-ink-700 px-3 py-3 text-left transition-colors", on ? "border-ink-100 bg-ink-100 text-ink-950" : "text-ink-100 hover:bg-ink-900", off && "cursor-not-allowed opacity-50 hover:bg-transparent");

function Dot({ on }: { on: boolean }) {
  return <span aria-hidden className={cn("h-4 w-4 shrink-0 rounded-full", on ? "border-[5px] border-ink-950" : "border-2 border-ink-400")} />;
}
