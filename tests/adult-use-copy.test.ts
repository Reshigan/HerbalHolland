// The legal pages in adult use, and while online payment is off (collect only): no patient, dispenser or medicine
// wording, no promise of delivery, the controls still stated (18+, members, ID check, daily limit), and every line
// through the copy screen. Medical mode with delivery on must read exactly as @/lib/policies and KEY_TERMS write it.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { screenCopy, DEFAULT_COMPLIANCE } from "@/lib/compliance";
import { deletionPolicy, deliveryPolicy, referralRules, returnsPolicy, subscriptionTerms, type PolicyBlock, type PolicyFacts } from "@/lib/policies";
import { KEY_TERMS } from "@/lib/terms";
import { QUESTS, publicQuest } from "@/lib/quests";
import { ADULT_USE, COLLECTION_DOC, collectionPolicy, policyForMode } from "@/components/shop/legal/adult-use";
import { MembershipTerms, keyTermsFor } from "@/components/shop/legal/membership-terms";
import { DEFAULT_TIER_SAVINGS } from "@/lib/loyalty-rules";
import type { Settings } from "@/server/settings";

const f: PolicyFacts = {
  entity: "Herbal Holland (Pty) Ltd", email: "hello@herbalholland.com", phone: "012 004 4200", minAge: 18,
  ecommerce: { sameDayFeeCents: 6_500, courierFeeCents: 9_900, freeDeliveryOverCents: 90_000, merchCourierCents: 10_000, merchNotice: "", sameDayCutoffHour: 15, unpaidHoldMinutes: 60 },
};
const lines = (blocks: PolicyBlock[]) => blocks.flatMap((b) => ("h" in b ? [b.h] : "p" in b ? [b.p] : "important" in b ? b.important : b.list.map((l) => (typeof l === "string" ? l : l.text))));
const policies = () => [returnsPolicy(f), deliveryPolicy(f), referralRules(f, 50, 5), deletionPolicy(f), subscriptionTerms(f, 3)];
const MEDICAL_WORDING = /\b(patients?|prescri\w+|dispens\w+|section 21|SAHPRA|medicines?|s18A)\b/i;
const screened = (all: string[]) => all.flatMap((t) => screenCopy(t).map((x) => `"${x.term}" in: ${t}`));

const settings = (thcMode: string) =>
  ({
    loyalty: { earnPer100: 5, signupBonus: 25, referralBonus: 50, birthdayBonus: 100, tierSavingsPct: DEFAULT_TIER_SAVINGS, minRedeem: 20, maxRedeemPct: 50 },
    ecommerce: { ...f.ecommerce, collectHoldDays: 7 },
    launch: { launchAt: null, foundingCap: 500, foundingTier: "SPROUT", foundingMonths: 12 },
    compliance: { ...DEFAULT_COMPLIANCE, thcMode },
  }) as unknown as Settings;
const terms = (thcMode: string, delivers: boolean) =>
  renderToStaticMarkup(createElement(MembershipTerms, { c: null, s: settings(thcMode), delivers }))
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

describe("adult-use and collect-only legal copy", () => {
  it("leaves medical mode exactly as written", () => {
    for (const p of policies()) expect(policyForMode(p, true)).toBe(p);
    expect(keyTermsFor(true, true)).toBe(KEY_TERMS);
  });

  it("swaps every medicine line in the policies, and each swap still matches the policy text", () => {
    const medical = policies().flatMap(lines).join("\n");
    for (const [from] of ADULT_USE) expect(medical, from).toContain(from);
    const adult = policies().flatMap((p) => lines(policyForMode(p, false)));
    expect(adult.filter((t) => MEDICAL_WORDING.test(t))).toEqual([]);
    expect(screened(adult)).toEqual([]);
    expect(adult.join("\n")).toContain("THC products are never delivered");
  });

  it("is a collection policy while online payment is off: paid and collected in store, no delivery promised", () => {
    const c = lines(collectionPolicy(f, { medical: false, dailyLimitGrams: 30, collectHoldDays: 7 }));
    const all = [COLLECTION_DOC.title, COLLECTION_DOC.dek, ...c].join("\n");
    expect(all).toContain("Orders are placed in the app, then paid for and collected in store.");
    expect(all).toContain("doesn't deliver at the moment");
    expect(all).not.toMatch(/courier|same-day|nationwide|door/i);
    for (const control of ["adults 18+", "bring your ID", "daily limit of 30g", "member named on it"]) expect(all, control).toContain(control);
    expect(c.filter((t) => MEDICAL_WORDING.test(t))).toEqual([]);
    expect(screened(c)).toEqual([]);
    expect(c.filter((t) => /[—!]/.test(t))).toEqual([]);
    // Medical mode keeps the dispenser line.
    expect(lines(collectionPolicy(f, { medical: true, dailyLimitGrams: 30, collectHoldDays: 7 })).join("\n")).toContain("authorised dispenser");
  });

  it("key terms: adult use states the controls, and collect-only promises no delivery", () => {
    const adult = keyTermsFor(false, false);
    expect(adult).toHaveLength(KEY_TERMS.length);
    expect(adult.filter((t) => MEDICAL_WORDING.test(t) || /deliver/i.test(t))).toEqual([]);
    expect(adult.join("\n")).toMatch(/members only, and only to adults \(18\+\)/);
    expect(adult.join("\n")).toMatch(/aged 18 and over.*check your ID.*daily limit/);
    expect(screened([...adult])).toEqual([]);
    expect(keyTermsFor(true, false).join("\n")).toContain("SAHPRA"); // medical, collect only: the medicine terms stay
  });

  it("membership terms: no medicine wording or rand value of a point in adult use, controls kept", () => {
    const t = terms("ADULT_USE", false);
    expect(t.match(MEDICAL_WORDING)?.[0]).toBeUndefined();
    expect(t).not.toMatch(/\b10c\b|at your door|We deliver|courier/);
    for (const control of ["We sell to members only", "You must be 18 or older", "check your ID before we hand them over", "daily limit of 30g for each member", "then pay for it and collect it in store"]) expect(t, control).toContain(control);
    expect(t).toContain("Member and card discounts never apply to sale or combo items.");
    // Medical mode with delivery on keeps its clauses; the rand value of a point is gone there too.
    const m = terms("MEDICAL", true);
    for (const kept of ["Licensed cannabis medicines.", "section 18A of that Act", "Never on medicines", "at the counter or at your door", "We deliver within 30 days", "collect online payments on the store's behalf", "sahpra.org.za"]) expect(m, kept).toContain(kept);
    expect(m).not.toMatch(/\b10c\b/);
  });

  it("offers no Section 21 quiz in adult use, and no quiz states a rand value for a point", () => {
    expect(publicQuest("section-21", "ADULT_USE")).toBeNull();
    expect(publicQuest("section-21", "MEDICAL")).not.toBeNull();
    expect(publicQuest("points", "ADULT_USE")).not.toBeNull();
    expect(JSON.stringify(QUESTS.points)).not.toMatch(/10c|R10|R1\b/);
  });
});
