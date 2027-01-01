import { extendTailwindMerge } from "tailwind-merge";

// Later classes win over conflicting earlier ones (`cn("max-w-7xl", "max-w-3xl")` → "max-w-3xl"), so a component's
// className can override its defaults. Our own shadow tokens (globals.css @theme) are shadows, not shadow colours.
const merge = extendTailwindMerge({ extend: { theme: { shadow: ["card", "lift", "glow"] } } });

/** Joins class names, skipping falsy values; conflicting Tailwind utilities resolve to the last one. */
export const cn = (...xs: (string | false | null | undefined)[]) => merge(xs.filter(Boolean).join(" "));

/** For a username or password box: stops a tablet keyboard capitalising or correcting it, also once "Show password" is ticked. */
export const exactText = (autoComplete?: string) => (/username|password/.test(autoComplete ?? "") ? { autoCapitalize: "none", autoCorrect: "off", spellCheck: false } : undefined);

/**
 * What a whole-number box keeps of what was typed. A point or comma stays, so "1.5" is refused as not whole where the
 * number is read: dropping it turned 1.5 into 15.
 */
export const typedQty = (s: string, max: number) => s.replace(/[^\d.,]/g, "").slice(0, max);
