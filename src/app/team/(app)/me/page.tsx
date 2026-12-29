// Me: notifications on this phone and which kinds, installing the app, help, locking, and (managers) unpairing the phone.
import Link from "next/link";
import { CircleHelp, Download, Lock } from "lucide-react";
import { db } from "@/server/db";
import { staffVapidKey } from "@/server/staff-push";
import { requireTeam } from "@/server/team";
import { InstallPrompt } from "@/components/ui/install-prompt";
import { buttonClass } from "@/components/ui/button";
import { notifyOff } from "@/lib/team";
import { lockTeam } from "../../actions";
import { TeamPush } from "./push";
import { NotifyToggles } from "./toggles";
import { Unpair } from "./unpair";

export const metadata = { title: "Me" };
export const dynamic = "force-dynamic";

const ROLE: Record<string, string> = { MANAGER: "Store manager", OWNER: "Owner", BUDTENDER: "Member advisor" };

export default async function TeamMe() {
  const t = await requireTeam();
  const [me, subs] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: t.user.id }, select: { notify: true } }),
    db.staffPushSubscription.findMany({ where: { userId: t.user.id, app: "TEAM" }, select: { endpoint: true } }),
  ]);
  return (
    <>
      <h1 className="font-display text-2xl font-semibold text-white">{t.user.name}</h1>
      <p className="mt-1 text-sm text-ink-300">{ROLE[t.user.role] ?? t.user.role} · {t.store.name} · {t.device.name}</p>

      <section className="mt-6" aria-labelledby="h-notify">
        <h2 id="h-notify" className="font-display text-lg font-semibold text-white">Notifications</h2>
        <div className="mt-2 rounded-2xl border border-ink-800 bg-ink-900 p-4">
          <TeamPush vapidKey={staffVapidKey()} mine={subs.map((s) => s.endpoint)} />
        </div>
        <p className="mt-4 text-sm text-ink-300">Choose what you hear about:</p>
        <div className="mt-2">
          <NotifyToggles off={notifyOff(me.notify)} />
        </div>
      </section>

      <section className="mt-8" aria-labelledby="h-app">
        <h2 id="h-app" className="font-display text-lg font-semibold text-white">The app</h2>
        <InstallPrompt app="team" className="mt-2" />
        <a href="/apps/hh-team.apk" className={buttonClass("outline-dark", "lg", "mt-3 w-full")}>
          <Download className="h-5 w-5" aria-hidden /> Android app (APK)
        </a>
        <p className="mt-2 text-xs text-ink-300">On an iPhone: open this page in Safari, tap Share, then Add to Home Screen.</p>
        <Link href="/team/help" className={buttonClass("outline-dark", "lg", "mt-3 w-full")}>
          <CircleHelp className="h-5 w-5" aria-hidden /> Help
        </Link>
        <form action={lockTeam}>
          <button className={buttonClass("outline-dark", "lg", "mt-3 w-full")}>
            <Lock className="h-5 w-5" aria-hidden /> Lock the phone
          </button>
        </form>
      </section>

      {t.manager && (
        <section className="mt-8" aria-labelledby="h-unpair">
          <h2 id="h-unpair" className="font-display text-lg font-semibold text-white">This phone</h2>
          <p className="mt-1 text-sm text-ink-300">Unpair it when it leaves the store. Anyone using it then needs a manager to pair it again.</p>
          <Unpair />
        </section>
      )}
    </>
  );
}
