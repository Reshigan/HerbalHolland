// A customer who buys at the till without joining: a name, and a phone number if they give one. Kept on the sale only:
// no member record, no points, no marketing.
import { normalisePhone } from "./sa";

export type Guest = { name: string; phone: string | null };
export const GUEST_NAME_MAX = 80;

/** A mobile as +27…, any other number (landline, foreign) as its digits; null when it isn't a phone number. */
export function guestPhone(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, "");
  return normalisePhone(raw) ?? (/^\+?\d{9,15}$/.test(digits) ? digits : null);
}

/** What the till typed, checked: the guest, or what to fix. */
export function readGuest(name: string, phone: string): { guest: Guest } | { nameError?: string; phoneError?: string } {
  const n = name.trim().replace(/\s+/g, " ");
  const p = phone.trim() ? guestPhone(phone) : null;
  const nameError = n.length < 2 ? "Enter their name" : n.length > GUEST_NAME_MAX ? `Keep it under ${GUEST_NAME_MAX} characters` : undefined;
  const phoneError = phone.trim() && !p ? "Check the number, or leave it empty" : undefined;
  return nameError || phoneError ? { nameError, phoneError } : { guest: { name: n, phone: p } };
}
