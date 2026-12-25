import { NextResponse, type NextRequest } from "next/server";
import { safePath } from "@/lib/safe-path";

/**
 * Marks this device as the installed app, then carries on to `next`. Set here rather than from script because iOS caps
 * script-set cookies at seven days. It isn't a credential: it keeps the shop out of ordinary browsers and search, and
 * every account, age and payment check still runs behind it.
 */
export function GET(request: NextRequest) {
  const next = safePath(request.nextUrl.searchParams.get("next"));
  // Relative Location: in the standalone server req.url names localhost, not the host the browser used.
  const play = request.nextUrl.searchParams.get("src") === "play";
  const to = !next || /^\/app([/?#]|$)/.test(next) ? "/club" : next;
  // `#play` tells the page which app this is (src/components/shop/play-session.tsx): the cookie alone cannot, because
  // the Play app and the home-screen app share Chrome's cookies on Android.
  const response = new NextResponse(null, { status: 303, headers: { Location: play ? `${to.split("#")[0]}#play` : to } });
  const cookie = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 31_536_000 } as const;
  response.cookies.set("hh_app", "1", cookie);
  // The Google Play build is Rewards only (Play doesn't allow selling cannabis products): the proxy keeps it off the shop.
  if (play) response.cookies.set("hh_play", "1", cookie);
  else response.cookies.delete("hh_play");
  return response;
}
