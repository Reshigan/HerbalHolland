/* Herbal Holland Team — the store team's phone app's service worker (registered by /team with scope "/team").
 *
 * Push notifications only: the store's orders, wholesale pre-orders, stock takes, price changes, new products, HQ news
 * and low stock (src/server/team-push.ts). The app needs a connection: a page that can't load says so in plain words.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const NO_SIGNAL = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>No connection</title><body style="margin:0;min-height:100vh;display:grid;place-content:center;gap:16px;padding:24px;text-align:center;background:#0C0A09;color:#FAF7F2;font:16px/1.5 system-ui"><h1 style="margin:0;font-size:24px">No connection</h1><p style="margin:0">Check the Wi-Fi or mobile data, then try again.</p><a href="" style="justify-self:center;padding:12px 24px;border-radius:99px;background:#F5913C;color:#0C0A09;font-weight:600;text-decoration:none">Try again</a>`;
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || event.request.method !== "GET") return;
  event.respondWith(fetch(event.request).catch(() => new Response(NO_SIGNAL, { headers: { "content-type": "text/html; charset=utf-8" } })));
});

// Only open pages on this site; anything else falls back to the app.
const safeUrl = (raw) => {
  try {
    const u = new URL(raw || "/team", self.location.origin);
    return u.origin === self.location.origin ? u.href : new URL("/team", self.location.origin).href;
  } catch {
    return new URL("/team", self.location.origin).href;
  }
};

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Herbal Holland", {
      body: data.body || "",
      icon: "/pwa-icon/team-192",
      badge: "/club/notification-badge",
      tag: data.url || undefined,
      data: { url: safeUrl(data.url) },
    }),
  );
});

// The browser rotated this phone's subscription: subscribe again and tell the server (needs someone signed in on the phone).
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription;
      const key = (old && old.options && old.options.applicationServerKey) || (await fetch("/api/team/push").then((r) => (r.ok ? r.text() : null)));
      if (!key) return;
      const sub = event.newSubscription || (await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      await fetch("/api/team/push", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ old: old ? old.endpoint : null, sub: sub.toJSON() }),
      });
    })().catch(() => {}),
  );
});

// Reuse the app's window when there is one; never a till, menu board or the shop.
const STAFF = /^\/team(\/|$)/;

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = safeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const same = tabs.find((c) => c.url === url);
      if (same) return same.focus();
      const office = tabs.find((c) => {
        const u = new URL(c.url);
        return u.origin === self.location.origin && STAFF.test(u.pathname);
      });
      if (office && "navigate" in office) {
        try {
          const focused = await office.focus();
          return await (focused || office).navigate(url);
        } catch {
          // not controlled by this worker: open a new window instead
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
