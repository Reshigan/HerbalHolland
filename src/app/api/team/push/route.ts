// Team app push subscriptions (/team): the phone's signed-in person (PIN session on a staff phone) turns notifications
// on, off, or the service worker renews a rotated subscription (pushsubscriptionchange). Any active member of the store
// may subscribe here; these subscriptions only get the Team pushes (src/server/team-push.ts), never the managers' ones.
//   GET    → the VAPID public key
//   POST   { old: endpoint | null, sub } → saves the subscription for the signed-in person, forgets the old one
//   DELETE { endpoint } → forgets this phone's subscription
import { z } from "zod";
import { PushSub } from "@/lib/push-sub";
import { removeStaffSubscription, saveStaffSubscription, staffVapidKey } from "@/server/staff-push";
import { teamSession } from "@/server/team";
import { fail, json, open, readBody } from "@/server/pos/http";

export async function GET() {
  const key = staffVapidKey();
  return key ? new Response(key, { headers: { "Cache-Control": "no-store" } }) : new Response("Not configured", { status: 404 });
}

const Save = z.object({ old: z.string().max(1000).nullish(), sub: PushSub });

export const POST = open(async (req) => {
  const t = await teamSession();
  if (!t) return fail(401, "Enter your PIN to continue", "LOCKED");
  if (!staffVapidKey()) return fail(503, "Notifications aren't set up on this server yet");
  const b = await readBody(req, Save);
  await saveStaffSubscription(t.user.id, b.sub, req.headers.get("user-agent"), "TEAM");
  if (b.old && b.old !== b.sub.endpoint) await removeStaffSubscription(t.user.id, b.old);
  return json({ ok: true });
});

export const DELETE = open(async (req) => {
  const t = await teamSession();
  if (!t) return fail(401, "Enter your PIN to continue", "LOCKED");
  const b = await readBody(req, z.object({ endpoint: z.string().max(1000) }));
  await removeStaffSubscription(t.user.id, b.endpoint);
  return json({ ok: true });
});
