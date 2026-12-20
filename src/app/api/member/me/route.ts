// The member's card for the mobile app: name, tier, points and what they're worth, recent activity.
import { NextResponse } from "next/server";
import { bearerCustomer } from "@/server/auth";
import { ledgerTitle, memberOverview } from "@/server/shop/club";
import { POINT_VALUE_CENTS } from "@/lib/loyalty-rules";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const c = await bearerCustomer(req);
  if (!c) return NextResponse.json({ error: "Sign in again" }, { status: 401 });
  const m = await memberOverview(c.id);
  return NextResponse.json({
    name: [c.firstName, c.lastName].filter(Boolean).join(" "),
    memberNo: m.customer.memberNo,
    tier: m.tier.name,
    points: m.customer.points,
    pointValueCents: POINT_VALUE_CENTS,
    referralCode: m.customer.referralCode,
    activity: m.ledger.map((e) => ({ at: e.createdAt, points: e.points, title: ledgerTitle(e), store: e.store?.name ?? null })),
    orders: m.orders.map((o) => ({ code: o.code, status: o.status, at: o.createdAt, totalCents: o.totalCents })),
  }, { headers: { "Cache-Control": "no-store" } });
}
