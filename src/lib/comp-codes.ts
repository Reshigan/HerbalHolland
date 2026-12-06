// Complimentary override: an owner makes a one-time code on their phone; the till enters it to give the basket away.

export const COMP_CODE_MINUTES = 15;

/** Six random digits (leading zeros kept), from the platform's secure random source. */
export function newCompCode() {
  return String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0");
}

export const compExpiry = (now: Date) => new Date(now.getTime() + COMP_CODE_MINUTES * 60_000);

/** Why a basket can't be comped, or null. Medicines (s18A) are never given away; a comp is the whole basket, with no tender. */
export function compProblem(a: { offline: boolean; points: number; payments: number; lines: { noEarn?: boolean }[] }) {
  if (a.offline) return "A comp needs a connection: ring it up again online";
  if (a.points > 0 || a.payments > 0) return "A comp covers the whole basket: remove the payments and points first";
  if (a.lines.some((l) => l.noEarn)) return "Medicines and no-incentive products can't be comped (s18A): ring them up separately";
  return null;
}

/** The quote with every line given away: the full value moves into the discount, so the sale records what was comped. */
export function compQuote<L extends { totalCents: number; discountCents: number; vatCents: number }, Q extends { lines: L[]; subtotalCents: number; discountCents: number; totalCents: number; vatCents: number }>(q: Q): Q {
  return {
    ...q,
    lines: q.lines.map((l) => ({ ...l, discountCents: l.discountCents + l.totalCents, totalCents: 0, vatCents: 0 })),
    discountCents: q.subtotalCents,
    totalCents: 0,
    vatCents: 0,
  };
}
