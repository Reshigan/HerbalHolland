import { screenCopy, type RegClass } from "./compliance";
import { normaliseSearch, stem, withinOneEdit } from "./pos-search";

/**
 * House rules for a stock item added by a store during its opening count. The till sends what the
 * person typed; checkNewItem tidies it to match the rest of the catalogue and says what is wrong.
 */
type Rule = { prefix: string; regClass: RegClass; costRate: number; words: string[]; units: string; usage: string[] };

const ADULTS = "Keep locked away. Adults 18+ only.";
const NO_DRIVING = "Do not drive or operate machinery after use.";
const SMOKE = ["Start with a little and see how you feel before having more.", NO_DRIVING, "Store sealed, cool and out of sunlight.", ADULTS];

export const CATEGORY_RULES: Record<string, Rule> = {
  accessories: { prefix: "ACC", regClass: "ACCESSORY", costRate: 0.6, units: "One size, Small, Pack of 10", words: ["paper", "papers", "grinder", "tray", "lighter", "ashtray", "filter", "filters", "tips", "cones", "bong", "pipe", "wick", "pouch", "jar", "scissors", "shears", "microscope", "bag", "bags"], usage: ["Wipe clean and keep dry between uses.", "Adults 18+ only."] },
  apparel: { prefix: "MRC", regClass: "APPAREL", costRate: 0.6, units: "One size, Medium, Large", words: ["shirt", "t-shirt", "tee", "hoodie", "cap", "beanie", "shorts", "socks", "strap", "jacket"], usage: ["Wash cold, inside out, with similar colours.", "Dry in the shade. Do not iron over the print."] },
  concentrates: { prefix: "CON", regClass: "THC", costRate: 0.6, units: "1g", words: ["badder", "batter", "budder", "crumble", "diamonds", "shatter", "wax", "rosin", "resin", "hash", "kief", "dab"], usage: ["Use a dab rig or a concentrate vaporiser.", "Start with a piece the size of a grain of rice. Concentrates are strong.", "Tools and surfaces get hot. Let them cool before touching them.", NO_DRIVING, "Keep sealed and cool.", ADULTS] },
  edibles: { prefix: "EDB", regClass: "THC", costRate: 0.6, units: "100mg, 200mg pack, Single", words: ["gummy", "gummies", "cookie", "cookies", "brownie", "chocolate", "fudge", "chew", "chews", "sweet", "sweets", "candy", "lollipop", "popcorn", "jelly", "belts", "edible"], usage: ["Start with one small portion and wait at least two hours before having more.", "Effects come on slowly and can last for many hours.", "Do not mix with alcohol.", NO_DRIVING, "Keep in the original pack, away from ordinary food.", ADULTS] },
  flower: { prefix: "FLW", regClass: "THC", costRate: 0.3, units: "Indoor 1g, Greenhouse 1g", words: ["flower", "bud", "buds", "indoor", "greenhouse"], usage: ["Grind just before use, then roll it or use a dry-herb vaporiser.", ...SMOKE] },
  grow: { prefix: "GRW", regClass: "GROW", costRate: 0.6, units: "500g, Pack, Pack of 3", words: ["nutrient", "nutrients", "seed", "seeds", "soil", "fertiliser", "fertilizer", "guano", "seaweed", "plugs", "pot", "pots", "compost", "led"], usage: ["Follow the amounts on the label. More is not better.", "Wear gloves and wash your hands after use.", "Store dry and sealed, away from food and pets."] },
  "pre-rolls": { prefix: "PRE", regClass: "THC", costRate: 0.3, units: "1 pre-roll", words: ["pre-roll", "preroll", "pre-rolls", "prerolls", "joint", "blunt"], usage: ["Light the twisted end evenly and draw gently.", ...SMOKE.slice(0, 2), "Put it out fully in an ashtray.", "Store sealed, cool and out of sunlight.", ADULTS] },
  vapes: { prefix: "VAP", regClass: "THC", costRate: 0.6, units: "1ml, Battery + cartridge", words: ["vape", "cartridge", "cart", "disposable", "battery", "510", "710"], usage: ["Take one short draw, then wait a few minutes before another.", NO_DRIVING, "Keep away from heat and direct sun. Recycle the battery, do not bin it.", ADULTS] },
  wellness: { prefix: "MED", regClass: "THC", costRate: 0.6, units: "Bottle", words: ["oil", "drops", "tincture", "cbd", "capsule", "capsules", "balm", "salve", "ashwagandha"], usage: ["Shake well. Place the drops under the tongue and hold before swallowing.", "Start with the smallest amount on the label and wait two hours before having more.", NO_DRIVING, "Store upright, cool and dark.", ADULTS] },
};

const BATTERY_USAGE = ["Charge fully before first use.", "Keep away from heat and water.", "Recycle the battery, do not bin it.", "Adults 18+ only."];

const ACRONYMS = new Set(["RQS", "CBD", "THC", "LED", "USB", "XL", "XXL", "OG", "BD", "CBN", "CBG"]);
const SMALL = new Set(["and", "with", "of", "for", "the", "in", "to"]);
const clean = (s: string) => s.normalize("NFKC").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

function titleWord(w: string, i: number): string {
  const up = w.toUpperCase();
  if (ACRONYMS.has(up)) return up;
  if (i > 0 && SMALL.has(w.toLowerCase())) return w.toLowerCase();
  // Keep a brand's own capitals (iCanGrow), but not SHOUTING.
  if (/[a-z]/.test(w) && /[A-Z]/.test(w.slice(1)) && !w.includes("-")) return w;
  return w.toLowerCase().replace(/(^|[-/(&])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

export function tidyName(raw: string, category?: string): string {
  let s = clean(raw).replace(/[.,;:]+$/, "");
  s = s.split(" ").map(titleWord).join(" ").replace(/\bT-?Shirt\b/gi, "T-Shirt");
  if (category === "pre-rolls") s = `${s.replace(/\s*\b(pre[\s-]?rolls?|joints?)\b\s*/gi, " ").trim()} Pre-roll`.trim();
  return s;
}

export function tidyVariant(raw: string, category?: string): string {
  if (category === "pre-rolls" && /^(1|one|single)?\s*(pre[\s-]?roll)?$/i.test(clean(raw))) return "1 pre-roll";
  const s = clean(raw)
    .replace(/(\d)\s*(milligrams?|mgs?)\b/gi, "$1mg")
    .replace(/(\d)\s*(kilograms?|kgs?)\b/gi, "$1kg")
    .replace(/(\d)\s*(millilit(?:re|er)s?|mls?)\b/gi, "$1ml")
    .replace(/(\d)\s*(grams?|gr|g)\b/gi, "$1g")
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Grams of flower the daily limit counts. Only flower and pre-rolls carry a weight in our catalogue. */
export function gramsOf(variant: string, category: string): number | null {
  if (category === "pre-rolls") return Number(/^(\d+)/.exec(variant)?.[1] ?? 1);
  if (category !== "flower") return null;
  const m = /(\d+(?:\.\d+)?)g\b/.exec(variant);
  return m ? Number(m[1]) : null;
}

const skuPart = (s: string) => s.normalize("NFKD").toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export function skuFor(name: string, variant: string, category: string, taken: ReadonlySet<string>): string {
  const tail = category === "pre-rolls" ? skuPart(variant).replace(/-PRE-ROLLS?$/, "") : skuPart(variant).slice(0, 14);
  const base = skuPart(category === "pre-rolls" ? name.replace(/ Pre-roll$/, "") : name);
  const make = (end: string) => {
    const head = `${CATEGORY_RULES[category].prefix}-`;
    return `${head}${base.slice(0, 32 - head.length - end.length - 1).replace(/-+$/, "")}-${end}`;
  };
  let sku = make(tail);
  for (let n = 2; taken.has(sku); n++) sku = make(`${tail.slice(0, 11)}-${n}`);
  return sku;
}

const isBattery = (name: string, category: string) => category === "vapes" && /\bbatter(y|ies)\b|\bcharger\b/i.test(name) && !/cartridge|cart\b|disposable/i.test(name);

export const classFor = (name: string, category: string): RegClass => (isBattery(name, category) ? "ACCESSORY" : CATEGORY_RULES[category].regClass);
/** Papers, pipes, vapes and the like, which the Tobacco Bill covers. */
export const tobaccoRelatedFor = (name: string, category: string): boolean =>
  category === "vapes" || (category === "accessories" && /\b(papers?|cones?|tips|filters?|bongs?|pipes?|blunts?|wraps?|rigs?)\b/i.test(name));
export const usageFor = (name: string, category: string): string[] => (isBattery(name, category) ? BATTERY_USAGE : CATEGORY_RULES[category].usage);

/** Plain opening copy made from what we know. HQ improves it later. */
export function draftDescription(name: string, variant: string, category: string): string {
  if (isBattery(name, category)) return `${name}. A rechargeable vape battery, sold as ${variant}. It contains no cannabis.`;
  const what: Record<string, string> = {
    accessories: "A smoking accessory",
    apparel: "Clothing and merchandise",
    concentrates: "A strong THC concentrate for experienced adults",
    edibles: "A THC edible for adults",
    flower: "Cannabis flower for adults",
    grow: "A growing supply for home gardeners",
    "pre-rolls": "Cannabis flower, rolled and ready to smoke",
    vapes: "A THC vape for adults",
    wellness: "THC oil for adults",
  };
  return `${name}. ${what[category]}, sold as ${variant}.`;
}

export type KnownItem = { productId: string; variantId: string; name: string; variant: string; category: string; priceCents: number; productStatus: string; active: boolean };
export type NewItemInput = { name: string; variant: string; category: string; priceCents: number };
export type NewItemCheck = {
  name: string;
  variant: string;
  sku: string;
  errors: string[];
  warnings: string[];
  /** Listed already, possibly under slightly different spelling. */
  similar: { variantId: string; label: string }[];
  exact: KnownItem | null;
  /** Same product, new size: the size is added to it. */
  sameProduct: KnownItem | null;
};

// Words in strain names the stores commonly carry, so a slip in one ("Deisel", "Gelatto") is caught before the item is
// saved. ponytail: a fixed list; words the catalogue already uses are added to it at check time.
const STRAIN_WORDS =
  "afghan amnesia animal banana berry biscuit black blockberry blueberry bruce bubba buddha butter candy cheese cherry chocolate cookies cream critical diesel dream durban forbidden frosting fruit garlic gelato glue gorilla grape granddaddy guava haze headband herer honey jack kush lemon lemonade lions mango marker mimosa mints mulberry northern octane orange papaya passion payton permanent pineapple poison pride punch purple rainbow runtz scented sherbet skunk skywalker sorbet sour strawberry sunset super swazi tangie trainwreck tropical wedding white widow zkittlez zushi".split(" ");

const key = (s: string) => normaliseSearch(s).split(" ").filter(Boolean).map(stem).sort().join(" ");
const rand = (c: number) => `R${(c / 100).toFixed(2)}`;

export function checkNewItem(input: NewItemInput, known: KnownItem[], takenSkus: ReadonlySet<string>, categoryNames: Record<string, string> = {}): NewItemCheck {
  const { category, priceCents } = input;
  const errors: string[] = [];
  const warnings: string[] = [];
  const rule = CATEGORY_RULES[category];
  const label = (c: string) => categoryNames[c] ?? c;
  const name = tidyName(input.name, category);
  const variant = tidyVariant(input.variant, category);
  if (!rule) return { name, variant, sku: "", errors: ["Choose a category from the list"], warnings, similar: [], exact: null, sameProduct: null };

  if (name.replace(/ ?Pre-roll$/, "").length < 3 || !/[a-z]{2}/i.test(name)) errors.push("Type the full product name");
  if (name.length > 60) errors.push("Shorten the name to 60 characters or fewer");
  if (/[^\p{L}\p{N} '&+\-/().%]/u.test(name)) errors.push("Use only letters, numbers and simple punctuation in the name");
  if (/([a-z])\1{3,}/i.test(name)) errors.push("Check the name: a letter repeats too many times");
  if (!variant) errors.push(`Type the size, for example ${rule.units}`);
  if (variant.length > 30) errors.push("Shorten the size to 30 characters or fewer");
  if (category === "flower" && !gramsOf(variant, category)) errors.push("Flower needs a weight, for example Indoor 1g");
  if (category === "flower" && variant && !/indoor|greenhouse|outdoor/i.test(variant)) warnings.push("Other flower says Indoor or Greenhouse in the size");
  if (["concentrates", "edibles"].includes(category) && variant && !/\d|single|pack/i.test(variant)) warnings.push(`Sizes here usually look like ${rule.units}`);
  if (category === "wellness" && !/\bthc\b/i.test(name)) errors.push("Ask HQ to load CBD and herbal products: their label facts must be checked first");
  if (category !== "wellness" && /\bcbd\b/i.test(name)) errors.push("Ask HQ to load CBD products: their label facts must be checked first");
  if (/\b(pain|relief|medic\w*|therap\w*|sleep aid)\b/i.test(name)) errors.push("Take medical words out of the name, or ask HQ to load this product");
  for (const hit of screenCopy(name)) errors.push(`“${hit.term}” is not allowed in a name: ${hit.reason}`);

  // Category: the words in the name against the words each category uses.
  const words = normaliseSearch(name).split(" ").filter(Boolean);
  const raw = name.toLowerCase().split(" ");
  const hits = (c: string) => CATEGORY_RULES[c].words.filter((w) => raw.includes(w) || words.includes(w)).length;
  const best = Object.keys(CATEGORY_RULES).sort((a, b) => hits(b) - hits(a))[0];
  if (hits(best) > hits(category)) warnings.push(`This sounds like ${label(best)}, not ${label(category)}`);

  // Spelling: a word one letter away from a word the catalogue already uses.
  // or a strain name uses. On flower and pre-rolls, where the name is a strain, any other new word is read back to check.
  const vocabulary = new Set([...known.flatMap((k) => k.name.toLowerCase().split(/[^a-z]+/)), ...STRAIN_WORDS].filter((w) => w.length >= 5));
  for (const w of name.toLowerCase().split(/[^a-z]+/)) {
    if (w.length < 5 || vocabulary.has(w)) continue;
    const near = [...vocabulary].find((v) => withinOneEdit(v, w) && stem(v) !== stem(w));
    if (near) warnings.push(`Did you mean “${near}” instead of “${w}”?`);
    else if (["flower", "pre-rolls"].includes(category)) warnings.push(`Check the spelling of “${w}”: it is a new word for us`);
  }

  const inCategory = known.filter((k) => k.category === category && k.priceCents > 0).map((k) => k.priceCents);
  if (!Number.isInteger(priceCents) || priceCents <= 0) errors.push("Type the selling price including VAT");
  else if (inCategory.length >= 3) {
    const [low, high] = [Math.min(...inCategory), Math.max(...inCategory)];
    if (priceCents * 4 < low || priceCents > high * 4) warnings.push(`Check the price: ${label(category)} sell for ${rand(low)} to ${rand(high)}`);
  }

  const nameKey = key(name);
  const variantKey = key(variant);
  const same = known.filter((k) => key(k.name) === nameKey);
  const exact = same.find((k) => key(k.variant) === variantKey) ?? null;
  const sameProduct = exact ? null : (same.find((k) => k.category === category) ?? null);
  if (!exact && !sameProduct && same.length) errors.push(`${same[0].name} is already listed under ${label(same[0].category)}`);
  const tokens = nameKey.split(" ");
  const similar = known
    .filter((k) => k !== exact)
    .filter((k) => {
      const other = key(k.name).split(" ");
      const shared = tokens.filter((t) => other.some((o) => o === t || (t.length >= 4 && withinOneEdit(o, t)))).length;
      return shared / Math.max(tokens.length, other.length) >= 0.66;
    })
    .slice(0, 5)
    .map((k) => ({ variantId: k.variantId, label: `${k.name}, ${k.variant}` }));

  return { name: sameProduct?.name ?? name, variant, sku: skuFor(sameProduct?.name ?? name, variant, category, takenSkus), errors, warnings, similar, exact, sameProduct };
}
