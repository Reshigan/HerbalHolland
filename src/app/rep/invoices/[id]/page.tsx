// One of the rep's tax invoices (an order that shipped, or a sale from their own stock): its lines, the invoice
// itself, and reporting goods returned, damaged on arrival or lost in transit for HQ to credit.
import { notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { claimableSale, repOwnsSale, requireRep } from "@/server/trade/visits";
import { db } from "@/server/db";
import { invoiceUrl } from "@/server/invoices";
import { buttonClass } from "@/components/ui/button";
import { asList } from "@/lib/json-list";
import { CLAIM_KINDS, type ClaimLine } from "@/lib/rep";
import { fmtDateTime, fmtDay } from "@/lib/format";
import { zar } from "@/lib/money";
import { claimAction } from "../../actions";
import { RepForm } from "../../ui";
import { inputClass } from "../../styles";

export const metadata = { title: "Invoice" };

const STATUS = { OPEN: "Waiting for HQ", APPROVED: "Credited", DECLINED: "Declined" } as const;
const label = "text-sm text-ink-300";

export default async function RepInvoice({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireRep();
  const { id } = await params;
  if (!(await repOwnsSale(user.id, id))) notFound();
  const c = await claimableSale(id);
  if (!c) notFound();
  const claims = await db.tradeClaim.findMany({ where: { saleId: id }, orderBy: { createdAt: "desc" } });
  const name = new Map(c.lines.map((l) => [l.id, l.name]));
  const left = c.lines.filter((l) => l.qty > l.taken);
  return (
    <>
      <p className="tnum text-sm text-ink-300">{c.sale.number} · {fmtDateTime(c.sale.createdAt)}</p>
      <h1 className="mt-1 font-display text-2xl font-semibold text-white">{c.sale.tradeAccount?.name}</h1>
      <a href={invoiceUrl(c.sale.id)} target="_blank" rel="noreferrer" className={buttonClass("primary", "lg", "mt-4 w-full")}>
        <FileText className="h-5 w-5" aria-hidden />
        Tax invoice {c.sale.number}
      </a>
      <ul className="mt-6 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
        {c.lines.map((l) => (
          <li key={l.id} className="flex justify-between gap-3 px-4 py-3 text-sm">
            <span className="min-w-0 text-ink-100">
              {l.name}
              <span className="tnum block text-ink-300">{l.qty} at {zar(l.unitPriceCents)}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="tnum mt-3 text-sm text-ink-300">Total {zar(c.sale.totalCents)} incl. VAT</p>

      {claims.length > 0 && (
        <section className="mt-10">
          <h2 className="font-display text-lg font-semibold text-white">Reported on this invoice</h2>
          <ul className="mt-3 space-y-2">
            {claims.map((k) => (
              <li key={k.id} className="rounded-2xl border border-ink-800 bg-ink-900 p-4 text-sm">
                <p className="flex justify-between gap-3 font-semibold text-white">
                  <span>{CLAIM_KINDS[k.kind]}</span>
                  <span className={k.status === "OPEN" ? "text-brand-500" : "text-ink-100"}>{STATUS[k.status]}</span>
                </p>
                <p className="mt-1 text-ink-300">
                  {asList<ClaimLine>(k.lines).map((l) => `${l.qty} × ${name.get(l.saleLineId) ?? "item"}`).join(", ")} · {fmtDay(k.createdAt)}
                </p>
                <p className="mt-1 text-ink-100">{k.note}</p>
                {k.decisionNote && <p className="mt-1 text-ink-300">HQ: {k.decisionNote}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {left.length > 0 && (
        <section className="mt-10">
          <h2 className="font-display text-lg font-semibold text-white">Report a return, damage or loss</h2>
          <p className="mt-1 text-sm text-ink-300">HQ checks it and credits the shop. Nothing is credited until HQ approves.</p>
          <RepForm action={claimAction.bind(null, c.sale.id)} submit="Send to HQ" className="mt-3">
            <label htmlFor="kind" className={label}>What happened</label>
            <select id="kind" name="kind" defaultValue="" required className={`${inputClass} mt-1`}>
              <option value="" disabled>Choose one</option>
              {Object.entries(CLAIM_KINDS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <ul className="mt-4 space-y-3">
              {left.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3">
                  <label htmlFor={`qty:${l.id}`} className="min-w-0 text-sm text-ink-100">
                    {l.name}
                    <span className="tnum block text-xs text-ink-300">up to {l.qty - l.taken}</span>
                  </label>
                  <input id={`qty:${l.id}`} name={`qty:${l.id}`} type="number" inputMode="numeric" min={0} max={l.qty - l.taken} step={1} placeholder="0" className={`${inputClass} tnum w-24 shrink-0 text-right`} />
                </li>
              ))}
            </ul>
            <label htmlFor="note" className={`${label} mt-4 block`}>What you saw</label>
            <textarea id="note" name="note" rows={3} required minLength={5} maxLength={1000} className={`${inputClass} mt-1 h-auto py-3`} />
          </RepForm>
        </section>
      )}
    </>
  );
}
