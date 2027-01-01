// HQ → Trade → Sales reps: each rep's sales today, this week and this month against their targets, the incentive so
// far, and (HQ administrators) how they are paid. Reps sign in to the rep app on their phones (/rep).
import Link from "next/link";
import { db } from "@/server/db";
import { can } from "@/server/hq/guard";
import { repSales, tradeReps } from "@/server/trade/visits";
import { PageHeader, EmptyState } from "@/components/ui/page";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { ActionButton, ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { Table, Th, Td, Tr } from "@/components/ui/table";
import { centsToInput, zarWhole } from "@/lib/money";
import { timeAgo } from "@/lib/format";
import { REP_PAY, type Progress } from "@/lib/rep";
import { tradeScope } from "../scope";
import { addRep, resetRepPassword, saveRepPlan, setRepActive, setRepStock, setRepStores } from "./actions";
import { asList } from "@/lib/json-list";

export const metadata = { title: "Sales reps" };

const cell = (p: Progress) => (
  <>
    <span className="tnum font-semibold text-ink-900">{zarWhole(p.salesCents)}</span>
    {p.targetCents > 0 && <span className="tnum block text-xs text-ink-500">{p.pct}% of {zarWhole(p.targetCents)}</span>}
  </>
);

export default async function RepsPage() {
  const s = await tradeScope();
  const admin = can(s.user, "admin");
  const reps = s.networkWide ? await tradeReps() : []; // figures across the whole network: not for a region's view
  const [sales, accounts, warehouses, openClaims, retail] = await Promise.all([
    Promise.all(reps.map((r) => repSales(r.id))),
    db.tradeAccount.groupBy({ by: ["repId"], where: { repId: { in: reps.map((r) => r.id) }, status: { not: "CLOSED" } }, _count: true }),
    db.store.findMany({ where: { kind: "WAREHOUSE", status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    db.tradeClaim.count({ where: { status: "OPEN" } }),
    db.store.findMany({ where: { kind: "RETAIL", status: { not: "CLOSED" } }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
  ]);
  const held = new Map(accounts.map((a) => [a.repId, a._count]));
  return (
    <>
      <PageHeader
        overline="Trade"
        title="Sales reps"
        description="Reps visit shops with the rep app on their phones: each visit keeps the time and the phone's location, what the shop needs and the order. Sales are the orders a rep took and what they sold from their own stock, ex VAT, without cancelled orders. The incentive is worked out on invoices that are paid, less credits."
        actions={
          <>
            <ButtonLink href="/hq/trade/claims" variant="outline">Returns and claims{openClaims ? ` (${openClaims})` : ""}</ButtonLink>
            <ButtonLink href="/hq/trade/visits" variant="outline">Visit log</ButtonLink>
          </>
        }
      />
      <Card>
        <Table minWidth="66rem">
          <thead>
            <Tr>
              <Th>Rep</Th>
              <Th align="right">Today</Th>
              <Th align="right">This week</Th>
              <Th align="right">This month</Th>
              <Th align="right">Invoiced, month</Th>
              <Th align="right">Paid</Th>
              <Th align="right">Incentive so far</Th>
              <Th align="right">Accounts</Th>
              <Th>Last sign-in</Th>
            </Tr>
          </thead>
          <tbody>
            {reps.map((r, i) => (
              <Tr key={r.id}>
                <Td>
                  <Link href={`/hq/trade/visits?rep=${r.id}`} className="font-semibold text-ink-900 hover:text-brand-700">{r.name}</Link>
                  <span className="block text-xs text-ink-500">{r.phone ?? r.email}{admin && ` · ${REP_PAY[sales[i].plan.pay]}`}{!r.active && " · switched off"}</span>
                </Td>
                <Td align="right">{cell(sales[i].day)}</Td>
                <Td align="right">{cell(sales[i].week)}</Td>
                <Td align="right">{cell(sales[i].month)}</Td>
                <Td align="right" className="tnum">{zarWhole(sales[i].invoicedCents)}</Td>
                <Td align="right" className="tnum">{zarWhole(sales[i].paidCents)}{sales[i].cashCents > 0 && <span className="block text-xs text-ink-500">{zarWhole(sales[i].cashCents)} in cash</span>}</Td>
                <Td align="right" className="tnum">{admin ? zarWhole(sales[i].incentiveCents) : "—"}</Td>
                <Td align="right" className="tnum">{held.get(r.id) ?? 0}</Td>
                <Td className="text-ink-500">{r.lastLoginAt ? timeAgo(r.lastLoginAt) : "Never"}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        {!reps.length && <EmptyState title="No sales reps yet">{admin ? "Add the first rep below." : "An HQ administrator adds reps."}</EmptyState>}
      </Card>

      {admin && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {reps.map((r, i) => {
            const p = sales[i].plan;
            return (
              <Card key={r.id}>
                <CardHeader title={r.name} description="Pay, targets and incentive. Targets are sales ex VAT; leave one empty for no target." action={!r.active ? <Badge tone="neutral">Switched off</Badge> : undefined} />
                <CardBody>
                  <ActionForm action={saveRepPlan.bind(null, r.id)}>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Paid by" htmlFor={`pay-${r.id}`}>
                        <Select id={`pay-${r.id}`} name="pay" defaultValue={p.pay}>
                          {Object.entries(REP_PAY).map(([k, label]) => (
                            <option key={k} value={k}>{label}</option>
                          ))}
                        </Select>
                        <FieldError name="pay" />
                      </Field>
                      <Field label="Monthly salary (R)" htmlFor={`salary-${r.id}`} hint="Not used for commission only">
                        <Input id={`salary-${r.id}`} name="salary" inputMode="decimal" defaultValue={p.salaryCents ? centsToInput(p.salaryCents) : ""} />
                        <FieldError name="salary" />
                      </Field>
                      <Field label="Commission (% of sales)" htmlFor={`commission-${r.id}`} hint="Not used for a fixed salary">
                        <Input id={`commission-${r.id}`} name="commission" inputMode="decimal" defaultValue={p.commissionBps ? String(p.commissionBps / 100) : ""} />
                        <FieldError name="commission" />
                      </Field>
                      <Field label="Bonus at the monthly target (R)" htmlFor={`bonus-${r.id}`}>
                        <Input id={`bonus-${r.id}`} name="bonus" inputMode="decimal" defaultValue={p.bonusCents ? centsToInput(p.bonusCents) : ""} />
                        <FieldError name="bonus" />
                      </Field>
                      <Field label="Daily target (R)" htmlFor={`day-${r.id}`}>
                        <Input id={`day-${r.id}`} name="dayTarget" inputMode="decimal" defaultValue={p.dayTargetCents ? centsToInput(p.dayTargetCents) : ""} />
                        <FieldError name="dayTarget" />
                      </Field>
                      <Field label="Weekly target (R)" htmlFor={`week-${r.id}`}>
                        <Input id={`week-${r.id}`} name="weekTarget" inputMode="decimal" defaultValue={p.weekTargetCents ? centsToInput(p.weekTargetCents) : ""} />
                        <FieldError name="weekTarget" />
                      </Field>
                      <Field label="Monthly target (R)" htmlFor={`month-${r.id}`}>
                        <Input id={`month-${r.id}`} name="monthTarget" inputMode="decimal" defaultValue={p.monthTargetCents ? centsToInput(p.monthTargetCents) : ""} />
                        <FieldError name="monthTarget" />
                      </Field>
                    </div>
                    <div className="mt-4">
                      <SubmitButton pendingLabel="Saving…">Save</SubmitButton>
                    </div>
                  </ActionForm>
                  <ActionForm action={setRepStock.bind(null, r.id)} className="mt-5 border-t border-ink-100 pt-4">
                    <Field label="Sells on the spot from" htmlFor={`stock-${r.id}`} hint="A warehouse set up for the rep's vehicle. Move stock into it with a transfer. Empty: the rep takes orders only.">
                      <Select id={`stock-${r.id}`} name="storeId" defaultValue={r.storeId ?? ""}>
                        <option value="">Orders only</option>
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                        ))}
                      </Select>
                      <FieldError name="storeId" />
                    </Field>
                    <div className="mt-3">
                      <SubmitButton variant="outline" pendingLabel="Saving…">Save stock</SubmitButton>
                    </div>
                  </ActionForm>
                  <ActionForm action={setRepStores.bind(null, r.id)} className="mt-5 border-t border-ink-100 pt-4">
                    <details>
                      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink-900">Sells for: {retail.filter((st) => asList<string>(r.repStores).includes(st.id)).map((st) => st.name).join(", ") || "any store"}</summary>
                    <fieldset>
                      <legend className="sr-only">Sells for</legend>
                      <p className="mt-0.5 text-xs text-ink-500">The stores where this rep&apos;s orders are collected. None ticked: any store.</p>
                      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
                        {retail.map((st) => (
                          <label key={st.id} className="flex min-h-11 items-center gap-2 text-sm text-ink-800">
                            <input type="checkbox" name="stores" value={st.id} defaultChecked={asList<string>(r.repStores).includes(st.id)} className="h-4 w-4 accent-brand-600" />
                            {st.name} ({st.code})
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <div className="mt-3">
                      <SubmitButton variant="outline" pendingLabel="Saving…">Save stores</SubmitButton>
                    </div>
                    </details>
                  </ActionForm>
                  <div className="mt-5 flex flex-wrap gap-3 border-t border-ink-100 pt-4">
                    <ActionButton action={resetRepPassword.bind(null, r.id)}>{r.phone ? "New temporary PIN" : "New temporary password"}</ActionButton>
                    <ActionButton action={setRepActive.bind(null, r.id, !r.active)}>{r.active ? "Switch off" : "Switch back on"}</ActionButton>
                  </div>
                </CardBody>
              </Card>
            );
          })}
          <Card>
            <CardHeader title="Add a rep" description="They sign in at shop.herbalholland.com/rep, or in the Herbal Holland Trade app on an Android phone, with their mobile number and a temporary PIN shown here once." />
            <CardBody>
              <ActionForm action={addRep} resetOnSuccess>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Full name" htmlFor="rep-name">
                    <Input id="rep-name" name="name" autoComplete="off" />
                    <FieldError name="name" />
                  </Field>
                  <Field label="Mobile number" htmlFor="rep-phone" hint="They sign in with this number and a 6-digit PIN.">
                    <Input id="rep-phone" name="phone" type="tel" inputMode="tel" autoComplete="off" placeholder="082 123 4567" />
                    <FieldError name="phone" />
                  </Field>
                  <Field label="Email, if they have one" htmlFor="rep-email">
                    <Input id="rep-email" name="email" type="email" autoComplete="off" />
                    <FieldError name="email" />
                  </Field>
                </div>
                <div className="mt-4">
                  <SubmitButton pendingLabel="Adding…">Add rep</SubmitButton>
                </div>
              </ActionForm>
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}
