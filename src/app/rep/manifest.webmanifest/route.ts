// Web app manifest for the agent's app, so it installs on any phone (Android and iPhone) and opens at the agent's day.
// Sign-in is at /login, outside the scope: the browser shows its bar there and the app takes over again at /rep.
export function GET() {
  const manifest = {
    name: "Herbal Holland Trade",
    short_name: "HH Trade",
    description: "A sales agent's day: visits, trade orders, invoices and targets.",
    id: "/rep",
    start_url: "/rep",
    scope: "/rep",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0c0a09",
    theme_color: "#0c0a09",
    categories: ["business"],
    icons: [
      { src: "/pwa-icon/office-192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/office-512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/office-maskable", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(manifest), { headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
