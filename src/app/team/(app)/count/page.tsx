// Count: the store's open stock take on the phone. Counts save through the back office's own code (recordCounts), and a
// blind count never shows what the system expects. Starting and approving a stock take stay in the back office.
import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { openTake, requireTeam } from "@/server/team";
import { fmtDay } from "@/lib/format";
import { count } from "@/lib/team";
import { CountSheet } from "./sheet";

export const metadata = { title: "Count" };
export const dynamic = "force-dynamic";

export default async function TeamCount({ searchParams }: { searchParams: Promise<{ take?: string }> }) {
  const t = await requireTeam();
  const take = await openTake(t.store.id, (await searchParams).take);
  if (!take)
    return (
      <>
        <h1 className="font-display text-2xl font-semibold text-white">Count</h1>
        <div className="mt-6 rounded-2xl border border-dashed border-ink-700 p-6 text-center">
          <ClipboardList className="mx-auto h-8 w-8 text-ink-300" strokeWidth={1.9} aria-hidden />
          <p className="mt-2 font-semibold text-white">No stock take open</p>
          <p className="mt-1 text-sm text-ink-300">When your manager starts one in the back office, it shows here and you can count on this phone.</p>
        </div>
      </>
    );
  const done = take.lines.filter((l) => l.counted != null).length;
  return (
    <>
      <h1 className="font-display text-2xl font-semibold text-white">{take.number}</h1>
      <p className="mt-1 text-sm text-ink-300">
        {take.scope === "FULL" ? "Whole store" : "Cycle count"} · started {fmtDay(take.createdAt)} · {done} of {count(take.lines.length, "line")} counted
      </p>
      {take.blind && <p className="mt-3 rounded-2xl border border-ink-800 bg-ink-900 px-4 py-3 text-sm text-ink-100">Blind count: count what is on the shelf. The system&apos;s numbers stay hidden until your manager approves it.</p>}
      {take.others.length > 0 && (
        <nav aria-label="Other open stock takes" className="mt-3 flex flex-wrap gap-2">
          {take.others.map((o) => (
            <Link key={o.id} href={`/team/count?take=${o.id}`} className="inline-flex min-h-11 items-center rounded-full border border-ink-700 px-4 text-sm font-semibold text-ink-100 hover:border-brand-500">
              {o.number} · {o.scope === "FULL" ? "whole store" : "cycle count"}
            </Link>
          ))}
        </nav>
      )}
      <CountSheet key={take.id} takeId={take.id} lines={take.lines} />
    </>
  );
}
