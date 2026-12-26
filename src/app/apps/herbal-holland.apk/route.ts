// The full Android app (apps/member, HH_BUILD=full), for members who install it from our site. It is too large for a
// static asset, so it sits in the files bucket under MEMBER_APK_KEY and streams from there. Never offered to the Google
// Play app (Rewards only): that one carries hh_play and gets a 404.
import { cookies } from "next/headers";
import { MEMBER_APK_KEY } from "@/lib/install";
import { streamObject } from "@/server/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  if ((await cookies()).has("hh_play")) return new Response("Not found", { status: 404 });
  const file = await streamObject(MEMBER_APK_KEY).catch(() => null);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(file.body, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Length": String(file.size),
      "Content-Disposition": 'attachment; filename="herbal-holland.apk"',
      ETag: file.etag,
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex",
    },
  });
}
