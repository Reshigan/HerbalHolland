// HQ → Trade → Visit log: where each rep has been. Every visit with its check-in and check-out times, the phone's
// location at check-in (opens in Maps), the shop's details, its interest and need, the quantities and the order.
import Link from "next/link";
import { MapPin } from "lucide-react";
import { listVisits, tradeReps } from "@/server/trade/visits";
import { db } from "@/server/db";
import { qs } from "@/server/hq/form";
import { PageHeader } from "@/components/ui/page";
import { Card } from "@/components/ui/card";
import { Table, Th, Td, Tr, TableEmpty } from "@/components/ui/table";
import { Pagination, pageParam } from "@/components/ui/pagination";
import { FilterForm, FilterSelect } from "@/components/hq/filter-form";
import { Field, Input } from "@/components/ui/form";
import { BackLink } from "@/components/hq/ui";
import { addDays, dayKey, fmtDay, fmtTime } from "@/lib/format";
import { zarWhole } from "@/lib/money";
import { TRADE_KINDS } from "@/lib/trade";
import { cleanLines, INTERESTS, isDay, mapUrl } from "@/lib/rep";
import { inBatches } from "@/lib/json-list";
import { tradeScope } from "../scope";

export const metadata = { title: "Rep visits" };

type SP = { rep?: string; from?: string; to?: string; page?: string };

export default async function VisitLog({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const s = await tradeScope();
  // Reps work across regions, so the log is for the HQ team; an area manager sees an empty one.
  const today = dayKey(new Date());
  const to = isDay(sp.to) ? sp.to : today;
  const from = isDay(sp.from) && sp.from <= to ? sp.from : dayKey(addDays(new Date(`${to}T12:00:00+02:00`), -6));
  const page = pageParam(sp.page);
  const reps = await tradeReps();
  const repId = reps.some((r) => r.id === sp.rep) ? sp.rep! : null;
  const { rows, total, pageSize } = s.networkWide ? await listVisits({ repId, from, to, page }) : { rows: [], total: 0, pageSize: 50 };
  const ids = [...new Set(rows.flatMap((v) => cleanLines(v.lines).map((l) => l.variantId)))];
  const variants = await inBatches(ids, (part) => db.variant.findMany({ where: { id: { in: part } }, select: { id: true, name: true, product: { select: { name: true } } } }));
  const names = new Map(variants.map((v) => [v.id, `${v.product.name} · ${v.name}`]));
  const keep = { ...(repId ? { rep: repId } : {}), from, to };
  return (
    <>
      <BackLink href="/hq/trade/reps">Sales reps</BackLink>
      <PageHeader overline="Trade" title="Visit log" description="Times are when the rep tapped check in and check out. The location is the phone's own fix at check-in; “no location” means the phone gave none." />
      <FilterForm action="/hq/trade/visits" className="mb-4 flex flex-wrap items-end gap-3">
        <FilterSelect name="rep" label="Rep" defaultValue={repId ?? ""} allLabel="All reps" options={reps.map((r) => ({ value: r.id, label: r.name }))} />
        <Field label="From" htmlFor="from">
          <Input id="from" name="from" type="date" defaultValue={from} max={today} />
        </Field>
        <Field label="To" htmlFor="to">
          <Input id="to" name="to" type="date" defaultValue={to} max={today} />
        </Field>
      </FilterForm>
      <Card>
        <Table minWidth="70rem">
          <thead>
            <Tr>
              <Th>Day</Th>
              <Th>Rep</Th>
              <Th>Shop</Th>
              <Th>In and out</Th>
              <Th>Location</Th>
              <Th>Interest and need</Th>
              <Th>Quantities</Th>
              <Th align="right">Order</Th>
            </Tr>
          </thead>
          <tbody>
            {rows.map((v) => {
              const lines = cleanLines(v.lines);
              return (
                <Tr key={v.id} className="align-top">
                  <Td className="tnum whitespace-nowrap">{fmtDay(new Date(`${v.day}T12:00:00+02:00`))}</Td>
                  <Td>{v.rep.name}</Td>
                  <Td>
                    {v.account ? <Link href={`/hq/trade/accounts/${v.account.id}`} className="font-semibold text-ink-900 hover:text-brand-700">{v.storeName}</Link> : <span className="font-semibold text-ink-900">{v.storeName}</span>}
                    <span className="block text-xs text-ink-500">
                      {v.account ? v.account.number : "No account"} · {TRADE_KINDS[v.kind]}
                      {v.contactName && ` · ${v.contactName}`}
                      {v.phone && ` · ${v.phone}`}
                    </span>
                    {(v.addressLine || v.city) && <span className="block text-xs text-ink-500">{[v.addressLine, v.city].filter(Boolean).join(", ")}</span>}
                  </Td>
                  <Td className="tnum whitespace-nowrap">{v.arrivedAt ? `${fmtTime(v.arrivedAt)}${v.leftAt ? ` to ${fmtTime(v.leftAt)}` : ""}` : <span className="text-ink-500">Not visited</span>}</Td>
                  <Td>
                    {v.arrivedLat != null && v.arrivedLng != null ? (
                      <a href={mapUrl(v.arrivedLat, v.arrivedLng)} target="_blank" rel="noreferrer" className="tnum inline-flex items-center gap-1 whitespace-nowrap text-brand-700 hover:underline">
                        <MapPin className="h-4 w-4" aria-hidden />
                        {v.arrivedLat.toFixed(5)}, {v.arrivedLng.toFixed(5)}
                      </a>
                    ) : v.arrivedAt ? (
                      <span className="text-amber-700">No location</span>
                    ) : null}
                    {v.arrivedAccM != null && <span className="tnum block text-xs text-ink-500">within {v.arrivedAccM} m</span>}
                  </Td>
                  <Td className="max-w-xs">
                    {v.interest && <span className="block font-medium text-ink-900">{INTERESTS[v.interest]}</span>}
                    {v.need && <span className="block text-ink-600">{v.need}</span>}
                    {v.notes && <span className="block text-xs text-ink-500">{v.notes}</span>}
                  </Td>
                  <Td className="max-w-xs text-xs text-ink-600">
                    {lines.map((l) => (
                      <span key={l.variantId} className="block">
                        <span className="tnum font-semibold text-ink-900">{l.qty}</span> {names.get(l.variantId) ?? "Item"}
                      </span>
                    ))}
                  </Td>
                  <Td align="right" className="whitespace-nowrap">
                    {v.order && (
                      <Link href={`/hq/trade/orders/${v.order.id}`} className="tnum font-semibold text-brand-700 hover:underline">
                        {v.order.number}
                        <span className="block text-xs font-normal text-ink-500">{zarWhole(v.order.subtotalCents)} ex VAT</span>
                      </Link>
                    )}
                  </Td>
                </Tr>
              );
            })}
            {!rows.length && <TableEmpty cols={8} title="No visits in these days">{s.networkWide ? "Reps add visits in the rep app." : "The visit log is for the HQ team."}</TableEmpty>}
          </tbody>
        </Table>
      </Card>
      <Pagination page={page} pageSize={pageSize} total={total} href={(p) => `/hq/trade/visits${qs({ ...keep, page: p > 1 ? String(p) : undefined })}`} />
    </>
  );
}
