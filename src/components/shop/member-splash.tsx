// The opening screen of the installed app: the lock-up on warm black, then the member by name. It carries on from the
// iOS startup image (the same Mark on the same black) and lifts by itself: CSS only (`.hh-splash` in globals.css), shown
// only in the home-screen app, and it never takes a tap. It sits in the club layout, so it plays when the app opens,
// not on every screen. Founding Members get the gold of their card; everyone else the brand orange.
import { Lockup } from "@/components/brand/logo";
import { cn } from "@/lib/cn";

export function MemberSplash({ firstName, line, founding = false }: { firstName: string; line: string; founding?: boolean }) {
  return (
    <div className="hh-splash" aria-hidden>
      {/* The card's double hairline, drawn around the whole screen. */}
      <span className={cn("hh-splash-frame absolute inset-3 rounded-[2rem] border", founding ? "border-gold-400/45" : "border-brand-500/30")} />
      <span className={cn("hh-splash-frame absolute inset-[1.15rem] rounded-[1.6rem] border", founding ? "border-gold-400/20" : "border-brand-500/15")} />
      <Lockup spin className={cn("hh-draw h-40 text-[1.35rem]", founding && "text-gold-400!")} />
      <p className={cn("mt-3 text-[0.7rem] font-medium tracking-wide", founding ? "text-gold-400" : "text-brand-500")}>Dutch heritage. African soil.</p>
      <p className="hh-splash-name mt-10 font-display text-4xl font-bold tracking-tight text-white">Welcome, {firstName}</p>
      <p className={cn("hh-splash-line mt-3 rounded-full border px-4 py-1.5 text-sm", founding ? "border-gold-400/50 text-gold-200" : "border-ink-700 text-ink-100")}>{line}</p>
    </div>
  );
}
