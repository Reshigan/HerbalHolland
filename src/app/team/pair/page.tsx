// Pair this phone to a store for the Team app: a manager, owner or HQ user signs in (or is already signed in to the
// back office); DEMO_MODE adds a one-click store list. The phone is a PHONE device: it never sells.
import { getDevice, getStaff } from "@/server/auth";
import { demoStores, pairableStores } from "@/server/pos/session";
import { PairScreen } from "@/components/pos/pair-screen";

export const metadata = { title: "Pair this phone" };

export default async function TeamPairPage() {
  const [device, staff] = await Promise.all([getDevice(), getStaff()]);
  const demo = process.env.DEMO_MODE === "true";
  const [mine, demoList] = await Promise.all([staff ? pairableStores(staff) : Promise.resolve([]), demo ? demoStores() : Promise.resolve([])]);
  return (
    <PairScreen
      app="team"
      paired={device ? { name: device.name, prefix: device.prefix, kind: device.kind, store: { code: device.store.code, name: device.store.name } } : null}
      staff={staff && mine.length ? { name: staff.name, stores: mine } : null}
      demoStores={demoList}
    />
  );
}
