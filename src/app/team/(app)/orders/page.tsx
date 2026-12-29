// Orders: the store's pick board (the till's own, orderBoard): online orders and wholesale pre-orders collected here.
// Staff start packing and mark them ready on the phone; the handover (collection code, ID check, payment) is on the till.
import { ShieldCheck } from "lucide-react";
import { db } from "@/server/db";
import { orderBoard } from "@/server/pos/orders";
import { requireTeam } from "@/server/team";
import { fmtTime, timeAgo } from "@/lib/format";
import { zar } from "@/lib/money";
import { count, lateToPack } from "@/lib/team";
import { MoveButton } from "./move";

export const metadata = { title: "Orders" };
export const dynamic = "force-dynamic";

const STATUS: Record<string, string> = { PLACED: "To pack", PICKING: "Being packed", READY: "Ready for collection", OUT_FOR_DELIVERY: "Out for delivery", COMPLETED: "Handed over today" };
const DC: Record<string, string> = { DRAFT: "not sent to the DC yet", SUBMITTED: "waiting for the DC", APPROVED: "the DC is packing it", SHIPPED: "on its way from the DC", RECEIVED: "received from the DC", REJECTED: "the DC turned it down", CANCELLED: "the DC order was cancelled" };
const ORDER = ["PLACED", "PICKING", "READY", "OUT_FOR_DELIVERY", "COMPLETED"];

export default async function TeamOrders() {
  const t = await requireTeam();
  const [cards, transfers] = await Promise.all([
    orderBoard(t.store.id),
    db.tradeOrder.findMany({ where: { storeId: t.store.id, fulfilment: "COLLECT", status: { in: ["PLACED", "PICKING", "READY"] }, transferId: { not: null } }, select: { id: true, transferId: true } }),
  ]);
  const pos = transfers.length ? await db.stockOrder.findMany({ where: { id: { in: transfers.map((x) => x.transferId!) } }, select: { id: true, number: true, status: true } }) : [];
  const dcOf = new Map(transfers.map((x) => [x.id, pos.find((p) => p.id === x.transferId) ?? null]));
  const now = new Date();
  const groups = ORDER.map((s) => ({ status: s, cards: cards.filter((c) => c.status === s) })).filter((g) => g.cards.length);
  return (
    <>
      <h1 className="font-display text-2xl font-semibold text-white">Orders</h1>
      <p className="mt-1 text-sm text-ink-300">Online orders and wholesale pre-orders for this store.</p>
      <p className="mt-3 flex items-start gap-2 rounded-2xl border border-ink-800 bg-ink-900 px-4 py-3 text-sm text-ink-100">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-500" strokeWidth={1.9} aria-hidden />
        <span>Hand orders over at the till. It checks the collection code and the collector&apos;s ID (adults 18+), and takes payment if anything is owed.</span>
      </p>
      {!groups.length && <p className="mt-6 rounded-2xl border border-dashed border-ink-700 p-6 text-center text-sm text-ink-300">No orders right now. New ones show here as soon as they come in.</p>}
      {groups.map((g) => (
        <section key={g.status} className="mt-6" aria-labelledby={`h-${g.status}`}>
          <h2 id={`h-${g.status}`} className="font-display text-lg font-semibold text-white">
            {STATUS[g.status]} <span className="tnum text-ink-300">({g.cards.length})</span>
          </h2>
          <ul className="mt-2 space-y-2">
            {g.cards.map((c) => {
              const trade = c.trade ?? null;
              const dc = trade ? dcOf.get(trade.id) : null;
              const late = !trade && lateToPack({ status: c.status, createdAt: new Date(c.placedAt), pickupAt: c.pickupAt ? new Date(c.pickupAt) : null }, now);
              const firstName = c.customer.name.split(/\s+/)[0];
              return (
                <li key={c.id} id={`${trade ? "t" : "o"}-${c.id}`} className="scroll-mt-20 rounded-2xl border border-ink-800 bg-ink-900 p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate font-semibold text-white">
                      {c.code} · {trade ? trade.account.name : firstName}
                    </p>
                    <p className="tnum shrink-0 text-sm text-ink-300">{c.pickupAt ? `Pickup ${fmtTime(c.pickupAt)}` : timeAgo(c.placedAt, now)}</p>
                  </div>
                  <p className="mt-1 text-sm text-ink-300">
                    {trade ? "Wholesale pre-order" : c.fulfilment === "COLLECT" ? "Click & collect" : "Delivery"} · {count(c.units, "unit")}
                    {!trade && (c.paid ? " · paid" : ` · ${zar(c.dueCents)} to pay at the till`)}
                    {trade && (trade.payMethod === "CARD" ? " · pays by card at the till" : trade.payMethod === "ACCOUNT" ? " · on account" : " · paid to HQ")}
                    {late && <span className="ml-2 font-semibold text-amber-300">Late</span>}
                  </p>
                  {trade && <p className="mt-1 text-sm text-ink-300">{dc ? `${dc.number}: ${DC[dc.status] ?? dc.status}` : "Pack it from stock here"}</p>}
                  {c.licensed && <p className="mt-1 text-xs font-semibold text-amber-300">An authorised dispenser hands this over</p>}
                  <details className="mt-2">
                    <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-brand-500">{count(c.lines.length, "line")}</summary>
                    <ul className="mt-1 space-y-1 text-sm text-ink-100">
                      {c.lines.map((l, i) => (
                        <li key={i} className="flex gap-3">
                          <span className="tnum w-8 shrink-0 text-right font-semibold text-white">{l.qty}×</span>
                          <span className="min-w-0">{l.name} <span className="text-ink-300">{l.variantName} · {l.sku}</span></span>
                        </li>
                      ))}
                    </ul>
                  </details>
                  {c.status === "PLACED" && <MoveButton kind={trade ? "trade" : "online"} id={c.id} to="PICKING" label="Start packing" />}
                  {c.status === "PICKING" && (
                    <MoveButton kind={trade ? "trade" : "online"} id={c.id} to="READY" label="Ready for collection" disabled={!!dc && dc.status !== "RECEIVED"} hint={dc && dc.status !== "RECEIVED" ? "Ready once the DC delivery is received at the store." : c.fulfilment !== "COLLECT" ? "Ready for the driver or courier." : undefined} />
                  )}
                  {c.status === "READY" && <p className="mt-3 text-sm text-ink-300">Waiting at the counter{c.readyAt ? ` since ${fmtTime(c.readyAt)}` : ""}. Hand it over on the till.</p>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
