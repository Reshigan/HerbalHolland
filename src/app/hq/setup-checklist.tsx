// HQ's "get the network trading" list: the seven things a store needs before its first sale, counted live,
// each linking where it's done. Hidden once every step is done. Network-wide (HQ team only, not area managers).
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { db } from "@/server/db";
import { Card, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { rangeAllActive } from "@/app/hq/catalogue/actions";
import { cn } from "@/lib/cn";

type Step = { key: string; title: string; ok: boolean; line: string; href: string; action?: React.ReactNode };

const names = (list: { name: string }[]) => (list.length > 3 ? `${list.slice(0, 3).map((s) => s.name).join(", ")} +${list.length - 3} more` : list.map((s) => s.name).join(", "));

export async function SetupChecklist() {
  const [variants, barcoded, unpriced, stores, ranged, stocked, tills, pins] = await Promise.all([
    db.variant.count({ where: { active: true } }),
    db.variant.count({ where: { active: true, barcode: { not: null } } }),
    db.variant.count({ where: { active: true, OR: [{ priceCents: { lte: 0 } }, { costCents: { lte: 0 } }] } }),
    db.store.findMany({ where: { status: "ACTIVE" }, select: { id: true, code: true, name: true, kind: true }, orderBy: { name: "asc" } }),
    db.storeVariant.groupBy({ by: ["storeId"], where: { variant: { active: true } }, _count: { _all: true } }),
    db.stockLevel.groupBy({ by: ["storeId"], where: { onHand: { gt: 0 } } }),
    db.device.groupBy({ by: ["storeId"], where: { active: true, kind: "TILL" } }), // staff phones (the Team app) are not tills
    db.user.groupBy({ by: ["storeId"], where: { active: true, pinHash: { not: null }, pinDisabledAt: null } }),
  ]);
  const retail = stores.filter((s) => s.kind === "RETAIL");
  const dcs = stores.filter((s) => s.kind === "WAREHOUSE");
  const rangedBy = new Map(ranged.map((r) => [r.storeId, r._count._all]));
  const has = (rows: { storeId: string | null }[]) => new Set(rows.map((r) => r.storeId));
  const stockedAt = has(stocked), tillAt = has(tills), pinAt = has(pins);

  const unranged = retail.filter((s) => (rangedBy.get(s.id) ?? 0) < variants);
  const noStock = retail.filter((s) => !stockedAt.has(s.id));
  const noTill = retail.filter((s) => !tillAt.has(s.id));
  const noPins = retail.filter((s) => !pinAt.has(s.id));
  const dcStocked = dcs.some((s) => stockedAt.has(s.id));

  const steps: Step[] = [
    { key: "barcodes", title: "Barcodes on every product", ok: variants > 0 && barcoded === variants, href: "/hq/catalogue/import",
      line: variants ? `${barcoded} of ${variants} active products have a barcode. Add them in the catalogue import.` : "No active products yet. Add or import the catalogue." },
    { key: "prices", title: "Retail price and cost on every product", ok: variants > 0 && unpriced === 0, href: "/hq/pricing",
      line: unpriced ? `${unpriced} active product${unpriced === 1 ? " is" : "s are"} missing a price or cost.` : "Every active product has a price and cost." },
    { key: "ranging", title: "Products ranged at every store", ok: retail.length > 0 && variants > 0 && unranged.length === 0, href: "/hq/catalogue",
      line: unranged.length ? `Not fully ranged: ${names(unranged)}.` : "Every trading store carries the active range.",
      action: unranged.length && variants ? (
        <ActionForm action={rangeAllActive} notices="bottom" noticeClassName="mt-2">
          <SubmitButton size="sm" pendingLabel="Ranging…">Range all at every store</SubmitButton>
        </ActionForm>
      ) : undefined },
    { key: "dc", title: "Stock received at the DC", ok: dcStocked, href: "/hq/distribution",
      line: dcs.length ? (dcStocked ? "The DC holds stock." : `Receive the first delivery at ${names(dcs)}.`) : "No distribution centre is trading yet." },
    { key: "stocked", title: "Stock at every store", ok: retail.length > 0 && noStock.length === 0, href: "/hq/distribution",
      line: noStock.length ? `No stock yet: ${names(noStock)}. Send a store order from the DC.` : "Every trading store holds stock." },
    { key: "tills", title: "A till paired at every store", ok: retail.length > 0 && noTill.length === 0, href: noTill[0] ? `/hq/stores/${noTill[0].code}` : "/hq/stores",
      line: noTill.length ? `No till yet: ${names(noTill)}. The store manager pairs it on the tablet.` : "Every trading store has a till." },
    { key: "pins", title: "Staff till PINs at every store", ok: retail.length > 0 && noPins.length === 0, href: "/hq/team",
      line: noPins.length ? `No PINs yet: ${names(noPins)}. Set them under Team.` : "Every trading store has staff with a PIN." },
  ];
  const doneCount = steps.filter((s) => s.ok).length;
  if (doneCount === steps.length) return null;

  return (
    <Card className="mb-6 overflow-hidden" data-testid="setup-checklist">
      <CardHeader title="Get the network trading" description={`${doneCount} of ${steps.length} done · each step links to where it's done`} />
      <ol className="mt-3 divide-y divide-ink-100 border-t border-ink-100">
        {steps.map((s, i) => (
          <li key={s.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-5">
            <Link href={s.href} className="flex min-h-11 min-w-0 flex-1 basis-64 items-center gap-3 rounded-xl transition hover:bg-brand-50/40">
              <span
                className={cn("tnum grid h-9 w-9 shrink-0 place-items-center rounded-xl font-display text-sm font-semibold", s.ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}
                aria-hidden
              >
                {s.ok ? <Check className="h-4 w-4" strokeWidth={2.2} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block text-sm font-semibold", s.ok ? "text-ink-500" : "text-ink-900")}>
                  {s.title} <span className="sr-only">{s.ok ? "(done)" : "(to do)"}</span>
                </span>
                <span className="mt-0.5 block text-xs text-ink-500">{s.line}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0 text-ink-300" strokeWidth={1.9} aria-hidden />
            </Link>
            {s.action && <div className="pl-12 sm:pl-0">{s.action}</div>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
