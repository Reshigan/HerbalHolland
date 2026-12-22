// The premises each new store signed for, from its lease (Part A: the shop, the centre, the street address). Fills only what's still empty, so whatever HQ → Stores has typed since stays.
//   DATABASE_URL=file:… npx tsx scripts/store-premises.ts
//   CLOUDFLARE_D1_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_DATABASE_ID=… npx tsx scripts/store-premises.ts
import "dotenv/config";
import { scriptDb, describeDb } from "./_d1";
import { audit, SYSTEM } from "@/server/audit";
import type { Hours } from "@/server/shop/hours";

// Owner, 22 Dec 2026: every store trades 09:00 till late, every day.
const TILL_LATE: [string, string] = ["09:00", "late"];
const LATE_WEEK: Hours = { mon: TILL_LATE, tue: TILL_LATE, wed: TILL_LATE, thu: TILL_LATE, fri: TILL_LATE, sat: TILL_LATE, sun: TILL_LATE };

// `seed`: what the launch scaffold put there (a stand-in suburb, the town-centre point from the site's facts). Those exact
// values are replaced; anything HQ has typed or geocoded since is not. The town-centre point is cleared rather than kept,
// because "Directions" prefers coordinates and would send people to the town centre instead of searching the street address.
type Seed = { suburb?: string; pin?: [number, number] };
const PREMISES: { code: string; addressLine: string; suburb: string; city: string; postalCode: string; hours: Hours; seed?: Seed }[] = [
  // Lease: Shop 14, The Hilton Village Centre, Lot 1066 Hilton, Hilton Avenue.
  { code: "HLT01", addressLine: "Shop 14, Hilton Village Centre, Hilton Avenue", suburb: "Hilton", city: "Hilton", postalCode: "3245", hours: LATE_WEEK },
  // Lease: Shop 10B, Christians Village Shopping Centre, cnr Old Main Road and Inanda Road, Hillcrest.
  { code: "HIL01", addressLine: "Shop 10B, Christians Village Shopping Centre, cnr Old Main Road and Inanda Road", suburb: "Hillcrest", city: "Hillcrest", postalCode: "3610", hours: LATE_WEEK },
  // The Bluff store (owner's address, 23 Oct 2026).
  { code: "DBN01", addressLine: "208 Tara Road", suburb: "Bluff", city: "Durban", postalCode: "4052", hours: LATE_WEEK, seed: { pin: [-29.9303, 31.0145] } },
  // The Pietermaritzburg store (owner's address, 23 Oct 2026).
  { code: "PMB01", addressLine: "575 Chota Motala Road", suburb: "Raisethorpe", city: "Pietermaritzburg", postalCode: "3201", hours: LATE_WEEK, seed: { suburb: "Central", pin: [-29.6, 30.3789] } },
];

async function main() {
  const db = await scriptDb();
  console.log(`Store premises on ${describeDb()}`);
  for (const p of PREMISES) {
    const st = await db.store.findUnique({ where: { code: p.code }, select: { id: true, addressLine: true, suburb: true, city: true, postalCode: true, hours: true, lat: true, lng: true } });
    if (!st) { console.log(`${p.code}: not there yet (scripts/launch-network.ts first)`); continue; }
    // Each field on its own: only what's still blank is filled, so a correction HQ made to any one of them stays.
    const data: Record<string, unknown> = {};
    for (const k of ["addressLine", "suburb", "city", "postalCode"] as const) if (!st[k] || (k === "suburb" && st[k] === p.seed?.suburb)) data[k] = p[k];
    if (st.hours == null) data.hours = p.hours;
    if (p.seed?.pin && st.lat === p.seed.pin[0] && st.lng === p.seed.pin[1]) Object.assign(data, { lat: null, lng: null });
    if (!Object.keys(data).length) { console.log(`${p.code}: already filled in, left as is`); continue; }
    await db.store.update({ where: { id: st.id }, data });
    await audit(db, SYSTEM, "store.update", { entity: "Store", entityId: st.id, storeId: st.id, data: { fields: Object.keys(data), via: "scripts/store-premises.ts" } });
    console.log(`${p.code}: ${Object.keys(data).join(", ")}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
