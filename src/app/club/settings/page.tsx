import Link from "next/link";
import { redirect } from "next/navigation";
import { BadgeCheck, LogOut } from "lucide-react";
import { db } from "@/server/db";
import { getCustomer, getStaff } from "@/server/auth";
import { INSIGHT_ROLES } from "@/server/insights";
import { vapidPublicKey } from "@/server/push";
import { signOut } from "@/server/shop/actions";
import { partnerOffers } from "@/server/partners";
import { consentTrail } from "@/server/shop/club";
import { getFranchisor, getRetailStores, homeStoreOptions } from "@/server/shop/context";
import { getClasses } from "@/server/shop/access";
import { capFirst, noIncentiveNames } from "@/components/shop/no-incentive-copy";
import { appPushOn, disablePush, enableAppPush, enablePush, linkOwnerCard, setChannelConsent, setPersonalisedOffers } from "../actions";
import { ConsentToggles, SignOutButton } from "@/components/shop/club-client";
import { PrefSwitch } from "@/components/shop/launch-forms";
import { PushToggle } from "@/components/shop/push-toggle";
import { PasskeyToggle } from "@/components/shop/passkey";
import { ProfileForm } from "@/components/shop/profile-form";
import { PasswordForm } from "@/components/shop/password-form";
import { VerifyAge } from "@/components/shop/verify-age";
import { Container, Panel } from "@/components/shop/ui";
import { buttonClass } from "@/components/ui/button";
import { displayPhone } from "@/lib/sa";
import { fmtDate } from "@/lib/format";
import { contactEmailOf, legalNameOf } from "@/lib/contact";

export const metadata = { title: "Profile" };

const SOURCE: Record<string, string> = { SIGNUP_WEB: "when you joined online", WEB: "when you joined online", REFERRAL: "when you joined", POS: "in store", CLUB_APP: "in your profile", STOP_REPLY: "by replying STOP", ADMIN: "by our team" };
const AGE: Record<string, string> = { ID_NUMBER: "SA ID number checked", ID_SIGHTED: "ID sighted in store", VERIFIED: "Verified with Home Affairs", NONE: "Not verified" };

export default async function ClubSettings() {
  const customer = await getCustomer();
  if (!customer) redirect("/club/join?next=/club/settings");
  const [trail, stores, company, devices, offers] = await Promise.all([consentTrail(customer.id), getRetailStores(), getFranchisor(), db.pushSubscription.count({ where: { customerId: customer.id } }), partnerOffers()]);
  const [staff, cardHolder, passkeys] = await Promise.all([getStaff(), db.user.findUnique({ where: { memberId: customer.id }, select: { id: true } }), db.passkey.count({ where: { customerId: customer.id } })]);
  const mayLinkCard = !!staff && INSIGHT_ROLES.includes(staff.role) && !staff.memberId && !cardHolder;
  const privacyEmail = contactEmailOf(company);
  const classes = await getClasses();
  const noDeals = classes.thcMode === "MEDICAL" ? "Medicines" : noIncentiveNames(classes.noIncentives);
  const note = (ch: string, on: boolean) => {
    const e = trail.get(ch);
    return e ? `${on ? "On" : "Off"} since ${fmtDate(e.createdAt)}, ${SOURCE[e.source] ?? e.source.toLowerCase()}` : on ? "On" : "Off";
  };
  const channels = [
    { key: "SMS" as const, label: "SMS", on: customer.consentSms, note: note("SMS", customer.consentSms) },
    { key: "WHATSAPP" as const, label: "WhatsApp", on: customer.consentWhatsapp, note: note("WHATSAPP", customer.consentWhatsapp) },
    { key: "EMAIL" as const, label: "Email", on: customer.consentEmail, note: note("EMAIL", customer.consentEmail), disabled: customer.email ? undefined : "Add an email address above first" },
    { key: "PUSH" as const, label: "App notifications", on: customer.consentPush, note: `${note("PUSH", customer.consentPush)} · only to devices you switch on below` },
  ];

  return (
    <Container className="pt-8">
      <h1 className="font-display text-3xl font-semibold tracking-tight text-white">Profile</h1>
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Panel className="p-5 sm:p-6">
            <h2 className="font-display text-lg font-semibold text-white">Your details</h2>
            <p className="mb-5 mt-1 text-sm text-ink-400">
              Signed in with {displayPhone(customer.phone)} · member {customer.memberNo}
            </p>
            <ProfileForm
              values={{ firstName: customer.firstName, lastName: customer.lastName ?? "", email: customer.email ?? "", homeStoreId: customer.homeStoreId ?? "" }}
              stores={homeStoreOptions(stores)}
            />
          </Panel>

          <Panel className="p-5 sm:p-6" id="marketing">
            <h2 className="font-display text-lg font-semibold text-white">News, drops &amp; offers</h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-400">
              Choose how we may contact you with marketing. Order updates and invoices are always sent.
            </p>
            <div className="mt-3">
              <ConsentToggles channels={channels} action={setChannelConsent} />
            </div>
            <div id="notifications" className="mt-3 scroll-mt-28 border-t border-ink-800 pt-4">
              <PushToggle vapidKey={vapidPublicKey()} devices={devices} enable={enablePush} disable={disablePush} enableApp={enableAppPush} appOn={appPushOn} />
            </div>
          </Panel>

          <Panel className="p-5 sm:p-6">
            <h2 className="font-display text-lg font-semibold text-white">Signing in</h2>
            <p className="mb-3 mt-1 text-sm leading-relaxed text-ink-400">Use your fingerprint, face or a password instead of waiting for a code.</p>
            <PasskeyToggle count={passkeys} />
            <details className="mt-3 border-t border-ink-800">
              <summary className="flex min-h-11 cursor-pointer items-center pt-3 text-sm font-semibold text-brand-400 hover:underline">{customer.passwordHash ? "Change password" : "Set a password"}</summary>
              <div className="pt-3">
                <PasswordForm hasPassword={!!customer.passwordHash} />
              </div>
            </details>
          </Panel>

          <Panel className="scroll-mt-28 p-5 sm:p-6" id="deals">
            <h2 className="font-display text-lg font-semibold text-white">My Deals</h2>
            <p className="mb-2 mt-1 text-sm leading-relaxed text-ink-400">A personal offer on something you buy often, loaded to your card each week.</p>
            <PrefSwitch
              label="Personalised deals"
              on={customer.personalisedOffers}
              action={setPersonalisedOffers}
              note="We use your purchase history (what you buy, where and when) to pick your deals."
            />
            <p className="mt-3 text-xs leading-relaxed text-ink-450">
              Switching off stops new deals, and doesn&apos;t change your tier price or points.{noDeals ? ` ${capFirst(noDeals)} are never part of a deal.` : ""}
            </p>
          </Panel>
        </div>

        <aside className="space-y-6">
          <Panel className="p-5">
            <h2 className="font-display text-lg font-semibold text-white">Age verification</h2>
            {customer.ageVerifiedAt ? (
              <p className="mt-2 flex items-start gap-2 text-sm text-ink-300">
                <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-leaf-500" />
                {AGE[customer.ageCheck] ?? "Verified"}
                {customer.idLast4 ? ` (••••${customer.idLast4})` : ""} on {fmtDate(customer.ageVerifiedAt)}.
              </p>
            ) : (
              <>
                <p className="mt-2 text-sm text-ink-400">Needed to order age-restricted items in the app. Or show your ID or passport at any store.</p>
                <VerifyAge className="mt-4" />
              </>
            )}
          </Panel>

          {offers.length > 0 && (
            <Panel className="p-5">
              <h2 className="font-display text-lg font-semibold text-white">Partner brands</h2>
              <p className="mt-2 text-sm text-ink-400">Join {offers.map((o) => o.name).join(", ")} with your details, or stop sharing them.</p>
              <Link href="/club/partners" className={buttonClass("outline-dark", "lg", "mt-4")}>
                Manage partner brands
              </Link>
            </Panel>
          )}

          {mayLinkCard && (
            <Panel className="p-5 sm:p-6">
              <h2 className="font-display text-lg font-semibold text-white">Sales and Members tabs</h2>
              <p className="mt-2 text-sm text-ink-400">Keep these tabs on this card after your staff sign-in ends. The figures still ask for your staff login.</p>
              <form action={linkOwnerCard}>
                <button className={buttonClass("outline-dark", "lg", "mt-4")}>Keep the tabs</button>
              </form>
            </Panel>
          )}

          <Panel className="p-5 text-sm leading-relaxed text-ink-400">
            <h2 className="font-display text-lg font-semibold text-white">Your data</h2>
            <p className="mt-2">
              For a copy of your information or a correction, email our Information Officer at{" "}
              <a href={`mailto:${privacyEmail}?subject=${encodeURIComponent(`Data request: member ${customer.memberNo}`)}`} className="font-semibold text-brand-400 underline">
                {privacyEmail}
              </a>
              .
            </p>
            <p className="flex flex-wrap gap-x-4 mt-2">
              <Link href="/legal/privacy" className="inline-flex min-h-11 items-center font-semibold text-brand-400 hover:underline">
                Privacy notice
              </Link>
              <Link href="/legal/delete-account" className="inline-flex min-h-11 items-center font-semibold text-brand-400 hover:underline">
                Delete my account
              </Link>
              <a href="https://herbalholland.com/paia" className="inline-flex min-h-11 items-center font-semibold text-brand-400 hover:underline">PAIA manual</a>
            </p>
            {/* The installed app has no footer: its legal pages are reached from here. */}
            <p className="flex flex-wrap gap-x-4 border-t border-ink-800 pt-2">
              {[["Membership terms", "/legal/terms"], ["Returns & refunds", "/legal/returns"], ["Delivery", "/legal/delivery"], ["Referral rules", "/legal/referrals"], ["Responsible use", "/learn/responsible-use"]].map(([label, href]) => (
                <Link key={href} href={href} className="inline-flex min-h-11 items-center font-semibold text-brand-400 hover:underline">
                  {label}
                </Link>
              ))}
            </p>
            <p className="mt-2 text-xs text-ink-450">{legalNameOf(company)} is the responsible party for Rewards.</p>
          </Panel>

          <form action={signOut}>
            <SignOutButton className={buttonClass("outline-dark", "lg", "w-full")}>
              <LogOut className="h-4 w-4" /> Sign out
            </SignOutButton>
          </form>
          {!staff && !cardHolder && (
            <Link href="/login?next=/club/settings" className="block py-3 text-center text-sm font-semibold text-ink-400 hover:text-white">
              Staff sign-in
            </Link>
          )}
          <Link href="/trade/login" className="block py-3 text-center text-sm font-semibold text-ink-400 hover:text-white">
            Trade sign-in
          </Link>
        </aside>
      </div>
    </Container>
  );
}
