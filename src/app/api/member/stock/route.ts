// Live stock at the member's nearest store, for the mobile app. Nearest by ?lat&lng (phone location), else ?store=<slug>,
// else the member's home store. Only items in stock are listed, with the member's price; THC stays off unless licensed.
import { NextResponse } from "next/server";
import { bearerCustomer } from "@/server/auth";
import { db } from "@/server/db";
import { storeMenu } from "@/server/shop/stores";
import { distanceKm } from "@/lib/routing";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const c = await bearerCustomer(req);
  if (!c) return NextResponse.json({ error: "Sign in again" }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const lat = Number(q.get("lat")), lng = Number(q.get("lng"));
  const stores = await db.store.findMany({
    where: { kind: "RETAIL", status: "ACTIVE" },
    select: { id: true, slug: true, name: true, addressLine: true, city: true, lat: true, lng: true },
  });
  const byDistance = q.has("lat") && Number.isFinite(lat) && Number.isFinite(lng)
    ? stores.filter((s) => s.lat != null && s.lng != null).map((s) => ({ s, km: distanceKm({ lat, lng }, { lat: s.lat!, lng: s.lng! }) })).sort((a, b) => a.km - b.km)[0]
    : undefined;
  const store = byDistance?.s ?? stores.find((s) => s.slug === q.get("store")) ?? stores.find((s) => s.id === c.homeStoreId) ?? stores[0];
  if (!store) return NextResponse.json({ error: "No store is open" }, { status: 404 });
  const menu = await storeMenu(store.id, { tier: c.tier });
  return NextResponse.json(
    {
      store: { slug: store.slug, name: store.name, address: `${store.addressLine}, ${store.city}`, km: byDistance ? Math.round(byDistance.km * 10) / 10 : null },
      stores: stores.map((s) => ({ slug: s.slug, name: s.name })),
      at: new Date().toISOString(),
      menu,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
