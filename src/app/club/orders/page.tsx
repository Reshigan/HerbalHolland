import Link from "next/link";
import { redirect } from "next/navigation";
import { Package } from "lucide-react";
import { getCustomer } from "@/server/auth";
import { memberOrders } from "@/server/shop/club";
import { ProductThumb } from "@/components/shop/product-thumb";
import { ReorderButton } from "@/components/shop/reorder-button";
import { Container, Fold, Pager, Tag, type TagTone } from "@/components/shop/ui";
import { ButtonLink } from "@/components/ui/button";
import { pageParam } from "@/components/ui/pagination";
import { fmtDate } from "@/lib/format";
import { zar } from "@/lib/money";
import { POINT_VALUE_CENTS } from "@/lib/loyalty-rules";
import { deliveryLive } from "@/server/payments";

export const metadata = { title: "Orders" };

const TONE: Record<string, [string, TagTone]> = {
  PENDING_PAYMENT: ["Awaiting payment", "amber"], PLACED: ["Placed", "orange"], PICKING: ["Being packed", "violet"], READY: ["Ready to collect", "green"],
  OUT_FOR_DELIVERY: ["Out for delivery", "violet"], COMPLETED: ["Completed", "neutral"], CANCELLED: ["Cancelled", "red"],
};
const PAGE = 10;

export default async function ClubOrders({ searchParams }: { searchParams: Promise<{ page?: string; cancelled?: string }> }) {
  const customer = await getCustomer();
  if (!customer) redirect("/club/join?next=/club/orders");
  const sp = await searchParams;
  const page = pageParam(sp.page);
  const [{ rows, total }, cancelled] = await Promise.all([memberOrders(customer.id, page, PAGE), memberOrders(customer.id, pageParam(sp.cancelled), PAGE, true)]);
  const delivers = deliveryLive();
  const row = (o: (typeof rows)[number]) => {
    const [label, tone] = TONE[o.status];
    return (
      <li key={o.id} className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 transition hover:border-ink-600">
        <Link href={`/orders/${o.code}`} className="flex items-center gap-3 p-4 sm:gap-4">
          <div className="flex shrink-0 -space-x-9 sm:-space-x-3">
            {o.lines.map((l) => (
              <ProductThumb key={l.id} slug={l.variant.product.slug} strain={l.variant.product.strain} regClass={l.variant.product.regClass} label={l.variant.product.name} className="h-14 w-14 rounded-xl ring-2 ring-ink-950" />
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-white">Order {o.code}</span>
              <Tag tone={tone}>{label}</Tag>
            </div>
            <p className="mt-1 line-clamp-2 text-sm text-ink-400">
              {o.lines.map((l) => l.variant.product.name).join(", ")}
              {o._count.lines > o.lines.length ? ` +${o._count.lines - o.lines.length} more` : ""}
            </p>
            <p className="mt-0.5 text-xs text-ink-450">
              {fmtDate(o.createdAt)} · {o.fulfilment === "COLLECT" ? `Collect at ${o.store.name}` : o.fulfilment === "SAME_DAY" ? "Same-day delivery" : "Courier delivery"}
            </p>
          </div>
          <div className="tnum shrink-0 font-display font-semibold text-white sm:text-lg">{zar(o.totalCents - o.pointsRedeemed * POINT_VALUE_CENTS)}</div>
        </Link>
        {o.status === "COMPLETED" && (
          <div className="border-t border-ink-800 px-4 py-3">
            <ReorderButton orderId={o.id} size="sm" />
          </div>
        )}
      </li>
    );
  };

  return (
    <Container className="pt-8">
      <h1 className="font-display text-3xl font-semibold tracking-tight text-white">Your orders</h1>
      <p className="mt-1 text-sm text-ink-400">App orders for collection{delivers ? " and delivery" : ""}. In-store purchases appear under Purchases.</p>
      {rows.length ? (
        <>
          <ul className="mt-6 space-y-3">
            {rows.map(row)}
          </ul>
          <Pager page={page} pageSize={PAGE} total={total} href={(p) => `/club/orders?page=${p}`} noun="orders" />
          <ButtonLink href="/shop" size="lg" className="mt-6">
            Shop the range
          </ButtonLink>
        </>
      ) : (
        <div className="mt-6 rounded-3xl border border-dashed border-ink-800 px-6 py-16 text-center">
          <Package className="mx-auto h-9 w-9 text-ink-600" />
          <h2 className="mt-4 font-display text-xl font-semibold text-white">{cancelled.total ? "No open or past orders" : "No app orders yet"}</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm text-ink-400">Order in the app and collect in store{delivers ? ", or have it delivered" : ""}. Your orders will show up here.</p>
          <ButtonLink href="/shop" size="lg" className="mt-6">
            Shop the range
          </ButtonLink>
        </div>
      )}
      {cancelled.total > 0 && (
        <Fold className="mt-8" open={!!sp.cancelled} title={<h2 className="font-display text-lg font-semibold">Cancelled <span className="tnum text-ink-400">({cancelled.total})</span></h2>}>
          <ul className="space-y-3">{cancelled.rows.map(row)}</ul>
          <Pager page={pageParam(sp.cancelled)} pageSize={PAGE} total={cancelled.total} href={(p) => `/club/orders?cancelled=${p}`} noun="orders" />
        </Fold>
      )}
    </Container>
  );
}
