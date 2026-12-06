import { Gift } from "lucide-react";
import { requireStaff } from "@/server/auth";
import { storeForUser } from "@/server/scope";
import { db } from "@/server/db";
import { hrefWith } from "@/server/store/rules";
import { zar, zarCompact } from "@/lib/money";
import { fmtDateTime } from "@/lib/format";
import { PageHeader, EmptyState } from "@/components/ui/page";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Pagination, pageParam } from "@/components/ui/pagination";
import { CompButton } from "./comp-button";

export const metadata = { title: "Comps" };
const PAGE_SIZE = 25;

export default async function CompsPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ code }, sp] = await Promise.all([params, searchParams]);
  const user = await requireStaff(["OWNER", "HQ_ADMIN"]);
  const store = await storeForUser(user, code);
  const page = pageParam(sp.page);
  const monthStart = new Date(Date.now() - 30 * 86_400_000);
  const where = { storeId: store.id, usedAt: { not: null } };
  const [total, rows, month] = await Promise.all([
    db.compCode.count({ where }),
    db.compCode.findMany({ where, orderBy: { usedAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.compCode.aggregate({ where: { ...where, usedAt: { gte: monthStart } }, _sum: { valueCents: true }, _count: true }),
  ]);
  const sales = await db.sale.findMany({ where: { id: { in: rows.map((r) => r.saleId).filter((x): x is string => !!x) } }, select: { id: true, number: true } });
  const num = new Map(sales.map((s) => [s.id, s.number]));

  return (
    <>
      <PageHeader
        overline={`Money · ${store.name}`}
        title="Comps"
        description="Give something free and keep a record of it. Get a one-time code on your phone, read it to the counter, and the till rings the sale up at R0 under your name. Each code works once, at this store, for 15 minutes."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="New comp code" />
          <CardBody>
            <CompButton code={store.code} />
          </CardBody>
        </Card>
        <div className="grid grid-cols-2 gap-3 lg:col-span-2 lg:content-start">
          <Stat label="Comped, last 30 days" value={zarCompact(month._sum.valueCents ?? 0)} sub="at retail price" />
          <Stat label="Comps, last 30 days" value={month._count.toLocaleString()} sub="sales rung up free" />
        </div>
      </div>
      <Card className="mt-6 min-w-0">
        {rows.length === 0 ? (
          <EmptyState icon={<Gift className="h-5 w-5" />} title="No comps yet">
            Used codes show here with who gave them, the sale and its value.
          </EmptyState>
        ) : (
          <>
            <Table>
              <thead>
                <tr><Th>Used</Th><Th>Given by</Th><Th>Sale</Th><Th className="text-right">Value</Th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Tr key={r.id}>
                    <Td>{r.usedAt ? fmtDateTime(r.usedAt) : ""}</Td>
                    <Td>{r.createdBy}</Td>
                    <Td className="tnum">{(r.saleId && num.get(r.saleId)) ?? ""}</Td>
                    <Td className="text-right tnum">{zar(r.valueCents ?? 0)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} href={(p) => hrefWith(`/store/${store.code}/comps`, sp, { page: p > 1 ? String(p) : null })} />
          </>
        )}
      </Card>
    </>
  );
}
