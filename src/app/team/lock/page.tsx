// The Team app's lock screen: the store's staff tiles and the PIN pad, the till's own (same PINs, lockouts and audit,
// through /api/pos/session). A phone not paired, or paired as a till, goes to pairing.
import { redirect } from "next/navigation";
import { getDevice } from "@/server/auth";
import { sessionInfo } from "@/server/pos/session";
import { teamSession } from "@/server/team";
import { TeamLock } from "./team-lock";

export const metadata = { title: "Sign in" };

export default async function TeamLockPage() {
  const device = await getDevice();
  if (!device || device.kind !== "PHONE") redirect("/team/pair");
  if (await teamSession()) redirect("/team");
  return <TeamLock session={await sessionInfo(device, null)} />;
}
