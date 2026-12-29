// Help in the Team app: how to do each thing, step by step, the tour again, and how to reach HQ.
import { Mail } from "lucide-react";
import { requireTeam } from "@/server/team";
import { getFranchisor } from "@/server/shop/context";
import { contactEmailOf } from "@/lib/contact";
import { buttonClass } from "@/components/ui/button";
import { TourButton } from "@/components/ui/app-tour";
import { TEAM_HELP } from "@/lib/team-help";

export const metadata = { title: "Help" };

export default async function TeamHelp() {
  const t = await requireTeam();
  const email = contactEmailOf(await getFranchisor());
  return (
    <>
      <h1 className="font-display text-2xl font-semibold text-white">Help</h1>
      <p className="mt-1 text-sm text-ink-300">Tap a question to see the steps.</p>
      <div className="mt-5 divide-y divide-ink-800 rounded-2xl border border-ink-800 bg-ink-900">
        {TEAM_HELP.map((h) => (
          <details key={h.q} className="group px-4">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 font-semibold text-white">
              {h.q}
              <span aria-hidden className="text-ink-300 group-open:rotate-45">+</span>
            </summary>
            <ol className="list-decimal space-y-2 pb-4 pl-5 text-sm text-ink-100">
              {h.a.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          </details>
        ))}
      </div>
      <div className="mt-6">
        <TourButton name="team" />
      </div>
      <section className="mt-10">
        <h2 className="font-display text-lg font-semibold text-white">Still stuck</h2>
        <p className="mt-1 text-sm text-ink-300">Ask your store manager first. For the app itself, write to HQ and say which store and what you were doing.</p>
        <a href={`mailto:${email}?subject=${encodeURIComponent(`Team app help: ${t.store.name}`)}`} className={buttonClass("primary", "lg", "mt-3 w-full")}>
          <Mail className="h-5 w-5" aria-hidden />
          Email {email}
        </a>
      </section>
    </>
  );
}
