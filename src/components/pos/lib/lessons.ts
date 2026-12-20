// Till lessons: short how-tos shown to each person when they sign in to the till, until they have read them all.
// Pure rules here (which lessons a role sees, what is still to read); the sheet is ../lessons.tsx and progress is
// kept per person on the device (storage.ts → "lessons").

export type Lesson = { id: string; title: string; steps: string[]; managers?: boolean };

export const LESSONS: Lesson[] = [
  {
    id: "day-start",
    title: "Start the day",
    steps: [
      "Sign in with your own PIN. Never use someone else's.",
      "Open the Shift tab and count the float in the drawer.",
      "Enter the counted float and tap Open shift. You can't sell until a shift is open.",
    ],
  },
  {
    id: "sell",
    title: "Ring up a sale",
    steps: [
      "On Sell, tap a category, then the product and size.",
      "Scan the member's QR card (or search their phone number) so they earn points.",
      "Check the customer is 18+. When the till asks, sight their ID and tick the ID check.",
      "Tap Charge when the basket is right.",
    ],
  },
  {
    id: "pay",
    title: "Take payment: card and cash on Yoco",
    steps: [
      "Card and cash both go through the store's Yoco machine.",
      "Pick the tender, take the payment on the Yoco machine, then confirm it on the till.",
      "Members can pay part with points: each point is worth 10c.",
      "The receipt prints, or the member gets it in the app.",
    ],
  },
  {
    id: "stock",
    title: "Check stock",
    steps: [
      "The Stock tab shows what is on hand in this store.",
      "Low on something? Tell your manager: they ask HQ for stock in the back office (Purchasing → New stock order).",
    ],
  },
  {
    id: "refunds",
    title: "Refunds and voids",
    managers: true,
    steps: [
      "Find the sale on the Sales tab and tap Refund.",
      "If the till asks, a manager approves. The money goes back the way it was paid, and points come off the member.",
    ],
  },
  {
    id: "day-end",
    title: "End the day",
    managers: true,
    steps: [
      "On Shift, tap Cash up & close shift and count the drawer (a blind count: the till does not show what it should hold).",
      "The till shows any over or short. Add a note if it is out.",
      "Tap Close shift & print Z-report. Record the bank deposit in the back office.",
    ],
  },
];

export const MANAGER_ROLES = new Set(["MANAGER", "OWNER", "AREA_MANAGER", "HQ_ADMIN", "HQ_STAFF"]);

export const lessonsFor = (role: string) => LESSONS.filter((l) => !l.managers || MANAGER_ROLES.has(role));

/** Per person on this device: lessons read, and the day they last chose "Later". */
export type LessonProgress = { done: string[]; later?: string };

/** Open the lessons at sign-in? Yes while some are unread, unless they chose "Later" today (YYYY-MM-DD). */
export function lessonsDue(role: string, p: LessonProgress | null, today: string): boolean {
  if (p?.later === today) return false;
  const done = new Set(p?.done ?? []);
  return lessonsFor(role).some((l) => !done.has(l.id));
}
