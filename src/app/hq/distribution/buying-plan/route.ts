// The distribution centre's buying plan as CSV, for the supplier order: the same rows as Distribution → Buying plan.
import { requireStaff, HQ_ROLES } from "@/server/auth";
import { scopeOf, scopedStoreIds } from "@/server/scope";
import { db } from "@/server/db";
import { dcBuyingPlan, planDays } from "@/server/hq/distribution";
import { csvFilename, toCsv } from "@/lib/csv";
import { dayKey } from "@/lib/format";

export async function GET(req: Request) {
  const user = await requireStaff(HQ_ROLES);
  const scope = scopeOf(user);
  const u = new URL(req.url).searchParams;
  const dc = await db.store.findFirst({
    where: { kind: "WAREHOUSE", code: u.get("dc") ?? "", ...(scope.kind === "HQ" ? {} : { served: { some: { id: { in: await scopedStoreIds(scope) } } } }) },
    select: { id: true, code: true },
  });
  if (!dc) return new Response("Not found", { status: 404 });
  const rows = (await dcBuyingPlan(dc.id, planDays(u.get("lead"), u.get("cover")))).filter((r) => r.suggested > 0);
  const csv = toCsv({
    columns: [
      { key: "sku", label: "SKU" },
      { key: "name", label: "Item" },
      { key: "category", label: "Category" },
      { key: "available", label: "Free at the DC", format: "number" },
      { key: "retail28", label: "Retail units 28 days", format: "number" },
      { key: "wholesale28", label: "Wholesale units 28 days", format: "number" },
      { key: "suggested", label: "To buy", format: "number" },
      { key: "costCents", label: "Unit cost ex VAT", format: "zar" },
      { key: "valueCents", label: "Value ex VAT", format: "zar" },
    ],
    rows,
  });
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${csvFilename("herbal-holland", "buying-plan", dc.code, dayKey(new Date()))}"`,
      "cache-control": "no-store",
    },
  });
}
