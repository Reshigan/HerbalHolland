// The opening screen of the installed app: the lock-up on warm black, then the member by name. It carries on from the
// iOS startup image (the same Mark on the same black) and lifts by itself: CSS only (`.hh-splash` in globals.css), shown
// only in the home-screen app, and it never takes a tap. It sits in the club layout, so it plays when the app opens,
// not on every screen. Brand orange for every member: the gold stays on the Founding card.
import { Lockup } from "@/components/brand/logo";

export function MemberSplash({ firstName, line }: { firstName: string; line: string }) {
  return (
    <div className="hh-splash" aria-hidden>
      {/* The card's double hairline, drawn around the whole screen. */}
      <span className="hh-splash-frame absolute inset-3 rounded-[2rem] border border-brand-500/30" />
      <span className="hh-splash-frame absolute inset-[1.15rem] rounded-[1.6rem] border border-brand-500/15" />
      <Lockup spin className="hh-draw h-40 text-[1.35rem]" />
      <p className="mt-3 text-[0.7rem] font-medium tracking-wide text-brand-500">Dutch heritage. African soil.</p>
      <p className="hh-splash-name mt-10 font-display text-4xl font-bold tracking-tight text-white">Welcome, {firstName}</p>
      <p className="hh-splash-line mt-3 rounded-full border border-ink-700 px-4 py-1.5 text-sm text-ink-100">{line}</p>
    </div>
  );
}
