import { parseRand } from "@/lib/money";
import { dayKey } from "@/lib/format";

/** One line of a supplier delivery as typed on the receive screen. */
export type DeliveryLineIn = { variantId: string; qty: string; cost: string; batch?: string; expires?: string };
export type DeliveryLine = { variantId: string; qty: number; unitCostCents: number; batch: string; expiresAt: Date | null };

const MAX_LINES = 80;
const slug = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "").slice(0, 10);

/** The batch code a line gets when none was typed: stable for the same supplier, reference and line, so a retry reuses it. */
export const autoBatchCode = (supplier: string, ref: string, i: number) => `${slug(supplier) || "SUP"}-${slug(ref) || "REF"}-${i + 1}`;

/**
 * Checks a supplier delivery before anything is written: supplier and reference present, every line has an item,
 * a whole quantity of at least 1, a cost ex-VAT, a sane batch code and an optional expiry date, today or later. The lot
 * sells through the day printed on it: its expiry is the end of that day in South Africa.
 */
export function checkDelivery(
  a: { supplier: string; ref: string; lines: DeliveryLineIn[] },
  today = dayKey(new Date()),
): { lines: DeliveryLine[] } | { error: string; field?: string } {
  const supplier = a.supplier.trim();
  const ref = a.ref.trim();
  if (!supplier) return { error: "Who delivered it? Type the supplier's name", field: "supplier" };
  if (!ref) return { error: "Type the delivery note or invoice number", field: "ref" };
  if (!a.lines.length) return { error: "Add at least one item", field: "lines" };
  if (a.lines.length > MAX_LINES) return { error: `At most ${MAX_LINES} items per delivery: split it in two`, field: "lines" };
  const out: DeliveryLine[] = [];
  const seen = new Set<string>();
  for (const [i, l] of a.lines.entries()) {
    const n = `Line ${i + 1}`;
    if (!l.variantId) return { error: `${n}: choose the item`, field: "lines" };
    if (!/^\d+$/.test(l.qty.trim()) || Number(l.qty) < 1 || Number(l.qty) > 100_000) return { error: `${n}: quantity must be a whole number from 1`, field: "lines" };
    const cents = parseRand(l.cost);
    if (cents == null || cents < 0) return { error: `${n}: type the cost per unit ex-VAT, e.g. 85.50`, field: "lines" };
    const batch = (l.batch ?? "").trim().toUpperCase() || autoBatchCode(supplier, ref, i);
    if (!/^[A-Z0-9][A-Z0-9._/-]{1,39}$/.test(batch)) return { error: `${n}: batch code can use letters, numbers, dot, dash and slash (2–40)`, field: "lines" };
    const key = `${l.variantId}|${batch}`;
    if (seen.has(key)) return { error: `${n}: same item and batch twice: add the quantities together`, field: "lines" };
    seen.add(key);
    let expiresAt: Date | null = null;
    if (l.expires?.trim()) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(l.expires.trim())) return { error: `${n}: expiry must be a date`, field: "lines" };
      expiresAt = new Date(`${l.expires.trim()}T23:59:59+02:00`);
      if (Number.isNaN(expiresAt.getTime())) return { error: `${n}: expiry must be a date`, field: "lines" };
      if (l.expires.trim() < today) return { error: `${n}: that expiry date has passed, and expired stock can't be received`, field: "lines" };
    }
    out.push({ variantId: l.variantId, qty: Number(l.qty), unitCostCents: cents, batch, expiresAt });
  }
  return { lines: out };
}

/** Reads the form's JSON lines field; anything malformed is treated as no lines. */
export function parseLines(raw: string): DeliveryLineIn[] {
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.map((l) => ({ variantId: String(l?.variantId ?? ""), qty: String(l?.qty ?? ""), cost: String(l?.cost ?? ""), batch: String(l?.batch ?? ""), expires: String(l?.expires ?? "") }));
  } catch {
    return [];
  }
}
