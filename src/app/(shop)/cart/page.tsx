import Link from "next/link";
import type { Metadata } from "next";
import { Minus, Plus } from "lucide-react";
import { db } from "@/server/db";
import { getCustomer } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { quote } from "@/server/pricing";
import { availability, availKey } from "@/server/inventory";
import { madeToOrder } from "@/server/merch";
import { MADE_TO_ORDER_LEAD } from "@/lib/merch";
import { dropBlocks, dropsFor } from "@/server/drops";
import { isOffer } from "@/server/offers";
import { getClasses, getDispensaryAccess } from "@/server/shop/access";
import { deliveryLive, onlinePaymentLive } from "@/server/payments";
import { capFirst, noIncentiveNames } from "@/components/shop/no-incentive-copy";
import { cardsWhere, getNetwork } from "@/server/shop/catalogue";
import { getCart, getPreferredStore, getPromoCode, getVoucherCode } from "@/server/shop/context";
import { redirect } from "next/navigation";
import { canBuyOnline } from "@/lib/launch-phase";
import { voucherForCheckout } from "@/server/shop/vouchers";
import { setBagQty } from "@/server/shop/actions";
import { tierMeta } from "@/server/shop/club";
import { welcomeGifts } from "@/server/shop/launch";
import { readableDropBlock } from "@/server/shop/launch-rules";
import { ProductThumb } from "@/components/shop/product-thumb";
import { ProductGrid } from "@/components/shop/product-card";
import { PromoCode } from "@/components/shop/promo-code";
import { VoucherCode } from "@/components/shop/voucher-code";
import { WelcomeGiftBanner } from "@/components/shop/club-launch";
import { fmtWhen } from "@/components/shop/launch-cards";
import { Container } from "@/components/shop/ui";
import { SlipLine, SlipNote, SlipRow, slipButton, slipLeader, slipLink } from "@/components/shop/slip-parts";
import { cn } from "@/lib/cn";
import { opensFor } from "@/lib/drops";
import { fmtPoints, pointsFor, type TierKey } from "@/lib/loyalty-rules";
import { zar } from "@/lib/money";
import { asList } from "@/lib/json-list";

export const metadata: Metadata = { title: "Your bag", robots: { index: false } };

export default async function CartPage({ searchParams }: { searchParams: Promise<{ reorder?: string }> }) {
  const [{ reorder }, items, code, customer, settings, classes, store, voucherCode] = await Promise.all([searchParams, getCart(), getPromoCode(), getCustomer(), getSettings(), getClasses(), getPreferredStore(), getVoucherCode()]);
  if (!canBuyOnline(settings.launch.phase)) redirect("/shop");
  const q = await quote({ channel: "ONLINE", items, code, customerId: customer?.id });
  // Delivery needs online payment: until it is on, every order is collected and paid for in store.
  const delivers = deliveryLive();
  const medical = classes.thcMode === "MEDICAL";

  if (!q.lines.length)
    return (
      <Container className="max-w-xl pb-10 pt-8 sm:pt-12">
        <h1 className="menu-title text-[2.75rem] text-ink-100 sm:text-6xl">Your bag is empty</h1>
        <p className="mt-5 border-t border-ink-100 pt-4 text-[0.9375rem] leading-relaxed text-ink-300">{delivers ? "Find something you love, then collect it in store or have it delivered anywhere in South Africa." : "Find something you love, then order it here and collect it in store."}</p>
        <Link href="/shop" className={cn(slipButton, "mt-8")}>
          Shop the range
        </Link>
        <p className="mt-2 text-center">
          <Link href="/stores" className={cn(slipLink, "inline-flex min-h-11 items-center text-sm")}>
            Find a store
          </Link>
        </p>
      </Container>
    );

  const variantIds = q.lines.map((l) => l.variantId);
  const [net, voucher, variants, avail, access, drops, dropMsgs, gifts, made] = await Promise.all([
    getNetwork(),
    voucherCode ? voucherForCheckout(voucherCode) : null,
    db.variant.findMany({ where: { id: { in: variantIds } }, select: { id: true, product: { select: { slug: true, strain: true, regClass: true, name: true } } } }),
    getNetwork().then((n) => availability(n.all, variantIds)),
    q.lines.some((l) => classes.licensed.includes(l.regClass)) ? getDispensaryAccess() : null,
    dropsFor(variantIds),
    dropBlocks(customer?.id, q.lines),
    welcomeGifts(customer, store?.id),
    madeToOrder(variantIds),
  ]);
  // Limited drops in the bag: what's wrong (if anything), in plain words, before checkout.
  const dropNotes = dropMsgs.map((m) => {
    const d = drops.find((x) => m.startsWith(x.name));
    const opens = d ? opensFor(d, (customer?.tier ?? null) as TierKey | null) : null;
    return { slug: d?.slug, ...readableDropBlock(m, d && { name: d.name, perMemberLimit: d.perMemberLimit, opensLabel: opens ? `on ${fmtWhen(opens)}` : undefined }) };
  });
  const dropOf = (variantId: string) => drops.find((d) => asList(d.variantIds).includes(variantId));
  // Welcome gifts get their own hint (with an add button) instead of the generic deal nudge.
  const giftIds = new Set(gifts.map((g) => g.id));
  const inBagProducts = new Set(variants.map((v) => v.product.slug));
  const giftHints = gifts.filter((g) => g.product && !inBagProducts.has(g.product.slug));
  const suggestions = q.suggestions.filter((s) => !giftIds.has(s.promoId));
  const byId = new Map(variants.map((v) => [v.id, v]));
  // Collect only, with a store chosen: what counts is what that store holds, as the shop's listings already show.
  const from = !delivers && store && net.all.includes(store.id) ? [store.id] : net.all;
  const stockOf = (variantId: string) => (made.has(variantId) ? 99 : from.reduce((s, id) => s + Math.max(0, avail.get(availKey(id, variantId))?.available ?? 0), 0));
  const licensedLines = q.lines.filter((l) => classes.licensed.includes(l.regClass));
  // Medicines Act s18A: medicines (medical mode) and CBD supplements (noIncentives classes) carry no member prices or
  // points. `classes.noIncentives` already holds the licensed classes in medical mode, and leaves them out in adult use.
  const noIncentiveLines = q.lines.filter((l) => classes.noIncentives.includes(l.regClass));
  const noIncentiveWhat = !medical
    ? capFirst(noIncentiveNames(noIncentiveLines.map((l) => l.regClass)) ?? "")
    : noIncentiveLines.every((l) => classes.licensed.includes(l.regClass)) ? "Medicines" : licensedLines.length ? "Medicines and CBD supplements" : "CBD supplements";
  const blockedLicensed = licensedLines.length > 0 && access && !access.allowed;
  const blockReason = access && !access.allowed ? access.reason : null;

  const earnable = q.lines.filter((l) => !l.noEarn && l.noPoints !== "floor").reduce((s, l) => s + l.totalCents, 0);
  const tier = (customer?.tier ?? "SEED") as TierKey;
  const earn = pointsFor(earnable, tier, q.pointsMultiplier, settings.loyalty.earnPer100);
  // Free delivery counts stocked items only; made-to-order merch always carries the merch partner's courier.
  const freeOver = settings.ecommerce.freeDeliveryOverCents;
  const stockedTotal = q.lines.filter((l) => !made.has(l.variantId)).reduce((s, l) => s + l.totalCents, 0);
  const toFree = Math.max(0, freeOver - stockedTotal);

  const sIds = suggestions.flatMap((s) => s.productIds);
  const sCats = suggestions.flatMap((s) => s.categoryIds);
  const inBag = new Set(q.lines.map((l) => l.productId));
  const prompts =
    sIds.length || sCats.length
      ? (await cardsWhere({ OR: [{ id: { in: sIds } }, { categoryId: { in: sCats } }] }, classes.public, { tier: customer?.tier ?? null, storeId: store?.id, storeName: store?.name })).filter((c) => !inBag.has(c.id)).slice(0, 4)
      : [];

  const count = q.lines.reduce((s, l) => s + l.qty, 0);
  const noteLink = cn(slipLink, "relative after:absolute after:inset-x-0 after:-inset-y-3");

  return (
    <Container className="pb-6 pt-6 sm:pt-10">
      <div className="flex items-end justify-between gap-4">
        <h1 className="menu-title shrink-0 text-[2.75rem] text-ink-100 sm:text-6xl">Your bag</h1>
        <p className="pb-1 text-right text-sm text-ink-300">
          {count} item{count === 1 ? "" : "s"} · prices include VAT
        </p>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-x-8 min-[660px]:grid-cols-[minmax(0,1fr)_18rem] lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-x-14">
        <div>
          {reorder && (
            <SlipNote tone={/^Added/.test(reorder) ? "success" : "warn"} role="status" title="From your reminder">
              {reorder.slice(0, 400)}
            </SlipNote>
          )}
          {dropNotes.map((n) => (
            <SlipNote key={n.title} tone="warn" role="status" title={n.title}>
              {n.body}{" "}
              {n.kind === "members" ? (
                <Link href="/club/join?next=/cart" className={noteLink}>
                  Join free
                </Link>
              ) : (
                n.slug && (
                  <Link href={`/drops/${n.slug}`} className={noteLink}>
                    About the drop
                  </Link>
                )
              )}
            </SlipNote>
          ))}
          {giftHints.map((g) => (
            <WelcomeGiftBanner key={g.id} gift={g} where="bag" className="rounded-none border-x-0 border-b-0 border-ink-700 bg-transparent px-0 py-3.5" />
          ))}
          {blockedLicensed && !medical && (
            <SlipNote tone="warn" role="status" title={blockReason === "SIGN_IN" ? "Sign in to order licensed products" : "Verify your age to order licensed products"}>
              {blockReason === "SIGN_IN" ? (
                <>
                  <Link href="/club/join?next=/cart" className={noteLink}>
                    Sign in
                  </Link>{" "}
                  to continue, or remove these items.
                </>
              ) : (
                <>
                  Add your SA ID number in{" "}
                  <Link href="/club/settings" className={noteLink}>
                    your profile
                  </Link>
                  , or show your ID or passport at any store. You can also remove these items to continue.
                </>
              )}
            </SlipNote>
          )}
          {blockedLicensed && medical && (
            <SlipNote tone="warn" role="status" title="Dispensary items need a registered patient">
              {access && !access.allowed && access.reason === "SIGN_IN" ? (
                <>
                  <Link href="/club/join?next=/cart" className={noteLink}>
                    Sign in
                  </Link>{" "}
                  with the number linked to your authorisation, or remove these items to continue.
                </>
              ) : (
                "We don't have an active SAHPRA authorisation on file for you. Remove these items to continue, or ask an authorised dispenser in store."
              )}
            </SlipNote>
          )}
          {suggestions.map((s) => (
            <SlipNote key={s.promoId + s.message}>
              {!s.message.includes(s.name) && <strong className="font-semibold text-brand-500">{s.name} · </strong>}
              <span className="text-ink-100">{s.message}</span>
            </SlipNote>
          ))}
          <ul className="border-t border-ink-100">
            {q.lines.map((l) => {
              const v = byId.get(l.variantId);
              const stock = stockOf(l.variantId);
              const licensed = classes.licensed.includes(l.regClass);
              const drop = dropOf(l.variantId);
              const href = v ? `/p/${v.product.slug}?v=${l.variantId}` : "/shop";
              const member = l.memberSavingsCents > 0;
              return (
                <li key={l.variantId} className="flex gap-3 border-b border-ink-700 pb-1 pt-4 last:border-b-0">
                  <Link href={href} className="relative mt-0.5 h-11 w-11 shrink-0">
                    <ProductThumb slug={v?.product.slug ?? l.sku} strain={v?.product.strain} regClass={l.regClass} label={l.productName} className="h-11 w-11 rounded" />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline">
                      <div className="menu-name min-w-0 text-[1.375rem] text-ink-100">
                        <Link href={href} className="relative after:absolute after:inset-x-0 after:-inset-y-2 hover:underline hover:underline-offset-4">
                          {l.productName}
                        </Link>
                        , {l.variantName}
                      </div>
                      <span aria-hidden className={slipLeader} />
                      <div className={cn("menu-price shrink-0 text-[1.375rem]", member ? "text-brand-500" : "text-ink-100")}>{zar(l.totalCents)}</div>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[0.8125rem] leading-relaxed text-ink-300">
                      {member && <span>Your price. Usually {zar(l.grossCents + l.memberSavingsCents)}</span>}
                      {l.priceRule && (
                        <span>
                          {l.priceRule}
                          {l.noPoints === "special" && ". No member discount on deals"}
                        </span>
                      )}
                      {drop && (
                        <Link href={`/drops/${drop.slug}`} className={cn(noteLink, "font-normal")}>
                          Limited drop · {drop.perMemberLimit} per member
                        </Link>
                      )}
                      {l.offerCents > 0 && <span className="text-brand-500">Your deal −{zar(l.offerCents)}</span>}
                      {l.discountCents > l.offerCents && <span className="text-leaf-100">You save {zar(l.discountCents - l.offerCents)}</span>}
                      {l.discountCents > 0 && <s className="tnum text-ink-400">{zar(l.grossCents)}</s>}
                      {licensed && <span>Collect only</span>}
                      {stock < l.qty && <span className="font-semibold text-amber-100">{stock ? `Only ${stock} available online` : "Out of stock online"}</span>}
                    </div>
                    <div className="mt-1 flex items-center justify-between">
                      <div className="-ml-3.5 flex items-center" role="group" aria-label={`Quantity of ${l.name}`}>
                        <form action={setBagQty}>
                          <input type="hidden" name="variantId" value={l.variantId} />
                          <input type="hidden" name="qty" value={l.qty - 1} />
                          <button className="grid h-11 w-11 place-items-center text-ink-300 hover:text-ink-100" aria-label="One less">
                            <Minus className="h-4 w-4" aria-hidden />
                          </button>
                        </form>
                        <span className="menu-price min-w-6 text-center text-lg text-ink-100" aria-live="polite">
                          {l.qty}
                        </span>
                        <form action={setBagQty}>
                          <input type="hidden" name="variantId" value={l.variantId} />
                          <input type="hidden" name="qty" value={l.qty + 1} />
                          <button disabled={l.qty >= 20} className="grid h-11 w-11 place-items-center text-ink-300 hover:text-ink-100 disabled:opacity-40" aria-label="One more">
                            <Plus className="h-4 w-4" aria-hidden />
                          </button>
                        </form>
                      </div>
                      <form action={setBagQty}>
                        <input type="hidden" name="variantId" value={l.variantId} />
                        <input type="hidden" name="qty" value={0} />
                        <button className={cn(slipLink, "h-11 text-[0.8125rem] font-normal text-ink-300")}>Remove</button>
                      </form>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <aside className="lg:sticky lg:top-28 lg:self-start">
          <h2 className="sr-only">Summary</h2>
          <div className="space-y-2 border-t border-ink-100 pt-4">
            <SlipLine label="Subtotal" amount={zar(q.subtotalCents)} />
            {q.applied.filter((a) => a.discountCents > 0).map((a) => (
              <SlipLine key={a.id} tone="saving" label={isOffer(a.id) ? `My Deal: ${a.name}` : a.name} amount={`−${zar(a.discountCents)}`} />
            ))}
            <SlipLine
              label={delivers ? "Delivery" : "Collection"}
              amount={<span className="font-normal text-ink-300">{!delivers ? "Free, in store" : made.size ? `${zar(settings.ecommerce.merchCourierCents)} merch courier${stockedTotal && toFree ? " + delivery" : ""}` : toFree === 0 ? "Free" : "At checkout"}</span>}
            />
            <SlipLine size="lg" label="Total" amount={zar(q.totalCents)} className="pt-2" />
            {q.vatCents > 0 && <SlipLine size="sm" label="Includes VAT" amount={zar(q.vatCents)} />}
            {customer && earn > 0 && <SlipLine label={delivers ? "Points you earn on this order" : "Points you earn on collection"} amount={fmtPoints(earn)} className="pt-1" />}
          </div>

          <div className="mt-5">
            {q.memberSavingsCents > 0 && (
              <SlipNote>
                <span className="font-semibold text-brand-500">
                  You&apos;re saving {zar(q.memberSavingsCents)} with your {tierMeta(customer!.tier).name} price.
                </span>
              </SlipNote>
            )}
            {!customer && q.joinSavingsCents > 0 && (
              <SlipNote>
                <Link href="/club/join?next=/cart" className={cn(noteLink, "font-semibold text-brand-500 decoration-brand-500")}>
                  Join free and save {zar(q.joinSavingsCents)} on this order
                </Link>
              </SlipNote>
            )}
            {made.size > 0 && (
              <SlipNote>
                Made-to-order merch ships on its own from our merch partner in {MADE_TO_ORDER_LEAD}: {zar(settings.ecommerce.merchCourierCents)} courier on top. {settings.ecommerce.merchNotice}
              </SlipNote>
            )}
            {!delivers ? null : licensedLines.length === q.lines.length || made.size === q.lines.length ? null : toFree > 0 ? <SlipNote>Add {zar(toFree)} more for free delivery.</SlipNote> : <SlipNote tone="success">Free delivery unlocked.</SlipNote>}
            <SlipRow
              label={delivers ? "Your store" : "Collect at"}
              value={store?.name ?? "Choose at checkout"}
              sub={store ? `${store.suburb}, ${store.city}` : undefined}
              action={
                !blockedLicensed && (
                  <Link href="/checkout" aria-label={store ? "Change store" : "Choose store"} className={cn(slipLink, "inline-flex h-11 shrink-0 items-center text-[0.9375rem]")}>
                    {store ? "Change" : "Choose"}
                  </Link>
                )
              }
            />
            <SlipRow
              label={delivers ? "Collection or delivery time" : "Collection time"}
              value="Choose at checkout"
              action={
                !blockedLicensed && (
                  <Link href="/checkout" aria-label="Choose time" className={cn(slipLink, "inline-flex h-11 shrink-0 items-center text-[0.9375rem]")}>
                    Choose
                  </Link>
                )
              }
            />
            <div className="space-y-2 border-t border-ink-700 py-3.5">
              <PromoCode code={code} error={code ? q.codeError : null} />
              <VoucherCode code={voucherCode} applied={voucher?.ok ? { balanceCents: voucher.voucher.balanceCents, appliedCents: Math.min(voucher.voucher.balanceCents, q.totalCents) } : null} error={voucher && !voucher.ok ? voucher.error : null} payAtCounter={!onlinePaymentLive()} />
            </div>
          </div>

          <div className="mt-4 space-y-1 text-center text-[0.8125rem] leading-relaxed text-ink-300">
            {!customer && <p>We sell to members only. Joining is free and takes a minute at checkout (adults 18+).</p>}
            {!delivers && <p>Collect in store. Collection is free.</p>}
            <p>{delivers ? "Adults 18+ · ID checked on collection and delivery" : "Adults 18+ · ID checked when you collect"}</p>
          </div>
          {blockedLicensed ? (
            // Not a link while the bag is blocked: nothing to focus or follow, and it says so to screen readers.
            <span role="link" aria-disabled="true" className={cn(slipButton, "mt-3 cursor-not-allowed opacity-45 hover:bg-brand-500")}>
              Checkout
            </span>
          ) : (
            <Link href="/checkout" className={cn(slipButton, "mt-3")}>
              Checkout
            </Link>
          )}

          <div className="mt-6 border-t border-ink-700 py-3.5">
            <div className="text-sm font-semibold text-ink-100">Herbal Holland Rewards</div>
            {earn === 0 && q.joinSavingsCents === 0 && noIncentiveLines.length > 0 ? (
              <p className="mt-1 text-sm leading-relaxed text-ink-300">
                {noIncentiveWhat} don&apos;t carry member prices or points{medical ? " (Medicines Act)" : ""}.
                {customer ? (
                  <>
                    {" "}
                    You have <strong className="text-ink-100">{fmtPoints(customer.points)}</strong> for your next order.
                  </>
                ) : (
                  <>
                    {" "}
                    Members still earn on everything else, plus {fmtPoints(settings.loyalty.signupBonus)} for joining.{" "}
                    <Link href="/club/join?next=/cart" className={noteLink}>
                      Join free
                    </Link>
                  </>
                )}
              </p>
            ) : customer ? (
              <p className="mt-1 text-sm leading-relaxed text-ink-300">
                You&apos;ll earn about <strong className="text-ink-100">{fmtPoints(earn)}</strong> on this order
                {q.pointsMultiplier > 1 ? ` (${q.pointsMultiplier}× points today)` : ""}. You have <strong className="text-ink-100">{fmtPoints(customer.points)}</strong> to spend at checkout.
              </p>
            ) : (
              <p className="mt-1 text-sm leading-relaxed text-ink-300">
                Members pay less instantly{q.joinSavingsCents > 0 ? ` (${zar(q.joinSavingsCents)} off this bag)` : ""} and earn about <strong className="text-ink-100">{fmtPoints(earn)}</strong> on this order, plus {fmtPoints(settings.loyalty.signupBonus)} for joining.{" "}
                <Link href="/club/join?next=/cart" className={noteLink}>
                  Join free
                </Link>
              </p>
            )}
            {noIncentiveLines.length > 0 && !(earn === 0 && q.joinSavingsCents === 0) && <p className="mt-2 text-[0.8125rem] text-ink-400">{noIncentiveWhat} don&apos;t earn points and can&apos;t be discounted.</p>}
          </div>
        </aside>
      </div>

      {prompts.length > 0 && (
        <section className="mt-8 border-t border-ink-700 pt-5 lg:mt-12" aria-labelledby="deal-prompts">
          <div className="text-sm font-semibold text-brand-500">Complete the deal</div>
          <h2 id="deal-prompts" className="menu-name mb-5 mt-1 text-2xl text-ink-100">
            Add one of these to unlock your offer
          </h2>
          <ProductGrid items={prompts} row />
        </section>
      )}
    </Container>
  );
}
