// Learn: editorial articles. Metadata lives here (home teaser, index, sitemap);
// bodies are React components in ./bodies.tsx.
//
// Dates are set by hand (YYYY-MM-DD): `published` when the guide first went live, `updated` whenever its copy changes.
// They are shown on the page and go into the Article schema, so keep them honest: the build refuses an `updated`
// earlier than `published` or later than today (assertArticleDates below).
//
// The weekly queue (./weekly.tsx) carries future `published` dates. Nothing shows an article before its date, so one
// goes live each Monday with no deploy: read the list through liveArticles(), never ARTICLES, on anything a member sees.
import { dayKey } from "@/lib/format";
import { assertArticleDates } from "@/lib/seo";
import { WEEKLY } from "./weekly";

export type ArticleMeta = {
  /** The canonical URL is /learn/<slug>; anything in `aliases` redirects there permanently. */
  slug: string;
  aliases?: string[];
  title: string;
  dek: string;
  kicker: string;
  minutes: number;
  published: string;
  updated: string;
  /** A studio render under /catalogue, without the extension, e.g. "products/windmill-tote". Each article has its own. */
  image: string;
};

const GUIDES: ArticleMeta[] = [
  {
    slug: "heritage-landraces",
    aliases: ["heritage-landraces-story"],
    kicker: "Heritage",
    title: "Heritage landraces & the people who grow them",
    dek: "Durban Poison, Swazi Gold, Malawi Gold and the Wild Coast's own: where Southern Africa's landraces come from, and the growers who kept their seed.",
    minutes: 2,
    published: "2026-09-28",
    updated: "2026-12-23",
    image: "products/heritage-seed-pack",
  },
  {
    slug: "reading-lab-results",
    aliases: ["coa-lab-results"],
    kicker: "Quality",
    title: "How to read a lab result",
    dek: "A certificate of analysis covers one batch of a product. Here's what the numbers on it tell you, and what a PASS really means.",
    minutes: 5,
    published: "2026-09-28",
    updated: "2026-09-28",
    image: "products/durban-poison",
  },
  {
    slug: "cbd-schedule-0",
    aliases: ["cbd-schedule-zero"],
    kicker: "The law, plainly",
    title: "CBD & Schedule 0, explained",
    dek: "Why every CBD product shows milligrams per pack and per day, and why we only ever make a handful of modest claims.",
    minutes: 4,
    published: "2026-09-28",
    updated: "2026-09-28",
    image: "products/calm-cbd-oil-600",
  },
  {
    slug: "section-21",
    aliases: ["section-twenty-one"],
    kicker: "Patients",
    title: "Registered patients & Section 21",
    dek: "How a doctor-led SAHPRA authorisation works, what we record (and what we deliberately don't), and how collection works in store.",
    minutes: 5,
    published: "2026-09-28",
    updated: "2026-10-07",
    image: "categories/wellness",
  },
  {
    slug: "responsible-use",
    aliases: ["responsible-use-guide"],
    kicker: "Responsible use",
    title: "Adults only, and always on your terms",
    dek: "Keep it locked away from children, start low, never drive: the plain-English basics we ask every member to live by.",
    minutes: 4,
    published: "2026-09-28",
    updated: "2026-12-23",
    image: "products/uv-stash-jar",
  },
  {
    slug: "points",
    aliases: ["rewards-points"],
    kicker: "Rewards",
    title: "How Rewards points work",
    dek: "Instant member prices from day one, points on every rand, and a climb from Seed to Harvest, in any store or online.",
    minutes: 3,
    published: "2026-09-28",
    updated: "2026-12-23",
    image: "categories/apparel",
  },
  {
    slug: "caring-for-accessories",
    kicker: "Care",
    title: "Caring for your accessories",
    dek: "Glass, grinders, papers and storage: how to keep what you own clean, working and lasting for years, with things you already have at home.",
    minutes: 3,
    published: "2026-10-24",
    updated: "2026-10-24",
    image: "categories/accessories",
  },
  {
    slug: "is-cannabis-legal-in-south-africa",
    aliases: ["cannabis-law-south-africa"],
    kicker: "The law, plainly",
    title: "Is cannabis legal in South Africa?",
    dek: "Private use by adults, the Cannabis for Private Purposes Act, why buying and selling is still closed, and where CBD and hemp fit: the law as it stands in 2026.",
    minutes: 5,
    published: "2026-10-27",
    updated: "2026-12-23",
    image: "products/living-soil",
  },
  {
    slug: "kwazulu-natal-stores",
    aliases: ["herbal-holland-kzn"],
    kicker: "Our stores",
    title: "Herbal Holland in KwaZulu-Natal",
    dek: "Pietermaritzburg, the Bluff, Hillcrest and Hilton. Where we are, what's on the shelves, and how members shop in store or in the app.",
    minutes: 3,
    published: "2026-10-27",
    updated: "2026-11-06",
    image: "products/windmill-tote",
  },
];

/** Every article, live or still queued. */
export const ARTICLES: ArticleMeta[] = [...GUIDES, ...WEEKLY];

assertArticleDates(ARTICLES);

/** What a member can read today: the newest weekly article first, then the standing guides. */
export const liveArticles = (today = dayKey(new Date())) => [...WEEKLY.filter((a) => a.published <= today).reverse(), ...GUIDES];

/** Adult use: the guide at this URL describes how the store works and is silent about the law, so its heading changes too. */
const ADULT_USE_META: Record<string, Pick<ArticleMeta, "kicker" | "title" | "dek">> = {
  "is-cannabis-legal-in-south-africa": {
    kicker: "How we work",
    title: "How shopping at Herbal Holland works",
    dek: "Adults 18 and over, ID checked, free membership for the app and member prices, a daily limit on THC products and collection in store: how it works, step by step.",
  },
};

/**
 * Lists and links for the trading mode: the Section 21 guide is for patients, so adult use leaves it out, and a guide
 * with adult-use wording gets its adult-use heading. Medical mode returns the list untouched.
 */
export const articlesForMode = <A extends Pick<ArticleMeta, "slug">>(list: A[], thcMode: string): A[] =>
  thcMode === "MEDICAL" ? list : list.filter((a) => a.slug !== "section-21").map((a) => (ADULT_USE_META[a.slug] ? { ...a, ...ADULT_USE_META[a.slug] } : a));

/** One article as the trading mode shows it, or null when the mode has no such guide (the page then says not found). */
export const articleForMode = <A extends Pick<ArticleMeta, "slug">>(a: A, thcMode: string): A | null => articlesForMode([a], thcMode)[0] ?? null;

export const articleBySlug = (slug: string) => ARTICLES.find((a) => a.slug === slug);

/** The article for a URL slug, and whether that slug is an alias (the page then redirects to the canonical URL). */
export function resolveArticle(slug: string, today = dayKey(new Date())): { article: ArticleMeta; alias: boolean } | null {
  const live = liveArticles(today);
  const exact = live.find((a) => a.slug === slug);
  if (exact) return { article: exact, alias: false };
  const aliased = live.find((a) => a.aliases?.includes(slug));
  return aliased ? { article: aliased, alias: true } : null;
}

/** The article's picture, a real studio render (no stock photos). */
export const articleImage = (a: Pick<ArticleMeta, "image">) => `/catalogue/${a.image}.webp`;
