// The month's wholesale sales against target: on the trade overview and at the top of the targets page.
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Meter } from "@/components/ui/stat";
import { zarWhole } from "@/lib/money";
import { fmtMonth } from "@/lib/format";
import { targetPace, type Pace } from "@/lib/trade-targets";
import type { ChannelMonth } from "@/server/trade/targets";

/** Whole rands: targets are round figures, and cents only add noise next to them. */
export const rand = (cents: number) => zarWhole(Math.round(cents / 100) * 100);
export const monthName = (month: string) => fmtMonth(`${month}-15T12:00:00Z`);

export function PaceBadge({ state }: { state: Pace["state"] }) {
  if (state === "none") return null;
  const [tone, label] = ({ reached: ["green", "Target reached"], ahead: ["green", "On track"], behind: ["amber", "Behind"], missed: ["red", "Target missed"] } as const)[state];
  return <Badge tone={tone} dot>{label}</Badge>;
}

export function PaceCard({ m, started = true, action, className }: { m: ChannelMonth; started?: boolean; action?: React.ReactNode; className?: string }) {
  const p = targetPace(m.salesCents, m.target.salesCents, m.month);
  return (
    <Card className={className}>
      <CardBody>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium text-ink-600">Wholesale sales, {monthName(m.month)}</h2>
            <p className="tnum mt-1 font-display text-3xl font-semibold text-ink-950">
              {rand(m.salesCents)}
              {p.pct != null && <span className="ml-2 font-sans text-base font-normal text-ink-500">of {rand(m.target.salesCents)} ({p.pct}%)</span>}
            </p>
          </div>
          <div className="flex items-center gap-3">{started && <PaceBadge state={p.state} />}{action}</div>
        </div>
        {p.pct != null && <Meter className="mt-4" label={`Wholesale sales against target, ${monthName(m.month)}`} value={m.salesCents} max={m.target.salesCents} tone={p.state === "behind" ? "amber" : p.state === "missed" ? "red" : p.state === "reached" ? "green" : "orange"} />}
        <p className="tnum mt-3 text-sm text-ink-600">
          {p.state === "none"
            ? `No sales target for ${monthName(m.month)}.`
            : p.state === "reached"
              ? `${rand(m.salesCents - m.target.salesCents)} over the target.`
              : p.state === "missed"
                ? `${rand(p.leftCents)} short of the target.`
                : `${started ? `${rand(p.dueCents)} due by the end of today. ` : ""}${rand(p.leftCents)} to go: ${rand(p.perDayCents)} a day for ${p.daysLeft} ${p.daysLeft === 1 ? "day" : "days"}.`}
        </p>
      </CardBody>
    </Card>
  );
}
