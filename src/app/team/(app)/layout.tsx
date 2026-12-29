// The signed-in Team app: who and where at the top (with Help and the lock), the screen, and a bottom tab bar within
// a thumb's reach. Every page under here calls requireTeam itself too (a layout doesn't guard its pages).
import Link from "next/link";
import { CircleHelp, Lock } from "lucide-react";
import { Mark } from "@/components/brand/logo";
import { AppTour } from "@/components/ui/app-tour";
import { InstallSheet } from "@/components/ui/install-sheet";
import { ServiceWorker } from "@/components/ui/service-worker";
import { requireTeam } from "@/server/team";
import { TEAM_TOUR } from "@/lib/team-help";
import { lockTeam } from "../actions";
import { TeamNav } from "./nav";

export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  const t = await requireTeam();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink-850 bg-ink-950 px-3 pt-[env(safe-area-inset-top)]">
        <Mark className="h-8 w-8 shrink-0 text-brand-500" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate font-display text-base font-semibold text-white">{t.store.name}</p>
          <p className="truncate text-xs text-ink-300">{t.user.name}</p>
        </div>
        <Link href="/team/help" aria-label="Help" className="flex h-11 w-11 items-center justify-center rounded-full text-ink-300 hover:bg-ink-850">
          <CircleHelp className="h-5 w-5" strokeWidth={1.9} aria-hidden />
        </Link>
        <form action={lockTeam}>
          <button className="flex h-11 w-11 items-center justify-center rounded-full text-ink-300 hover:bg-ink-850" aria-label="Lock: the next person signs in with their PIN" data-testid="team-lock">
            <Lock className="h-5 w-5" strokeWidth={1.9} aria-hidden />
          </button>
        </form>
      </header>
      <AppTour name="team" steps={TEAM_TOUR} />
      <InstallSheet app="team" />
      <ServiceWorker src="/team-sw.js" scope="/team" />
      <main id="main" className="mx-auto w-full max-w-xl flex-1 px-4 pb-28 pt-5">{children}</main>
      <TeamNav />
    </div>
  );
}
