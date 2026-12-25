// "How you get it, and if it isn't right": delivery ways, fees and estimates from the settings, and the returns
// rules (@/lib/returns) in one glance, with the doors to the full policies.
import Link from "next/link";
import { NO_COOLING_OFF_CLASSES, RETURN_WINDOWS, SEALED_CLASSES } from "@/lib/returns";
import { MADE_TO_ORDER_LEAD } from "@/lib/merch";
import { zar } from "@/lib/money";
import type { RegClass } from "@/lib/compliance";
import { Fold } from "./ui";

export type DeliveryFacts = {
  regClass: RegClass;
  licensed: boolean;
  medical: boolean; // THC mode: dispenser and medicine wording is for medical mode only
  payInStore: boolean; // online payment is off: collect in store, pay at the counter, no delivery
  made: boolean;
  canCollect: boolean;
  canShip: boolean;
  sameDay: { store: string; feeCents: number; cutoffHour: number } | null;
  courier: { feeCents: number; freeOverCents: number; merchCents: number; estimate: string; note: string };
};

export function DeliveryReturns({ f, className }: { f: DeliveryFacts; className?: string }) {
  const sealed = SEALED_CLASSES.includes(f.regClass);
  const noCoolingOff = NO_COOLING_OFF_CLASSES.includes(f.regClass);
  const rows: { title: string; sub: string }[] = [];
  if (f.canCollect) rows.push({ title: "Click & collect · free", sub: f.licensed ? (f.medical ? "Handed over by an authorised dispenser after an ID check" : "We check your ID (18+) and the daily limit when you collect") : f.payInStore ? "Usually ready within 2 hours, during store hours. Pay when you collect" : "Usually ready within 2 hours, during store hours" });
  if (f.sameDay && f.canShip) rows.push({ title: `Same-day from ${f.sameDay.store} · ${zar(f.sameDay.feeCents)}`, sub: `Order by ${f.sameDay.cutoffHour}:00 · free for Bloom and Harvest members` });
  if (f.canShip)
    rows.push(
      f.made
        ? { title: `Made to order · courier ${zar(f.courier.merchCents)}`, sub: `Made for you and delivered in ${MADE_TO_ORDER_LEAD}` }
        : { title: `Courier · ${zar(f.courier.feeCents)}, free over ${zar(f.courier.freeOverCents)}`, sub: `Arrives ${f.courier.estimate} · ${f.courier.note}` },
    );
  if (f.canCollect || f.canShip) rows.push({ title: "Adults 18+", sub: f.canShip ? "ID checked on collection and on delivery" : "ID checked when you collect" });
  rows.push({
    title: noCoolingOff ? "Returns: faulty or not as described" : `Returns: ${RETURN_WINDOWS.coolingOffDays} days to change your mind`,
    sub: noCoolingOff
      ? f.medical
        ? `Medicines can't be returned once dispensed unless there's something wrong with them: ${RETURN_WINDOWS.defectMonths} months under the CPA.`
        : `Licensed products can't be returned once collected unless there's something wrong with them: ${RETURN_WINDOWS.defectMonths} months under the CPA.`
      : `${sealed ? "Unopened and sealed, " : ""}from delivery or collection, and ${RETURN_WINDOWS.defectMonths} months if it's faulty or not as described.`,
  });
  return (
    <Fold className={className} title={<h2 className="menu-name text-xl text-ink-100">{f.canShip ? "Delivery & returns" : "Collection & returns"}</h2>}>
      <ul className="divide-y divide-ink-700 border-y border-ink-700">
        {rows.map((r) => (
          <li key={r.title} className="py-3 text-sm">
            <span className="block font-semibold text-ink-100">{r.title}</span>
            <span className="block text-ink-300">{r.sub}</span>
          </li>
        ))}
      </ul>
      <p className="text-sm text-ink-300">
        <Link href="/legal/delivery" className="inline-flex min-h-11 items-center underline hover:text-ink-100">
          Delivery policy
        </Link>
        {" · "}
        <Link href="/legal/returns" className="inline-flex min-h-11 items-center underline hover:text-ink-100">
          Returns &amp; refunds
        </Link>
      </p>
    </Fold>
  );
}
