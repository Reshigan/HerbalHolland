// The shop's fixed consumer copy passes the same copy screen as herbalholland.com's (tests/site-copy.test.ts): the home
// page's landraces and moods, the Rewards tier perks and the Learn guides (rendered, so every sentence is read). The
// landraces share their names with licensed medicines, so they say nothing about effects. A guide may name what it
// warns about; only the phrases in WARNINGS may, and each must still be in use.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { screenCopy } from "@/lib/compliance";
import { DEFAULT_TIER_SAVINGS, TIERS } from "@/lib/loyalty-rules";
import { LANDRACES, MOODS } from "@/components/shop/home-copy";
import { ARTICLES, articlesForMode } from "@/components/shop/learn/articles";
import { ArticleBody, type Launch } from "@/components/shop/learn/bodies";
import type { Settings } from "@/server/settings";

const loyalty = { earnPer100: 5, signupBonus: 25, referralBonus: 50, birthdayBonus: 100, tierSavingsPct: DEFAULT_TIER_SAVINGS, minRedeem: 20, maxRedeemPct: 50 };
// Both trading modes are read: medical mode has the patient and medicine wording, adult use has its own in their place.
const settingsFor = (thcMode: string) => ({ loyalty, compliance: { thcMode, minAge: 18, dailyLimitGrams: 30 } }) as unknown as Settings;
const settings = settingsFor("MEDICAL");
const adultUse = settingsFor("ADULT_USE");
const openList = { at: new Date("2027-03-15T22:00:00Z"), preLaunch: true, foundingCap: 500 } as unknown as Launch;

/** An article's body as the reader sees it: the rendered page's text, tags and entities gone. */
const bodyText = (slug: string, launch = openList, s = settings, payInStore = true) =>
  renderToStaticMarkup(createElement(ArticleBody, { slug, settings: s, launch, payInStore }))
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const GUIDES: [string, string][] = ARTICLES.flatMap((a) => [
  [`learn/${a.slug}.title`, a.title],
  [`learn/${a.slug}.dek`, a.dek],
  [`learn/${a.slug}`, bodyText(a.slug)],
]);
// Adult use, as members read it: its own list (no Section 21), its own headings, paying in store and paying in the app.
const ADULT_GUIDES: [string, string][] = articlesForMode(ARTICLES, "ADULT_USE").flatMap((a) => [
  [`adult-use learn/${a.slug}.title`, a.title],
  [`adult-use learn/${a.slug}.dek`, a.dek],
  [`adult-use learn/${a.slug}`, bodyText(a.slug, openList, adultUse)],
  [`adult-use, paying in the app, learn/${a.slug}`, bodyText(a.slug, openList, adultUse, false)],
]);

// Safety warnings and legal explainers that have to name what they're about.
const WARNINGS = [
  "away from children", // keep products locked away from children (responsible use)
  "treat, cure or prevent", // what Schedule 0 CBD may not claim
  "South African Depression and Anxiety Group", // the support organisation's name (SADAG)
];

const COPY: [string, string][] = [
  ...LANDRACES.flatMap((l, i) => [[`LANDRACES[${i}].note`, l.note], [`LANDRACES[${i}].origin`, l.origin]] as [string, string][]),
  ...Object.entries(MOODS).flatMap(([k, m]) => [[`MOODS.${k}.label`, m.label], [`MOODS.${k}.line`, m.line]] as [string, string][]),
  ...TIERS.flatMap((t) => t.perks.map((p, i) => [`TIERS.${t.key}.perks[${i}]`, p] as [string, string])),
  ...[...GUIDES, ...ADULT_GUIDES].map(([path, text]) => [path, WARNINGS.reduce((s, w) => s.replaceAll(w, "…"), text)] as [string, string]),
];

describe("shop copy", () => {
  it("renders every Learn guide, and the allowed warnings are all still in use", () => {
    for (const a of ARTICLES) expect(bodyText(a.slug).length, a.slug).toBeGreaterThan(400);
    const all = GUIDES.map(([, t]) => t).join(" ");
    for (const w of WARNINGS) expect(all, w).toContain(w);
  });

  it("adult use has no Section 21 guide, and no patient, medicine or legal wording in any guide", () => {
    expect(articlesForMode(ARTICLES, "ADULT_USE").map((a) => a.slug)).not.toContain("section-21");
    expect(articlesForMode(ARTICLES, "MEDICAL")).toBe(ARTICLES);
    expect(bodyText("section-21", openList, adultUse)).toBe("");
    for (const a of articlesForMode(ARTICLES, "ADULT_USE")) expect(bodyText(a.slug, openList, adultUse).length, a.slug).toBeGreaterThan(400);
    const MEDICAL_WORDING = /\b(patients|registered patient|prescri\w+|dispens\w+|section 21|SAHPRA|licensed medicines?|Medicines Act|decriminalised|not allowed|illegal)\b/i;
    expect(ADULT_GUIDES.filter(([, t]) => MEDICAL_WORDING.test(t)).map(([p, t]) => `${p}: "${t.match(MEDICAL_WORDING)![0]}"`)).toEqual([]);
    // The law guide's address describes how the store works instead: who can buy, the ID check, the daily limit, collection.
    const how = bodyText("is-cannabis-legal-in-south-africa", openList, adultUse);
    for (const said of ["buy without joining", "aged 18 and over", "We check your ID", "daily limit", "30g a day", "pay at the counter", "Collected in store"]) expect(how, said).toContain(said);
    expect(bodyText("is-cannabis-legal-in-south-africa", openList, adultUse, false)).not.toContain("pay at the counter");
    expect(bodyText("is-cannabis-legal-in-south-africa")).toContain("Constitutional Court"); // medical mode keeps the law guide
  });

  it("never states a rand value for a point, in either mode", () => {
    for (const [path, text] of [...GUIDES, ...ADULT_GUIDES]) expect(text, path).not.toMatch(/\b10c\b|worth R?\d/);
  });

  it("takes the Founding Members numbers and closing date from the settings, open, closed or without a list", () => {
    for (const slug of ARTICLES.map((a) => a.slug)) expect(bodyText(slug), slug).not.toMatch(/2,026 people|31 December/);
    const guide = "founding-members-list";
    expect(bodyText(guide)).toMatch(/closes on 16 Mar is on it\..*The first 500 people/);
    expect(bodyText(guide, { ...openList, preLaunch: false })).toContain("to join. The Founding Members list closed on 16 Mar");
    expect(bodyText(guide, { ...openList, at: null, preLaunch: false })).toContain("before the list closes is on it.");
  });

  it("passes screenCopy: no medical claims, conditions, intoxication, minors or absolute claims", () => {
    const flagged = COPY.flatMap(([path, text]) => screenCopy(text).map((f) => `${path}: "${f.term}" (${f.reason})`));
    expect(flagged).toEqual([]);
  });

  it("keeps the voice: members, no 'high' talk or clichés, nothing 'proven'", () => {
    const RULES: [RegExp, string][] = [
      [/\b(customers?|shoppers?|clients?)\b/i, "say members"],
      [/\bhigh(er|est)?\b/i, "no 'high' language"],
      [/\b(weed|dagga|ganja|dank|stoner|munchies|4\/?20)\b/i, "no stoner clichés"],
      [/\b(proven|guarantee[sd]?)\b/i, "no performance claims"],
    ];
    const broken = COPY.flatMap(([path, text]) => RULES.filter(([re]) => re.test(text)).map(([re, why]) => `${path}: "${text.match(re)![0]}" (${why})`));
    expect(broken).toEqual([]);
  });

  it("tells the landraces' story by origin and history, never effects (they're medicines' namesakes)", () => {
    const EFFECTS = /\b(sativa|indica|uplift\w*|energi[sz]\w*|relax\w*|sociable|heady|euphori\w*|sedat\w*|calming|buzz\w*|potent|clear-headed)\b/i;
    const heritage = GUIDES.find(([p]) => p === "learn/heritage-landraces")![1];
    const said = [...LANDRACES.map((l) => l.note), heritage].map((t) => t.match(EFFECTS)?.[0]).filter(Boolean);
    expect(said).toEqual([]);
  });
});
