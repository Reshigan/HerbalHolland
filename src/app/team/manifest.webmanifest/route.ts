// Web app manifest for the store team's app, so it installs on any phone (Android and iPhone) and opens at Today.
export function GET() {
  const manifest = {
    name: "Herbal Holland Team",
    short_name: "HH Team",
    description: "The store team's phone: orders to pack, pre-orders, price checks, stock takes and notifications.",
    id: "/team",
    start_url: "/team",
    scope: "/team",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0c0a09",
    theme_color: "#0c0a09",
    categories: ["business"],
    icons: [
      { src: "/pwa-icon/team-192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/team-512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-icon/team-maskable", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(manifest), { headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
