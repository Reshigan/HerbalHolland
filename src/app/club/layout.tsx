import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { getDispensaryAccess } from "@/server/shop/access";
import { getCustomer, getStaff } from "@/server/auth";
import { db } from "@/server/db";
import { unreadCount } from "@/server/inbox";
import { INSIGHT_ROLES, cardHolderMayView } from "@/server/insights";
import { ShopChrome } from "@/components/shop/chrome";
import { ClubNav } from "@/components/shop/club-client";
import { Container } from "@/components/shop/ui";
import { AnalyticsBeacon } from "@/components/shop/analytics-beacon";
import { AppOnlyWall } from "@/components/shop/app-only";
import { appOnly } from "@/lib/install";
import { splashStartupImages } from "@/lib/pwa-splash";
import { MemberSplash } from "@/components/shop/member-splash";
import { memberStanding } from "@/server/shop/club";
import { foundingLabel } from "@/server/shop/launch-rules";

export const metadata: Metadata = {
  title: { default: "Rewards", template: "%s · Herbal Holland Rewards" },
  description: "Herbal Holland Rewards: your digital card, points balance, tier, orders and invoices, in store and in the app.",
  robots: { index: false, follow: true },
  // The installed app opens here: iOS shows one of these while it loads (the Mark on warm black, per device size).
  appleWebApp: { startupImage: splashStartupImages() },
};

// Edge to edge in the installed app: the offers bar and the tab bar pad themselves for the notch and home indicator.
export const viewport: Viewport = { viewportFit: "cover" };

type Member = NonNullable<Awaited<ReturnType<typeof getCustomer>>>;

/** The section tabs with what needs the database: the owner's tab and the unread count. */
async function MemberNav({ customer, play }: { customer: Member; play: boolean }) {
  const [staff, linked, unread, dispensary] = await Promise.all([
    getStaff(),
    db.user.findUnique({ where: { memberId: customer.id }, select: { role: true, active: true, mustChangePassword: true } }),
    unreadCount(customer, new Date(), play),
    play ? false : getDispensaryAccess().then((d) => d.allowed),
  ]);
  return <ClubNav owner={(!!staff && INSIGHT_ROLES.includes(staff.role)) || cardHolderMayView(linked)} play={play} dispensary={dispensary} unread={unread} />;
}

/** Inside the chrome, so its reads and the session run together; the tabs never hold the page back. */
async function ClubBody({ children }: { children: React.ReactNode }) {
  const customer = await getCustomer();
  if (!customer) return <div>{children}</div>;
  const play = (await cookies()).has("hh_play");
  return (
    <>
      <MemberSplash firstName={customer.firstName} line={customer.foundingNo ? `Founding member ${foundingLabel(customer.foundingNo)}` : `${memberStanding(customer).tier.name} member`} />
      <Container className="pt-2 sm:pt-6">
        <Suspense fallback={<ClubNav play={play} />}>
          <MemberNav customer={customer} play={play} />
        </Suspense>
      </Container>
      <div className="pb-20 app:pb-0 sm:pb-0">{children}</div>
    </>
  );
}

export default function ClubLayout({ children }: { children: React.ReactNode }) {
  return (
    <ShopChrome compact>
      <ClubBody>{children}</ClubBody>
      {appOnly() && <AppOnlyWall />}
      <AnalyticsBeacon />
    </ShopChrome>
  );
}
