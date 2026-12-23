import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Trophy } from "lucide-react";
import { getCustomer } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { getClasses } from "@/server/shop/access";
import { noIncentiveNames } from "@/components/shop/no-incentive-copy";
import { APP_URL } from "@/server/invoices";
import { memberOverview, tierIndex } from "@/server/shop/club";
import { QrCode } from "@/components/shop/qr";
import { ShareLink } from "@/components/shop/club-client";
import { Container, Panel, Tag } from "@/components/shop/ui";
import { fmtDate, num } from "@/lib/format";
import { fmtPoints, TIERS } from "@/lib/loyalty-rules";
import { zar, zarWhole } from "@/lib/money";
import { BOOST_DAYS, nextRung, windmillCrew } from "@/lib/referral-ladder";

export const metadata = { title: "Invite a friend" };

/** The invite code and link, on a page of their own so a till never scans them in place of the Rewards card. */
export default async function InvitePage() {
  const customer = await getCustomer();
  if (!customer) redirect("/club/join?next=/club/invite");
  const [m, settings, classes] = await Promise.all([memberOverview(customer.id), getSettings(), getClasses()]);
  // Where the credit can't be spent: "medicines" is medical-mode wording only.
  const noCredit = classes.thcMode === "MEDICAL" ? "medicines" : noIncentiveNames(classes.noIncentives);
  const code = m.customer.referralCode;
  const referUrl = `${APP_URL()}/club/join?ref=${code}`;
  const idx = tierIndex(m.customer.tier);
  const rung = nextRung(m.qualifiedReferrals);
  return (
    <Container className="max-w-xl pt-8">
      <Link href="/club" className="inline-flex h-11 items-center gap-2 text-sm font-semibold text-ink-300 hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Your Rewards card
      </Link>
      <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight text-white">Invite a friend</h1>
      <p className="mt-2 text-ink-300">Your friend scans this with their phone, or you send them the link. At the till, show your Rewards card instead.</p>
      <Panel className="mt-6 p-5">
        <QrCode value={referUrl} label={`Invite link for a friend, code ${code}`} margin={4} className="mx-auto w-56 rounded-2xl" />
        <p className="mt-4 text-center text-sm text-ink-300">
          Your invite code <span className="tnum ml-1 font-display text-xl font-semibold tracking-wider text-white">{code}</span>
        </p>
        <div className="mt-4">
          <ShareLink url={referUrl} status={`/s/${code}/status`} text={`Join me at Herbal Holland Rewards and we both get ${settings.loyalty.referralBonus} points after your first purchase. Adults 18+.`} />
        </div>
      </Panel>
      <Panel className="mt-6 p-5">
        <h2 className="mb-1 font-display text-lg font-semibold text-white">What you both get</h2>
        <p className="text-sm leading-relaxed text-ink-300">
          When a friend (18+) joins with your link and makes their first purchase, you each get {fmtPoints(settings.loyalty.referralBonus)}.
          {settings.loyalty.affiliatePct > 0 &&
            ` After that you earn ${settings.loyalty.affiliatePct}% of what they spend, as rand credit. Spend it on products in any of our stores${noCredit ? ` (not on ${noCredit})` : ""}, or take it as cash at the till${settings.loyalty.affiliateCashMinCents > 0 ? ` from ${zarWhole(settings.loyalty.affiliateCashMinCents)}` : ""}.`}
          {m.referrals > 0 && ` You've invited ${m.referrals} member${m.referrals === 1 ? "" : "s"} so far.`}
        </p>
        {m.referralCredit && (
          <div className="mt-3 rounded-xl bg-ink-850 px-4 py-3">
            <p className="text-xs text-ink-450">Your referral credit</p>
            <p className="tnum font-display text-2xl font-semibold text-white">{zar(m.referralCredit.balanceCents)}</p>
            <p className="mt-0.5 text-xs text-ink-450">
              {zar(m.referralCredit.earnedCents)} earned from friends so far. Show your member card at the till to spend it or take it as cash. Expires {fmtDate(m.referralCredit.expiresAt)} unless you earn more.
            </p>
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-200">
            <span className="tnum font-semibold text-white">{num(m.qualifiedReferrals)}</span> {m.qualifiedReferrals === 1 ? "friend has" : "friends have"} made a first purchase
          </span>
          {windmillCrew(m.qualifiedReferrals) && <Tag tone="solid" icon={<Trophy className="h-3 w-3" />}>Windmill Crew</Tag>}
        </div>
        {rung && (
          <p className="mt-1 text-sm text-ink-300">
            {rung.remaining} more {rung.remaining === 1 ? "friend's first purchase" : "friends' first purchases"}:{" "}
            <span className="font-semibold text-brand-400">{rung.kind === "BOOST" ? `${TIERS[Math.min(idx + 1, TIERS.length - 1)].name} for ${BOOST_DAYS} days` : rung.reward}</span>
          </p>
        )}
        <Link href="/legal/referrals" className="mt-2 inline-flex h-11 items-center text-sm text-ink-300 underline hover:text-white">
          Referral rules
        </Link>
      </Panel>
    </Container>
  );
}
