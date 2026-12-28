// One of the rep's orders: its lines and totals, where it stands, and the tax invoice once it has shipped.
import Link from "next/link";
import { FileText } from "lucide-react";
import { requireRep, repOrder } from "@/server/trade/visits";
import { invoiceUrl } from "@/server/invoices";
import { OrderStatusTag } from "@/components/trade/status";
import { PAY_LABEL } from "@/components/trade/format";
import { buttonClass } from "@/components/ui/button";
import { fmtDateTime } from "@/lib/format";
import { zar } from "@/lib/money";

export const metadata = { title: "Order" };

const NEXT: Record<string, string> = {
  PENDING_PAYMENT: "The pro forma invoice was emailed to the shop. HQ confirms the EFT, then the order is picked.",
  PLACED: "Confirmed. Stock is reserved and the warehouse picks it next.",
  PICKING: "Being picked at the warehouse.",
  READY: "Packed at the store and waiting for the shop to pick it up with its collection code.",
  SHIPPED: "Shipped. The tax invoice was emailed to the shop.",
  COLLECTED: "Collected. The tax invoice was emailed to the shop.",
  CANCELLED: "Cancelled. It no longer counts towards your sales.",
};

export default async function RepOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireRep();
  const o = await repOrder(user, (await params).id);
  return (
    <>
      <p className="tnum text-sm text-ink-300">{o.number} · {fmtDateTime(o.createdAt)}</p>
      <h1 className="mt-1 font-display text-2xl font-semibold text-white">{o.account.name}</h1>
      <p className="mt-2 flex items-center gap-2 text-sm text-ink-300">
        <OrderStatusTag status={o.status} />
        {PAY_LABEL[o.payMethod] ?? o.payMethod} · {o.fulfilment === "COLLECT" ? `Pickup at ${o.store.name}` : "Delivery"}
      </p>
      <p className="mt-4 text-sm text-ink-100">{NEXT[o.status]}</p>
      {o.saleId && (
        <a href={invoiceUrl(o.saleId)} target="_blank" rel="noreferrer" className={buttonClass("primary", "lg", "mt-4 w-full")}>
          <FileText className="h-5 w-5" aria-hidden />
          Tax invoice {o.invoiceNumber}
        </a>
      )}
      {o.saleId && (
        <Link href={`/rep/invoices/${o.saleId}`} className={buttonClass("outline-dark", "lg", "mt-2 w-full")}>
          Report a return, damage or loss
        </Link>
      )}
      <ul className="mt-6 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
        {o.lines.map((l) => (
          <li key={l.id} className="flex justify-between gap-3 px-4 py-3 text-sm">
            <span className="min-w-0 text-ink-100">
              {l.variant.product.name} · {l.variant.name}
              <span className="tnum block text-ink-300">{l.shippedQty != null && l.shippedQty !== l.qty ? `${l.shippedQty} of ${l.qty} shipped` : l.qty} at {zar(l.unitCents)}</span>
            </span>
            <span className="tnum shrink-0 text-white">{zar(Math.round(l.unitCents * (l.shippedQty ?? l.qty)))}</span>
          </li>
        ))}
      </ul>
      <dl className="tnum mt-4 space-y-1 rounded-2xl border border-ink-800 bg-ink-900 p-4 text-sm">
        <div className="flex justify-between"><dt className="text-ink-300">Goods, ex VAT</dt><dd className="text-white">{zar(o.subtotalCents)}</dd></div>
        {o.deliveryCents > 0 && <div className="flex justify-between"><dt className="text-ink-300">Delivery</dt><dd className="text-white">{zar(o.deliveryCents)}</dd></div>}
        {o.handlingCents > 0 && <div className="flex justify-between"><dt className="text-ink-300">Pickup handling</dt><dd className="text-white">{zar(o.handlingCents)}</dd></div>}
        <div className="flex justify-between"><dt className="text-ink-300">VAT</dt><dd className="text-white">{zar(o.vatCents)}</dd></div>
        <div className="flex justify-between font-semibold"><dt className="text-ink-100">Total, incl. VAT</dt><dd className="text-white">{zar(o.totalCents)}</dd></div>
      </dl>
      {o.reference && <p className="mt-3 text-sm text-ink-300">Shop&apos;s order number: {o.reference}</p>}
    </>
  );
}
