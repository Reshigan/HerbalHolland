// HQ → Trade → Returns and claims: goods a shop sent back, that arrived damaged or that were lost on the way, logged
// against a tax invoice by the rep. Approving credits the invoice (a credit note on the account, or money back the way
// it was paid) and, for a return that can be sold again, puts the goods back into stock.
import Link from "next/link";
import { listClaims } from "@/server/trade/visits";
import { db } from "@/server/db";
import { qs } from "@/server/hq/form";
import { PageHeader } from "@/components/ui/page";
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TabLinks } from "@/components/ui/tabs";
import { Field, Input, Checkbox } from "@/components/ui/form";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Pagination, pageParam } from "@/components/ui/pagination";
import { EmptyState } from "@/components/ui/page";
import { BackLink } from "@/components/hq/ui";
import { asList, inBatches } from "@/lib/json-list";
import { CLAIM_KINDS, type ClaimLine } from "@/lib/rep";
import { fmtDateTime } from "@/lib/format";
import { zar } from "@/lib/money";
import { tradeScope } from "../scope";
import { decideClaimAction } from "../reps/actions";

export const metadata = { title: "Trade returns and claims" };

const TABS = { OPEN: "Waiting", APPROVED: "Credited", DECLINED: "Declined" } as const;
type Status = keyof typeof TABS;

export default async function ClaimsPage({ searchParams }: { searchParams: Promise<{ status?: string; page?: string }> }) {
  const sp = await searchParams;
  const s = await tradeScope();
  const status: Status = sp.status && sp.status in TABS ? (sp.status as Status) : "OPEN";
  const page = pageParam(sp.page);
  // Claims cross regions, as reps do: the HQ team decides them.
  const { rows, total, pageSize } = s.networkWide ? await listClaims({ status, page }) : { rows: [], total: 0, pageSize: 25 };
  const uniq = <T,>(xs: T[]) => [...new Set(xs)];
  const [sales, accounts, people, credits] = await Promise.all([
    inBatches(uniq(rows.map((r) => r.saleId)), (part) => db.sale.findMany({ where: { id: { in: part } }, select: { id: true, number: true, storeId: true, store: { select: { name: true } }, lines: { select: { id: true, qty: true, totalCents: true, variant: { select: { name: true, product: { select: { name: true } } } } } } } })),
    inBatches(uniq(rows.map((r) => r.tradeAccountId)), (part) => db.tradeAccount.findMany({ where: { id: { in: part } }, select: { id: true, name: true, number: true } })),
    inBatches(uniq(rows.map((r) => r.repId).filter((x): x is string => !!x)), (part) => db.user.findMany({ where: { id: { in: part } }, select: { id: true, name: true } })),
    inBatches(rows.map((r) => r.creditSaleId).filter((x): x is string => !!x), (part) => db.sale.findMany({ where: { id: { in: part } }, select: { id: true, number: true, totalCents: true } })),
  ]);
  const by = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));
  const [saleOf, accountOf, repOf, creditOf] = [by(sales), by(accounts), by(people), by(credits)];
  return (
    <>
      <BackLink href="/hq/trade/reps">Sales reps</BackLink>
      <PageHeader overline="Trade" title="Returns and claims" description="Goods returned, damaged on arrival or lost in transit, reported by a rep against a tax invoice. Approving credits the shop: what was on account comes off the account, what was paid goes back the way it was paid (pay an EFT back by hand). Credits come off the rep's incentive." />
      <TabLinks current={`/hq/trade/claims${qs({ status: status === "OPEN" ? undefined : status })}`} tabs={(Object.keys(TABS) as Status[]).map((k) => ({ href: `/hq/trade/claims${qs({ status: k === "OPEN" ? undefined : k })}`, label: TABS[k] }))} />
      <div className="mt-4 space-y-4">
        {rows.map((c) => {
          const sale = saleOf.get(c.saleId);
          const account = accountOf.get(c.tradeAccountId);
          const credit = c.creditSaleId ? creditOf.get(c.creditSaleId) : null;
          const lines = asList<ClaimLine>(c.lines).map((l) => ({ ...l, line: sale?.lines.find((x) => x.id === l.saleLineId) }));
          const value = lines.reduce((sum, l) => sum + (l.line ? Math.round((l.line.totalCents * l.qty) / l.line.qty) : 0), 0);
          return (
            <Card key={c.id}>
              <CardBody>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink-900">
                      {CLAIM_KINDS[c.kind]} · {account ? <Link href={`/hq/trade/accounts/${account.id}`} className="hover:text-brand-700">{account.name}</Link> : "Account"}
                    </p>
                    <p className="tnum text-sm text-ink-500">
                      Invoice {sale?.number} · from {sale?.store.name} · {fmtDateTime(c.createdAt)} · {c.repId ? (repOf.get(c.repId)?.name ?? "A rep") : "HQ"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tnum font-display text-lg font-semibold text-ink-900">{zar(value)}</p>
                    <p className="text-xs text-ink-500">incl. VAT</p>
                  </div>
                </div>
                <ul className="mt-3 text-sm text-ink-700">
                  {lines.map((l) => (
                    <li key={l.saleLineId}>
                      <span className="tnum font-semibold text-ink-900">{l.qty}</span> of {l.line?.qty ?? "?"} · {l.line ? `${l.line.variant.product.name} · ${l.line.variant.name}` : "Item"}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 rounded-xl bg-ink-50 px-3 py-2 text-sm text-ink-800">{c.note}</p>
                {c.status === "OPEN" ? (
                  <div className="mt-4 grid gap-4 border-t border-ink-100 pt-4 md:grid-cols-2">
                    <ActionForm action={decideClaimAction.bind(null, c.id)}>
                      <input type="hidden" name="decision" value="approve" />
                      {c.kind === "RETURN" ? (
                        <Checkbox name="restock" label={`The goods are back at ${sale?.store.name ?? "the store"} and can be sold again`} description="Ticked: they go back into stock there. Not ticked: they are written off." />
                      ) : (
                        <p className="text-sm text-ink-600">The goods are written off: nothing goes back into stock.</p>
                      )}
                      <Field label="Note (optional)" htmlFor={`ok-${c.id}`} className="mt-3">
                        <Input id={`ok-${c.id}`} name="note" maxLength={500} />
                      </Field>
                      <div className="mt-3">
                        <SubmitButton pendingLabel="Crediting…">Approve and credit {zar(value)}</SubmitButton>
                      </div>
                    </ActionForm>
                    <ActionForm action={decideClaimAction.bind(null, c.id)}>
                      <input type="hidden" name="decision" value="decline" />
                      <Field label="Why it is declined" htmlFor={`no-${c.id}`}>
                        <Input id={`no-${c.id}`} name="note" maxLength={500} required />
                      </Field>
                      <div className="mt-3">
                        <SubmitButton variant="outline" pendingLabel="Saving…">Decline</SubmitButton>
                      </div>
                    </ActionForm>
                  </div>
                ) : (
                  <p className="mt-4 flex flex-wrap items-center gap-2 border-t border-ink-100 pt-4 text-sm text-ink-600">
                    <Badge tone={c.status === "APPROVED" ? "green" : "neutral"}>{TABS[c.status]}</Badge>
                    {credit && <span className="tnum">Credit note {credit.number}, {zar(-credit.totalCents)}</span>}
                    {c.status === "APPROVED" && <span>{c.restocked ? "Goods back in stock" : "Goods written off"}</span>}
                    {c.decisionNote && <span>· {c.decisionNote}</span>}
                    {c.decidedAt && <span>· {fmtDateTime(c.decidedAt)}</span>}
                  </p>
                )}
              </CardBody>
            </Card>
          );
        })}
        {!rows.length && <EmptyState title={status === "OPEN" ? "Nothing is waiting" : "None yet"}>{s.networkWide ? "Reps report returns, damages and goods lost in transit from an invoice in the rep app." : "Returns and claims are for the HQ team."}</EmptyState>}
      </div>
      <Pagination page={page} pageSize={pageSize} total={total} href={(p) => `/hq/trade/claims${qs({ status: status === "OPEN" ? undefined : status, page: p > 1 ? String(p) : undefined })}`} />
    </>
  );
}
