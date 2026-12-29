// The orders the rep took, newest first.
import Link from "next/link";
import { requireRep, repOrders, repSpotSales } from "@/server/trade/visits";
import { OrderStatusTag } from "@/components/trade/status";
import { fmtDay } from "@/lib/format";
import { zar } from "@/lib/money";

export const metadata = { title: "Orders" };

export default async function RepOrders() {
  const user = await requireRep();
  const [orders, spot] = await Promise.all([repOrders(user.id), repSpotSales(user.id)]);
  return (
    <>
      <h1 className="font-display text-2xl font-semibold text-white">Orders</h1>
      <ul className="mt-5 space-y-2">
        {orders.map((o) => (
          <li key={o.id}>
            <Link href={`/rep/orders/${o.id}`} className="block rounded-2xl border border-ink-800 bg-ink-900 p-4 hover:border-brand-500">
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold text-white">{o.account.name}</p>
                <OrderStatusTag status={o.status} />
              </div>
              <p className="tnum mt-1 text-sm text-ink-300">
                {o.number} · {fmtDay(o.createdAt)} · {zar(o.subtotalCents)} ex VAT{o.invoiceNumber ? ` · invoice ${o.invoiceNumber}` : ""}
              </p>
            </Link>
          </li>
        ))}
        {!orders.length && <li className="rounded-2xl border border-dashed border-ink-700 p-6 text-center text-sm text-ink-300">No orders yet. Take one from a visit.</li>}
      </ul>
      {spot.length > 0 && (
        <>
          <h2 className="mt-10 font-display text-lg font-semibold text-white">Sold from your stock</h2>
          <ul className="mt-3 space-y-2">
            {spot.map((x) => (
              <li key={x.id}>
                <Link href={`/rep/invoices/${x.id}`} className="block rounded-2xl border border-ink-800 bg-ink-900 p-4 hover:border-brand-500">
                  <p className="font-semibold text-white">{x.tradeAccount?.name}</p>
                  <p className="tnum mt-1 text-sm text-ink-300">
                    {x.number} · {fmtDay(x.createdAt)} · {zar(x.totalCents - x.vatCents)} ex VAT
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
