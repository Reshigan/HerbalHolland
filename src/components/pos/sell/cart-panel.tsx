"use client";
// The basket: customer card (tier, Founding Member, My Deals, welcome gift), lines (qty
// steppers, price-rule labels, promotion and My Deals discounts, drop limits), "complete
// the deal" suggestions, promo code, totals and the Pay button.
import { useEffect, useRef, useState } from "react";
import { Award, BadgeCheck, Building2, Gem, Gift, IdCard, Info, Pause, Pill, Play, Plus, ScanLine, ShieldAlert, ShieldCheck, Sparkles, Stethoscope, Tag, Trash2, UserPlus, UserRound, X } from "lucide-react";
import { ProductArt } from "@/components/product/art";
import { cn } from "@/lib/cn";
import { zar } from "@/lib/money";
import { fmtDate, fmtDay, fmtTime } from "@/lib/format";
import { fmtPoints } from "@/lib/loyalty-rules";
import { displayPhone } from "@/lib/sa";
import { Chip, PosButton, TIER_CHIP, tierName, Stepper, TextInput } from "../ui";
import { tradeTermsLabel } from "../lib/rules";
import { FactsChips, FactsSheet, hasFacts } from "./facts-sheet";
import type { BootDrop, BootProduct, BootVariant, QuoteDTO, CustomerDetail, TradeAccountDTO } from "@/server/pos/types";
import type { Cart, ParkedCart } from "../lib/storage";

export type VariantIndex = Map<string, { product: BootProduct; variant: BootVariant }>;

/** A first-time member's welcome gift, ready to add in one tap. */
export type WelcomeGift = { promoId: string; label: string; variantId: string };

function ruleTone(rule: string): "amber" | "blue" | "violet" {
  if (rule.startsWith("Near-expiry")) return "amber";
  if (/\(\d+\+\)$/.test(rule)) return "blue";
  return "violet";
}

export const foundingLabel = (n: number) => `Founding #${String(n).padStart(4, "0")}`;

/** "12 Sep" for the last ten months or so, "12 Sep 2025" before that (never ambiguous). */
export const visitDate = (iso: string) => (Date.now() - new Date(iso).getTime() < 300 * 86_400_000 ? fmtDay(iso) : fmtDate(iso));

/** "Drop · limit 2", plus when it opens, for a drop that hasn't started yet. */
export function DropChip({ drop, detail, className }: { drop: BootDrop; detail?: boolean; className?: string }) {
  const upcoming = new Date(drop.startsAt) > new Date();
  return (
    <Chip tone="violet" className={className} icon={<Gem className="h-3 w-3" />}>
      Drop · limit {drop.perMemberLimit}
      {detail && upcoming && ` · opens ${fmtDay(drop.startsAt)}`}
    </Chip>
  );
}

export function WelcomeGiftButton({ gift, onAdd, className }: { gift: WelcomeGift; onAdd: (g: WelcomeGift) => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => onAdd(gift)}
      className={cn("flex min-h-12 w-full items-center gap-2.5 rounded-xl bg-brand-500/15 px-3 py-2 text-left ring-1 ring-brand-500/50 transition hover:bg-brand-500/25", className)}
      data-testid="welcome-gift"
    >
      <Gift className="h-5 w-5 shrink-0 text-brand-400" />
      <span className="min-w-0 flex-1 text-[0.85rem] font-semibold leading-snug text-brand-100">{gift.label}</span>
      <Plus className="h-4 w-4 shrink-0 text-brand-300" aria-hidden />
    </button>
  );
}

export function CustomerCard({
  customer,
  guest,
  onGuest,
  ageCheck,
  joinSavingsCents = 0,
  online = true,
  usedOffers = [],
  welcome,
  onAddGift,
  onFind,
  onNew,
  onDetach,
  onScan,
  onTrade,
  onReferralCredit,
}: {
  customer: CustomerDetail | null;
  /** A customer who doesn't want to join, named on this sale. */
  guest?: Cart["guest"];
  /** Takes (or corrects) that name; absent when HQ keeps the till members only. */
  onGuest?: () => void;
  ageCheck: Cart["ageCheck"];
  joinSavingsCents?: number;
  online?: boolean;
  usedOffers?: string[]; // My Deals applied to the current basket (by name)
  welcome?: WelcomeGift | null;
  onAddGift?: (g: WelcomeGift) => void;
  onFind: () => void;
  onNew: () => void;
  onDetach: () => void;
  onScan?: () => void;
  /** Trade-sale mode: a business buying on its trade account (needs the connection). */
  onTrade?: () => void;
  /** Spend the member's referral credit: opens payment on the Gift voucher tender with their wallet code. */
  onReferralCredit?: (code: string) => void;
}) {
  if (!customer)
    return (
      <div className="rounded-2xl bg-ink-900 p-3 ring-1 ring-ink-800">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink-800 text-ink-300">
            <UserRound className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold text-white">{guest ? guest.name : "No member yet"}</div>
            {guest?.phone && <div className="text-xs text-ink-300">{displayPhone(guest.phone)}</div>}
            <div className="text-xs text-ink-400">{ageCheck ? `Age checked at the counter (${ageCheck === "ID_NUMBER" ? "SA ID number" : "ID sighted"})` : guest ? "Not a member" : onGuest ? "Add the member, or take the customer's name" : "Members only: add the member or sign them up (free, about 20 seconds)"}</div>
          </div>
          {guest && (
            <button type="button" onClick={onDetach} aria-label={`Remove ${guest.name} from the sale`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-300 hover:bg-ink-850">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        {joinSavingsCents > 0 && !guest && (
          <button type="button" onClick={onFind} className="mt-3 flex min-h-12 w-full items-center gap-2.5 rounded-xl bg-brand-500/15 px-3 py-2 text-left ring-1 ring-brand-500/40 transition hover:bg-brand-500/20" data-testid="join-prompt">
            <Sparkles className="h-5 w-5 shrink-0 text-brand-400" />
            <span className="text-[0.85rem] leading-snug text-brand-100">
              <b className="text-brand-300">Members save {zar(joinSavingsCents)}</b> on this basket: add or sign up (free)
            </span>
          </button>
        )}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <PosButton variant="secondary" onClick={onFind} className="px-3">
            <UserRound className="h-4 w-4" /> Find member
            <kbd className="hidden rounded border border-ink-600 px-1 text-[0.6rem] text-ink-400 pointer-fine:xl:inline">F4</kbd>
          </PosButton>
          <PosButton variant="secondary" onClick={onNew} className="px-3">
            <UserPlus className="h-4 w-4" /> New member
          </PosButton>
        </div>
        {onGuest && (
          <PosButton variant="secondary" onClick={onGuest} className="mt-2 w-full px-3" data-testid="guest">
            {guest ? "Change name or number" : "Not a member"}
          </PosButton>
        )}
        {/* Rare actions share one row, so the basket starts higher on a 10-inch tablet. */}
        <div className="mt-2 flex gap-2">
        {onScan && (
          <button type="button" onClick={onScan} aria-label="Scan member card or event ticket" className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full text-[0.8rem] font-semibold text-ink-300 hover:bg-ink-850">
            <ScanLine className="h-4 w-4" /> Scan card or ticket
          </button>
        )}
        {onTrade && (
          <button
            type="button"
            onClick={onTrade}
            disabled={!online}
            title={online ? "A business buying on its trade account" : "Trade sales need a connection"}
            className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full text-[0.8rem] font-semibold text-[#8fbdf2] ring-1 ring-inset ring-sky-500/30 hover:bg-sky-500/10 disabled:opacity-50"
            data-testid="trade-sale"
          >
            <Building2 className="h-4 w-4" /> Trade sale{online ? "" : " · offline"}
          </button>
        )}
        </div>
      </div>
    );
  const p = customer.patient;
  const offers = customer.offers ?? []; // carts cached before My Deals have none
  return (
    <div className="rounded-2xl bg-ink-900 p-3 ring-1 ring-brand-500/30" data-testid="customer-card">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-500 font-display text-sm font-semibold text-ink-950">
          {(customer.firstName[0] ?? "") + (customer.lastName?.[0] ?? "")}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate font-semibold text-white">
              {customer.firstName} {customer.lastName}
            </span>
            <Chip tone={TIER_CHIP[customer.tier] ?? "neutral"}>{tierName(customer.tier)}</Chip>
            {customer.foundingNo != null && (
              <Chip tone="orange" icon={<Award className="h-3 w-3" />}>
                <span data-testid="founding-badge">{foundingLabel(customer.foundingNo)}</span>
              </Chip>
            )}
          </div>
          <div className="mt-0.5 text-xs text-ink-400">
            {customer.offline ? "Taken from their card offline (checked when the till reconnects)" : `${customer.memberNo} · ${customer.phone}`}
          </div>
          {!customer.offline && customer.visitsHere != null && (
            <div className="text-xs text-ink-400" data-testid="visits-here">
              Visits here {customer.visitsHere}
              {customer.lastVisitHere && ` · Last visit here ${visitDate(customer.lastVisitHere)}`}
            </div>
          )}
        </div>
        <button type="button" onClick={onDetach} aria-label="Remove member from sale" className="-mr-2 -mt-2 grid h-12 w-12 place-items-center rounded-full text-ink-400 hover:bg-ink-800 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Chip tone="orange" icon={<Sparkles className="h-3 w-3" />}>
          {fmtPoints(customer.points)}
        </Chip>
        {customer.ageVerified ? (
          <Chip tone="green" icon={<BadgeCheck className="h-3 w-3" />}>
            18+ verified{customer.age ? ` · ${customer.age}` : ""}
          </Chip>
        ) : (
          <Chip tone="amber" icon={<IdCard className="h-3 w-3" />}>
            Age not verified
          </Chip>
        )}
        {p ? (
          <Chip tone="blue" icon={<Stethoscope className="h-3 w-3" />}>
            Patient · {Math.round(p.remainingGrams * 10) / 10}g left this month
          </Chip>
        ) : null}
        {customer.referralCredit && (
          <button
            type="button"
            onClick={() => onReferralCredit?.(customer.referralCredit!.code)}
            disabled={!online || !onReferralCredit}
            title={online ? "Pay with the member's referral credit (not on medicines)" : "Referral credit needs a connection"}
            className="inline-flex min-h-11 items-center disabled:opacity-60"
            data-testid="referral-credit"
          >
            <Chip tone="green" icon={<Gift className="h-3 w-3" />}>
              {zar(customer.referralCredit.balanceCents)} referral credit
            </Chip>
          </button>
        )}
        {customer.tierFloor && (
          <Chip tone="neutral" icon={<ShieldCheck className="h-3 w-3" />}>
            <span data-testid="tier-floor">
              {tierName(customer.tierFloor.tier)} or higher until {fmtDate(customer.tierFloor.until)}
            </span>
          </Chip>
        )}
      </div>
      {p && (
        <div className="mt-2 rounded-xl bg-ink-850 px-3 py-2 text-xs leading-relaxed text-ink-300">
          <span className="font-semibold text-ink-100">Authorisation {p.authNumber}</span> · {p.prescriber} ({p.prescriberRegNo}) · limit {p.monthlyLimitGrams}g / 30 days
        </div>
      )}
      {offers.length > 0 && (
        <div className="mt-2 rounded-xl bg-ink-850 px-3 py-2" data-testid="card-deals">
          <div className="eyebrow text-[0.62rem] text-brand-400">Deals on this card</div>
          <ul className="mt-1 space-y-1">
            {offers.map((o) => (
              <li key={o.id} className="flex items-start gap-2 text-[0.82rem] leading-snug">
                <Tag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-400" />
                <span className="min-w-0 flex-1 text-ink-100">
                  {o.title}
                  <span className={usedOffers.includes(o.title) ? "font-semibold text-[#7fd49a]" : "text-ink-400"}>
                    {" · "}
                    {usedOffers.includes(o.title) ? "applied" : online ? "auto-applies" : "online only"}
                  </span>
                </span>
                <span className="shrink-0 text-[0.7rem] text-ink-500">ends {fmtDay(o.endsAt)}</span>
              </li>
            ))}
          </ul>
          {!online && <p className="mt-1 text-[0.7rem] leading-snug text-ink-400">My Deals need a connection, so they aren&apos;t applied to offline sales.</p>}
        </div>
      )}
      {welcome && onAddGift && <WelcomeGiftButton gift={welcome} onAdd={onAddGift} className="mt-2" />}
    </div>
  );
}

/**
 * The basket in trade-sale mode: the trade account instead of a member, in a banner that can't be mistaken for the
 * member panel (no points, no deals, no tier) with its number, terms, status and what may go on account.
 */
export function TradeCard({ account, ageCheck, onLeave }: { account: TradeAccountDTO; ageCheck: Cart["ageCheck"]; onLeave: () => void }) {
  const onHold = account.status === "ON_HOLD";
  return (
    <div className="rounded-2xl bg-sky-500/10 p-3 ring-2 ring-sky-500/50" data-testid="trade-banner">
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-sky-500 text-ink-950">
          <Building2 className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-base font-semibold text-white">Trade sale · {account.name}</div>
          <div className="mt-0.5 text-xs text-ink-300">
            {account.number}
            {account.legalName !== account.name ? ` · ${account.legalName}` : ""}
            {account.vatNumber ? ` · VAT ${account.vatNumber}` : ""}
          </div>
        </div>
        <button type="button" onClick={onLeave} aria-label="Leave trade mode" className="-mr-2 -mt-2 grid h-12 w-12 place-items-center rounded-full text-ink-400 hover:bg-ink-800 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Chip tone={onHold ? "amber" : "green"}>{onHold ? "On hold · money only" : "Approved"}</Chip>
        <Chip tone="blue">{tradeTermsLabel(account)}</Chip>
        {account.terms === "ACCOUNT" && !onHold && (
          <Chip tone="neutral">
            <span data-testid="trade-available">{zar(account.availableCents)} available on account</span>
          </Chip>
        )}
        {ageCheck && (
          <Chip tone="green" icon={<IdCard className="h-3 w-3" />}>
            ID checked ({ageCheck === "ID_NUMBER" ? "SA ID number" : "ID sighted"})
          </Chip>
        )}
      </div>
      <p className="mt-2 text-[0.72rem] leading-snug text-ink-400">Prices ex VAT with VAT per line · no member, points or deals · tax invoice to the account&apos;s billing email</p>
    </div>
  );
}

export function CartPanel({
  cart,
  index,
  quote,
  priced,
  licensedClasses,
  medical,
  vatRegistered,
  drops,
  hideSuggestions = [],
  onQty,
  onRemove,
  onClear,
  onCode,
  onSuggestion,
  onPay,
  payDisabledReason,
  checking,
  customerCard,
  onDetachCustomer,
  credit,
  parked = [],
  onPark,
  onRecall,
  onDropParked,
}: {
  cart: Cart;
  index: VariantIndex;
  quote: QuoteDTO;
  /** Where the prices came from: the server, the till's offline price book, or, in trade mode, not yet (the server prices every trade basket). */
  priced: "server" | "local" | "pending";
  licensedClasses: string[];
  /** MEDICAL mode: patient authorisation + dispenser. Otherwise adult use: ID check and a daily limit. */
  medical: boolean;
  vatRegistered: boolean;
  drops: Map<string, BootDrop>;
  hideSuggestions?: string[]; // promo ids shown elsewhere (the welcome gift)
  onQty: (variantId: string, qty: number) => void;
  onRemove: (variantId: string) => void;
  onClear: () => void;
  onCode: (code: string | null) => void;
  onSuggestion: (s: QuoteDTO["suggestions"][number]) => void;
  onPay: () => void;
  payDisabledReason: string | null;
  checking: boolean;
  customerCard: React.ReactNode;
  /** Removes the member (the × on the compact strip shown while their card is scrolled out of view). */
  onDetachCustomer?: () => void;
  /** The member's referral credit, offered in one tap above Charge. */
  credit?: { cents: number; disabled: boolean; onUse: () => void } | null;
  /** Baskets set aside on this till: Park sets this one aside, a parked one is recalled when the basket is empty. */
  parked?: ParkedCart[];
  onPark?: () => void;
  onRecall?: (id: string) => void;
  onDropParked?: (id: string) => void;
}) {
  const [codeOpen, setCodeOpen] = useState(!!cart.code);
  const [code, setCode] = useState(cart.code ?? "");
  const [factsOf, setFactsOf] = useState<BootProduct | null>(null);
  const byVariant = new Map(quote.lines.map((l) => [l.variantId, l]));
  const promoName = new Map(quote.applied.map((a) => [a.id, a.name]));
  const units = cart.lines.reduce((s, l) => s + l.qty, 0);
  const hasLicensed = cart.lines.some((l) => licensedClasses.includes(index.get(l.variantId)?.product.regClass ?? ""));
  const offerCents = quote.offerCents ?? 0;
  const suggestions = quote.suggestions.filter((s) => !hideSuggestions.includes(s.promoId));
  const trade = !!cart.trade;

  // A new line scrolls into view (the member card above can be tall), and again once its price lands and it grows.
  const scroller = useRef<HTMLDivElement>(null);
  const count = cart.lines.length;
  const seen = useRef(count);
  const addedAt = useRef(0);
  useEffect(() => {
    if (count > seen.current) addedAt.current = Date.now();
    seen.current = count;
    // The deal nudge sits under the last line: bring it into view too, or it hides below the fold on a short screen.
    if (Date.now() - addedAt.current < 3000) (scroller.current?.querySelector("[data-deals]") ?? scroller.current?.querySelector("[data-testid=cart-line]:last-child"))?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [count, quote]);

  // The member card scrolled out of view: a compact strip keeps who's being served (and their 18+ status) on screen.
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardHidden, setCardHidden] = useState(false);
  useEffect(() => {
    const el = cardRef.current;
    if (!el || !scroller.current || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setCardHidden(!e.isIntersecting), { root: scroller.current, threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const member = cart.customer;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* The member card scrolls with the lines, so a member's deals never squeeze the basket; totals stay put. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
      {member && cardHidden && !trade && (
        <div className="absolute inset-x-3 top-0 z-10 flex items-center gap-2.5 rounded-b-2xl bg-ink-900/95 py-1.5 pl-2 pr-1 shadow-lg ring-1 ring-brand-500/30 backdrop-blur" data-testid="member-strip">
          <button
            type="button"
            onClick={() => scroller.current?.scrollTo({ top: 0, behavior: "smooth" })}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-left"
            aria-label={`${member.firstName} ${member.lastName ?? ""}: show the member card`}
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-500 font-display text-xs font-semibold text-ink-950">{(member.firstName[0] ?? "") + (member.lastName?.[0] ?? "")}</span>
            <span className="min-w-0 truncate text-sm font-semibold text-white">
              {member.firstName} {member.offline ? "" : member.lastName}
            </span>
            <Chip tone={TIER_CHIP[member.tier] ?? "neutral"}>{tierName(member.tier)}</Chip>
            {member.ageVerified ? (
              <Chip tone="green" icon={<BadgeCheck className="h-3 w-3" />}>
                18+
              </Chip>
            ) : (
              <Chip tone="amber" icon={<IdCard className="h-3 w-3" />}>
                Age not verified
              </Chip>
            )}
          </button>
          {onDetachCustomer && (
            <button type="button" onClick={onDetachCustomer} aria-label="Remove member from sale" className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-400 hover:bg-ink-800 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
      <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pb-3">
        <div ref={cardRef} className="shrink-0 pb-2 pt-3">{customerCard}</div>
        {cart.lines.length === 0 ? (
          <div className="flex min-h-40 flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-ink-800 px-6 text-center text-ink-400">
            <ScanLine className="mb-2 h-7 w-7 text-ink-600" />
            <p className="font-semibold text-ink-200">Basket is empty</p>
            <p className="mt-1 text-sm">Tap a product or scan a barcode to start a sale.</p>
            {parked.length > 0 && onRecall && (
              <div className="mt-5 w-full text-left" data-testid="parked-list">
                <div className="text-xs font-semibold text-ink-300">Parked baskets</div>
                <ul className="mt-2 space-y-2">
                  {parked.map((p) => {
                    const items = p.cart.lines.reduce((n, l) => n + l.qty, 0);
                    const who = p.cart.trade?.name ?? (p.cart.customer ? `${p.cart.customer.firstName} ${p.cart.customer.lastName ?? ""}`.trim() : (p.cart.guest?.name ?? "Walk-in"));
                    return (
                      <li key={p.id} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onRecall(p.id)}
                          className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-full bg-ink-850 px-4 text-left ring-1 ring-ink-800 transition hover:ring-brand-500/60 active:scale-[0.99]"
                          aria-label={`Recall ${who}, ${items} item${items === 1 ? "" : "s"}, parked ${fmtTime(p.at)}`}
                          data-testid="recall-parked"
                        >
                          <Play className="h-4 w-4 shrink-0 text-brand-400" strokeWidth={1.9} />
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{who}</span>
                          <span className="shrink-0 text-xs text-ink-400 tnum">
                            {items} item{items === 1 ? "" : "s"} · {fmtTime(p.at)}
                          </span>
                        </button>
                        {onDropParked && (
                          <button
                            type="button"
                            onClick={() => onDropParked(p.id)}
                            className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-ink-400 ring-1 ring-ink-800 transition hover:text-white"
                            aria-label={`Delete the parked basket for ${who}`}
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.9} />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-ink-850" aria-label="Basket">
            {cart.lines.map((l) => {
              const e = index.get(l.variantId);
              if (!e) return null;
              const q = byVariant.get(l.variantId);
              const licensed = licensedClasses.includes(e.product.regClass);
              const drop = drops.get(l.variantId);
              const offer = q?.offerCents ?? 0;
              const deal = (q?.discountCents ?? 0) - offer;
              const dealName = q?.promoId ? promoName.get(q.promoId) : undefined;
              return (
                <li key={l.variantId} className="py-3" data-testid="cart-line">
                  <div className="flex gap-3">
                    <ProductArt slug={e.product.slug} strain={e.product.strain} regClass={e.product.regClass} className="h-12 w-12 shrink-0 overflow-hidden rounded-xl" label="" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[0.92rem] font-semibold text-white">{e.product.name}</div>
                          <div className="text-xs text-ink-400">
                            {e.variant.name} ·{" "}
                            {trade ? (q ? `${zar(q.unitPriceCents)} ex VAT each` : priced === "pending" ? "trade price…" : "needs a connection") : `${zar(q?.unitPriceCents ?? e.variant.shelfCents ?? e.variant.rrpCents)} each`}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-display text-base font-semibold text-white tnum">{zar(q?.totalCents ?? 0)}</div>
                          {trade && q ? (
                            <div className="text-[0.7rem] text-ink-400 tnum">
                              {zar(q.exCents ?? q.totalCents - q.vatCents)} + VAT {zar(q.vatCents)}
                            </div>
                          ) : (
                            !!q?.discountCents && <div className="text-[0.7rem] text-ink-500 line-through tnum">{zar(q.grossCents)}</div>
                          )}
                        </div>
                      </div>
                      <div className="mt-1.5 flex min-w-0 flex-wrap gap-1">
                        {q?.blocked && (
                          <Chip tone="red" wrap icon={<ShieldAlert className="h-3 w-3 shrink-0" />}>
                            <span data-testid="trade-blocked">{q.blocked}</span>
                          </Chip>
                        )}
                        {q?.priceRule && !q.blocked && <Chip tone={trade ? "blue" : ruleTone(q.priceRule)}>{q.priceRule}</Chip>}
                        {drop && !trade && <DropChip drop={drop} detail />}
                        {licensed && (
                          <Chip tone="orange" icon={<Pill className="h-3 w-3" />}>
                            {medical ? "Medicine · no incentives" : "Licensed THC · 18+"}
                          </Chip>
                        )}
                        {!licensed && !trade && q?.noEarn && <Chip tone="neutral">No deals or points · s18A</Chip>}
                        {!licensed && !trade && !q?.noEarn && q?.noPoints === "special" && <Chip tone="neutral">Deal price</Chip>}
                        {offer > 0 && (
                          <Chip tone="orange" wrap icon={<Tag className="h-3 w-3 shrink-0" />}>
                            My Deals −{zar(offer)}
                            {q?.offerName && q.offerName !== "My Deals" ? ` · ${q.offerName}` : ""}
                          </Chip>
                        )}
                        {deal > 0 && (
                          <Chip tone="green" wrap icon={<Tag className="h-3 w-3 shrink-0" />}>
                            −{zar(deal)} {dealName && dealName !== q?.offerName ? `· ${dealName}` : ""}
                          </Chip>
                        )}
                        <FactsChips product={e.product} />
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <Stepper value={l.qty} min={1} onChange={(v) => onQty(l.variantId, v)} label={`quantity of ${e.product.name}`} />
                        <div className="flex items-center">
                          {hasFacts(e.product) && (
                            <button type="button" onClick={() => setFactsOf(e.product)} aria-label={`Product facts: ${e.product.name}`} title="Product facts" className="grid h-12 w-12 place-items-center rounded-full text-ink-400 hover:bg-ink-800 hover:text-white">
                              <Info className="h-[18px] w-[18px]" />
                            </button>
                          )}
                          <button type="button" onClick={() => onRemove(l.variantId)} aria-label={`Remove ${e.product.name}`} className="grid h-12 w-12 place-items-center rounded-full text-ink-400 hover:bg-rose-500/10 hover:text-rose-400">
                            <Trash2 className="h-[18px] w-[18px]" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {suggestions.length > 0 && cart.lines.length > 0 && (
          <div data-deals className="mb-3 mt-1 space-y-2">
            <div className="eyebrow text-[0.62rem] text-brand-400">Complete the deal</div>
            {suggestions.slice(0, 3).map((s) => (
              <button
                key={s.promoId + s.message}
                type="button"
                onClick={() => onSuggestion(s)}
                className="flex min-h-12 w-full items-center gap-3 rounded-2xl bg-brand-500/10 px-3 py-2 text-left ring-1 ring-brand-500/30 transition hover:bg-brand-500/15"
              >
                <Gift className="h-5 w-5 shrink-0 text-brand-400" />
                <span className="text-[0.85rem] leading-snug text-brand-100">{s.message}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      </div>

      <div className="shrink-0 border-t border-ink-850 p-3">
        {codeOpen ? (
          <form
            className="mb-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              onCode(code.trim() ? code.trim().toUpperCase() : null);
            }}
          >
            <TextInput value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Promo code" aria-label="Promo code" className="h-12 font-mono uppercase" aria-invalid={!!quote.codeError && !!cart.code} />
            <PosButton type="submit" variant="secondary">
              Apply
            </PosButton>
            {cart.code && (
              <PosButton variant="ghost" onClick={() => (setCode(""), onCode(null))} aria-label="Remove promo code">
                <X className="h-4 w-4" />
              </PosButton>
            )}
          </form>
        ) : (
          <button type="button" onClick={() => setCodeOpen(true)} className="mb-1 inline-flex h-12 items-center gap-2 rounded-full px-2 text-[0.8rem] font-semibold text-ink-300 hover:text-white">
            <Tag className="h-4 w-4" /> Add promo code
          </button>
        )}
        {cart.code && quote.codeError && <p className="-mt-1 mb-2 text-[0.8rem] font-medium text-rose-400">{quote.codeError}</p>}

        <dl className="space-y-1 text-sm">
          {trade ? (
            <div className="flex justify-between text-ink-300">
              <dt>
                Subtotal ex VAT · {units} item{units === 1 ? "" : "s"}
              </dt>
              <dd className="tnum" data-testid="cart-ex-vat">
                {zar(quote.exCents ?? quote.totalCents - quote.vatCents)}
              </dd>
            </div>
          ) : (
            <div className="flex justify-between text-ink-300">
              <dt>
                Subtotal · {units} item{units === 1 ? "" : "s"}
              </dt>
              <dd className="tnum">{zar(quote.subtotalCents)}</dd>
            </div>
          )}
          {trade && (
            <div className="flex justify-between text-ink-300">
              <dt>VAT (15%)</dt>
              <dd className="tnum" data-testid="cart-vat">
                {zar(quote.vatCents)}
              </dd>
            </div>
          )}
          {quote.memberSavingsCents > 0 && (
            <div className="flex justify-between text-brand-300" data-testid="rewards-savings">
              <dt>Rewards savings (in prices)</dt>
              <dd className="tnum">{zar(quote.memberSavingsCents)}</dd>
            </div>
          )}
          {quote.discountCents - offerCents > 0 && (
            <div className="flex justify-between text-[#7fd49a]">
              <dt>Discounts</dt>
              <dd className="tnum">−{zar(quote.discountCents - offerCents)}</dd>
            </div>
          )}
          {offerCents > 0 && (
            <div className="flex justify-between text-brand-300" data-testid="my-deals-total">
              <dt>My Deals</dt>
              <dd className="tnum">−{zar(offerCents)}</dd>
            </div>
          )}
          <div className="flex items-end justify-between pt-1">
            <dt className="font-display text-lg font-semibold text-white">{trade ? "Total incl VAT" : "Total"}</dt>
            <dd className="font-display text-3xl font-semibold tracking-tight text-white tnum" data-testid="cart-total">
              {zar(quote.totalCents)}
            </dd>
          </div>
          {cart.lines.length > 0 && !trade && (
            <div className="flex justify-between text-xs text-ink-400">
              <dt>{vatRegistered ? "Includes VAT (15%)" : "No VAT charged (store not VAT-registered)"}</dt>
              <dd className="tnum">{vatRegistered ? zar(quote.vatCents) : ""}</dd>
            </div>
          )}
          {cart.customer && !trade && quote.pointsEstimate > 0 && (
            <div className="flex justify-between text-xs text-brand-300">
              <dt>Earns{quote.pointsMultiplier > 1 ? ` (${quote.pointsMultiplier}× points)` : ""}</dt>
              <dd className="tnum">{fmtPoints(quote.pointsEstimate)}</dd>
            </div>
          )}
          {hasLicensed && (
            <div className="flex items-center gap-1.5 pt-1 text-xs text-ink-400">
              <ShieldAlert className="h-3.5 w-3.5 text-brand-400" /> {medical ? "Licensed medicine: patient authorisation + dispenser at payment" : "Licensed THC: ID check (18+) and daily limit at payment"}
            </div>
          )}
        </dl>

        {credit && cart.lines.length > 0 && (
          <button
            type="button"
            onClick={credit.onUse}
            disabled={credit.disabled}
            className="mt-3 flex min-h-12 w-full items-center justify-between gap-3 rounded-full bg-emerald-500/10 px-5 text-left ring-1 ring-emerald-400/40 transition hover:bg-emerald-500/20 disabled:opacity-60"
            data-testid="use-credit"
          >
            <span className="flex items-center gap-2 text-sm font-semibold text-emerald-200">
              <Gift className="h-4 w-4" strokeWidth={1.9} /> Use {zar(credit.cents)} referral credit
            </span>
            <span className="text-xs text-ink-400">{credit.disabled ? "Needs a connection" : "Not on medicines"}</span>
          </button>
        )}
        <div className="mt-3 flex gap-2">
          {cart.lines.length > 0 && (
            <PosButton variant="outline" size="xl" className="px-5" onClick={onClear} aria-label="Clear the basket">
              <Trash2 className="h-5 w-5" />
            </PosButton>
          )}
          {cart.lines.length > 0 && onPark && (
            <PosButton variant="outline" size="xl" className="px-5" onClick={onPark} aria-label="Park this basket" title="Park this basket and serve someone else" data-testid="park">
              <Pause className="h-5 w-5" />
            </PosButton>
          )}
          <PosButton variant="primary" size="xl" className="min-w-0 flex-1 px-4" onClick={onPay} disabled={!!payDisabledReason || checking} busy={checking} data-testid="pay">
            {payDisabledReason ?? (
              <>
                Charge {zar(quote.totalCents)}
                <kbd className="hidden rounded-md border border-ink-950/30 px-1.5 text-[0.65rem] font-semibold pointer-fine:lg:inline">F9</kbd>
              </>
            )}
          </PosButton>
        </div>
        {priced === "local" && cart.lines.length > 0 && <p className="mt-2 text-center text-[0.7rem] text-ink-500">Prices from this till&apos;s offline price book</p>}
        {priced === "pending" && cart.lines.length > 0 && <p className="mt-2 text-center text-[0.7rem] text-ink-500">Waiting for trade prices from the server</p>}
      </div>
      <FactsSheet product={factsOf} onClose={() => setFactsOf(null)} />
    </div>
  );
}
