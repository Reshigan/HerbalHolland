/* Herbal Holland Team — the store team's phone app's service worker (registered by /team with scope "/team").
 *
 * Push notifications only: the store's orders, wholesale pre-orders, stock takes, price changes, new products, HQ news
 * and low stock (src/server/team-push.ts). No fetch handler, so it never touches page loads; the app needs a connection.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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
