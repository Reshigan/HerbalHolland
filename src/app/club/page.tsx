import { currentKeyTerms } from "@/server/shop/context";
import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { BadgePercent, Cake, CalendarClock, ChevronRight, Gift, Info, Users } from "lucide-react";
import { getCustomer } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { getClasses } from "@/server/shop/access";
import { CONSENT_WORDING } from "@/server/customers";
import { APP_URL } from "@/server/invoices";
import { foundingTaken, launchState } from "@/server/launch";
import { foundingLabel, foundingPlaces } from "@/server/shop/launch-rules";
import { sharePath } from "@/server/share";
import { LEDGER_LABEL, ledgerTitle, memberOverview, memberStanding, tierIndex } from "@/server/shop/club";
import { getPreferredStore, getRetailStores, homeStoreOptions } from "@/server/shop/context";
import { canBuyOnline } from "@/lib/launch-phase";
import { memberDeals, memberTickets, upcomingEvents, welcomeGifts } from "@/server/shop/launch";
import { MemberCard } from "@/components/shop/member-card";
import { Scene } from "@/components/brand/scene";
import { WalletButtons } from "@/components/shop/wallet-buttons";
import { ClubMore } from "@/components/shop/club-more";
import { ReorderButton } from "@/components/shop/reorder-button";
import { PhoneAuth } from "@/components/shop/phone-auth";
import { DealsPanel, TicketsPanel, WelcomeGiftBanner } from "@/components/shop/club-launch";
import { ShareButton } from "@/components/shop/share";
import { Callout, Container, Fold, Meter, Panel, Tag, type TagTone } from "@/components/shop/ui";
import { ButtonLink } from "@/components/ui/button";
import { InstallPrompt } from "@/components/ui/install-prompt";
import { fmtDate, timeAgo } from "@/lib/format";
import { plural } from "@/lib/plural";
import { fmtPoints, tierBenefits, tierInfo, TIERS, type TierKey, POINT_VALUE_CENTS } from "@/lib/loyalty-rules";
import { deliveryLive } from "@/server/payments";
import { zar, zarWhole } from "@/lib/money";
import { cn } from "@/lib/cn";
import { turnstileSiteKey } from "@/server/turnstile";
import { db } from "@/server/db";
import { PasskeyToggle } from "@/components/shop/passkey";

export const metadata = { title: { absolute: "Herbal Holland Rewards" } };

const ORDER_TONE: Record<string, [string, TagTone]> = {
  PENDING_PAYMENT: ["Awaiting payment", "amber"], PLACED: ["Placed", "orange"], PICKING: ["Being packed", "violet"], READY: ["Ready", "green"],
  OUT_FOR_DELIVERY: ["Out for delivery", "violet"], COMPLETED: ["Completed", "neutral"], CANCELLED: ["Cancelled", "red"],
};

/** `?earned=<pts>`: points that just landed (a quest, the till's receipt link): the card counts them up with a burst. */
const earnedParam = (v: string | undefined) => {
  const n = v && /^\d{1,6}$/.test(v) ? Number(v) : 0;
  return Math.min(100_000, n);
};

type Member = NonNullable<Awaited<ReturnType<typeof getCustomer>>>;

/** Everything below the card. */
async function clubRest(customer: Member, storeId: string | undefined) {
  const [m, deals, [tickets, coming], gifts, passkeys] = await Promise.all([
    memberOverview(customer.id),
    memberDeals(customer.id),
    memberTickets(customer.id).then(async (t) => [t, t.length ? [] : await upcomingEvents({ take: 2, homeStoreId: customer.homeStoreId })] as const),
    welcomeGifts(customer, storeId),
    db.passkey.count({ where: { customerId: customer.id } }),
  ]);
  return { m, deals, tickets, coming, gifts, passkeys };
}
type Rest = ReturnType<typeof clubRest>;

/** What holds the tier up: the floor line only matters while it does (a referral boost on top, or the founding floor). */
function tierHolds({ tier, floor, boost }: ReturnType<typeof memberStanding>) {
  const boostHolds = boost?.tier.key === tier.key;
  return { boostHolds, floorHolds: !boostHolds && floor?.tier.key === tier.key };
}

export default async function ClubPage({ searchParams }: { searchParams: Promise<{ welcome?: string; earned?: string }> }) {
  const sp = await searchParams;
  // The store is cached per request, so the guest Landing (which asks for it too) costs nothing extra.
  const [customer, settings, store] = await Promise.all([getCustomer(), getSettings(), getPreferredStore()]);
  if (!customer) return <Landing />;

  // The card shows first: it waits for the member and two small reads, and the rest streams in below it.
  const rest = clubRest(customer, store?.id);
  rest.catch(() => {}); // The section that awaits it reports the error.
  const [launch, latest, homeStore] = await Promise.all([
    launchState(),
    db.loyaltyEntry.findFirst({ where: { customerId: customer.id }, orderBy: { createdAt: "desc" }, select: { points: true, createdAt: true } }),
    customer.homeStoreId ? db.store.findUnique({ where: { id: customer.homeStoreId }, select: { name: true } }) : null,
  ]);
  // The Play Store build is Rewards only: no orders, no dispensary (Google Play does not allow cannabis sales).
  const play = (await cookies()).has("hh_play");
  const savings = settings.loyalty.tierSavingsPct as Record<TierKey, number>;
  const standing = memberStanding(customer);
  const { tier, floor, boost } = standing;
  const { boostHolds, floorHolds } = tierHolds(standing);
  const name = [customer.firstName, customer.lastName].filter(Boolean).join(" ");
  const floorUntil = boostHolds ? boost!.until : floorHolds ? floor!.until : null;
  // Where the balance counts up from: 0 on the welcome, below the points that just landed, or below the latest entry
  // when it is fresh (the last hour), so the count is a moment, not a replay on every visit.
  const earned = earnedParam(sp.earned);
  const countFrom = sp.welcome ? 0 : earned ? customer.points - earned : latest && Date.now() - latest.createdAt.getTime() < 3_600_000 ? customer.points - latest.points : customer.points;

  return (
    <Container className="pt-6 sm:pt-10">
      {sp.welcome && (
        <Callout tone="success" title={`Welcome to Herbal Holland Rewards, ${customer.firstName}!`} className="hh-enter mb-6">
          {customer.foundingNo
            ? `You're Founding Member ${foundingLabel(customer.foundingNo)}, and that number is yours for good. ${fmtPoints(settings.loyalty.signupBonus)} are already on your card.`
            : `Your card is ready. Show the QR code at any till to earn points. We've added ${fmtPoints(settings.loyalty.signupBonus)} to get you started.`}
        </Callout>
      )}
      {sp.welcome && <InstallPrompt app="rewards" priority className="hh-enter mb-6 [--hh-delay:250ms]" />}
      <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-12">
        {/* The card is the screen: alone at the top, with the one line that says what it is for. */}
        <div id="founding" className="hh-enter mx-auto w-full max-w-md scroll-mt-28 pt-4 md:max-w-none md:pt-0">
          <MemberCard name={name} memberNo={customer.memberNo} tierName={tier.name} tierIndex={tierIndex(customer.tier)} points={customer.points} founding={customer.foundingNo} firstYear={!customer.foundingNo && !!floor && !!launch.at && customer.createdAt < launch.at} floorUntil={floorUntil} countFrom={countFrom} earned={earned} className={sp.welcome ? "hh-shimmer-once" : undefined} />
          <p className="mt-4 text-center text-sm text-ink-300">Scan at the till to earn and spend points</p>
        </div>

        <div className="hh-enter mx-auto w-full max-w-md [--hh-delay:80ms] md:max-w-none">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <div className="menu-name text-3xl text-white">{tier.name}</div>
            <p className="text-sm text-ink-300">
              {savings[tier.key]}% member price, {settings.loyalty.earnPer100} points per R100
            </p>
          </div>
          <Suspense fallback={<div className="min-h-[30rem]" />}>
            <Standing rest={rest} savings={savings} earnPer100={settings.loyalty.earnPer100} canBuy={canBuyOnline(settings.launch.phase) && !play} welcome={!!sp.welcome} shop={play ? null : store?.name ?? ""} greeting={
              <div className="py-3 text-sm text-ink-300">
                <h1 className="inline font-semibold text-ink-100">Hi {customer.firstName}</h1>
                {homeStore ? ` · ${homeStore.name}` : ""} · Member since {fmtDate(customer.createdAt)}. Your {tier.name} price takes {savings[tier.key]}% off instantly, and you earn {settings.loyalty.earnPer100} points for every R100.
              </div>
            } />
          </Suspense>
        </div>
      </div>

      <Suspense>
        <ClubMore customerId={customer.id} className="mt-8" />
        <Activity rest={rest} play={play} />
      </Suspense>
    </Container>
  );
}

/** A quiet section heading for everything below the card. */
const H2 = "menu-name text-xl text-white";
const MORE = "inline-flex min-h-11 items-center text-sm font-semibold text-brand-400 hover:underline";

/** Under the card: the tier as one line of progress, the way to the shelf, then the quiet rows (savings, credit, sharing, welcome gifts, perks). */
async function Standing({ rest, savings, earnPer100, canBuy, welcome, shop, greeting }: { rest: Rest; savings: Record<TierKey, number>; earnPer100: number; canBuy: boolean; welcome: boolean; shop: string | null; greeting: React.ReactNode }) {
  const { m, gifts, passkeys } = await rest;
  const idx = tierIndex(m.customer.tier);
  const { boostHolds, floorHolds } = tierHolds(m);
  const base = APP_URL();
  // Signed share cards: first name, savings and tier only, never what the member bought.
  const card = { referralCode: m.customer.referralCode, firstName: m.customer.firstName, tier: m.customer.tier as TierKey };
  const shareSavings = m.savedCents >= 100 ? `${base}${sharePath({ ...card, savedCents: m.savedCents })}` : null;
  const shareTier = `${base}${sharePath({ ...card, savedCents: 0 })}`;
  // The stretch that leads to the tier being worked towards fills with the member's 12-month spend against that tier's line.
  const goalIdx = m.goal ? tierIndex(m.goal.tier.key) : -1;
  const goalPct = m.goal ? Math.max(0, Math.min(1, m.spend / m.goal.tier.minCents)) : 0;
  return (
    <>
      <div className="mt-3 grid grid-cols-3 gap-1" aria-hidden>
        {TIERS.slice(1).map((t, i) => (
          <div key={t.key} className="h-0.5 overflow-hidden bg-ink-700">
            <div className="h-full bg-ink-100" style={{ width: i + 1 <= idx ? "100%" : i + 1 === goalIdx ? `${goalPct * 100}%` : "0%" }} />
          </div>
        ))}
      </div>
      <ol className="mt-2 flex justify-between gap-2 text-sm" aria-label="Tiers">
        {TIERS.map((t, i) => (
          <li key={t.key} className={cn(i === idx ? "font-semibold text-white" : "text-ink-400", i === TIERS.length - 1 && "text-right")} aria-current={i === idx ? "step" : undefined}>
            {t.name}
            <span className="block text-xs font-normal text-ink-400">{savings[t.key]}% off</span>
          </li>
        ))}
      </ol>
      {m.goal ? (
        <p className="mt-3 flex justify-between gap-3 text-sm text-ink-300" role="meter" aria-valuenow={Math.round(m.spend)} aria-valuemin={0} aria-valuemax={Math.round(m.goal.tier.minCents)} aria-label={`Progress to ${m.goal.tier.name}`}>
          <span>
            Spend <strong className="text-white">{zarWhole(Math.max(0, m.goal.remainingCents))}</strong> more {m.goal.mode === "keep" ? "to keep" : "to reach"} <strong className="text-white">{m.goal.tier.name}</strong>
          </span>
          <span className="tnum shrink-0 text-ink-400">{Math.min(99, Math.floor((m.spend / m.goal.tier.minCents) * 100))}%</span>
        </p>
      ) : (
        <p className="mt-3 text-sm text-ink-300">You&apos;re at our top tier. Thank you for being one of our best members.</p>
      )}

      {shop !== null && (
        <Link href="/shop" className="mt-6 flex min-h-14 items-center justify-between gap-3 border-y border-ink-700 py-3 text-lg text-ink-100 hover:text-white">
          <span>{shop ? `${shop}: on the shelf today` : "On the shelf today"}</span>
          <ChevronRight className="h-5 w-5 shrink-0 text-ink-400" aria-hidden />
        </Link>
      )}

      <div className={cn("divide-y divide-ink-800 border-b border-ink-800", shop === null && "mt-6 border-t")}>
        {greeting}
        <p className="tnum py-3 text-sm text-ink-300">{zarWhole(m.spend)} in the last 12 months</p>
        {boostHolds && (
          <p className="py-3 text-sm text-ink-300">
            Thanks to your friends you hold <strong className="font-semibold text-white">{m.boost!.tier.name}</strong> until {fmtDate(m.boost!.until)}, whatever you spend.
            {m.floor && m.floor.until > m.boost!.until && <> After that, you keep at least {m.floor.tier.name} until {fmtDate(m.floor.until)}.</>}
          </p>
        )}
        {floorHolds && (
          <p className="py-3 text-sm text-ink-300">
            As a {m.customer.foundingNo ? "Founding" : "First Year"} Member you keep <strong className="font-semibold text-white">{m.floor!.tier.name}</strong> until {fmtDate(m.floor!.until)}, whatever you spend.
          </p>
        )}
        {m.savedCents > 0 && (
          <p className="py-3 text-sm text-ink-300">
            You&apos;ve saved <strong className="tnum text-white">{zar(m.savedCents)}</strong> with Herbal Holland Rewards
          </p>
        )}
        {m.referralCredit && m.referralCredit.balanceCents > 0 && (
          <Link href="/club/invite" className="flex min-h-11 items-center py-3 text-sm text-ink-300 hover:text-white">
            <span><strong className="tnum text-white">{zar(m.referralCredit.balanceCents)}</strong> referral credit. Use it in store: show your card at the till</span>
          </Link>
        )}
        {gifts.map((g) => (
          <div key={g.id}>
            <WelcomeGiftBanner gift={g} canBuy={canBuy} className="border-0" />
          </div>
        ))}
        {/* The card's QR is the only one on this page: a till must never pick up the invite code by mistake. */}
        <Link id="refer" href="/club/invite" className="flex min-h-12 scroll-mt-28 items-center justify-between gap-3 py-3 text-ink-100 hover:text-white">
          Invite a friend
          <ChevronRight className="h-4 w-4 shrink-0 text-ink-400" aria-hidden />
        </Link>
        <div className="flex flex-wrap gap-2 py-3">
          {shareSavings && (
            <ShareButton
              url={shareSavings}
              title="Herbal Holland Rewards"
              text={`I've saved ${zar(m.savedCents)} with Herbal Holland Rewards. Join free with my link (adults 18+):`}
              label="Share your savings"
            />
          )}
          <ShareButton url={shareTier} title="Herbal Holland Rewards" text={`I'm a ${m.tier.name} member of Herbal Holland Rewards. Join free with my link (adults 18+):`} label="Share your tier" />
          <WalletButtons />
        </div>
        <Fold className="border-t-0" title={<span className="text-sm font-semibold">Your perks and how tiers work</span>}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
            <div>
              <h3 className="text-xs font-semibold text-ink-400">Your perks</h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-ink-100 marker:text-ink-500">
                {tierBenefits(m.tier.key, savings, earnPer100, deliveryLive()).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {idx > 0 && <li>Every {TIERS[idx - 1].name} perk, too</li>}
              </ul>
            </div>
            {m.goal?.mode === "reach" && (
              <div>
                <h3 className="text-xs font-semibold text-ink-400">Unlock at {m.goal.tier.name}</h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-ink-400 marker:text-ink-600">
                  {tierBenefits(m.goal.tier.key, savings, earnPer100, deliveryLive()).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <p className="mt-4 text-xs text-ink-400">
            {m.goal?.mode === "keep" ? "Your tier is reviewed with every purchase against your last 12 months of spend in store and in the app." : "Tiers follow your rolling 12-month spend in store and in the app."}
          </p>
        </Fold>
      </div>
      {!welcome && passkeys === 0 && <div className="mt-4"><PasskeyToggle count={0} prompt /></div>}
      {!welcome && <InstallPrompt app="rewards" className="mt-4" />}
    </>
  );
}

/** Deals, tickets, points, orders and the patient authorisation. */
async function Activity({ rest, play }: { rest: Rest; play: boolean }) {
  const [{ m, deals, tickets, coming }, classes] = await Promise.all([rest, getClasses()]);
  // Adult use has no patients: the authorisation panel is for medical mode only.
  const medical = classes.thcMode === "MEDICAL";
  return (
    <>
      <div className="mt-6 grid grid-cols-1 gap-x-12 sm:grid-cols-2">
        <DealsPanel deals={deals} personalised={m.customer.personalisedOffers} shop={!play} />
        {(tickets.length > 0 || coming.length > 0) && <TicketsPanel tickets={tickets} suggestions={coming} />}

        <section className="border-t border-ink-700 py-5">
          <div className="flex items-center justify-between">
            <h2 className={H2}>Recent points</h2>
            <Link href="/club/points" className={MORE}>
              All activity
            </Link>
          </div>
          {m.ledger.length ? (
            <ul className="mt-1 divide-y divide-ink-800">
              {m.ledger.slice(0, 3).map((e) => (
                <li key={e.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-ink-100">{ledgerTitle(e)}</div>
                    <div className="truncate text-xs text-ink-400">
                      {LEDGER_LABEL[e.kind] ?? e.kind} · {timeAgo(e.createdAt)}
                    </div>
                  </div>
                  <span className={cn("menu-price shrink-0 text-base", e.points >= 0 ? "text-leaf-100" : "text-ink-300")}>
                    {e.points >= 0 ? "+" : "−"}
                    {fmtPoints(Math.abs(e.points))}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-ink-400">No activity yet. Your first purchase earns points.</p>
          )}
        </section>

        {!play && <section className="border-t border-ink-700 py-5">
          <div className="flex items-center justify-between">
            <h2 className={H2}>Recent orders</h2>
            <Link href="/club/orders" className={MORE}>
              All orders
            </Link>
          </div>
          {m.orders.length ? (
            <ul className="mt-1 divide-y divide-ink-800">
              {m.orders.map((o) => {
                const [label] = ORDER_TONE[o.status];
                return (
                  <li key={o.id} className="py-3 text-sm lg:flex lg:items-center lg:gap-3">
                    <Link href={`/orders/${o.code}`} className="flex min-w-0 flex-1 items-center justify-between gap-3 hover:text-white">
                      <div className="min-w-0">
                        <div className="font-medium text-ink-100">
                          Order {o.code} · {o._count.lines} item{o._count.lines === 1 ? "" : "s"}
                        </div>
                        <div className="truncate text-xs text-ink-400">
                          {o.fulfilment === "COLLECT" ? `Collect at ${o.store.name}` : "Delivery"} · {fmtDate(o.createdAt)}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-xs font-semibold text-ink-200">{label}</div>
                        <div className="menu-price mt-0.5 text-base text-ink-100">{zar(o.totalCents - o.pointsRedeemed * POINT_VALUE_CENTS)}</div>
                      </div>
                    </Link>
                    {o.status === "COMPLETED" && <ReorderButton orderId={o.id} size="sm" variant="ghost-dark" label="Buy again" className="mt-2 shrink-0 lg:mt-0" />}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="mt-3 text-sm text-ink-400">
              No app orders yet.{" "}
              <Link href="/shop" className="font-semibold text-brand-400 hover:underline">
                Start shopping
              </Link>
            </div>
          )}
        </section>}

        {!play && medical && <section className="border-t border-ink-700 py-5">
          <h2 className={H2}>Patient authorisation</h2>
          {m.auth ? (
            <div className="mt-3 space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Tag tone="green">Active</Tag>
                <span className="text-ink-300">SAHPRA Section 21 · {m.auth.authNumber}</span>
              </div>
              <dl className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-ink-400">Prescriber</dt>
                  <dd className="text-ink-100">{m.auth.prescriber}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-400">Valid until</dt>
                  <dd className="text-ink-100">{fmtDate(m.auth.validTo)}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-ink-400">Scope</dt>
                  <dd className="text-ink-100">{m.auth.scope}</dd>
                </div>
              </dl>
              {m.patient && (
                <div>
                  <div className="flex justify-between gap-3 text-xs text-ink-400">
                    <span>Authorised quantity left (rolling 30 days)</span>
                    <span className="tnum shrink-0 font-semibold text-white">
                      {Math.round(m.patient.remainingGrams * 10) / 10} g / {m.auth.monthlyLimitGrams} g
                    </span>
                  </div>
                  <Meter value={m.patient.remainingGrams} max={m.auth.monthlyLimitGrams} className="mt-2" />
                </div>
              )}
              <ButtonLink href="/dispensary" variant="outline-dark" size="md" className="h-11">
                Open the dispensary
              </ButtonLink>
            </div>
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-ink-400">
              No active authorisation on file. If your doctor has obtained a Section 21 authorisation for you, bring it and your ID to any store to register it.{" "}
              <Link href="/learn/section-21" className="font-semibold text-brand-400 hover:underline">
                How it works
              </Link>
            </p>
          )}
        </section>}
      </div>

      {!play && !m.customer.ageVerifiedAt && (
        <Callout tone="warn" title="Verify your age to order in the app" className="mt-6">
          Add your SA ID number in <Link href="/club/settings" className="font-semibold text-white underline">your profile</Link>, or show your ID or passport at any store.
        </Callout>
      )}
    </>
  );
}

async function Landing() {
  const [settings, stores, store, launch, taken] = await Promise.all([getSettings(), getRetailStores(), getPreferredStore(), launchState(), foundingTaken()]);
  const places = launch.preLaunch && launch.at ? foundingPlaces({ cap: launch.foundingCap, taken, firstYearMonths: launch.firstYearMonths, tierName: tierInfo(launch.foundingTier).name, closes: fmtDate(launch.at) }) : null;
  const trading = stores.filter((s) => s.status === "ACTIVE");
  return (
    <div className="relative isolate overflow-hidden">
      <Scene src="/club/hero" eager className="bottom-auto h-[44rem]" scrim="bg-gradient-to-b from-ink-950/80 via-ink-950/85 to-ink-950" />
      <Container className="pt-5 max-sm:flex max-sm:flex-col max-sm:pb-40 sm:pt-16">
      {places && (
        <Tag tone="orange" icon={<Info className="h-3.5 w-3.5" aria-hidden />} className="mb-5 gap-1.5 self-start px-3 py-1 text-xs sm:hidden">
          {places.chip}
        </Tag>
      )}
      {launch.preLaunch && launch.at && (
        <Callout tone="brand" icon={<CalendarClock className="h-5 w-5" />} title={`Founding Members close ${fmtDate(launch.at)}. Join free.`} className="mb-10 max-sm:order-last max-sm:mb-0 max-sm:mt-10">
          {places?.lead} {places?.full ? "" : `Founding Members get a numbered card and start at ${tierInfo(launch.foundingTier).name} for ${launch.foundingMonths} months.`}
        </Callout>
      )}
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-16">
        <div>
          <div className="eyebrow text-brand-500">Herbal Holland Rewards</div>
          <h1 className="mt-3 font-display text-4xl font-semibold leading-[1] tracking-tight text-white sm:text-6xl">
            Join free.
            <br />
            <span className="text-brand-500">Pay less, earn points.</span>
          </h1>
          <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-300">
            Members pay less instantly, {trading.length ? `in ${plural(trading.length, "store")} and in the app` : "in the app"}, and earn {settings.loyalty.earnPer100} points for every R100 to spend like cash.
          </p>
          <ul className="mt-8 grid grid-cols-1 max-w-xl gap-3 sm:grid-cols-2">
            {[
              [<Gift key="g" className="h-5 w-5" />, `${fmtPoints(settings.loyalty.signupBonus)} when you join`],
              [<Cake key="c" className="h-5 w-5" />, `${fmtPoints(settings.loyalty.birthdayBonus)} on your birthday`],
              [<Users key="u" className="h-5 w-5" />, `${fmtPoints(settings.loyalty.referralBonus)} for each friend you invite`],
              [<BadgePercent key="t" className="h-5 w-5" />, `${settings.loyalty.tierSavingsPct.SEED}% off instantly from day one, up to ${settings.loyalty.tierSavingsPct.HARVEST}% at Harvest`],
            ].map(([i, t]) => (
              <li key={String(t)} className="flex items-center gap-3 hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-4 text-sm text-ink-100">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-500/10 text-brand-400">{i}</span>
                {t}
              </li>
            ))}
          </ul>
          <ol className="mt-10 grid max-w-xl grid-cols-2 gap-2 sm:grid-cols-4">
            {TIERS.map((t, i) => (
              <li key={t.key} className="rounded-2xl border border-ink-800 p-3 text-center">
                <div className={cn("mx-auto h-2 w-8 rounded-full", ["bg-ink-300", "bg-leaf-500", "bg-series-4", "bg-brand-500"][i])} />
                <div className="mt-2 font-display font-semibold text-white">{t.name}</div>
                <div className="text-xs font-semibold text-brand-300">{settings.loyalty.tierSavingsPct[t.key]}% off</div>
                <div className="text-[0.7rem] leading-snug text-ink-450">{t.minCents ? <><span className="whitespace-nowrap">{zarWhole(t.minCents)}+</span><br />a year</> : <>When<br />you join</>}</div>
              </li>
            ))}
          </ol>
        </div>
        {/* Phones: the form is the screen (first, no card, its button pinned to the bottom), like /club/join. */}
        <Panel className="h-fit max-sm:order-first max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent sm:p-8">
          <PhoneAuth keyTerms={await currentKeyTerms()} turnstileSiteKey={turnstileSiteKey()} next="/club" stores={homeStoreOptions(stores)} defaultStoreId={store?.id} consentWording={CONSENT_WORDING} appScreen />
        </Panel>
      </div>
      </Container>
    </div>
  );
}
