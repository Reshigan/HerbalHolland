// One visit, top to bottom in the order it happens: check in (the phone's location), who and what the shop needs,
// the quantities at trade prices, the order, check out.
import Link from "next/link";
import { ExternalLink, MapPin, Search } from "lucide-react";
import { collectStoresFor, requireRep, repShelves, repStoreIds, repStockStore, repVisit, visitBuyer, visitDc, visitQuote } from "@/server/trade/visits";
import { tradeRange } from "@/server/pricing";
import { getSettings } from "@/server/settings";
import { OrderStatusTag, AccountStatusTag } from "@/components/trade/status";
import { buttonClass } from "@/components/ui/button";
import { fmtDay, fmtTime } from "@/lib/format";
import { zar, vatOnExcl } from "@/lib/money";
import { TRADE_KINDS } from "@/lib/trade";
import { cleanLines, INTERESTS, mapUrl } from "@/lib/rep";
import { markVisitAction, placeOrderAction, saveLinesAction, saveVisitAction, sellNowAction } from "../../actions";
import { GpsForm, RepForm } from "../../ui";
import { inputClass } from "../../styles";

export const metadata = { title: "Visit" };

const H2 = ({ children }: { children: React.ReactNode }) => <h2 className="font-display text-lg font-semibold text-white">{children}</h2>;
const label = "text-sm text-ink-300";

export default async function VisitPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string }> }) {
  const user = await requireRep();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const v = await repVisit(user, id);
  const q = (sp.q ?? "").trim().slice(0, 60);
  const dc = await visitDc(v.account);
  // The search reads the shelf the goods leave from: the rep's own store when HQ set one, else the warehouse.
  const { own, stores } = await repShelves(user.id);
  const shelf = (own && stores[0]) || dc;
  const lines = cleanLines(v.lines);
  const [quote, found, settings] = await Promise.all([
    dc ? visitQuote(v, dc.id).catch(() => null) : null,
    shelf && q && !v.order && !v.saleId ? tradeRange(shelf.id, visitBuyer(v.account), { q, pageSize: 12 }) : null,
    getSettings(),
  ]);
  const priced = new Map((quote?.lines ?? []).map((l) => [l.variantId, l]));
  const exCents = quote?.exCents ?? 0;
  // Where the shop could pick the order up: our stores with click and collect, its own province first.
  // Only the stores this rep sells for, when HQ has set them.
  const mine = await repStoreIds(user.id);
  const pickup = v.account && quote?.lines.length && !v.order && !v.saleId ? (await collectStoresFor(quote.lines.map((l) => ({ variantId: l.variantId, qty: l.qty, regClass: l.regClass })), v.account, { pageSize: 50 })).rows.filter((p) => !mine || mine.includes(p.id)) : [];
  const van = await repStockStore(user);
  const maxOff = settings.trade.repDiscretionPct ?? 0;
  const rest = lines.filter((l) => !found?.rows.some((r) => r.variantId === l.variantId));
  const approved = v.account?.status === "APPROVED" || v.account?.status === "ON_HOLD";

  return (
    <>
      <p className="text-sm text-ink-300">{fmtDay(new Date(`${v.day}T12:00:00+02:00`))} · {TRADE_KINDS[v.kind]}</p>
      <h1 className="mt-1 font-display text-2xl font-semibold text-white">{v.storeName}</h1>
      {v.account ? (
        <p className="mt-2 flex items-center gap-2 text-sm text-ink-300">
          <span className="tnum">{v.account.number}</span>
          <AccountStatusTag status={v.account.status} />
        </p>
      ) : (
        <p className="mt-2 text-sm text-ink-300">
          No trade account yet.{" "}
          <Link href="/trade/apply" target="_blank" className="font-semibold text-brand-500 underline underline-offset-4">
            Open the application
          </Link>{" "}
          with the owner; HQ approves it and gives the account to you.
        </p>
      )}

      <section className="mt-6 rounded-2xl border border-ink-800 bg-ink-900 p-4">
        {!v.arrivedAt ? (
          <>
            <GpsForm action={markVisitAction.bind(null, v.id, "arrive")} label="Check in here" />
            <p className="mt-3 text-xs text-ink-450">Saves the time and where the phone is now. Your location is taken only when you check in and out.</p>
          </>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="flex items-center justify-between gap-3">
              <span className="text-ink-300">Checked in</span>
              <span className="tnum text-white">{fmtTime(v.arrivedAt)}</span>
            </p>
            <p className="flex items-center justify-between gap-3">
              <span className="text-ink-300">Location</span>
              {v.arrivedLat != null && v.arrivedLng != null ? (
                <a href={mapUrl(v.arrivedLat, v.arrivedLng)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-500">
                  <MapPin className="h-4 w-4" aria-hidden />
                  <span className="tnum">{v.arrivedLat.toFixed(5)}, {v.arrivedLng.toFixed(5)}</span>
                  {v.arrivedAccM != null && <span className="text-ink-300">within {v.arrivedAccM} m</span>}
                </a>
              ) : (
                <span className="text-ink-100">Not given by the phone</span>
              )}
            </p>
            {v.leftAt ? (
              <p className="flex items-center justify-between gap-3">
                <span className="text-ink-300">Checked out</span>
                <span className="tnum text-white">{fmtTime(v.leftAt)}</span>
              </p>
            ) : null}
          </div>
        )}
      </section>

      <section className="mt-8">
        <H2>The shop and what it needs</H2>
        <RepForm action={saveVisitAction.bind(null, v.id)} submit="Save" variant="outline-dark" className="mt-3">
          <div className="space-y-3">
            {!v.account && (
              <div>
                <label htmlFor="storeName" className={label}>Shop name</label>
                <input id="storeName" name="storeName" defaultValue={v.storeName} required minLength={2} maxLength={120} className={`${inputClass} mt-1`} />
                <input type="hidden" name="kind" value={v.kind} />
              </div>
            )}
            <div>
              <label htmlFor="contactName" className={label}>Who you saw</label>
              <input id="contactName" name="contactName" defaultValue={v.contactName ?? ""} maxLength={120} autoComplete="off" className={`${inputClass} mt-1`} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="phone" className={label}>Phone</label>
                <input id="phone" name="phone" type="tel" defaultValue={v.phone ?? ""} maxLength={30} autoComplete="off" className={`${inputClass} mt-1`} />
              </div>
              <div>
                <label htmlFor="city" className={label}>Town or suburb</label>
                <input id="city" name="city" defaultValue={v.city ?? ""} maxLength={80} className={`${inputClass} mt-1`} />
              </div>
            </div>
            <div>
              <label htmlFor="email" className={label}>Email</label>
              <input id="email" name="email" type="email" defaultValue={v.email ?? ""} maxLength={254} autoComplete="off" className={`${inputClass} mt-1`} />
            </div>
            <div>
              <label htmlFor="addressLine" className={label}>Street address</label>
              <input id="addressLine" name="addressLine" defaultValue={v.addressLine ?? ""} maxLength={160} className={`${inputClass} mt-1`} />
            </div>
            <fieldset>
              <legend className={label}>Interest</legend>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {Object.entries(INTERESTS).map(([k, text]) => (
                  <label key={k} className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-ink-700 bg-ink-900 px-3 text-sm text-ink-100 has-checked:border-brand-500 has-checked:text-white">
                    <input type="radio" name="interest" value={k} defaultChecked={v.interest === k} className="accent-brand-500" />
                    {text}
                  </label>
                ))}
              </div>
            </fieldset>
            <div>
              <label htmlFor="need" className={label}>What the shop needs</label>
              <textarea id="need" name="need" defaultValue={v.need ?? ""} maxLength={1000} rows={3} className={`${inputClass} mt-1 h-auto py-2`} />
            </div>
            <div>
              <label htmlFor="notes" className={label}>Your notes</label>
              <textarea id="notes" name="notes" defaultValue={v.notes ?? ""} maxLength={1000} rows={2} className={`${inputClass} mt-1 h-auto py-2`} />
            </div>
          </div>
        </RepForm>
      </section>

      <section className="mt-10">
        <H2>Quantities</H2>
        <p className="mt-1 text-sm text-ink-300">Trade prices, ex VAT{shelf ? `, stock at ${shelf.name}` : ""}.</p>
        {!dc ? (
          <p className="mt-3 rounded-xl border border-amber-500 px-3 py-2 text-sm text-ink-50">No warehouse is set up for trade orders yet. Ask HQ.</p>
        ) : v.order || v.saleId ? (
          <ul className="mt-3 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
            {lines.map((l) => (
              <li key={l.variantId} className="flex justify-between gap-3 px-4 py-3 text-sm">
                <span className="text-ink-100">{priced.get(l.variantId)?.name ?? "Item"}</span>
                <span className="tnum text-white">{l.qty}</span>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <form className="mt-3 flex gap-2" role="search">
              <label htmlFor="q" className="sr-only">Find a product</label>
              <input id="q" name="q" defaultValue={q} placeholder="Find a product" className={inputClass} />
              <button className={buttonClass("outline-dark", "lg", "shrink-0 px-4")} aria-label="Search">
                <Search className="h-5 w-5" aria-hidden />
              </button>
            </form>
            <RepForm action={saveLinesAction.bind(null, v.id)} submit="Save quantities" variant="outline-dark">
              {found && (
                <ul className="mt-3 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
                  {found.rows.map((r) => (
                    <li key={r.variantId} className="flex items-center gap-3 px-4 py-3">
                      <label htmlFor={`f-${r.variantId}`} className="min-w-0 flex-1 text-sm">
                        <span className="block text-ink-50">{r.productName} · {r.variantName}</span>
                        <span className="tnum text-ink-300">{zar(r.unitCents)} ex VAT ({zar(r.unitCents + vatOnExcl(r.unitCents))} incl.){r.caseQty > 1 ? `, cases of ${r.caseQty}` : ""} · {r.available} in stock</span>
                      </label>
                      <input id={`f-${r.variantId}`} name={`qty:${r.variantId}`} type="number" inputMode="numeric" min={0} step={r.caseQty} defaultValue={lines.find((l) => l.variantId === r.variantId)?.qty ?? ""} placeholder="0" className={`${inputClass} tnum w-20! shrink-0 text-right`} />
                    </li>
                  ))}
                  {!found.rows.length && <li className="px-4 py-4 text-sm text-ink-300">Nothing in the trade range matches “{q}”.</li>}
                </ul>
              )}
              {rest.length > 0 && (
                <>
                  <h3 className="mt-5 text-sm text-ink-300">On this visit</h3>
                  <ul className="mt-2 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
                    {rest.map((l) => {
                      const p = priced.get(l.variantId);
                      return (
                        <li key={l.variantId} className="flex items-center gap-3 px-4 py-3">
                          <label htmlFor={`l-${l.variantId}`} className="min-w-0 flex-1 text-sm">
                            <span className="block text-ink-50">{p?.name ?? "No longer in the trade range"}</span>
                            {p && <span className="tnum text-ink-300">{zar(p.unitPriceCents)} ex VAT each · {zar(p.exCents)}</span>}
                          </label>
                          <input id={`l-${l.variantId}`} name={`qty:${l.variantId}`} type="number" inputMode="numeric" min={0} step={p?.caseQty ?? 1} defaultValue={l.qty} className={`${inputClass} tnum w-20! shrink-0 text-right`} />
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
              {maxOff > 0 && lines.length > 0 && (
                <div className="mt-4">
                  <label htmlFor="discount" className={label}>Your discount on this order (%), up to {maxOff}%</label>
                  <input id="discount" name="discount" type="number" inputMode="decimal" min={0} max={maxOff} step={0.5} defaultValue={v.discountBps ? v.discountBps / 100 : ""} placeholder="0" className={`${inputClass} tnum mt-1`} />
                </div>
              )}
            </RepForm>
          </>
        )}
        {quote && (
          <dl className="tnum mt-4 space-y-1 rounded-2xl border border-ink-800 bg-ink-900 p-4 text-sm">
            <div className="flex justify-between"><dt className="text-ink-300">Goods, ex VAT{v.discountBps > 0 ? `, after your ${v.discountBps / 100}%` : ""}</dt><dd className="text-white">{zar(exCents)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-300">VAT, 15%</dt><dd className="text-white">{zar(quote.vatCents)}</dd></div>
            <div className="flex justify-between font-semibold"><dt className="text-ink-100">Goods, incl. VAT</dt><dd className="text-white">{zar(quote.totalCents)}</dd></div>
            {exCents < settings.trade.minOrderCents && <p className="pt-2 text-xs text-ink-300">Minimum order {zar(settings.trade.minOrderCents)} ex VAT. Delivery is added to the order.</p>}
          </dl>
        )}
      </section>

      {pickup.length > 0 && (
        <section className="mt-10">
          <H2>Stock in our stores</H2>
          <p className="mt-1 text-sm text-ink-300">For these quantities, if the shop wants to pick up.</p>
          <ul className="mt-3 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
            {pickup.map((p) => (
              <li key={p.id} className="px-4 py-3 text-sm">
                <p className="flex justify-between gap-3">
                  <span className="font-semibold text-white">{p.name}, {p.city}</span>
                  <span className={p.allInStock ? "text-leaf-400" : "text-amber-400"}>{p.allInStock ? "All in stock" : "Short"}</span>
                </p>
                {p.short.map((x) => (
                  <p key={x.variantId} className="tnum mt-1 text-ink-300">
                    {priced.get(x.variantId)?.name ?? "Item"}: {x.available} of {x.qty}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-10">
        <H2>Order</H2>
        {v.saleId ? (
          <Link href={`/rep/invoices/${v.saleId}`} className="mt-3 block rounded-2xl border border-ink-800 bg-ink-900 p-4 font-semibold text-white hover:border-brand-500">
            Sold from your stock: open the tax invoice
          </Link>
        ) : v.order ? (
          <Link href={`/rep/orders/${v.order.id}`} className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-ink-800 bg-ink-900 p-4 hover:border-brand-500">
            <span>
              <span className="tnum block font-semibold text-white">{v.order.number}</span>
              <span className="tnum text-sm text-ink-300">{zar(v.order.totalCents)} incl. VAT</span>
            </span>
            <OrderStatusTag status={v.order.status} />
          </Link>
        ) : !v.account ? (
          <p className="mt-2 text-sm text-ink-300">The quantities are kept on this visit. An order needs an approved trade account.</p>
        ) : !approved ? (
          <p className="mt-2 text-sm text-ink-300">This account is not approved yet, so it cannot order. The quantities are kept on this visit.</p>
        ) : !lines.length ? (
          <p className="mt-2 text-sm text-ink-300">Add quantities above to take an order.</p>
        ) : (
          <RepForm action={placeOrderAction.bind(null, v.id)} submit="Place the order" className="mt-3">
            <fieldset>
              <legend className={label}>Payment</legend>
              <div className="mt-1 grid gap-2">
                <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-ink-700 bg-ink-900 px-3 text-sm text-ink-100 has-checked:border-brand-500">
                  <input type="radio" name="payMethod" value="EFT" defaultChecked={v.account.terms !== "ACCOUNT"} className="accent-brand-500" />
                  EFT: the pro forma invoice is emailed to the shop now
                </label>
                {v.account.terms === "ACCOUNT" && v.account.status === "APPROVED" && (
                  <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-ink-700 bg-ink-900 px-3 text-sm text-ink-100 has-checked:border-brand-500">
                    <input type="radio" name="payMethod" value="ACCOUNT" defaultChecked className="accent-brand-500" />
                    On account, {v.account.paymentDays} days
                  </label>
                )}
                {pickup.length > 0 && (
                  <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-ink-700 bg-ink-900 px-3 text-sm text-ink-100 has-checked:border-brand-500">
                    <input type="radio" name="payMethod" value="CARD" className="accent-brand-500" />
                    Card at the store, when the shop picks it up
                  </label>
                )}
              </div>
            </fieldset>
            <fieldset className="mt-4">
              <legend className={label}>How the shop gets it</legend>
              <div className="mt-1 grid gap-2">
                <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-ink-700 bg-ink-900 px-3 text-sm text-ink-100 has-checked:border-brand-500">
                  <input type="radio" name="fulfilment" value="COURIER" defaultChecked className="accent-brand-500" />
                  Delivered from {dc?.name ?? "the warehouse"} to the account&apos;s address
                </label>
                {pickup.length > 0 && (
                  <div className="rounded-xl border border-ink-700 bg-ink-900 px-3 py-2 has-checked:border-brand-500">
                    <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-ink-100">
                      <input type="radio" name="fulfilment" value="COLLECT" className="accent-brand-500" />
                      The shop picks it up at one of your stores and pays there by card
                    </label>
                    <p className="text-xs text-ink-400">100 g or more comes from the DC to the store first; the shop gets the collection code when it&apos;s ready.</p>
                    <label htmlFor="storeId" className="sr-only">Pickup store</label>
                    <select id="storeId" name="storeId" defaultValue={pickup[0].id} className={`${inputClass} mb-1 mt-1`}>
                      {pickup.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}, {p.city}{p.allInStock ? "" : " (not all in stock)"}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </fieldset>
            <div className="mt-3">
              <label htmlFor="reference" className={label}>The shop&apos;s order number, if it has one</label>
              <input id="reference" name="reference" maxLength={60} autoComplete="off" className={`${inputClass} mt-1`} />
            </div>
            <p className="mt-3 text-xs text-ink-300">The tax invoice is issued when the order ships or is picked up. For a pickup the shop gets a collection code and shows it at the store.</p>
          </RepForm>
        )}
        {van && v.account && approved && lines.length > 0 && !v.order && !v.saleId && (
          <RepForm action={sellNowAction.bind(null, v.id)} submit="Sell now from my stock" variant="outline-dark" className="mt-8 border-t border-ink-800 pt-6">
            <h3 className="font-semibold text-white">Or hand the goods over now</h3>
            <p className="mt-1 text-sm text-ink-300">From your stock ({van.name}). The tax invoice is issued and emailed to the shop at once.</p>
            <label htmlFor="method" className={`${label} mt-3 block`}>How the shop pays</label>
            <select id="method" name="method" defaultValue={v.account.terms === "ACCOUNT" && v.account.status === "APPROVED" ? "ACCOUNT" : "EFT"} className={`${inputClass} mt-1`}>
              {v.account.terms === "ACCOUNT" && v.account.status === "APPROVED" && <option value="ACCOUNT">On account, {v.account.paymentDays} days</option>}
              <option value="EFT">EFT, paid now (you saw the proof)</option>
              <option value="CASH">Cash, paid to you now</option>
            </select>
            <label htmlFor="eftReference" className={`${label} mt-3 block`}>EFT reference, for an EFT</label>
            <input id="eftReference" name="eftReference" maxLength={60} autoComplete="off" className={`${inputClass} mt-1`} />
            <label className="mt-4 flex min-h-11 items-center gap-3 text-sm text-ink-100">
              <input type="checkbox" name="idChecked" required className="size-5 accent-brand-500" />
              I checked the ID of the person taking the goods: 18 or older
            </label>
          </RepForm>
        )}
      </section>

      {v.arrivedAt && !v.leftAt && (
        <section className="mt-10">
          <GpsForm action={markVisitAction.bind(null, v.id, "leave")} label="Check out" />
        </section>
      )}
      {v.account && (
        <p className="mt-8 text-center text-sm">
          <Link href={`/rep/customers#${v.account.id}`} className="inline-flex items-center gap-1 text-ink-300 underline underline-offset-4">
            <ExternalLink className="h-4 w-4" aria-hidden />
            Customer details
          </Link>
        </p>
      )}
    </>
  );
}
