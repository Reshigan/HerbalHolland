import { NextResponse, type NextRequest } from "next/server";
import { getAppTarget } from "@/lib/install";

// The QR code on social posts: Android opens Google Play, iPhone and desktop get the installable web app.
export function GET(req: NextRequest) {
  const to = getAppTarget(req.headers.get("user-agent") ?? "", req.nextUrl.searchParams.get("src"), process.env.PLAY_STORE_URL || undefined);
  return NextResponse.redirect(new URL(to, req.nextUrl), { status: 302, headers: { "cache-control": "no-store", vary: "user-agent" } });
}
