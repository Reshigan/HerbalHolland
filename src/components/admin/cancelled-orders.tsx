// Cancelled orders under an order list: one closed group, so they never mix with live work. Opens in place (native details).
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { zar } from "@/lib/money";
import { fmtDateTime } from "@/lib/format";

export type CancelledOrder = { id: string; code: string; createdAt: Date; totalCents: number; customer: { firstName: string; lastName: string | null }; store?: { name: string } };

export function CancelledOrders({ orders, total, href, allHref, open }: { orders: CancelledOrder[]; total: number; href: (o: CancelledOrder) => string; allHref: string; open?: boolean }) {
  if (!total) return null;
  return (
    <details open={open} className="group/fold border-t border-ink-100" data-testid="cancelled-orders">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-ink-700 hover:text-ink-900 sm:px-5 [&::-webkit-details-marker]:hidden">
        <span>
          Cancelled <span className="tnum font-medium text-ink-500">({total})</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-ink-500 transition-transform group-open/fold:rotate-180" strokeWidth={1.9} aria-hidden />
      </summary>
      <ul className="divide-y divide-ink-100 border-t border-ink-100">
        {orders.map((o) => (
          <li key={o.id}>
            <Link href={href(o)} className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm hover:bg-ink-50 sm:px-5">
              <span className="font-mono font-semibold text-ink-900">{o.code}</span>
              <span className="min-w-0 flex-1 truncate text-ink-700">
                {o.customer.firstName} {o.customer.lastName ?? ""}
                {o.store ? `, ${o.store.name}` : ""}
              </span>
              <span className="text-xs text-ink-500">{fmtDateTime(o.createdAt)}</span>
              <span className="tnum font-medium text-ink-700">{zar(o.totalCents)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {total > orders.length && (
        <Link href={allHref} className="flex min-h-11 items-center border-t border-ink-100 px-4 text-sm font-semibold text-brand-700 sm:px-5">
          See all {total} cancelled orders
        </Link>
      )}
    </details>
  );
}
