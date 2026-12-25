import { currentKeyTerms } from "@/server/shop/context";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { ChevronLeft, IdCard, ShieldCheck, Sparkles } from "lucide-react";
import { db } from "@/server/db";
import { getCustomer } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { madeToOrder } from "@/server/merch";
import { MADE_TO_ORDER_LEAD } from "@/lib/merch";
import { quote } from "@/server/pricing";
import { evaluateBasket } from "@/server/compliance";
import { deliveryFee, routingCandidates } from "@/server/orders";
import { canBuyOnline, fulfilmentForPhase } from "@/lib/launch-phase";
import { CONSENT_WORDING } from "@/server/customers";
import { dropBlocks, dropsFor } from "@/server/drops";
import { isOffer } from "@/server/offers";
import { getCart, getPreferredStore, getPromoCode, getRetailStores, getVoucherCode, homeStoreOptions } from "@/server/shop/context";
import { listAddresses } from "@/server/shop/addresses";
import { voucherForCheckout } from "@/server/shop/vouchers";
import { deliveryEstimate } from "@/lib/delivery";
import { collectReady, openState, parseHours, pickupSlots } from "@/server/shop/hours";
import { redeemablePoints } from "@/server/shop/cart-codec";
import { tierMeta } from "@/server/shop/club";
import { readableDropBlock } from "@/server/shop/launch-rules";
import { CheckoutForm, type CollectStore, type FulfilOption } from "@/components/shop/checkout-form";
import { PhoneAuth } from "@/components/shop/phone-auth";
import { VerifyAge } from "@/components/shop/verify-age";
import { fmtWhen } from "@/components/shop/launch-cards";
import { Callout, Container, Panel } from "@/components/shop/ui";
import { deliveryLive, onlineGateway, onlinePaymentLive } from "@/server/payments";
import { distanceKm, offeredFulfilment } from "@/lib/routing";
import { PROVINCES, type ProvinceCode } from "@/lib/sa";
import { zar } from "@/lib/money";
import { opensFor } from "@/lib/drops";
import { fmtPoints, type TierKey } from "@/lib/loyalty-rules";
import type { SellChannel } from "@/lib/compliance";
import { turnstileSiteKey } from "@/server/turnstile";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

const AGE_BLOCK = /^Age verification required/;

export default async function CheckoutPage({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  const { welcome } = await searchParams;
  const [items, code, customer, settings, store, stores, voucherCode] = await Promise.all([getCart(), getPromoCode(), getCustomer(), getSettings(), getPreferredStore(), getRetailStores(), getVoucherCode()]);
  if (!canBuyOnline(settings.launch.phase)) redirect("/shop");
  if (!items.length) redirect("/cart");
  const q = await quote({ channel: "ONLINE", items, code, customerId: customer?.id });
  if (!q.lines.length) redirect("/cart");
  const trading = stores.filter((s) => s.status === "ACTIVE");

  const header = (
    <div className="mb-8">
      <Link href="/cart" className="relative inline-flex items-center gap-1 after:absolute after:-inset-x-2 after:-inset-y-3 text-sm text-ink-400 hover:text-white">
        <ChevronLeft className="h-4 w-4" /> Back to bag
      </Link>
      <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl">Checkout</h1>
    </div>
  );

  if (!customer)
    return (
      <Container className="pt-10 sm:pt-14">
        {header}
        <div className="grid grid-cols-1 gap-6 min-[660px]:grid-cols-[minmax(0,1fr)_18rem] lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-12">
          <Panel className="p-6 sm:p-8">
            <PhoneAuth keyTerms={await currentKeyTerms()} turnstileSiteKey={turnstileSiteKey()}
              next="/checkout"
              stores={homeStoreOptions(stores)}
              defaultStoreId={store?.id}
              consentWording={CONSENT_WORDING}
              title="First, your mobile number"
              intro="We sell to members only. Members check out in seconds; new here? Join free in one short step: you'll accept the membership terms and earn points on this order."
            />
          </Panel>
          <Summary lines={q.lines} total={q.totalCents} joinSavings={q.joinSavingsCents} />
        </div>
      </Container>
    );

  const compItems = q.lines.map((l) => ({ name: l.name, regClass: l.regClass, grams: l.grams, qty: l.qty, tobaccoRelated: l.tobaccoRelated }));
  const keys: SellChannel[] = fulfilmentForPhase(settings.launch.phase);
  const [comps, fees, cands, lastAddress, drops, dropMsgs, made, addresses, voucher] = await Promise.all([
    Promise.all(keys.map((channel) => evaluateBasket({ items: compItems, channel, customerId: customer.id, storeLicences: settings.compliance.licensedOnly }))),
    Promise.all(keys.map((f) => deliveryFee(f as "COLLECT", q.lines, customer.tier))),
    routingCandidates(q.lines.map((l) => l.variantId)),
    db.order.findFirst({ where: { customerId: customer.id, fulfilment: { not: "COLLECT" }, addressLine: { not: null } }, orderBy: { createdAt: "desc" }, select: { addressLine: true, suburb: true, city: true, province: true, postalCode: true } }),
    dropsFor(q.lines.map((l) => l.variantId)),
    dropBlocks(customer.id, q.lines),
    madeToOrder(q.lines.map((l) => l.variantId)),
    listAddresses(customer.id),
    voucherCode ? voucherForCheckout(voucherCode) : null,
  ]);
  // Delivery estimates: same-day today or the next working day; courier by province (working days, from the settings).
  const now = new Date();
  const eco = settings.ecommerce;
  const estimates = {
    collect: deliveryEstimate({ fulfilment: "COLLECT", cutoffHour: eco.sameDayCutoffHour, now }).label,
    sameDay: deliveryEstimate({ fulfilment: "SAME_DAY", cutoffHour: eco.sameDayCutoffHour, now }).label,
    courier: Object.fromEntries([...Object.keys(PROVINCES), ""].map((p) => [p, deliveryEstimate({ fulfilment: "COURIER", province: (p || null) as ProvinceCode | null, days: eco.deliveryDays, cutoffHour: eco.sameDayCutoffHour, now }).label])) as Record<string, string>,
  };
  // Limited drops (members only, early access, per-member limits): say what's wrong in plain words, before paying.
  const dropNotes = dropMsgs.map((m) => {
    const d = drops.find((x) => m.startsWith(x.name));
    const opens = d ? opensFor(d, customer.tier as TierKey) : null;
    return { slug: d?.slug, ...readableDropBlock(m, d && { name: d.name, perMemberLimit: d.perMemberLimit, opensLabel: opens ? `on ${fmtWhen(opens)}` : undefined }) };
  });
  const needsAge = comps.some((c) => c.blocks.some((b) => AGE_BLOCK.test(b)));
  const eligibleBase = q.lines.filter((l) => !l.noEarn && l.noPoints !== "special").reduce((s, l) => s + l.totalCents, 0);
  // Only what some store can serve: no trading store yet (launch) → courier delivery only, from the distribution centre.
  const offered = offeredFulfilment(cands);
  const medical = settings.compliance.thcMode === "MEDICAL";
  const options: FulfilOption[] = keys.map((k, i) => {
    const blocks = comps[i].blocks.filter((b) => !AGE_BLOCK.test(b));
    // Made-to-order merch is couriered by the merch partner, so a bag with merch goes by courier.
    if (made.size && k !== "COURIER") blocks.unshift("Made-to-order merch ships by courier");
    if (!deliveryLive() && k !== "COLLECT") blocks.unshift("Delivery isn't open yet");
    return {
      key: k as FulfilOption["key"],
      ok: blocks.length === 0,
      reason: /can't be sold via/.test(blocks[0] ?? "")
        ? k !== "COLLECT" && q.lines.some((l) => settings.compliance.licensedOnly.includes(l.regClass))
          ? medical ? "Medicines are collect-only" : "Licensed products are collect only"
          : k === "COLLECT" ? "Not available for collection" : "Not available for delivery"
        : blocks[0],
      feeCents: fees[i],
      maxPoints: redeemablePoints({ balance: customer.points, eligibleCents: eligibleBase + fees[i], maxPct: settings.loyalty.maxRedeemPct, min: settings.loyalty.minRedeem }),
    };
  }).filter((o) => offered.options.includes(o.key));
  // A licensed-product problem (e.g. quantity headroom) applies to every channel, so show it once, clearly.
  const shared = options.every((o) => !o.ok) ? comps[0].blocks.find((b) => !AGE_BLOCK.test(b)) ?? null : null;

  const required = settings.compliance.licensedOnly.filter((c) => q.lines.some((l) => l.regClass === c));
  const origin = store?.lat != null && store?.lng != null ? { lat: store.lat, lng: store.lng } : null;
  const byId = new Map(trading.map((s) => [s.id, s]));
  const collect: CollectStore[] = cands
    .filter((c) => c.kind === "RETAIL" && c.clickCollect && required.every((r) => c.licences?.includes(r)) && byId.has(c.id))
    .map((c) => {
      const s = byId.get(c.id)!;
      const missing = q.lines.filter((l) => (c.available[l.variantId] ?? 0) < l.qty).length;
      const hours = parseHours(s.hours);
      const o = openState(hours, now);
      return { id: c.id, slots: pickupSlots(hours, now, 3, settings.ecommerce.closedDates), name: s.name, suburb: s.suburb, city: s.city, hasAll: missing === 0, missing, km: origin && c.lat != null && c.lng != null ? distanceKm(origin, { lat: c.lat, lng: c.lng }) : null, openLabel: o.label, open: o.open, ready: collectReady(hours, now).label };
    })
    // The shopper's own store first (even if it's short, so they see why), then stores that have everything, nearest first.
    .sort((a, b) => Number(b.id === store?.id) - Number(a.id === store?.id) || Number(b.hasAll) - Number(a.hasAll) || (a.km ?? 1e9) - (b.km ?? 1e9) || a.city.localeCompare(b.city));
  const defaultStore = collect.find((s) => s.id === store?.id && s.hasAll) ?? collect.find((s) => s.id === customer.homeStoreId && s.hasAll) ?? collect.find((s) => s.hasAll) ?? null;
  const sameDayCities = [...new Set(trading.filter((s) => s.sameDay).map((s) => s.city))];

  return (
    <Container className="pt-10 sm:pt-14">
      {header}
      <p className="-mt-4 mb-8 text-sm text-ink-400">
        Signed in as <strong className="text-ink-100">{customer.firstName}</strong> · {customer.memberNo}
      </p>
      {welcome && (
        <Callout tone="success" icon={<Sparkles className="h-5 w-5" />} title={`Welcome to Herbal Holland Rewards, ${customer.firstName}!`} className="mb-8">
          {q.memberSavingsCents > 0 ? `Your ${tierMeta(customer.tier).name} member prices are already applied below, and ` : "You're in, and "}
          {fmtPoints(settings.loyalty.signupBonus)} are waiting in your account.
        </Callout>
      )}
      {needsAge && (
        <Callout tone="warn" icon={<IdCard className="h-5 w-5" />} title="Confirm your age to order online" className="mb-8">
          <p>Your bag has age-restricted items. Add your SA ID number and we&apos;ll verify you instantly, or show your ID or passport at any store and our team will verify you there.</p>
          <VerifyAge className="mt-4 max-w-md" />
        </Callout>
      )}
      {shared && !needsAge && (
        <Callout tone="warn" icon={<ShieldCheck className="h-5 w-5" />} title="We can't take this order yet" className="mb-8">
          {shared}. {medical ? "Update your bag, or speak to an authorised dispenser in store." : "Update your bag, or ask in store."}
        </Callout>
      )}
      {dropNotes.map((n) => (
        <Callout key={n.title} tone="warn" icon={<Sparkles className="h-5 w-5" />} title={n.title} className="mb-8">
          {n.body}{" "}
          <Link href="/cart" className="font-semibold text-white underline">
            Update your bag
          </Link>
          {n.slug && (
            <>
              {" · "}
              <Link href={`/drops/${n.slug}`} className="font-semibold text-white underline">
                About the drop
              </Link>
            </>
          )}
        </Callout>
      ))}
      <CheckoutForm
        options={options}
        deliveryOnly={offered.deliveryOnly}
        collectOnly={!deliveryLive()}
        payInStoreOnly={(medical && required.length > 0) || !onlinePaymentLive()}
        onlineOff={!onlinePaymentLive()}
        medical={medical}
        onlineNote={onlineGateway() === "PEACH" ? "Card and more, secured by Peach Payments" : onlineGateway() === "YOCO" ? "Card or Instant EFT, secured by Yoco" : "Card, Instant EFT or PayShap"}
        stores={collect}
        defaultStoreId={defaultStore?.id ?? null}
        lines={q.lines.map((l) => ({ variantId: l.variantId, name: l.productName, variant: l.variantName, qty: l.qty, totalCents: l.totalCents }))}
        subtotalCents={q.subtotalCents}
        discounts={q.applied.filter((a) => a.discountCents > 0).map((a) => ({ name: isOffer(a.id) ? `My Deal: ${a.name}` : a.name, cents: a.discountCents }))}
        totalCents={q.totalCents}
        vatCents={q.vatCents}
        memberSavingsCents={q.memberSavingsCents}
        tierName={tierMeta(customer.tier).name}
        balance={customer.points}
        minRedeem={settings.loyalty.minRedeem}
        address={lastAddress ? { addressLine: lastAddress.addressLine ?? "", suburb: lastAddress.suburb ?? "", city: lastAddress.city ?? "", province: lastAddress.province ?? "", postalCode: lastAddress.postalCode ?? "" } : null}
        addresses={addresses.map((a) => ({ id: a.id, label: a.label, addressLine: a.line, suburb: a.suburb, city: a.city, province: a.province, postalCode: a.postalCode, notes: a.notes ?? "", isDefault: a.isDefault }))}
        estimates={estimates}
        voucher={voucher?.ok ? { code: voucher.voucher.code, balanceCents: voucher.voucher.balanceCents } : null}
        voucherError={voucher && !voucher.ok ? voucher.error : null}
        voucherCode={voucherCode}
        provinces={Object.entries(PROVINCES)}
        sameDayNote={`Order by ${settings.ecommerce.sameDayCutoffHour}:00 in ${sameDayCities.join(", ")}. Free for Bloom and Harvest members.`}
        courierNote={
          made.size
            ? `Made-to-order merch is made for you and couriered in ${MADE_TO_ORDER_LEAD} (${zar(settings.ecommerce.merchCourierCents)} courier, on top of the price)${made.size < q.lines.length ? `; the rest ships in 2–4 working days, free over ${zar(settings.ecommerce.freeDeliveryOverCents)}` : ""}. ${settings.ecommerce.merchNotice}`.trim()
            : `2–4 working days nationwide, free over ${zar(settings.ecommerce.freeDeliveryOverCents)}.`
        }
        blocked={needsAge ? "Verify your age above to place this order." : (shared ?? (dropNotes[0] ? `${dropNotes[0].title}. Update your bag to continue.` : null))}
      />
    </Container>
  );
}

function Summary({ lines, total, joinSavings }: { lines: { variantId: string; productName: string; variantName: string; qty: number; totalCents: number }[]; total: number; joinSavings: number }) {
  return (
    <aside className="lg:sticky lg:top-28 lg:self-start">
      <Panel className="p-5">
        <h2 className="font-display text-lg font-semibold text-white">Your bag</h2>
        <ul className="mt-4 space-y-2.5 text-sm">
          {lines.map((l) => (
            <li key={l.variantId} className="flex justify-between gap-3">
              <span className="min-w-0 text-ink-300">
                <span className="tnum text-ink-450">{l.qty}×</span> {l.productName} <span className="text-ink-450">· {l.variantName}</span>
              </span>
              <span className="tnum shrink-0 text-ink-100">{zar(l.totalCents)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex items-baseline justify-between border-t border-ink-800 pt-3">
          <span className="font-semibold text-white">Total</span>
          <span className="tnum font-display text-2xl font-semibold text-white">{zar(total)}</span>
        </div>
        <p className="mt-1 text-xs text-ink-450">Before {deliveryLive() ? "delivery and " : ""}points · prices include VAT</p>
        {joinSavings > 0 && (
          <p className="mt-4 rounded-xl border border-brand-500/35 bg-brand-500/10 px-3 py-2.5 text-sm text-brand-100">
            Join free in the next step and save <strong className="text-white">{zar(joinSavings)}</strong> on this order with your instant Rewards price.
          </p>
        )}
      </Panel>
    </aside>
  );
}
