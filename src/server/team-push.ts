// Team app pushes (/team): the store team's phones hear about their own store only. Who: anyone signed in on a staff
// phone who turned notifications on there (StaffPushSubscription.app = TEAM), at the store they work at, minus the
// categories they switched off (User.notify). Each push is sent once per person per event (claimEvents keys carry
// the person), and carries no member details beyond a first name and an order number.
// Run by the scheduler: the 5-minute staff-push job (orders, pre-orders, stock takes, prices, products, news) and the
// daily operations job (low stock). The back office's manager pushes (staff-push.ts) are separate and unchanged.
import { db } from "./db";
import { addressedTo, claimEvents, lowStock, pushToStaff, type StaffPush } from "./staff-push";
import { pickupLabel } from "./shop/hours";
import { addDays, dayKey } from "@/lib/format";
import { inBatches } from "@/lib/json-list";
import { count, lateToPack, wants, type TeamCategory } from "@/lib/team";

type Member = { id: string; storeId: string; notify: unknown };

/** The people with a Team subscription, by store. */
export async function teamPeople() {
  const subs = await db.staffPushSubscription.findMany({ where: { app: "TEAM" }, select: { userId: true }, distinct: ["userId"] });
  const people = await inBatches(subs.map((s) => s.userId), (part) =>
    db.user.findMany({ where: { id: { in: part }, active: true, storeId: { not: null } }, select: { id: true, storeId: true, notify: true } }),
  );
  const byStore = new Map<string, Member[]>();
  for (const p of people) byStore.set(p.storeId!, [...(byStore.get(p.storeId!) ?? []), p as Member]);
  return byStore;
}

/** For each store's people who want `category`, the event's push, once per person: keys are `team:<event>:<person>`. */
async function send(byStore: Map<string, Member[]>, category: TeamCategory, events: { storeId: string; key: string; push: StaffPush }[]) {
  const want = events.flatMap((e) => (byStore.get(e.storeId) ?? []).filter((p) => wants(p.notify, category)).map((p) => ({ ...e, userId: p.id, k: `team:${e.key}:${p.id}` })));
  const fresh = await claimEvents(want.map((w) => w.k));
  let pushed = 0;
  for (const w of want.filter((w) => fresh.has(w.k))) pushed += (await pushToStaff([w.userId], w.push, "TEAM")).users;
  return pushed;
}

/** One push per person per run for a batch (price changes, new products): the event keys are claimed per person. */
async function sendBatched<T extends { storeId: string | null; key: string }>(byStore: Map<string, Member[]>, category: TeamCategory, items: T[], push: (storeId: string, fresh: T[]) => StaffPush) {
  let pushed = 0;
  for (const [storeId, people] of byStore) {
    const mine = items.filter((i) => i.storeId === null || i.storeId === storeId);
    for (const p of people.filter((p) => wants(p.notify, category))) {
      const fresh = await claimEvents(mine.map((i) => `team:${i.key}:${p.id}`));
      const got = mine.filter((i) => fresh.has(`team:${i.key}:${p.id}`));
      if (got.length) pushed += (await pushToStaff([p.id], push(storeId, got), "TEAM")).users;
    }
  }
  return pushed;
}

/** Click & collect at the team's store: a new order, an order ready for collection, an order late to pack. */
export async function teamOrders(now = new Date()) {
  const byStore = await teamPeople();
  if (!byStore.size) return { pushed: 0 };
  const orders = await inBatches([...byStore.keys()], (part) =>
    db.order.findMany({
      where: { storeId: { in: part }, fulfilment: "COLLECT", status: { in: ["PLACED", "PICKING", "READY"] }, createdAt: { gte: addDays(now, -2), lte: now } },
      select: { id: true, code: true, storeId: true, status: true, createdAt: true, pickupAt: true, customer: { select: { firstName: true } }, _count: { select: { lines: true } } },
      take: 500,
    }),
  );
  const events = orders.flatMap((o) => {
    const who = o.customer.firstName || "A member";
    const items = count(o._count.lines, "item");
    const url = `/team/orders#o-${o.id}`;
    const out: { storeId: string; key: string; push: StaffPush }[] = [];
    if (o.status === "PLACED") out.push({ storeId: o.storeId, key: `order:${o.id}`, push: { title: "New click & collect order", body: `${o.code} · ${who} · ${items}. ${o.pickupAt ? `Pick-up ${pickupLabel(o.pickupAt)}.` : "Pack it within two hours."}`, url } });
    if (o.status === "READY") out.push({ storeId: o.storeId, key: `ready:${o.id}`, push: { title: "Ready for collection", body: `${o.code} · ${who} is packed and waiting at the counter.`, url } });
    if (lateToPack(o, now)) out.push({ storeId: o.storeId, key: `late:${o.id}`, push: { title: "Order late to pack", body: `${o.code} · ${who} · ${items} is not ready yet.`, url } });
    return out;
  });
  return { pushed: await send(byStore, "orders", events) };
}

/** Wholesale pre-orders collected at the store, and the DC's stock order that brings 100 g or more to it. */
export async function teamPreorders(now = new Date()) {
  const byStore = await teamPeople();
  if (!byStore.size) return { pushed: 0 };
  const orders = await inBatches([...byStore.keys()], (part) =>
    db.tradeOrder.findMany({
      where: { storeId: { in: part }, fulfilment: "COLLECT", status: { in: ["PLACED", "PICKING", "READY"] }, createdAt: { gte: addDays(now, -30), lte: now } },
      select: { id: true, number: true, storeId: true, transferId: true, account: { select: { name: true } } },
      take: 500,
    }),
  );
  const transfers = orders.flatMap((o) => (o.transferId ? [o.transferId] : []));
  const pos = new Map((await inBatches(transfers, (part) => db.stockOrder.findMany({ where: { id: { in: part } }, select: { id: true, number: true, status: true } }))).map((p) => [p.id, p]));
  const events = orders.flatMap((o) => {
    const url = `/team/orders#t-${o.id}`;
    const po = o.transferId ? pos.get(o.transferId) : null;
    const out: { storeId: string; key: string; push: StaffPush }[] = [
      { storeId: o.storeId, key: `trade:${o.id}`, push: { title: "Wholesale pre-order to collect here", body: `${o.number} · ${o.account.name}${po ? ". It comes from the DC first." : ". Pack it from stock here."}`, url } },
    ];
    if (po?.status === "SHIPPED") out.push({ storeId: o.storeId, key: `dc-shipped:${po.id}`, push: { title: "DC delivery on its way", body: `${po.number} for ${o.number} · ${o.account.name} has left the DC. Receive it when it arrives.`, url } });
    if (po?.status === "RECEIVED") out.push({ storeId: o.storeId, key: `dc-received:${po.id}`, push: { title: "DC delivery received", body: `${po.number} is in. Pack ${o.number} · ${o.account.name} and mark it ready.`, url } });
    return out;
  });
  return { pushed: await send(byStore, "preorders", events) };
}

/** A stock take started at the store in the last day. */
export async function teamStockTakes(now = new Date()) {
  const byStore = await teamPeople();
  if (!byStore.size) return { pushed: 0 };
  const takes = await inBatches([...byStore.keys()], (part) =>
    db.stockTake.findMany({ where: { storeId: { in: part }, status: "COUNTING", createdAt: { gte: addDays(now, -1), lte: now } }, select: { id: true, number: true, storeId: true, scope: true, blind: true } }),
  );
  const events = takes.map((t) => ({
    storeId: t.storeId,
    key: `take:${t.id}`,
    push: { title: "Stock take started", body: `${t.number}: ${t.scope === "FULL" ? "the whole store" : "a cycle count"}${t.blind ? ", blind" : ""}. Count on this phone.`, url: `/team/count?take=${t.id}` },
  }));
  return { pushed: await send(byStore, "stocktake", events) };
}

/** A variant.price audit that changed the shelf price (not only wholesale or cost). */
export const rrpMoved = (d: unknown) => {
  const x = d as { before?: { rrp?: number }; after?: { rrp?: number } } | null;
  return !!x?.after && x.before?.rrp !== x.after.rrp;
};

/** Price changes (HQ's recommended prices) to items a store sells, in the last day: one push per person per run. */
export async function teamPrices(now = new Date()) {
  const byStore = await teamPeople();
  if (!byStore.size) return { pushed: 0 };
  const audits = (await db.auditLog.findMany({ where: { action: "variant.price", at: { gte: addDays(now, -1), lte: now } }, select: { id: true, entityId: true, data: true }, orderBy: { at: "desc" }, take: 200 })).filter((a) => rrpMoved(a.data));
  const variantIds = [...new Set(audits.flatMap((a) => (a.entityId ? [a.entityId] : [])))];
  if (!variantIds.length) return { pushed: 0 };
  const ranged = await inBatches(variantIds, (part) => db.storeVariant.findMany({ where: { variantId: { in: part }, storeId: { in: [...byStore.keys()] } }, select: { storeId: true, variantId: true } }));
  const names = new Map((await inBatches(variantIds, (part) => db.variant.findMany({ where: { id: { in: part } }, select: { id: true, name: true, product: { select: { name: true } } } }))).map((v) => [v.id, `${v.product.name} ${v.name}`]));
  const items = ranged.flatMap((r) => audits.filter((a) => a.entityId === r.variantId).map((a) => ({ storeId: r.storeId, key: `price:${a.id}`, name: names.get(r.variantId) ?? "" })));
  const pushed = await sendBatched(byStore, "prices", items, (_, got) => {
    const shown = [...new Set(got.map((g) => g.name))];
    return { title: count(shown.length, "price change"), body: `${shown.slice(0, 3).join(", ")}${shown.length > 3 ? ` and ${shown.length - 3} more` : ""}. Check the shelf labels.`, url: "/team#prices" };
  });
  return { pushed };
}

/** Products newly added to the range (HQ's new products, or ranged at the store) in the last day: one push per person per run. */
export async function teamProducts(now = new Date()) {
  const byStore = await teamPeople();
  if (!byStore.size) return { pushed: 0 };
  const audits = await db.auditLog.findMany({
    where: { action: { in: ["product.create", "variant.create", "variant.range"] }, at: { gte: addDays(now, -1), lte: now } },
    select: { id: true, action: true, storeId: true, entityId: true, data: true },
    orderBy: { at: "desc" },
    take: 200,
  });
  const nameOf = (d: unknown, key: string) => (d && typeof d === "object" && key in d ? String((d as Record<string, unknown>)[key]) : "");
  const items = audits
    // A store-made product (or one ranged at a store) is that store's news; HQ's new products are everyone's.
    .filter((a) => a.action === "product.create" || a.storeId)
    .map((a) => ({ storeId: a.storeId, key: `product:${a.id}`, name: nameOf(a.data, "name") || nameOf(a.data, "sku") }));
  const pushed = await sendBatched(byStore, "products", items, (_, got) => {
    const shown = [...new Set(got.map((g) => g.name).filter(Boolean))];
    return { title: count(got.length, "new product"), body: `${shown.slice(0, 3).join(", ")}${shown.length > 3 ? ` and ${shown.length - 3} more` : ""}. Look them up before members ask.`, url: "/team#products" };
  });
  return { pushed };
}

/** HQ announcements addressed to the store, from the last two days. */
export async function teamNews(now = new Date()) {
  const byStore = await teamPeople();
  if (!byStore.size) return { pushed: 0 };
  const list = await db.announcement.findMany({ where: { createdAt: { gte: addDays(now, -2), lte: now } }, select: { id: true, title: true, kind: true, audience: true }, take: 50 });
  if (!list.length) return { pushed: 0 };
  const stores = await inBatches([...byStore.keys()], (part) => db.store.findMany({ where: { id: { in: part } }, select: { id: true, format: true, region: { select: { code: true } } } }));
  const events = list.flatMap((a) =>
    stores
      .filter((s) => addressedTo(a.audience, { format: s.format, region: s.region.code }))
      .map((s) => ({ storeId: s.id, key: `news:${a.id}`, push: { title: a.kind === "RECALL" ? "Recall from HQ" : "News from HQ", body: a.title, url: "/team#news" } })),
  );
  return { pushed: await send(byStore, "news", events) };
}

/** The morning's low-stock list for each store with Team subscribers. */
export async function teamLowStock(now = new Date()) {
  const byStore = await teamPeople();
  const today = dayKey(now);
  const events: { storeId: string; key: string; push: StaffPush }[] = [];
  for (const storeId of byStore.keys()) {
    const low = await lowStock(storeId);
    if (low) events.push({ storeId, key: `lowstock:${storeId}:${today}`, push: { title: low.title, body: `${low.body}. Tell your manager what members ask for.`, url: "/team/lookup" } });
  }
  return { pushed: await send(byStore, "lowstock", events) };
}

/** Everything in the 5-minute run, one step each (a failure in one still lets the others run). */
export const TEAM_PUSH_STEPS = { teamOrders, teamPreorders, teamStockTakes, teamPrices, teamProducts, teamNews };
