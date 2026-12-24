// How the legal pages read outside the defaults in @/lib/policies, which are written for medical mode with delivery on.
// Adult use (settings.compliance.thcMode) has no patients, dispensers or medicines: the lines in ADULT_USE are swapped
// for how the store works (members 18+, ID checked, a daily limit, collected in store). While online payment is off,
// /legal/delivery is the collection policy below: orders are placed in the app and collected in store.
// tests/adult-use-copy.test.ts fails if a swap no longer matches the policy text, or a medicine line slips through.
import type { PolicyBlock, PolicyFacts, PolicyLine } from "@/lib/policies";

/** Medical-mode wording in @/lib/policies → the adult-use wording. Same rules: only the words change. */
export const ADULT_USE: [string, string][] = [
  ["Opened consumables, and medicines once dispensed, can't be returned", "Opened consumables, and THC products once collected, can't be returned"],
  ["Points they pay with, and licensed medicines, don't count towards your share.", "Points they pay with, and CBD supplements, don't count towards your share."],
  ["It can't be spent on licensed medicines.", "It can't be spent on CBD supplements."],
  [
    "Rewards never apply to licensed medicines: whatever tier you hold, they earn no points, get no member savings and can't be paid for with points (Medicines Act s18A).",
    "Rewards never apply to CBD supplements: whatever tier you hold, they earn no points, get no member savings and can't be paid for with points.",
  ],
  ["Plans never include licensed medicines or products that can't carry incentives (Medicines Act s18A).", "Plans never include THC products or CBD supplements."],
  ["Licensed medicines are never delivered", "THC products are never delivered"],
  [
    "Licensed cannabis medicines (products containing THC) are supplied only to registered patients with a valid SAHPRA authorisation, and handed over in store by an authorised dispenser. We never send them by courier.",
    "Products containing THC are collected in store only, where we check your ID and the daily limit. We never send them by courier.",
  ],
];

const swap = (t: string) => ADULT_USE.reduce((s, [from, to]) => s.replace(from, to), t);
const swapLine = (l: PolicyLine): PolicyLine => (typeof l === "string" ? swap(l) : { ...l, text: swap(l.text) });

/** A policy as the trading mode words it: untouched in medical mode. */
export const policyForMode = (blocks: PolicyBlock[], medical: boolean): PolicyBlock[] =>
  medical ? blocks : blocks.map((b) => ("h" in b ? { h: swap(b.h) } : "p" in b ? { p: swap(b.p) } : "important" in b ? { important: b.important.map(swap) } : { list: b.list.map(swapLine) }));

/** What /legal/delivery is called while orders are collect only. */
export const COLLECTION_DOC = { title: "Collection", dek: "Orders are placed in the app and collected in store." };

/** /legal/delivery while online payment is off: there is no delivery, so the page says how collection works and promises nothing more. */
export function collectionPolicy(f: PolicyFacts, o: { payOnline?: boolean; medical: boolean; dailyLimitGrams: number; collectHoldDays: number }): PolicyBlock[] {
  return [
    { h: "How you get your order" },
    { p: `Orders are placed in the app and collected in store. ${f.entity} (“Herbal Holland”, “we”) doesn't deliver at the moment. This policy is part of our [membership terms](/legal/terms).` },
    { h: "Collecting your order" },
    {
      list: [
        "Choose your store when you order. We let you know when your order is ready.",
        o.payOnline ? `You can pay in the app when you order, or at the counter when you collect. ${o.medical ? "Licensed medicines" : "Orders with THC products"} are paid for at the counter. Collection is free.` : "You pay at the counter when you collect. Collection is free.",
        `Collect within ${o.collectHoldDays} days. After that we cancel the order and release its stock.`,
      ],
    },
    { h: "Who can collect" },
    {
      important: [
        `We hand an order only to the member named on it, in person. Everything we sell is for adults ${f.minAge}+, so bring your ID. We can't hand an order to anyone else, or to anyone who can't show they're ${f.minAge} or older.`,
        o.medical
          ? "Licensed cannabis medicines (products containing THC) are supplied only to registered patients with a valid SAHPRA authorisation, and handed over in store by an authorised dispenser."
          : `Products containing THC are collected in store only. We check your ID and the daily limit of ${o.dailyLimitGrams}g for each member when you collect.`,
      ],
    },
    { h: "If something is wrong" },
    {
      list: [
        "Check your order at the counter before you leave. If anything is missing or not what you ordered, tell our staff and they'll put it right.",
        "This doesn't limit your rights for faulty goods: see [Returns & refunds](/legal/returns).",
      ],
    },
    { h: "Your details" },
    { p: "The store that prepares your order sees your name, your mobile number and what you ordered. See our [privacy notice](/legal/privacy)." },
  ];
}
