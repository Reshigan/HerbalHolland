// The home page's fixed lists, kept out of the page so tests/shop-copy.test.ts can screen them (screenCopy and the
// voice rules) with the tier perks and the Learn guides. The landraces share their names with licensed medicines, so
// they carry origin and history only, never effects or flavour: the same words as herbalholland.com's About page.

/** Southern Africa's landraces, for the home page's heritage story. */
export const LANDRACES = [
  { name: "Durban Poison", origin: "Hills behind Durban, KwaZulu-Natal", note: "The one that travelled: its seeds left South Africa in the 1970s for the United States and Amsterdam's seed banks, and it became a global benchmark." },
  { name: "Swazi Gold", origin: "Eswatini highlands", note: "Traditionally dried in the sun on the mountain slopes, which gives it the golden colour in its name." },
  { name: "Malawi Gold", origin: "Salima, Malawi", note: "Famously patient: it can take around 120 days to flower, and was traditionally wrapped in maize leaves." },
  { name: "Mpondo Gold", origin: "Pondoland, Wild Coast", note: "From one of the country's oldest growing traditions. Some growers believe Durban Poison partly descends from Mpondo lines." },
] as const;

/**
 * "Shop by moment": each moment's name, product chip and line, by its key in the catalogue (the page adds the icon and
 * colour). The keys are the catalogue's and stay in the address (/shop?mood=calm); the words name an occasion, never
 * an effect, because these are CBD products and carry no health claims.
 */
export const MOODS: Record<string, { label: string; chip: string; line: string }> = {
  calm: { label: "Evening", chip: "For evenings", line: "Unhurried evenings at home" },
  focus: { label: "Workday", chip: "For workdays", line: "Part of a busy day's routine" },
  rest: { label: "Night", chip: "For nights", line: "The last hour before lights out" },
  recover: { label: "After training", chip: "For after training", line: "After the run, the ride or the gym" },
};
const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A moment's name ("Evening") and its chip ("For evenings"); a key with no entry here keeps its own word. */
export const momentLabel = (key: string) => MOODS[key]?.label ?? capFirst(key);
export const momentChip = (key: string) => MOODS[key]?.chip ?? `For ${key}`;
