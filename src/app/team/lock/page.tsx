// The Team app's lock screen: the store's staff tiles and the PIN pad, the till's own (same PINs, lockouts and audit,
// through /api/team/session). A phone not paired goes to pairing.
import { redirect } from "next/navigation";
import { getPhone } from "@/server/auth";
import { sessionInfo } from "@/server/pos/session";
import { teamSession } from "@/server/team";
import { InstallSheet } from "@/components/ui/install-sheet";
import { TeamLock } from "./team-lock";

export const metadata = { title: "Sign in" };

export default async function TeamLockPage() {
  const device = await getPhone();
  if (!device) redirect("/team/pair");
  if (await teamSession()) redirect("/team");
  return (
    <>
      <TeamLock session={await sessionInfo(device, null)} />
      <InstallSheet app="team" />
    </>
  );
}
