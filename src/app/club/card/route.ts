// The member card as one self-contained page (inline styles, no scripts), for the till to scan when the phone has no
// signal. /rewards-sw.js fetches it after each Rewards page load and serves it when a /club page can't load. It holds
// the member's name and number, so signing out deletes it (SignOutButton) and a signed-out fetch here deletes it too.
import { getCustomer } from "@/server/auth";
import { tierMeta } from "@/server/shop/club";
import { qrPath } from "@/components/shop/qr";
import { fmtDateTime, num } from "@/lib/format";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function GET() {
  const c = await getCustomer();
  if (!c) return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { d, size } = qrPath(c.memberNo, 1);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#0c0a09"><meta name="robots" content="noindex">
<title>Your Rewards card · Herbal Holland</title>
<style>
html,body{margin:0;min-height:100%;background:#0c0a09;color:#f5f0eb}
body{display:flex;align-items:center;justify-content:center;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;padding:calc(env(safe-area-inset-top) + 24px) 24px calc(env(safe-area-inset-bottom) + 24px);box-sizing:border-box;text-align:center}
main{width:100%;max-width:340px}
.card{background:#141110;border:1px solid rgb(255 255 255 / .1);border-radius:24px;padding:24px}
.eyebrow{color:#f5913c;font-size:13px;font-weight:600;margin:0}
h1{font-size:22px;margin:4px 0 20px}
svg{display:block;width:100%;height:auto;border-radius:12px}
.no{font-variant-numeric:tabular-nums;letter-spacing:.12em;font-size:20px;font-weight:600;margin:16px 0 0}
p.note{color:#b3a89f;font-size:14px;margin:20px 0 24px}
a{display:inline-block;background:#f5913c;color:#0c0a09;font-weight:600;text-decoration:none;padding:14px 32px;border-radius:999px}
a:focus-visible{outline:3px solid #f5f0eb;outline-offset:3px}
</style></head><body><main>
<div class="card"><p class="eyebrow">Herbal Holland Rewards · ${esc(tierMeta(c.tier).name)}</p><h1>${esc(c.firstName)}</h1>
<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="Member number ${esc(c.memberNo)}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="#0c0a09"/></svg>
<p class="no">${esc(c.memberNo)}</p></div>
<p class="note">You're offline. Show this at the till to earn and spend points. ${num(c.points)} points when last online, ${esc(fmtDateTime(new Date()))}.</p>
<a href="">Try again</a>
</main></body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
}
