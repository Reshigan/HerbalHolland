// Web Push for the Herbal Holland Rewards app (VAPID: WEB_PUSH_PUBLIC_KEY, WEB_PUSH_PRIVATE_KEY, WEB_PUSH_SUBJECT).
// Without keys, pushes are only logged (development). iPhones need the app added to the Home Screen (iOS 16.4+).
import webpush from "web-push";
import { db } from "./db";
import { FALLBACK_EMAIL } from "@/lib/contact";
import { isAppToken } from "@/lib/push-sub";

export const vapidPublicKey = () => process.env.WEB_PUSH_PUBLIC_KEY ?? null;
const live = () => !!(process.env.WEB_PUSH_PUBLIC_KEY && process.env.WEB_PUSH_PRIVATE_KEY);
let configured = false;

export type PushPayload = { title: string; body: string; url?: string };

/** Pushes to every device the member subscribed and prunes subscriptions the browser revoked. Throws if none got it. */
export async function pushToCustomer(customerId: string, p: PushPayload) {
  const all = await db.pushSubscription.findMany({ where: { customerId } });
  if (!all.length) throw new Error("No push subscription");
  const app = all.filter((s) => isAppToken(s.endpoint));
  const subs = all.filter((s) => !isAppToken(s.endpoint));
  const toApp = await pushToApp(app, p);
  if (!subs.length || !live()) {
    const n = toApp + (live() ? 0 : subs.length); // without keys a browser push is only logged
    if (!n) throw new Error("Push not delivered");
    return n;
  }
  if (!configured) {
    webpush.setVapidDetails(process.env.WEB_PUSH_SUBJECT ?? `mailto:${FALLBACK_EMAIL}`, process.env.WEB_PUSH_PUBLIC_KEY!, process.env.WEB_PUSH_PRIVATE_KEY!);
    configured = true;
  }
  let delivered = 0;
  await Promise.all(
    subs.map((s) =>
      webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(p), { TTL: 3600 }).then(
        () => void delivered++,
        (e: { statusCode?: number }) => (e.statusCode === 404 || e.statusCode === 410 ? db.pushSubscription.delete({ where: { id: s.id } }).catch(() => null) : null),
      ),
    ),
  );
  if (!delivered && !toApp) throw new Error("Push not delivered");
  return delivered + toApp;
}

/**
 * The phone app (iOS and Android): one request to Expo's push service, which passes it to Apple and Google. A token
 * the phone has dropped (app removed) is forgotten. Returns how many Expo accepted.
 */
async function pushToApp(subs: { id: string; endpoint: string }[], p: PushPayload) {
  if (!subs.length) return 0;
  const res = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "content-type": "application/json", ...(process.env.EXPO_ACCESS_TOKEN ? { authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}) },
    body: JSON.stringify(subs.map((s) => ({ to: s.endpoint, title: p.title, body: p.body, sound: "default", data: { url: p.url ?? "/club" } }))),
  }).catch(() => null);
  if (!res?.ok) return 0;
  const tickets = ((await res.json().catch(() => null)) as { data?: { status: string; details?: { error?: string } }[] } | null)?.data ?? [];
  const gone = subs.filter((_, i) => tickets[i]?.details?.error === "DeviceNotRegistered").map((s) => s.id);
  if (gone.length) await db.pushSubscription.deleteMany({ where: { id: { in: gone } } }).catch(() => null);
  return tickets.filter((t) => t.status === "ok").length;
}

/** Saves the phone app's token for a member. It shares the browsers' table: the token is the endpoint, with no keys. */
export function saveAppToken(customerId: string, token: string) {
  const data = { customerId, endpoint: token, p256dh: "", auth: "" };
  return db.pushSubscription.upsert({ where: { endpoint: token }, create: data, update: data });
}

/** Saves a browser subscription (from PushManager.subscribe) for a member. */
export function savePushSubscription(customerId: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  const data = { customerId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth };
  return db.pushSubscription.upsert({ where: { endpoint: sub.endpoint }, create: data, update: data });
}
