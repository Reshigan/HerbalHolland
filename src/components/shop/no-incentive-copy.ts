// Adult-use wording for the classes that earn no points and take no discounts (HQ's `noIncentives` list).
// Medical mode keeps its own "Medicines" wording where it is used; this never says medicine, patient or prescriber.
import type { RegClass } from "@/lib/compliance";

const NAMES: Record<RegClass, string> = {
  THC: "cannabis products",
  CBD: "CBD supplements",
  CBD_FOOD: "CBD food and drink",
  CBD_TOPICAL: "CBD skin care",
  HEMP: "hemp products",
  SUPPLEMENT: "supplements",
  ACCESSORY: "accessories",
  APPAREL: "apparel",
  GROW: "grow products",
};

/** "CBD supplements", "CBD supplements and hemp products"…, or null when the list is empty. */
export function noIncentiveNames(classes: readonly RegClass[]): string | null {
  const names = [...new Set(classes)].map((c) => NAMES[c]);
  if (!names.length) return null;
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
