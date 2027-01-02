// HQ → Trade → Targets: the month's wholesale target (sales, orders, new customers), how each rep and each customer
// is doing in it, and the year behind it. A target holds from its month until a later month has its own.
import Link from "next/link";
import { ChevronLeft, ChevronRight, Target } from "lucide-react";
import { db } from "@/server/db";
import { repSales, tradeReps } from "@/server/trade/visits";
import { accountMonth, channelMonths, thisMonth } from "@/server/trade/targets";
import { qs } from "@/server/hq/form";
import { PageHeader, EmptyState } from "@/components/ui/page";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { Meter, Stat } from "@/components/ui/stat";
import { Field, Input } from "@/components/ui/form";
import { InlineEdit } from "@/components/ui/inline-edit";
import { ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { Table, TableEmpty, Th, Td, Tr } from "@/components/ui/table";
import { Pagination, pageParam } from "@/components/ui/pagination";
import { FilterForm, SearchField } from "@/components/hq/filter-form";
import { centsToInput } from "@/lib/money";
import { num } from "@/lib/format";
import { isMonth, monthBounds, shiftMonth, targetPace } from "@/lib/trade-targets";
import { tradeScope } from "../scope";
import { PaceBadge, PaceCard, monthName, rand } from "../pace-card";
import { saveAccountTarget, saveChannelTarget } from "./actions";

export const metadata = { title: "Trade targets" };

const PAGE_SIZE = 25;
const none = <span className="text-ink-500">No target</span>;

export default async function TradeTargetsPage({ searchParams }: { searchParams: Promise<{ month?: string; q?: string; page?: string }> }) {
  const sp = await searchParams;
  const s = await tradeScope();
  const now = new Date();
  const current = thisMonth(now);
  const latest = shiftMonth(current, 12);
  const month = isMonth(sp.month) && sp.month <= latest ? sp.month : current;
  const href = (p: Record<string, string | undefined>) => `/hq/trade/targets${qs({ month: month === current ? undefined : month, ...p })}`;
  if (!s.networkWide)
    return (
      <>
        <PageHeader overline="Trade" title="Trade targets" description="Monthly wholesale targets." />
        <Card><EmptyState icon={<Target className="h-5 w-5" aria-hidden />} title="Set for the whole network">Wholesale targets cover every region, so only the HQ team sees them.</EmptyState></Card>
      </>
    );
  const q = sp.q?.trim().slice(0, 100) ?? "";
  const started = month <= current;
  const canSet = s.canEdit && month >= current;
  const [months, reps, accounts] = await Promise.all([
    channelMonths(month, 12),
    tradeReps(),
    // ponytail: every open account is read to rank it by the month's sales; page in SQL once there are thousands.
    db.tradeAccount.findMany({ where: { status: { in: ["APPROVED", "ON_HOLD"] }, ...(q && { OR: [{ name: { contains: q } }, { number: { contains: q } }] }) }, orderBy: { name: "asc" }, select: { id: true, name: true, number: true, city: true, repId: true } }),
  ]);
  const end = new Date(Math.min(now.getTime(), monthBounds(month).end.getTime() - 1)); // a past month as it closed
  const [byAccount, repMonth] = await Promise.all([accountMonth(accounts.map((a) => a.id), month), started ? Promise.all(reps.map((r) => repSales(r.id, end))) : []]);
  const m = months[0];
  const repName = new Map(reps.map((r) => [r.id, r.name]));
  const ranked = accounts.map((a) => ({ ...a, ...byAccount.get(a.id)! })).sort((a, b) => b.salesCents - a.salesCents || b.targetCents - a.targetCents);
  const page = pageParam(sp.page);
  const rows = ranked.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const isCurrent = month === current;
  const repRows = reps.map((r, i) => ({ ...r, p: repMonth[i]?.month })).filter((r) => r.p && (r.p.salesCents > 0 || (r.active && isCurrent)));
  const byReps = repRows.reduce((t, r) => t + r.p.salesCents, 0);
  const repTargets = repRows.reduce((t, r) => t + r.p.targetCents, 0);
  const arrow = "inline-flex h-11 w-11 items-center justify-center rounded-full border border-ink-200 bg-white text-ink-700 hover:bg-ink-50";

  return (
    <>
      <PageHeader
        overline="Trade"
        title="Trade targets"
        description="Sales are orders taken in the month and sales made without an order, ex VAT. Cancelled orders are left out; credits are not taken off."
        actions={<ButtonLink href="/hq/trade/reps" variant="outline">Sales reps</ButtonLink>}
      />
      <nav aria-label="Month" className="mb-4 flex items-center gap-3">
        <Link href={href({ month: shiftMonth(month, -1) })} className={arrow} aria-label={`Go to ${monthName(shiftMonth(month, -1))}`}><ChevronLeft className="h-5 w-5" aria-hidden /></Link>
        <p className="min-w-40 text-center font-display text-lg font-semibold text-ink-950" aria-current="date">{monthName(month)}</p>
        {month < latest && <Link href={href({ month: shiftMonth(month, 1) })} className={arrow} aria-label={`Go to ${monthName(shiftMonth(month, 1))}`}><ChevronRight className="h-5 w-5" aria-hidden /></Link>}
        {!isCurrent && <Link href="/hq/trade/targets" className="text-sm font-semibold text-brand-700 hover:underline">This month</Link>}
      </nav>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          <PaceCard m={m} started={started} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat label="Orders and sales" value={num(m.orders)} sub={m.target.orders ? `${Math.round((m.orders / m.target.orders) * 100)}% of ${num(m.target.orders)}` : "no target"} />
            <Stat label="New customers approved" value={num(m.newAccounts)} sub={m.target.newAccounts ? `${Math.round((m.newAccounts / m.target.newAccounts) * 100)}% of ${num(m.target.newAccounts)}` : "no target"} />
          </div>
        </div>
        <Card>
          <CardHeader title={canSet ? `Target from ${monthName(month)}` : "Target"} description={canSet ? "Holds every month until you set a later one. Leave a field empty for no target." : month < current ? "A past month keeps the target it was measured against." : "The HQ team sets targets."} />
          <CardBody>
            {canSet ? (
              <ActionForm key={month} action={saveChannelTarget.bind(null, month)}>
                <div className="space-y-4">
                  <Field label="Sales, ex VAT (R)" htmlFor="target-sales">
                    <Input id="target-sales" name="sales" inputMode="decimal" defaultValue={m.target.salesCents ? centsToInput(m.target.salesCents) : ""} />
                    <FieldError name="sales" />
                  </Field>
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="Orders" htmlFor="target-orders">
                      <Input id="target-orders" name="orders" inputMode="numeric" defaultValue={m.target.orders || ""} />
                      <FieldError name="orders" />
                    </Field>
                    <Field label="New customers" htmlFor="target-new">
                      <Input id="target-new" name="newAccounts" inputMode="numeric" defaultValue={m.target.newAccounts || ""} />
                      <FieldError name="newAccounts" />
                    </Field>
                  </div>
                  <SubmitButton pendingLabel="Saving…">Save target</SubmitButton>
                </div>
              </ActionForm>
            ) : (
              <p className="tnum text-sm text-ink-700">{m.target.salesCents ? `${rand(m.target.salesCents)} in sales` : "No sales target"}{m.target.orders ? `, ${num(m.target.orders)} orders` : ""}{m.target.newAccounts ? `, ${num(m.target.newAccounts)} new customers` : ""}.</p>
            )}
          </CardBody>
        </Card>
      </div>

      {started && (
        <Card className="mt-6">
          <CardHeader
            title="By sales rep"
            description={isCurrent ? (m.target.salesCents && repTargets ? `The reps' own targets add up to ${rand(repTargets)} of the ${rand(m.target.salesCents)} target.` : "Each rep's monthly target is set with their pay, under Sales reps.") : "What each rep sold in the month."}
            action={<Link href="/hq/trade/reps" className="text-sm font-semibold text-brand-700 hover:underline">{s.isAdmin ? "Set rep targets" : "Sales reps"}</Link>}
          />
          <Table className="mt-3" minWidth="36rem">
            <thead><tr><Th>Rep</Th><Th align="right">Sales</Th>{isCurrent && <><Th align="right">Target</Th><Th>Progress</Th></>}</tr></thead>
            <tbody>
              {!repRows.length && <TableEmpty cols={isCurrent ? 4 : 2} icon={<Target className="h-5 w-5" aria-hidden />} title="No rep sales this month">Orders a rep takes show here.</TableEmpty>}
              {repRows.map((r) => (
                <Tr key={r.id}>
                  <Td className="font-medium text-ink-900">{r.name}</Td>
                  <Td align="right" className="tnum">{rand(r.p.salesCents)}</Td>
                  {isCurrent && <><Td align="right" className="tnum">{r.p.targetCents ? rand(r.p.targetCents) : none}</Td><Td><Progress sales={r.p.salesCents} target={r.p.targetCents} month={month} name={r.name} /></Td></>}
                </Tr>
              ))}
              {repRows.length > 0 && m.salesCents > byReps && (
                <Tr>
                  <Td className="text-ink-600">Without a rep (portal, HQ, tills)</Td>
                  <Td align="right" className="tnum">{rand(m.salesCents - byReps)}</Td>
                  {isCurrent && <><Td /><Td /></>}
                </Tr>
              )}
            </tbody>
          </Table>
        </Card>
      )}

      <Card className="mt-6">
        <CardHeader title="By customer" description={canSet ? `Set what a customer should buy each month, from ${monthName(month)} on. Its rep sees the target in the rep app.` : "What each customer bought against its target."} />
        <div className="mt-3 border-b border-ink-100 px-5 pb-4">
          <FilterForm action="/hq/trade/targets" keep={{ month: isCurrent ? undefined : month }}>
            <SearchField defaultValue={q} placeholder="Customer name or account number" />
          </FilterForm>
        </div>
        <Table minWidth="48rem" stickyFirst>
          <thead><tr><Th>Customer</Th><Th>Rep</Th><Th align="right">Orders</Th><Th align="right">Sales</Th><Th align="right">Target</Th><Th>Progress</Th></tr></thead>
          <tbody>
            {!rows.length && <TableEmpty cols={6} icon={<Target className="h-5 w-5" aria-hidden />} title={q ? "No customers match" : "No approved customers yet"}>{q ? "Try the trading name or the account number." : "Trade accounts show here once HQ approves them."}</TableEmpty>}
            {rows.map((a) => (
              <Tr key={a.id}>
                <Td><Link href={`/hq/trade/accounts/${a.id}`} className="font-medium text-ink-900 hover:text-brand-700">{a.name}</Link><span className="block text-xs text-ink-500">{a.number} · {a.city}</span></Td>
                <Td className="text-ink-600">{(a.repId && repName.get(a.repId)) || "HQ"}</Td>
                <Td align="right" className="tnum">{num(a.orders)}</Td>
                <Td align="right" className="tnum">{rand(a.salesCents)}</Td>
                <Td align="right" className="tnum">
                  {canSet ? (
                    <InlineEdit key={month} action={saveAccountTarget.bind(null, month, a.id)} align="right" format="zar" emptyLabel="No target" editLabel={`monthly target for ${a.name}`} display={a.targetCents ? rand(a.targetCents) : none} fields={[{ name: "sales", label: `Monthly target for ${a.name}`, value: a.targetCents ? centsToInput(a.targetCents) : "", prefix: "R", inputMode: "decimal", width: "w-28" }]} />
                  ) : a.targetCents ? rand(a.targetCents) : none}
                </Td>
                <Td>{started && <Progress sales={a.salesCents} target={a.targetCents} month={month} name={a.name} />}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
        <Pagination page={page} pageSize={PAGE_SIZE} total={ranked.length} href={(p) => href({ q: q || undefined, page: p > 1 ? String(p) : undefined })} />
      </Card>

      <Card className="mt-6">
        <CardHeader title="The last 12 months" description={`Up to ${monthName(month)}, each against the target that held then.`} />
        <Table className="mt-3" minWidth="44rem">
          <thead><tr><Th>Month</Th><Th align="right">Sales</Th><Th align="right">Target</Th><Th>Progress</Th><Th align="right">Orders</Th><Th align="right">New customers</Th></tr></thead>
          <tbody>
            {months.map((x) => (
              <Tr key={x.month}>
                <Td><Link href={`/hq/trade/targets${qs({ month: x.month === current ? undefined : x.month })}`} className="whitespace-nowrap font-medium text-ink-900 hover:text-brand-700">{monthName(x.month)}</Link></Td>
                <Td align="right" className="tnum">{rand(x.salesCents)}</Td>
                <Td align="right" className="tnum">{x.target.salesCents ? rand(x.target.salesCents) : none}</Td>
                <Td>{x.month <= current && <Progress sales={x.salesCents} target={x.target.salesCents} month={x.month} name={monthName(x.month)} />}</Td>
                <Td align="right" className="tnum">{num(x.orders)}{x.target.orders ? <span className="text-ink-500"> of {num(x.target.orders)}</span> : null}</Td>
                <Td align="right" className="tnum">{num(x.newAccounts)}{x.target.newAccounts ? <span className="text-ink-500"> of {num(x.target.newAccounts)}</span> : null}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </>
  );
}

function Progress({ sales, target, month, name }: { sales: number; target: number; month: string; name: string }) {
  const p = targetPace(sales, target, month);
  if (p.pct == null) return <span className="text-ink-500">—</span>;
  return (
    <div className="flex items-center gap-3">
      <Meter className="w-24 shrink-0" label={`${name}: sales against target`} value={sales} max={target} tone={p.state === "behind" ? "amber" : p.state === "missed" ? "red" : p.state === "reached" ? "green" : "orange"} />
      <span className="tnum w-11 text-right text-sm text-ink-700">{p.pct}%</span>
      <PaceBadge state={p.state} />
    </div>
  );
}
