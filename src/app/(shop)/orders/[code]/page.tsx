// The order tracker: a live page for an open order (re-rendered when the tab comes back and every minute), with the
// collection code large for click & collect, courier and tracking for delivery, every event with its time, the
// expected arrival, the items and totals (points and gift vouchers shown), "buy again", the invoice and returns.
// A gift voucher purchase shows the voucher instead of a parcel.
import { pickupLabel } from "@/server/shop/hours";
import Link from "next/link";
import { isHiddenCategory } from "@/lib/range";
import type { Metadata } from "next";
import { Check, Loader2 } from "lucide-react";
import { db } from "@/server/db";
import { headers } from "next/headers";
import { getCustomer, getStaff } from "@/server/auth";
import { count, ipKey, record } from "@/server/throttle";
import { clientIpFrom } from "@/lib/client-ip";
import { cancelMyOrder } from "./actions";
import { getSettings } from "@/server/settings";
import { invoiceUrl } from "@/server/invoices";
import { hostedGateway, HOSTED_GATEWAYS } from "@/server/payments";
import { openState, parseHours, weekRows } from "@/server/shop/hours";
import { isVoucherOrder, redemptionsOf, voucherOfOrder } from "@/server/shop/vouchers";
import { directionsUrl } from "@/components/shop/store-card";
import { QrCode } from "@/components/shop/qr";
import { AwaitPayment } from "@/components/shop/pay-form";
import { LiveRefresh } from "@/components/shop/live-refresh";
import { ReorderButton } from "@/components/shop/reorder-button";
import { ButtonLink } from "@/components/ui/button";
import { Callout, Container, type TagTone } from "@/components/shop/ui";
import { deliveryEstimate } from "@/lib/delivery";
import { fmtDate, fmtDateTime, fmtTime } from "@/lib/format";
import { fmtPoints, POINT_VALUE_CENTS } from "@/lib/loyalty-rules";
import { RETURN_STATUS, RETURN_WINDOWS } from "@/lib/returns";
import { zar } from "@/lib/money";
import { possessive } from "@/lib/online-payments";
import { peachReturn } from "@/lib/peach";
import { PROVINCES, type ProvinceCode } from "@/lib/sa";
import { cn } from "@/lib/cn";
import type { OrderStatus } from "@/generated/prisma/client";

export const metadata: Metadata = { title: "Track your order", robots: { index: false } };

type Event = { status: OrderStatus; at: string; note?: string };
const STATUS: Record<OrderStatus, [string, TagTone]> = {
  PENDING_PAYMENT: ["Awaiting payment", "amber"],
  PLACED: ["Order placed", "orange"],
  PICKING: ["Being packed", "violet"],
  READY: ["Ready", "green"],
  OUT_FOR_DELIVERY: ["Out for delivery", "violet"],
  COMPLETED: ["Completed", "neutral"],
  CANCELLED: ["Cancelled", "red"],
};

// Order codes are short: a connection that asks for 20 that don't exist in 15 minutes is told "not found" for the
// rest of the window, whatever it asks for, so codes can't be found by trying them.
const MISS_MAX = 20;
const MISS_WINDOW_MS = 15 * 60_000;

export default async function OrderPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ placed?: string; paid?: string; pay?: string; status?: string; cancel?: string }> }) {
  const [{ code }, sp] = await Promise.all([params, searchParams]);
  const misses = `order-miss:${ipKey(clientIpFrom(await headers()))}`;
  if ((await count(misses, MISS_WINDOW_MS)) >= MISS_MAX) return <OrderNotFound code={code.toUpperCase().slice(0, 12)} />;
  const [order, customer, staff, settings] = await Promise.all([
    db.order.findUnique({
      where: { code: code.toUpperCase() },
      include: {
        store: { select: { name: true, slug: true, addressLine: true, suburb: true, city: true, phone: true, hours: true, lat: true, lng: true } },
        lines: { include: { variant: { include: { product: { select: { id: true, name: true, slug: true, strain: true, regClass: true, category: { select: { slug: true } } } } } } } },
        sale: { select: { id: true, number: true, pointsEarned: true } },
      },
    }),
    getCustomer(),
    getStaff(),
    getSettings(),
  ]);
  // An order-specific "not found" (the shop's 404 talks about products).
  if (!order) {
    await record(misses, MISS_WINDOW_MS);
    return <OrderNotFound code={code.toUpperCase().slice(0, 12)} />;
  }
  const mine = customer?.id === order.customerId;
  // Anyone holding the code sees the status. The store, the courier and tracking, the pick-up time and the voucher's
  // value are for the member whose order it is, and for signed-in staff.
  const full = mine || !!staff;
  const gift = isVoucherOrder(order.lines);
  // The member's own delivered order can be returned (or a problem reported) from here.
  const [returns, vouchers, voucher] = await Promise.all([
    mine && order.status === "COMPLETED" && !gift ? db.returnRequest.findMany({ where: { orderId: order.id }, orderBy: { createdAt: "desc" }, select: { id: true, number: true, status: true, createdAt: true } }) : [],
    redemptionsOf(order.id),
    gift ? voucherOfOrder(order.id) : null,
  ]);
  const events = (order.events as Event[]) ?? [];
  const at = (s: OrderStatus) => events.filter((e) => e.status === s).at(-1)?.at;
  const collect = order.fulfilment === "COLLECT";
  // Prescriber wording is for medical mode only: in adult use a licensed product is thanked like any other.
  const medicine = settings.compliance.thcMode === "MEDICAL" && order.lines.some((l) => settings.compliance.licensedOnly.includes(l.variant.product.regClass));
  // Made-to-order merch is made for this order and ships on its own (the maker is never named to customers).
  const made = order.lines.filter((l) => l.variant.podSku);
  const merchOnly = made.length > 0 && made.length === order.lines.length;
  const idAtDoor = order.lines.some((l) => settings.compliance.ageRestricted.includes(l.variant.product.regClass));
  const steps: { key: OrderStatus; label: string; sub: string }[] = gift
    ? [
        ...(order.paymentStatus !== "PAID" && order.status !== "CANCELLED" ? [{ key: "PENDING_PAYMENT" as const, label: "Awaiting payment", sub: "The voucher is issued the moment it's paid" }] : []),
        { key: "COMPLETED", label: "Voucher issued", sub: voucher?.recipientEmail ? (mine ? `Sent to you and emailed to ${voucher.recipientEmail}` : "Sent to the buyer and emailed to the recipient") : "Sent to you, with the code below" },
      ]
    : [
        ...(order.paymentStatus !== "PAID" && order.payMethod === "ONLINE" && order.status !== "CANCELLED" ? [{ key: "PENDING_PAYMENT" as const, label: "Awaiting payment", sub: "Complete payment to confirm your order" }] : []),
        { key: "PLACED", label: "Order placed", sub: collect && full ? `Sent to ${order.store.name}` : "We've received your order" },
        merchOnly ? { key: "PICKING", label: "Being made", sub: "Embroidered and printed for you" } : { key: "PICKING", label: "Being packed", sub: "Checked against the batch on the shelf" },
        { key: "READY", label: collect ? "Ready for collection" : merchOnly ? "Made and packed" : "Packed and ready", sub: collect ? "We'll SMS you. Bring your ID" : merchOnly ? "Handed to the courier" : "Waiting for the driver" },
        ...(collect ? [] : [{ key: "OUT_FOR_DELIVERY" as const, label: "Out for delivery", sub: order.courier && full ? `${order.courier}${order.trackingNo ? ` · ${order.trackingNo}` : ""}` : idAtDoor ? "ID (18+) checked at the door" : "On its way to you" }]),
        { key: "COMPLETED", label: collect ? "Collected" : "Delivered", sub: medicine ? "Use only as directed by your prescriber" : "Thanks for shopping with us" },
      ];
  const order_ = steps.map((s) => s.key);
  const current = order.status === "CANCELLED" ? -1 : order_.indexOf(order.status);
  const open = !["COMPLETED", "CANCELLED"].includes(order.status);
  const voucherCents = vouchers.reduce((s, v) => s + v.cents, 0);
  const due = order.totalCents - order.pointsRedeemed * POINT_VALUE_CENTS - voucherCents;
  const saved = order.lines.reduce((s, l) => s + l.memberSavingsCents, 0);
  const [statusLabel] = STATUS[order.status];
  const holdUntil = new Date(order.createdAt.getTime() + settings.ecommerce.unpaidHoldMinutes * 60_000);
  const readyAt = at("READY");
  const store = openState(parseHours(order.store.hours), undefined, (await getSettings()).ecommerce.closedDates);
  // Expected arrival, as estimated when the order was placed (working days by province from the settings).
  const eta = !collect && !gift ? deliveryEstimate({ fulfilment: order.fulfilment, province: (order.province as ProvinceCode | null) ?? null, days: settings.ecommerce.deliveryDays, cutoffHour: settings.ecommerce.sameDayCutoffHour, now: order.createdAt }) : null;
  // Back from the gateway: Yoco ?pay=success|cancelled|failed, Peach ?pay=peach&status=<its payment status>. Only the
  // gateway (its webhook) marks an order paid: until then, wait for it.
  const g = hostedGateway();
  const partner = g ? HOSTED_GATEWAYS[g] : "";
  const pay = !g ? undefined : sp.pay === "peach" ? peachReturn(sp.status) : sp.pay;
  const pending = mine && order.status === "PENDING_PAYMENT";
  const waiting = pending && pay === "success";
  const payCancelled = pending && (pay === "cancelled" || pay === "failed");
  const EVENT_LABEL: Record<string, string> = { PENDING_PAYMENT: "Awaiting payment", PLACED: gift ? "Paid" : "Placed", PICKING: merchOnly ? "Being made" : "Being packed", READY: collect ? "Ready for collection" : "Packed", OUT_FOR_DELIVERY: "Out for delivery", COMPLETED: gift ? "Voucher issued" : collect ? "Collected" : "Delivered", CANCELLED: "Cancelled" };

  // The collection pass: an open click & collect order that is confirmed (paid, or to be paid in store).
  const pass = collect && !gift && open && order.status !== "PENDING_PAYMENT";
  const giftStub = gift && !!voucher && full;

  return (
    <Container className="pt-6 sm:pt-10">
      <LiveRefresh active={open} />
      <div className="mx-auto max-w-[28rem] lg:mx-0 lg:max-w-none">
      {mine && sp.placed && order.status !== "CANCELLED" && (
        <Callout tone="success" title={`Thank you${customer ? `, ${customer.firstName}` : ""}. Your order is in.`} className="mb-6">
          We&apos;ve sent a confirmation by SMS{collect ? (store.open ? ` and ${order.store.name} is getting it ready` : ` and ${order.store.name} will get it ready when it opens (${store.label.replace(/^Opens/, "opens")})`) : ""}. {order.payMethod !== "ONLINE" ? `Pay ${zar(due)} when you collect.` : ""}
        </Callout>
      )}
      {mine && (sp.paid || pay) && order.paymentStatus === "PAID" && order.status !== "CANCELLED" && (
        <Callout tone="success" title="Payment received. Thank you." className="mb-6">
          {gift ? `Your gift voucher is ready. The code is below, and it's on its way by ${customer?.email ? "email and SMS" : "SMS"}.` : !customer?.email ? `Your tax invoice will be on this page ${collect ? "once you collect" : "once your order is dispatched"}.` : `Your tax invoice will be emailed${collect ? " when you collect" : " when your order is dispatched"}.`}
        </Callout>
      )}
      {waiting && (
        <Callout tone="info" icon={<Loader2 className="h-5 w-5 animate-spin" />} title="Waiting for payment confirmation…" className="mb-6">
          {partner} is confirming your payment. This page updates by itself.
          <AwaitPayment gateway={partner} />
        </Callout>
      )}
      {mine && pay === "success" && order.status === "CANCELLED" && order.paymentStatus !== "REFUNDED" && (
        <Callout tone="warn" title="This order was cancelled before your payment reached us" className="mb-6">
          We&apos;ll refund you in full; there&apos;s nothing you need to do. Questions? Quote order {order.code}.
        </Callout>
      )}
      {payCancelled && (
        <Callout tone="warn" title="Payment cancelled" className="mb-6">
          {pay === "failed" ? "The payment didn't go through, so nothing was charged." : `You left ${possessive(partner)} page before paying, so nothing was charged.`} We&apos;re holding your order until {fmtTime(holdUntil)}.
          <div className="mt-3">
            <ButtonLink href={`/checkout/pay/${order.id}`} size="md" className="h-11">
              Try again · {zar(due)}
            </ButtonLink>
          </div>
        </Callout>
      )}

      <h1 className="menu-title text-4xl text-white sm:text-5xl">
        {gift
          ? order.status === "COMPLETED" ? "Your gift voucher is ready" : order.status === "CANCELLED" ? "Order cancelled" : "Gift voucher"
          : order.status === "CANCELLED" ? "Order cancelled" : order.status === "COMPLETED" ? (collect ? "Collected. Thank you" : "Delivered. Thank you") : collect ? (full ? `Collect at ${order.store.name}` : "Click & collect") : "On its way to you"}
      </h1>
      <p className="mt-3 text-sm text-ink-300">
        Placed {fmtDateTime(order.createdAt)} · {gift ? "Gift voucher" : collect ? "Click & collect" : order.fulfilment === "SAME_DAY" ? "Same-day delivery" : "Courier delivery"}
      </p>
      <p className="mt-1 text-sm text-ink-400">
        <span className="font-semibold text-ink-100">{statusLabel}</span>
        {open && <span> · Updates by itself while it&apos;s open</span>}
      </p>

      {order.status === "PENDING_PAYMENT" && !waiting && !payCancelled && (
        <Callout tone="warn" title={`Complete payment by ${fmtTime(holdUntil)}`} className="mt-6">
          {gift ? "Unpaid voucher orders lapse after " : "Unpaid orders are released after "}
          {settings.ecommerce.unpaidHoldMinutes} minutes{gift ? "." : " and the stock goes back on the shelf."}
          {mine && (
            <div className="mt-3">
              <ButtonLink href={`/checkout/pay/${order.id}`} size="md" className="h-11">
                Pay {zar(due)} now
              </ButtonLink>
            </div>
          )}
        </Callout>
      )}
      </div>

      <div className="mx-auto mt-6 grid max-w-[28rem] grid-cols-1 gap-6 lg:mx-0 lg:max-w-none lg:grid-cols-[28rem_minmax(0,1fr)] lg:items-start lg:gap-12">
        {/* The ticket: the code on the stub, a perforation, then the steps, the slip lines and what to bring. */}
        <article className="relative rounded-lg bg-[#EFE6D3] text-[#14110F]" aria-label={`Order ${order.code}`}>
          <div className="flex flex-wrap items-start justify-between gap-4 p-5">
            {giftStub ? (
              <div className="min-w-0">
                <div className="text-sm text-[#5A5046]">Gift voucher · {zar(voucher.amountCents)}</div>
                {mine && voucher.status !== "PENDING" && voucher.status !== "CANCELLED" ? (
                  <>
                    <div className="menu-title tnum mt-2 break-all text-4xl">{voucher.code}</div>
                    <p className="mt-3 font-medium">
                      {zar(voucher.balanceCents)} left · valid until {fmtDate(voucher.expiresAt)}
                      {voucher.status === "REDEEMED" ? " · used up" : voucher.status === "EXPIRED" ? " · expired" : ""}
                    </p>
                    <p className="mt-2 text-sm text-[#5A5046]">
                      {voucher.recipientEmail ? `Emailed to ${voucher.recipientName ? `${voucher.recipientName} at ` : ""}${voucher.recipientEmail}${customer?.email ? ` and to you at ${customer.email}` : ""}.` : customer?.email ? `Emailed to you at ${customer.email}.` : "Add an email address in Settings to have it emailed; the code above is all that's needed."}{" "}
                      Redeem it at checkout under Gift voucher, or show it at the counter.
                    </p>
                    {voucher.message && <blockquote className="mt-3 border-l-2 border-[#14110F]/30 pl-3 text-sm italic">“{voucher.message}”</blockquote>}
                    <Link href="/club/vouchers" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline">
                      All your vouchers
                    </Link>
                  </>
                ) : (
                  <p className="mt-2 text-sm">{voucher.status === "CANCELLED" ? "This voucher purchase was cancelled." : mine ? "The code appears here, and goes out by email, as soon as the order is paid." : "Sign in to see the voucher."}</p>
                )}
              </div>
            ) : pass ? (
              <>
                <div className="min-w-0">
                  <div className="text-sm text-[#5A5046]">Collection code</div>
                  <div className="menu-title tnum mt-2 whitespace-nowrap text-6xl">{mine ? order.collectionCode : "••••••"}</div>
                  {full && <div className="mt-3">Herbal Holland {order.store.name}</div>}
                  {order.pickupAt && full && <div className="font-bold">Pick-up time: {pickupLabel(order.pickupAt)}</div>}
                </div>
                {mine ? (
                  <div className="shrink-0 rounded-md bg-white p-1.5">
                    <QrCode value={`HHORDER:${order.code}:${order.collectionCode}`} label={`Collection QR for order ${order.code}`} className="w-28" />
                  </div>
                ) : (
                  <div className="w-28 shrink-0 text-sm text-[#5A5046]">Sign in to see your collection code</div>
                )}
              </>
            ) : (
              <div className="min-w-0">
                <div className="text-sm text-[#5A5046]">Order</div>
                <div className="menu-title tnum mt-2 break-all text-6xl">{order.code}</div>
                <div className="mt-3">{gift ? "Gift voucher" : collect ? (full ? `Herbal Holland ${order.store.name}` : "Click & collect") : order.fulfilment === "SAME_DAY" ? "Same-day delivery" : "Courier delivery"}</div>
                {collect && order.pickupAt && full && open && <div className="font-bold">Pick-up time: {pickupLabel(order.pickupAt)}</div>}
              </div>
            )}
          </div>

          {/* Perforation: a dashed line and a half circle punched out of each edge. */}
          <div className="relative" aria-hidden>
            <span className="absolute -left-2.5 -top-2.5 h-5 w-5 rounded-full bg-ink-950" />
            <span className="absolute -right-2.5 -top-2.5 h-5 w-5 rounded-full bg-ink-950" />
            <div className="mx-5 border-t-2 border-dashed border-[#14110F]/30" />
          </div>

          <div className="p-5">
            {order.status === "CANCELLED" ? (
              <p className="font-medium">
                Cancelled {at("CANCELLED") ? fmtDateTime(at("CANCELLED")!) : ""}. {order.paymentStatus === "REFUNDED" ? "Your payment has been refunded." : ""} {order.pointsRedeemed ? `${fmtPoints(order.pointsRedeemed)} have been returned to your balance.` : ""}{" "}
                {voucherCents ? "The gift voucher's balance has been restored." : ""}
              </p>
            ) : (
              <ol>
                {steps.map((s, i) => {
                  const done = i < current || order.status === "COMPLETED";
                  const now = i === current && order.status !== "COMPLETED";
                  const when = at(s.key);
                  return (
                    <li key={s.key} className="relative flex gap-3 pb-4 last:pb-0" aria-current={now ? "step" : undefined}>
                      {i < steps.length - 1 && <span className={cn("absolute bottom-0 left-[9px] top-6 w-0.5", done ? "bg-[#14110F]" : "bg-[#14110F]/25")} aria-hidden />}
                      <span className={cn("relative mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full", done || now ? "bg-[#14110F] text-[#EFE6D3]" : "border-2 border-[#14110F]/40")} aria-hidden>
                        {done ? <Check className="h-3 w-3" strokeWidth={3.5} /> : now ? <span className="h-2 w-2 rounded-full bg-[#EFE6D3]" /> : null}
                      </span>
                      <div className="min-w-0">
                        <div className={cn(now ? "font-bold" : done ? "font-medium" : "text-[#5A5046]")}>
                          {done && <span className="sr-only">Done: </span>}
                          {s.label}
                          {now && <span className="text-sm font-normal text-[#5A5046]"> now</span>}
                        </div>
                        <div className="text-sm text-[#5A5046]">
                          {when && (done || now) ? <time dateTime={when}>{fmtDateTime(when)}</time> : null}
                          {when && (done || now) ? " · " : ""}
                          {s.sub}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
            {events.length > 1 && full && (
              <details className="mt-3">
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">Every update ({events.length})</summary>
                <ol className="space-y-1.5 pb-1 text-sm">
                  {events.map((e, i) => (
                    <li key={`${e.at}-${i}`} className="flex flex-wrap gap-x-3 text-[#5A5046]">
                      <time dateTime={e.at} className="tnum shrink-0">
                        {fmtDateTime(e.at)}
                      </time>
                      <span className="font-medium text-[#14110F]">{EVENT_LABEL[e.status] ?? e.status}</span>
                      {e.note && <span>{e.note}</span>}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>

          {/* The slip: lines and totals */}
          {mine && !gift && (
            <div className="mx-5 border-t border-[#14110F]/20 py-4 text-sm">
              <h2 className="sr-only">Items</h2>
              <ul className="space-y-2">
                {order.lines.map((l) => (
                  <li key={l.id} className="flex items-baseline justify-between gap-4">
                    <span className="min-w-0 text-[#5A5046]">
                      {isHiddenCategory(l.variant.product.category.slug) ? (
                        <span className="font-medium text-[#14110F]">{l.variant.product.name}</span>
                      ) : (
                        <Link href={`/p/${l.variant.product.slug}?v=${l.variantId}`} className="font-medium text-[#14110F] hover:underline">
                          {l.variant.product.name}
                        </Link>
                      )}
                      , {l.variant.name} · qty {l.qty}
                    </span>
                    <span className="tnum shrink-0">{zar(l.totalCents)}</span>
                  </li>
                ))}
              </ul>
              <dl className="mt-3 space-y-2 text-[#5A5046]">
                {order.discountCents > 0 && (
                  <div className="flex justify-between gap-4">
                    <dt>Discounts</dt>
                    <dd className="tnum">−{zar(order.discountCents)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <dt>{collect ? "Collection" : "Delivery"}</dt>
                  <dd className="tnum">{order.deliveryCents ? zar(order.deliveryCents) : "Free"}</dd>
                </div>
                {order.pointsRedeemed > 0 && (
                  <div className="flex justify-between gap-4">
                    <dt>Points redeemed</dt>
                    <dd className="tnum">−{zar(order.pointsRedeemed * POINT_VALUE_CENTS)}</dd>
                  </div>
                )}
                {vouchers.map((v) => (
                  <div key={v.code} className="flex justify-between gap-4">
                    <dt className="truncate">Gift voucher {v.code}</dt>
                    <dd className="tnum shrink-0">−{zar(v.cents)}</dd>
                  </div>
                ))}
                <div className="flex items-baseline justify-between gap-4 pt-2 text-[#14110F]">
                  <dt className="text-base font-medium">{order.paymentStatus === "PAID" ? "Paid" : collect && order.payMethod !== "ONLINE" ? "To pay in store" : "Total"}</dt>
                  <dd className="menu-price text-3xl">{zar(due)}</dd>
                </div>
              </dl>
              {order.vatCents > 0 && <p className="mt-1 text-right text-xs text-[#5A5046]">Includes VAT of {zar(order.vatCents)}</p>}
              {saved > 0 && <p className="mt-2 font-semibold">You saved {zar(saved)} with Herbal Holland Rewards</p>}
            </div>
          )}

          {/* What to bring */}
          {pass && (
            <div className="mx-5 border-t border-[#14110F]/20 py-4">
              <p className="font-medium">Show this code and your ID (18+) at the counter, where your ID is checked. Only you can collect this order.</p>
              {order.status === "READY" ? (
                <p className="mt-2 text-sm text-[#5A5046]">
                  Ready since {readyAt ? fmtDateTime(readyAt) : "today"}. We&apos;ll hold it for {settings.ecommerce.collectHoldDays} days{order.paymentStatus !== "PAID" ? `. Pay ${zar(due)} at the counter` : ""}.
                </p>
              ) : (
                <p className="mt-2 text-sm text-[#5A5046]">We&apos;ll SMS you as soon as it&apos;s ready. Collections are held for {settings.ecommerce.collectHoldDays} days.</p>
              )}
            </div>
          )}
          {!collect && !gift && full && idAtDoor && open && (
            <div className="mx-5 border-t border-[#14110F]/20 py-4">
              <p className="font-medium">Your ID (18+) will be checked on delivery. We can&apos;t leave the parcel without it.</p>
            </div>
          )}
        </article>

        {/* Beside or under the ticket: the store or the delivery, then every action as a plain row. */}
        <aside className="min-w-0">
          {sp.cancel === "no" && <Callout tone="brand" title="This order can't be cancelled here any more" className="mb-4">The store has started on it. Call the store and quote your order code.</Callout>}
          <div className="divide-y divide-ink-700 border-y border-ink-700 text-sm text-ink-300 *:py-4">
          {gift || !full ? null : collect ? (
            <section>
              <h2 className="menu-name text-xl text-white">Herbal Holland {order.store.name}</h2>
              <p className="mt-1">
                {order.store.addressLine}, {order.store.suburb}, {order.store.city}
              </p>
              <p className={cn("mt-1 font-medium", store.open ? "text-leaf-100" : "text-ink-300")}>{store.label}</p>
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink-100">Opening hours</summary>
                <dl className="space-y-1 pb-2">
                  {weekRows(parseHours(order.store.hours)).map((r) => (
                    <div key={r.key} className={cn("flex justify-between", r.today ? "font-semibold text-white" : "text-ink-300")}>
                      <dt>{r.label}</dt>
                      <dd className="tnum">{r.span}</dd>
                    </div>
                  ))}
                </dl>
              </details>
              <div className="mt-1 flex flex-wrap gap-2">
                <a href={directionsUrl(order.store)} target="_blank" rel="noopener noreferrer" className={QUIET}>
                  Directions
                </a>
                {order.store.phone && (
                  <a href={`tel:${order.store.phone.replace(/\s/g, "")}`} className={QUIET}>
                    Call
                  </a>
                )}
              </div>
            </section>
          ) : (
            <section>
              <h2 className="menu-name text-xl text-white">Delivery</h2>
              {mine && order.addressLine ? (
                <p className="mt-1 leading-relaxed">
                  {order.addressLine}
                  <br />
                  {order.suburb}, {order.city}
                  <br />
                  {order.province ? PROVINCES[order.province as ProvinceCode] : ""} {order.postalCode}
                </p>
              ) : (
                <p className="mt-1">Sign in to see the delivery address.</p>
              )}
              {eta && open && (
                <p className="mt-3 text-ink-100">
                  Expected <strong className="text-white">{eta.label}</strong>
                </p>
              )}
              <p className="mt-3">{merchOnly ? "Made to order in South Africa and couriered to you." : `Ships from ${order.store.name}.`}</p>
              {order.trackingNo ? (
                <dl className="mt-3 space-y-1">
                  <div className="flex justify-between gap-3">
                    <dt>Courier</dt>
                    <dd className="font-medium text-ink-100">{order.courier}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt>Tracking number</dt>
                    <dd className="tnum select-all font-semibold text-white">{order.trackingNo}</dd>
                  </div>
                </dl>
              ) : (
                open && <p className="mt-2 text-xs text-ink-400">The courier and tracking number appear here once it&apos;s on its way.</p>
              )}
              {made.length > 0 && !merchOnly && (
                <p className="mt-2">
                  Your merch is made to order and ships separately
                  {order.podTracking ? (
                    <>
                      {" "}
                      · tracking <span className="tnum font-semibold text-white">{order.podTracking}</span>
                    </>
                  ) : (
                    ". We'll SMS its tracking number"
                  )}
                  .
                </p>
              )}
              {idAtDoor && <p className="mt-3 text-ink-100">Your ID (18+) will be checked on delivery. We can&apos;t leave the parcel without it.</p>}
            </section>
          )}

          {mine && !gift && (
            <section>
              <ReorderButton orderId={order.id} />
            </section>
          )}

          {mine && order.sale && (
            <section>
              <h2 className="font-semibold text-ink-100">Your invoice</h2>
              <p className="mt-1">
                Invoice {order.sale.number}
                {order.sale.pointsEarned > 0 && ` · you earned ${fmtPoints(order.sale.pointsEarned)}`}
              </p>
              <a href={invoiceUrl(order.sale.id).replace(/^https?:\/\/[^/]+/, "")} className={cn(QUIET, "mt-3")}>
                View or print invoice
              </a>
            </section>
          )}

          {mine && order.status === "COMPLETED" && !gift && (
            <section>
              <h2 className="font-semibold text-ink-100">Returns</h2>
              {returns.length ? (
                <ul className="mt-2 space-y-1.5">
                  {returns.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3">
                      <span className="font-semibold text-white">{r.number}</span>
                      <span>{RETURN_STATUS[r.status].member}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1">
                  Faulty, damaged or not what you ordered? You have {RETURN_WINDOWS.defectMonths} months. Changed your mind? {RETURN_WINDOWS.coolingOffDays} days from delivery.
                </p>
              )}
              <Link href={`/club/orders/${order.code}/return`} className={cn(QUIET, "mt-3")}>
                Return or report a problem
              </Link>
            </section>
          )}

          {mine && order.status === "PLACED" && order.paymentStatus === "UNPAID" && !gift && (
            <details className="!py-1">
              <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink-100">Changed your mind? Cancel this order</summary>
              <p className="mt-1">Nothing has been paid, so there is nothing to refund. The items go back on the shelf{order.pointsRedeemed ? " and your points come back" : ""}.</p>
              <form action={cancelMyOrder.bind(null, order.code)} className="mb-3 mt-3">
                <button type="submit" className={QUIET}>Yes, cancel my order</button>
              </form>
            </details>
          )}

          <section>
            <p>
              Questions about this order? Quote <strong className="text-ink-100">{order.code}</strong>{" "}
              {order.store.phone && !gift && full ? (
                <>
                  and call {order.store.name} on{" "}
                  <a href={`tel:${order.store.phone.replace(/\s/g, "")}`} className={INLINE}>
                    {order.store.phone}
                  </a>
                  .
                </>
              ) : (
                <>
                  in{" "}
                  <Link href="/club/support" className={INLINE}>
                    Help
                  </Link>
                  .
                </>
              )}
            </p>
            {!mine && (
              <p className="mt-1">
                <Link href={`/club/join?next=${encodeURIComponent(`/orders/${order.code}`)}`} className={cn(INLINE, "font-semibold")}>
                  Sign in
                </Link>{" "}
                to see your collection code, items and invoice.
              </p>
            )}
            {mine && (
              <p className="mt-1">
                Order history lives in{" "}
                <Link href="/club/orders" className={cn(INLINE, "font-semibold")}>
                  your Rewards account
                </Link>
                . Placed {fmtDate(order.createdAt)}.
              </p>
            )}
          </section>
          </div>
        </aside>
      </div>
    </Container>
  );
}

/** A link inside a sentence: the type stays in the line, the tap area is finger sized. */
const INLINE = "relative text-brand-400 underline after:absolute after:-inset-y-3 after:inset-x-0";
/** A quiet action under the ticket. */
const QUIET = "inline-flex min-h-11 items-center rounded-full border border-ink-600 px-5 text-sm font-semibold text-ink-100 hover:border-ink-400 hover:text-white";

function OrderNotFound({ code }: { code: string }) {
  return (
    <Container className="pt-10 sm:pt-14">
      <div className="mx-auto max-w-lg py-12 text-center">
        <h1 className="menu-name text-3xl text-white">We can&apos;t find order {code}</h1>
        <p className="mt-2 text-sm text-ink-400">Check the code in your SMS, or see all your orders in Rewards.</p>
        <ButtonLink href="/club/orders" variant="outline-dark" className="mt-6 h-11">
          Your orders
        </ButtonLink>
      </div>
    </Container>
  );
}
