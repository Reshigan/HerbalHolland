// The Team app (/team): the store team's phone. Pure rules shared by the server and the screens: the notification
// categories and each person's choice of them, and when a click & collect order counts as late to pack.

export const TEAM_CATEGORIES = ["orders", "preorders", "stocktake", "prices", "products", "news", "lowstock"] as const;
export type TeamCategory = (typeof TEAM_CATEGORIES)[number];

export const TEAM_CATEGORY_INFO: Record<TeamCategory, { label: string; hint: string }> = {
  orders: { label: "Online orders", hint: "A new click & collect order, an order ready for collection, and one late to pack" },
  preorders: { label: "Wholesale pre-orders", hint: "A trade order to collect here, and the DC delivery for it on its way and received" },
  stocktake: { label: "Stock takes", hint: "A stock take started at this store" },
  prices: { label: "Price changes", hint: "New prices on items this store sells, at most one notification at a time" },
  products: { label: "New products", hint: "Products newly added to the range" },
  news: { label: "HQ news", hint: "Updates and recalls from head office" },
  lowstock: { label: "Low stock", hint: "The morning list of items running low here" },
};

export const isTeamCategory = (v: unknown): v is TeamCategory => typeof v === "string" && (TEAM_CATEGORIES as readonly string[]).includes(v);

/** The categories a person switched off (User.notify, a JSON list); anything unknown is ignored, so all start on. */
export function notifyOff(raw: unknown): TeamCategory[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  return Array.isArray(list) ? [...new Set(list.filter(isTeamCategory))] : [];
}

/** The new list of switched-off categories after turning one on or off. */
export function setNotify(raw: unknown, category: TeamCategory, on: boolean): TeamCategory[] {
  const off = notifyOff(raw).filter((c) => c !== category);
  return on ? off : [...off, category].sort((a, b) => TEAM_CATEGORIES.indexOf(a) - TEAM_CATEGORIES.indexOf(b));
}

export const wants = (raw: unknown, category: TeamCategory) => !notifyOff(raw).includes(category);

/** Click & collect is usually ready within two hours: an order not ready by then (or by its pickup time) is late. */
export const PACK_WITHIN_MS = 2 * 3_600_000;
export function lateToPack(o: { status: string; createdAt: Date; pickupAt?: Date | null }, now = new Date()) {
  if (o.status !== "PLACED" && o.status !== "PICKING") return false;
  const due = o.pickupAt ?? new Date(o.createdAt.getTime() + PACK_WITHIN_MS);
  return due.getTime() < now.getTime();
}

/** "1 price change" / "3 price changes". */
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
