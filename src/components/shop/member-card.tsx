// The digital Rewards card: the artwork with the windmill at its centre in the card's own colour, the member's name
// and points along the bottom, and in the corner a small white tile with the member number as a QR for the till.
// Nothing may sit over or behind that QR: scanners need the clean white, so the tile sits above the sheen. The motion (foil sheen,
// points count-up, the burst of dots when points land) lives in client children; the card stays a server component.
import { Mark, Wordmark } from "@/components/brand/logo";
import { Scene } from "@/components/brand/scene";
import { QrCode } from "./qr";
import { CardSheen } from "./card-sheen";
import { CountUp } from "./motion";
import { foundingLabel } from "@/server/shop/launch-rules";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/cn";

/** Per tier: the photo under the card wash (public/club/tier-*.webp). */
const TIER_PHOTO = ["seed", "sprout", "bloom", "harvest"];

/** Per tier (SEED, SPROUT, BLOOM, HARVEST): the card wash, the tier pill, the ring and the thin accent line, each tier in its own colour. */
export const TIER_STYLE: Record<number, { card: string; chip: string; ring: string; line: string }> = {
  0: { card: "from-tier-seed via-tier-seed/40 to-ink-950", chip: "bg-tier-seed text-white", ring: "ring-tier-seed/70", line: "via-tier-seed" },
  1: { card: "from-tier-sprout via-tier-sprout/40 to-ink-950", chip: "bg-tier-sprout text-white", ring: "ring-tier-sprout/70", line: "via-tier-sprout" },
  2: { card: "from-tier-bloom via-tier-bloom/40 to-ink-950", chip: "bg-tier-bloom text-white", ring: "ring-tier-bloom/70", line: "via-tier-bloom" },
  3: { card: "from-tier-harvest via-tier-harvest/40 to-ink-950", chip: "bg-tier-harvest text-ink-950", ring: "ring-tier-harvest/70", line: "via-tier-harvest" },
};

/** The Founding Member card (the first 2,026 members): black with gold, whatever the tier; the tier pill keeps its colour. */
const FOUNDING = { card: "from-ink-900 via-ink-950 to-ink-950", ring: "ring-2 ring-gold-600", line: "via-gold-200" };

/** The windmill at the centre of the card: gold on the Founding card, a light tint of the tier's colour on the others. */
const TIER_MARK = ["seed", "sprout", "bloom", "harvest"].map((t) => `color-mix(in oklab, var(--color-tier-${t}) 45%, white)`);

/**
 * `founding` = Founding Member number; `firstYear` = on the list beyond the founding places; `floorUntil` = the date an
 * active tier floor holds the member's tier until. `countFrom` = where the balance counts up from (default: no count);
 * `earned` = points that just landed: a burst of dots rises from the card (the page passes it from `?earned=`).
 */
export function MemberCard({ name, memberNo, tierName, tierIndex, points, founding, firstYear = false, floorUntil, countFrom = points, earned = 0, className }: { name: string; memberNo: string; tierName: string; tierIndex: number; points: number; founding?: number | null; firstYear?: boolean; floorUntil?: Date | null; countFrom?: number; earned?: number; className?: string }) {
  const tier = TIER_STYLE[tierIndex] ?? TIER_STYLE[0];
  const s = founding ? { ...tier, ...FOUNDING } : tier;
  return (
    <div
      className={cn(!!founding && "hh-founding", "hh-card overflow-hidden rounded-[1.25rem] shadow-lift ring-1", s.ring, className)}
      role="group"
      aria-label={`${tierName} Rewards card for ${name}${founding ? `, Founding Member ${foundingLabel(founding)}` : ""}`}
    >
      {/* A bank card's proportion (1.586:1) when the content fits; a long name or a narrow column lets it grow. */}
      <div className={cn("relative isolate grid overflow-hidden bg-gradient-to-br", s.card)}>
        <span aria-hidden className="pointer-events-none aspect-[1.586/1] w-full [grid-area:1/1]" />
        <Scene src={founding ? "/club/founding" : `/club/tier-${TIER_PHOTO[tierIndex] ?? TIER_PHOTO[0]}`} eager widths={[640, 960]} sizes="(min-width: 640px) 28rem, 100vw" scrim={founding ? "bg-gradient-to-r from-ink-950/90 via-ink-950/55 to-ink-950/10" : "bg-gradient-to-r from-ink-950/85 via-ink-950/45 to-transparent"} />
        <span aria-hidden className={cn("pointer-events-none absolute inset-[6px] rounded-[0.9rem] ring-1", founding ? "ring-gold-800" : "ring-white/15")} />
        <span aria-hidden className={cn("pointer-events-none absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent to-transparent", s.line)} />
        <CardSheen />
        {earned > 0 && (
          <span aria-hidden className="hh-burst">
            {Array.from({ length: 12 }, (_, i) => (
              <i key={i} style={{ "--i": i } as React.CSSProperties} />
            ))}
          </span>
        )}
        {founding && <span aria-hidden className="pointer-events-none absolute inset-x-6 bottom-0 h-px bg-gradient-to-r from-transparent via-gold-400/80 to-transparent" />}
        <div className="flex min-w-0 flex-col gap-3 p-4 [grid-area:1/1] sm:p-5">
        {/* Top: who the card is for at the left and the tier at the right, on one row; between them the windmill, centred across the card and in the height above the member's lines. */}
        <div className="grid flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-3">
          <div className="menu-name text-base text-gold-200">{founding ? "Founding Member" : null}</div>
          <div className="flex flex-col items-center gap-1.5 self-center drop-shadow-[0_2px_6px_rgb(0_0_0/0.6)]" style={{ color: founding ? "var(--color-gold-400)" : TIER_MARK[tierIndex] ?? TIER_MARK[0] }}>
            <Mark className="h-14 w-14 sm:h-20 sm:w-20" />
            <Wordmark className="items-center text-[0.7rem]" />
          </div>
          <span className="flex flex-col items-end gap-1 text-right">
            <span className={cn("rounded-[3px] px-2 py-0.5 text-xs font-semibold", s.chip)}>{tierName}</span>
            {floorUntil && <span className="text-[0.66rem] font-medium leading-tight text-white/90 [text-shadow:0_1px_2px_rgb(0_0_0/0.8)]">{tierName} until {fmtDate(floorUntil)}</span>}
          </span>
        </div>
        {/* Bottom: the member's own lines, and the QR on plain white with nothing over it. */}
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-ink-300">
              {founding ? (
                <span className="text-gold-400">
                  Member <span className="tnum text-sm font-semibold text-gold-200 drop-shadow-[0_1px_0_rgb(0_0_0/0.8)]">{foundingLabel(founding)}</span>
                  <span className="text-ink-300"> of 2,026</span>
                </span>
              ) : firstYear ? (
                <span className="text-brand-200">First Year Member</span>
              ) : (
                "Rewards member"
              )}
            </div>
            <div className="menu-name mt-1 truncate text-2xl text-white">{name}</div>
            <div className="menu-price mt-1 text-xl text-white">
              <CountUp value={points} from={Math.max(0, countFrom)} /> pts
            </div>
            <div className="tnum mt-0.5 text-xs text-ink-200">{memberNo}</div>
          </div>
          <div className="relative z-10 shrink-0 rounded-md bg-white p-1">
            <QrCode value={memberNo} label={`Member number ${memberNo} as a QR code`} margin={2} className="w-24" />
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
