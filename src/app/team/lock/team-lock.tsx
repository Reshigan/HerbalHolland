"use client";
import { useRouter } from "next/navigation";
import { LockScreen } from "@/components/pos/lock-screen";
import type { SessionInfo, StaffTile } from "@/server/pos/types";

/** PIN sign-in on a staff phone: the till's lock screen, then into the app. */
export function TeamLock({ session }: { session: SessionInfo }) {
  const router = useRouter();
  const unlock = async (staff: StaffTile, pin: string) => {
    try {
      const r = await fetch("/api/team/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ userId: staff.id, pin }) });
      if (!r.ok) return ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "That didn't work. Try again";
      router.replace("/team");
      router.refresh();
      return null;
    } catch {
      return "No connection. The app needs the internet to sign in";
    }
  };
  return <LockScreen session={session} online queued={0} app="team" onUnlock={unlock} />;
}
