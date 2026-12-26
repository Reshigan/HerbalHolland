// The back-office bots (src/lib/bots.ts says what each does; /hq/bots shows them). They prepare, remind and flag, and
// never approve an order, move money, change a price or write stock: a person does that. The one thing the cash-up
// bot does itself is close a shift left open overnight (owner, 2026-12-26), without a count. The reorder
// bot sends its order to the warehouse only when HQ switched auto replenishment on; the warehouse still approves it.
// Each run is safe to repeat: an event is claimed (StaffPushEvent) before anyone is told, once a day at most, and a
// store with a draft order gets no second one. Everything a bot does is an audit row, "bot.<key>", as SYSTEM.
import { db, prismaCode } from "./db";
import { audit, SYSTEM } from "./audit";
import { getSettings } from "./settings";
import { OPENING_NOTE, TRADED } from "./inventory";
import { shiftCash } from "./finance";
import { LEAD_DAYS, replenishmentPlan } from "./replenishment";
import { createStockOrder } from "./stock-orders";
import { claimEvents, peopleFor, pushToStaff, subscribedStores } from "./staff-push";
import { BOTS, REORDER_SEND, type BotKey } from "@/lib/bots";
import type { Steps } from "@/lib/jobs";
import { addDays, dayKey, fmtDate, startOfDaySA, timeAgo } from "@/lib/format";
import { inBatches } from "@/lib/json-list";
import { zar } from "@/lib/money";

const STORE = { id: true, code: true, name: true, companyId: true, regionId: true } as const;
type StoreRef = { id: string; code: string; name: string; companyId: string; regionId: string };

/** One thing waiting for a person: which store it's about, who is told, and the page where they deal with it. */
export type Waiting = {
  id: string; // of the thing itself: the push is claimed on it
  store: StoreRef;
  title: string;
  detail: string;
  url: string;
  tell: "store" | "hq" | "both";
  once?: true; // told once, not daily until it's done
};

const RETAIL = { kind: "RETAIL", status: { not: "CLOSED" } } as const;

/** A draft the reorder bot wrote: a person's draft always has its author. */
const BOT_DRAFT = { kind: "WHOLESALE", createdById: null } as const;

// ── What waits, per bot ──────────────────────────────────────────────────────
/** Each bot's open items now. Read-only: the runs below and the page both use these, so they always agree. */
export const WAITING: Record<BotKey, (now: Date) => Promise<Waiting[]>> = {
  async reorder() {
    const drafts = await db.stockOrder.findMany({
      where: { ...BOT_DRAFT, status: "DRAFT" },
      select: { id: true, number: true, createdAt: true, buyer: { select: STORE }, _count: { select: { lines: true } } },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    return drafts.map((d) => ({
      id: d.id, store: d.buyer, tell: "store", once: true,
      title: `Draft order ready · ${d.buyer.name}`,
      detail: `${d.number}, ${d._count.lines} item${d._count.lines === 1 ? "" : "s"}. Check it and send it.`,
      url: `/store/${d.buyer.code}/purchasing/${d.id}`,
    }));
  },

  async cashUp(now) {
    const over = (await getSettings()).loss.cashShortCents;
    const store = { select: STORE };
    const [open, closed] = await Promise.all([
      db.shift.findMany({ where: { closedAt: null, openedAt: { lt: startOfDaySA(now) } }, select: { id: true, openedAt: true, store }, orderBy: { openedAt: "asc" }, take: 200 }),
      // Shortages are a loss alert already (CASH_SHORT); a till that closed with too much cash is not.
      db.shift.findMany({
        where: { closedAt: { gte: addDays(now, -2) }, countedCashCents: { not: null }, expectedCashCents: { not: null } },
        select: { id: true, countedCashCents: true, expectedCashCents: true, store },
        orderBy: { closedAt: "desc" },
        take: 500,
      }),
    ]);
    return [
      ...open.map((s): Waiting => ({
        id: s.id, store: s.store, tell: "both",
        title: `Shift still open · ${s.store.name}`,
        detail: `Open since ${fmtDate(s.openedAt)}. Count the cash and close it on the till.`,
        url: `/store/${s.store.code}/cash-ups`,
      })),
      ...closed.map((s) => ({ ...s, extra: s.countedCashCents! - s.expectedCashCents! })).filter((s) => s.extra > 0 && s.extra >= over).map((s): Waiting => ({
        id: `over:${s.id}`, store: s.store, tell: "both", once: true,
        title: `Till over by ${zar(s.extra)} · ${s.store.name}`,
        detail: "It closed with more cash than the sales explain. Check the cash-up.",
        url: `/store/${s.store.code}/cash-ups/${s.id}`,
      })),
    ];
  },

  async openingCount() {
    // Still open, and begun (or the store trades already): one that is only planned isn't chased.
    const stores = await db.store.findMany({
      where: { ...RETAIL, movements: { none: TRADED }, OR: [{ status: "ACTIVE" }, { movements: { some: {} } }] },
      select: STORE,
      orderBy: { name: "asc" },
    });
    const ids = JSON.stringify(stores.map((s) => s.id));
    const counts = await db.$queryRaw<{ storeId: string; total: number; left: number }[]>`
      SELECT sv."storeId", cast(COUNT(*) AS real) AS total, cast(COUNT(CASE WHEN c."variantId" IS NULL THEN 1 END) AS real) AS "left"
      FROM "StoreVariant" sv JOIN "Variant" v ON v.id = sv."variantId" JOIN "Product" p ON p.id = v."productId"
      LEFT JOIN (
        SELECT DISTINCT "storeId", "variantId" FROM "StockMovement"
        WHERE "storeId" IN (SELECT value FROM json_each(${ids})) AND note = ${OPENING_NOTE}
      ) c ON c."storeId" = sv."storeId" AND c."variantId" = sv."variantId"
      WHERE sv."storeId" IN (SELECT value FROM json_each(${ids})) AND v.active AND p.status = 'ACTIVE'
      GROUP BY 1`;
    const byStore = new Map(counts.map((c) => [c.storeId, c]));
    const out: Waiting[] = [];
    for (const s of stores) {
      const { total = 0, left = 0 } = byStore.get(s.id) ?? {};
      if (left)
        out.push({
          id: s.id, store: s, tell: "store",
          title: `Opening count not finished · ${s.name}`,
          detail: `${left} of ${total} products still to count on the till.`,
          url: `/store/${s.code}/inventory`,
        });
    }
    return out;
  },

  async collections(now) {
    const orders = await db.order.findMany({
      where: { status: "READY", fulfilment: "COLLECT", paymentStatus: "PAID", updatedAt: { lt: addDays(now, -1) } },
      select: { id: true, code: true, updatedAt: true, store: { select: STORE } },
      orderBy: { updatedAt: "asc" },
      take: 200,
    });
    return orders.map((o) => ({
      id: o.id, store: o.store, tell: "store",
      title: `Not collected yet · ${o.store.name}`,
      detail: `Order ${o.code} is paid and was ready ${timeAgo(o.updatedAt, now)}. Give the customer a call.`,
      url: `/store/${o.store.code}/orders/${o.id}`,
    }));
  },

  async stockRequests(now) {
    const orders = await db.stockOrder.findMany({
      where: {
        OR: [
          { status: "SUBMITTED", submittedAt: { lt: addDays(now, -1) } },
          { status: "APPROVED", approvedAt: { lt: addDays(now, -1) } },
          { status: "SHIPPED", shippedAt: { lt: addDays(now, -LEAD_DAYS) } },
        ],
      },
      select: { id: true, number: true, status: true, submittedAt: true, approvedAt: true, shippedAt: true, buyer: { select: STORE }, seller: { select: { ...STORE, kind: true } } },
      orderBy: { createdAt: "asc" },
      take: 200,
    });
    return orders.map((o): Waiting => {
      if (o.status === "SHIPPED")
        return {
          id: o.id, store: o.buyer, tell: "store",
          title: `Delivery not received · ${o.buyer.name}`,
          detail: `${o.number} was sent ${timeAgo(o.shippedAt!, now)}. Check it in, or tell the sender it has not come.`,
          url: `/store/${o.buyer.code}/purchasing/${o.id}`,
        };
      const since = timeAgo((o.status === "SUBMITTED" ? o.submittedAt : o.approvedAt)!, now);
      const shop = o.seller.kind === "RETAIL"; // another store sells it, not the distribution centre
      return {
        id: `${o.id}:${o.status}`, store: shop ? o.seller : o.buyer, tell: shop ? "store" : "hq",
        title: `Order waiting for ${o.status === "SUBMITTED" ? "an answer" : "dispatch"} · ${o.buyer.name}`,
        detail: `${o.number} was ${o.status === "SUBMITTED" ? "sent in" : "approved"} ${since}.`,
        url: shop ? `/store/${o.seller.code}/purchasing/${o.id}` : `/hq/distribution/${o.id}`,
      };
    });
  },
};

// ── The runs ─────────────────────────────────────────────────────────────────
/** Tells the right people about what waits, once a day each (or once ever): a store's items in one push, HQ's in another. */
async function nudge(key: BotKey, now: Date) {
  const all = await WAITING[key](now);
  const { people } = await subscribedStores();
  const hq = people.filter((p) => p.role === "HQ_ADMIN" || p.role === "HQ_STAFF").map((p) => p.id);
  const eventKey = (w: Waiting) => `bot:${key}:${w.id}${w.once ? "" : `:${dayKey(now)}`}`;
  const forHq: Waiting[] = [];
  const failed: string[] = [];
  let flagged = 0;
  let pushed = 0;
  const tell = async (ids: string[], list: Waiting[], url: string) => {
    if (!ids.length || !list.length) return;
    const title = list.length === 1 ? list[0].title : `${list.length} things need you · ${bot(key).name}`;
    const body = list.length === 1 ? list[0].detail : list.slice(0, 3).map((w) => w.title).join(", ");
    pushed += (await pushToStaff(ids, { title, body, url })).users;
  };
  for (const list of Map.groupBy(all, (w) => w.store.id).values()) {
    const { store } = list[0];
    try {
      const fresh = await claimEvents(list.map(eventKey));
      const items = list.filter((w) => fresh.has(eventKey(w)));
      if (!items.length) continue;
      flagged += items.length;
      forHq.push(...items.filter((w) => w.tell !== "store"));
      await audit(db, SYSTEM, `bot.${key}`, { storeId: store.id, entity: "Store", entityId: store.id, data: { did: items.length === 1 ? `Flagged: ${items[0].title}` : `Flagged ${items.length} at ${store.name}` } });
      const own = items.filter((w) => w.tell !== "hq");
      await tell(peopleFor(store, people), own, own[0]?.url ?? "");
    } catch (e) {
      failed.push(`${store.name}: ${e instanceof Error ? e.message : String(e)}`); // the other stores still hear
    }
  }
  await tell(hq, forHq, "/hq/bots");
  stopIfFailed(bot(key).name, failed);
  return { waiting: all.length, flagged, pushed };
}

/** A bot that failed for some stores has failed: the step must say so. */
function stopIfFailed(name: string, failed: string[]) {
  if (failed.length) throw new Error(`${name} failed for ${failed.length} store${failed.length === 1 ? "" : "s"}. ${failed.join("; ")}`);
}

const bot = (key: BotKey) => BOTS.find((b) => b.key === key)!;

/** Writes one draft order per store that runs low, from its replenishment plan, for the store to check and send. */
async function draftReorders(now: Date) {
  const { people } = await subscribedStores();
  const send = (await getSettings()).bots[REORDER_SEND] === true;
  // No trade yet: nothing to work out an order from.
  const stores = await db.store.findMany({ where: { ...RETAIL, dcId: { not: null }, movements: { some: TRADED } }, select: { ...STORE, dcId: true }, orderBy: { name: "asc" } });
  let drafted = 0;
  let pushed = 0;
  const failed: string[] = [];
  for (const s of stores) {
    try {
      // One draft at a time; and a bot's draft that someone cancelled isn't written again for a week.
      const busy = await db.stockOrder.findFirst({
        where: { buyerId: s.id, OR: [{ status: "DRAFT" }, { ...BOT_DRAFT, status: "CANCELLED", createdAt: { gte: addDays(now, -7) } }] },
        select: { id: true },
      });
      if (busy) continue;
      const plan = (await replenishmentPlan(s.id)).filter((r) => r.suggested > 0);
      const ranged = new Set((await inBatches(plan.map((r) => r.variantId), (part) => db.storeVariant.findMany({
        where: { storeId: s.id, variantId: { in: part }, variant: { active: true, product: { status: "ACTIVE" } } },
        select: { variantId: true },
      }))).map((r) => r.variantId));
      const lines = plan.filter((r) => ranged.has(r.variantId)).map((r) => ({ variantId: r.variantId, qty: r.suggested }));
      if (!lines.length) continue;
      // The key is unique, so of two runs that overlap only one writes the store's draft for the day.
      const key = `bot:reorder:${s.id}:${dayKey(now)}`;
      try {
        await db.staffPushEvent.create({ data: { key } });
      } catch (e) {
        if (prismaCode(e) === "P2002") continue;
        throw e;
      }
      const order = await createStockOrder({ buyerId: s.id, sellerId: s.dcId!, kind: "WHOLESALE", lines, notes: send ? "Sent by the reorder bot (auto replenishment)" : "Prepared by the reorder bot", actor: SYSTEM, submit: send })
        .catch(async (e) => {
          await db.staffPushEvent.deleteMany({ where: { key } }); // nothing drafted: the next run may try again
          throw e;
        });
      drafted++;
      const items = `${lines.length} item${lines.length === 1 ? "" : "s"}`;
      await audit(db, SYSTEM, "bot.reorder", { storeId: s.id, entity: "StockOrder", entityId: order.id, data: { did: `${send ? "Sent" : "Drafted"} ${order.number} for ${s.name}, ${items}` } });
      pushed += (await pushToStaff(peopleFor(s, people), { title: send ? `Stock order sent · ${s.name}` : `Draft order ready · ${s.name}`, body: send ? `${order.number}, ${items}. Sent to the warehouse.` : `${order.number}, ${items}. Check it and send it.`, url: `/store/${s.code}/purchasing/${order.id}` })).users;
    } catch (e) {
      failed.push(`${s.name}: ${e instanceof Error ? e.message : String(e)}`); // the other stores still get theirs
    }
  }
  stopIfFailed("Reorder", failed);
  return { drafted, pushed };
}

export const AUTO_CLOSED = "Closed automatically: left open overnight. Cash not counted.";

/** Closes shifts left open overnight, so each day's sales sit in that day's shift. Nobody counted the drawer, so
 *  the shift keeps what the till expected and no count: it shows as "not counted" and is never banked or posted
 *  as a variance. The till asks for a new shift, with a counted float, at the next sale. */
async function closeLeftOpen(now: Date) {
  const open = await db.shift.findMany({ where: { closedAt: null, openedAt: { lt: startOfDaySA(now) } }, select: { id: true, openedAt: true, store: { select: STORE } }, orderBy: { openedAt: "asc" }, take: 200 });
  if (!open.length) return 0;
  const { people } = await subscribedStores();
  const hq = people.filter((p) => p.role === "HQ_ADMIN" || p.role === "HQ_STAFF").map((p) => p.id);
  let closed = 0;
  for (const s of open) {
    const { expectedCents } = await shiftCash(s.id);
    // Only if it is still open: a till that closes it at the same moment wins, with its count.
    const done = await db.shift.updateMany({ where: { id: s.id, closedAt: null }, data: { closedAt: now, expectedCashCents: expectedCents, notes: AUTO_CLOSED } });
    if (!done.count) continue;
    closed++;
    await audit(db, SYSTEM, "bot.cashUp", { storeId: s.store.id, entity: "Shift", entityId: s.id, data: { did: `Closed a shift left open since ${fmtDate(s.openedAt)} at ${s.store.name}, cash not counted`, expected: expectedCents } });
    await pushToStaff([...new Set([...peopleFor(s.store, people), ...hq])], {
      title: `Shift closed automatically · ${s.store.name}`,
      body: `It was open since ${fmtDate(s.openedAt)}. The cash was not counted: count the drawer when you open the next shift.`,
      url: `/store/${s.store.code}/cash-ups/${s.id}`,
    });
  }
  return closed;
}

const RUN: Record<BotKey, (now: Date) => Promise<unknown>> = {
  reorder: draftReorders,
  cashUp: async (now) => ({ closed: await closeLeftOpen(now), ...(await nudge("cashUp", now)) }),
  openingCount: (now) => nudge("openingCount", now),
  collections: (now) => nudge("collections", now),
  stockRequests: (now) => nudge("stockRequests", now),
};

/** One bot's run: { off: true } and nothing else when HQ switched it off. */
export async function runBot(key: BotKey, now = new Date()) {
  if ((await getSettings()).bots[key] === false) return { off: true };
  return RUN[key](now);
}

/** The bots as steps of a job (src/server/jobs.ts), so a failing one shows as "bots.reorder" like any other step. */
export const botSteps: Steps = Object.fromEntries(BOTS.map((b) => [b.key, () => runBot(b.key)]));
