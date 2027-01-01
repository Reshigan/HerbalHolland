// The Team app (/team): the store team's phone. A phone is paired to a store as a PHONE device (it never sells: the
// till routes refuse it, see tillOnly in pos/http.ts) and staff sign in on it with their till PIN (pos/session.ts).
// This module is who is signed in, and what the screens read: today's feed, lookup and price check, orders and the
// open stock take. Writes go through the same domain code the till and the back office use.
import { onMultiDeal } from "@/lib/promotions";
import { redirect } from "next/navigation";
import { db } from "./db";
import { getPhone, getTeamStaff } from "./auth";
import { addressedTo } from "./staff-push";
import { rrpMoved } from "./team-push";
import { stockLookup } from "./pos/stock";
import { activePriceLists, activePromotions } from "./pricing";
import { getSettings } from "./settings";
import { getClasses } from "./shop/access";
import { resolvePrice, type PriceContext } from "@/lib/pricing-rules";
import { asList, inBatches } from "@/lib/json-list";
import { addDays } from "@/lib/format";
import { isTillManager } from "@/lib/pos-refund";
import type { Actor } from "./audit";

/** The signed-in person on this staff phone, or null (not paired, nobody signed in, or another store's). */
export async function teamSession() {
  const pos = await getTeamStaff();
  if (!pos || pos.user.storeId !== pos.device.storeId) return null;
  return { user: pos.user, device: pos.device, store: pos.device.store, actor: { type: "USER", id: pos.user.id, name: pos.user.name } as Actor, manager: isTillManager(pos.user.role) };
}
export type TeamSession = NonNullable<Awaited<ReturnType<typeof teamSession>>>;

/** Every Team page and action starts here: unpaired → pairing, nobody signed in → the PIN lock screen. */
export async function requireTeam() {
  const t = await teamSession();
  if (t) return t;
  redirect((await getPhone()) ? "/team/lock" : "/team/pair");
}

// ── Today ────────────────────────────────────────────────────────────────────

export const FEED_DAYS = 7;

/** Today's feed, built from the data itself (nothing stored per person): what to do and what changed this week. */
export async function teamToday(storeId: string, now = new Date()) {
  const since = addDays(now, -FEED_DAYS);
  const store = await db.store.findUniqueOrThrow({ where: { id: storeId }, select: { format: true, region: { select: { code: true } } } });
  const [toPack, preorders, takes, priceAudits, productAudits, news] = await Promise.all([
    db.order.findMany({
      where: { storeId, status: { in: ["PLACED", "PICKING"] } },
      select: { id: true, code: true, status: true, fulfilment: true, createdAt: true, pickupAt: true, customer: { select: { firstName: true } }, _count: { select: { lines: true } } },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
    db.tradeOrder.findMany({
      where: { storeId, fulfilment: "COLLECT", status: { in: ["PLACED", "PICKING", "READY"] } },
      select: { id: true, number: true, status: true, transferId: true, account: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
    db.stockTake.findMany({ where: { storeId, status: "COUNTING" }, select: { id: true, number: true, scope: true, blind: true, createdAt: true, _count: { select: { lines: true } } }, orderBy: { createdAt: "desc" }, take: 3 }),
    db.auditLog.findMany({ where: { action: "variant.price", at: { gte: since } }, select: { id: true, at: true, entityId: true, data: true }, orderBy: { at: "desc" }, take: 100 }),
    db.auditLog.findMany({
      where: { action: { in: ["product.create", "variant.create", "variant.range"] }, at: { gte: since }, OR: [{ storeId }, { storeId: null, action: "product.create" }] },
      select: { id: true, at: true, action: true, entityId: true, entity: true },
      orderBy: { at: "desc" },
      take: 60,
    }),
    db.announcement.findMany({ where: { createdAt: { gte: addDays(now, -30) }, acks: { none: { storeId } } }, select: { id: true, title: true, body: true, kind: true, audience: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const transfers = preorders.flatMap((o) => (o.transferId ? [o.transferId] : []));
  const pos = new Map((transfers.length ? await db.stockOrder.findMany({ where: { id: { in: transfers } }, select: { id: true, number: true, status: true } }) : []).map((p) => [p.id, p]));

  // Price changes to items this store sells (HQ's recommended price; a store's own shelf price stands where it has one).
  const moved = priceAudits.filter((a) => a.entityId && rrpMoved(a.data));
  const ranged = moved.length ? await db.storeVariant.findMany({ where: { storeId, variantId: { in: [...new Set(moved.map((a) => a.entityId!))] } }, select: { variantId: true, priceCents: true, variant: { select: { name: true, product: { select: { name: true } } } } } }) : [];
  const byVariant = new Map(ranged.map((r) => [r.variantId, r]));
  const seen = new Set<string>();
  const prices = moved.flatMap((a) => {
    const r = byVariant.get(a.entityId!);
    if (!r || seen.has(a.entityId!)) return []; // newest change per item
    seen.add(a.entityId!);
    const d = a.data as { before: { rrp: number }; after: { rrp: number } };
    return [{ variantId: r.variantId, name: r.variant.product.name, variant: r.variant.name, beforeCents: d.before.rrp, afterCents: d.after.rrp, shelfCents: r.priceCents, at: a.at }];
  });

  // New in the range: the product (HQ's new products) or the variant (a new size, or ranged here).
  const productIds = productAudits.filter((a) => a.entity === "Product").map((a) => a.entityId!);
  const variantIds = productAudits.filter((a) => a.entity === "Variant").map((a) => a.entityId!);
  const [products, variants] = await Promise.all([
    productIds.length ? db.product.findMany({ where: { id: { in: productIds }, status: "ACTIVE" }, select: { id: true, name: true, variants: { where: { active: true }, select: { id: true }, take: 1, orderBy: { sortOrder: "asc" } } } }) : [],
    variantIds.length ? db.variant.findMany({ where: { id: { in: variantIds }, active: true, product: { status: "ACTIVE" } }, select: { id: true, name: true, productId: true, product: { select: { name: true } } } }) : [],
  ]);
  const fresh = new Map<string, { variantId: string; name: string; at: Date }>();
  for (const a of productAudits) {
    const p = a.entity === "Product" ? products.find((x) => x.id === a.entityId) : null;
    const v = a.entity === "Variant" ? variants.find((x) => x.id === a.entityId) : null;
    const key = p?.id ?? v?.productId;
    const variantId = p?.variants[0]?.id ?? v?.id;
    if (key && variantId && !fresh.has(key)) fresh.set(key, { variantId, name: p ? p.name : `${v!.product.name} ${v!.name}`, at: a.at });
  }

  return {
    toPack: toPack.map((o) => ({ id: o.id, code: o.code, status: o.status, fulfilment: o.fulfilment, firstName: o.customer.firstName, items: o._count.lines, createdAt: o.createdAt, pickupAt: o.pickupAt })),
    preorders: preorders.map((o) => ({ id: o.id, number: o.number, status: o.status, account: o.account.name, dc: o.transferId ? (pos.get(o.transferId) ?? null) : null })),
    takes,
    prices: prices.slice(0, 20),
    products: [...fresh.values()].slice(0, 20),
    news: news.filter((a) => addressedTo(a.audience, { format: store.format, region: store.region.code })).slice(0, 10),
  };
}

// ── Lookup and price check ───────────────────────────────────────────────────

/** Search results (name, brand, SKU, code or barcode): the till's own stock lookup. */
export const teamSearch = stockLookup;

/** One item for the price check: prices (walk-in, member, any special), stock here and nearby, and the product's facts. */
export async function teamItem(storeId: string, variantId: string, now = new Date()) {
  const v = await db.variant.findFirst({
    where: { id: variantId, active: true, product: { status: "ACTIVE" } },
    select: {
      id: true, sku: true, barcode: true, name: true, priceCents: true,
      storeVariants: { where: { storeId }, select: { priceCents: true } },
      product: {
        select: {
          id: true, slug: true, name: true, tagline: true, brand: true, description: true, strain: true, indicaPct: true, regClass: true, categoryId: true,
          thcMin: true, thcMax: true, cbdMin: true, cbdMax: true, effects: true, flavours: true, netContent: true, netUnit: true, ingredients: true,
          category: { select: { name: true } },
          variants: { where: { active: true }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } },
        },
      },
    },
  });
  if (!v) return null;
  const [store, lists, classes, settings, promos, hits] = await Promise.all([
    db.store.findUniqueOrThrow({ where: { id: storeId }, select: { regionId: true } }),
    activePriceLists(now),
    getClasses(),
    getSettings(),
    activePromotions({ storeId, channel: "POS", at: now }),
    stockLookup(storeId, v.sku),
  ]);
  const p = v.product;
  const incentives = !classes.noIncentives.includes(p.regClass);
  const walkIn: PriceContext = { storeId, regionId: store.regionId, channel: "POS", member: false, tier: null, at: now };
  const member: PriceContext = { ...walkIn, member: true, tier: "SEED", tierPct: settings.loyalty.tierSavingsPct.SEED };
  const item = { variantId: v.id, rrpCents: v.priceCents, storeShelfCents: v.storeVariants[0]?.priceCents ?? null, qty: 1, incentives };
  const price = resolvePrice(item, lists, walkIn);
  const mine = incentives && !(settings.loyalty.noStackOnSpecials && onMultiDeal(promos, { productId: p.id, categoryId: p.categoryId })) ? resolvePrice(item, lists, member) : null;
  // Deals that name this product or its category (voucher-code deals are the member's to bring, so not listed).
  const deals = incentives ? promos.filter((d) => !d.code && (d.productIds.includes(p.id) || d.categoryIds.includes(p.categoryId))).map((d) => ({ name: d.name, description: d.description, endsAt: d.endsAt })) : [];
  const hit = hits.find((h) => h.variantId === v.id);
  return {
    variantId: v.id, sku: v.sku, barcode: v.barcode, variant: v.name, ranged: v.storeVariants.length > 0,
    product: {
      ...p,
      effects: asList<string>(p.effects),
      flavours: asList<string>(p.flavours),
      category: p.category.name,
    },
    priceCents: price.unitCents,
    wasCents: price.shelfCents > price.unitCents ? price.shelfCents : null,
    saleUntil: price.shelfCents > price.unitCents ? price.validUntil : null,
    memberCents: mine && mine.unitCents < price.unitCents ? mine.unitCents : null,
    noIncentives: !incentives,
    deals,
    here: hit?.here ?? { onHand: 0, reserved: 0, available: 0 },
    nearby: hit?.nearby ?? [],
  };
}
export type TeamItem = NonNullable<Awaited<ReturnType<typeof teamItem>>>;

// ── Stock take ───────────────────────────────────────────────────────────────

/** The store's open stock take asked for (the newest, when none is or it has closed) with its lines, and the other open ones; expected counts left out when blind. */
export async function openTake(storeId: string, id?: string) {
  const open = await db.stockTake.findMany({ where: { storeId, status: "COUNTING" }, orderBy: { createdAt: "desc" }, take: 20, select: { id: true, number: true, scope: true, blind: true, createdAt: true } });
  const take = open.find((t) => t.id === id) ?? open[0];
  if (!take) return null;
  const lines = await db.stockTakeLine.findMany({
    where: { stockTakeId: take.id },
    select: { id: true, expectedQty: true, countedQty: true, batchId: true, variant: { select: { name: true, sku: true, barcode: true, product: { select: { name: true } } } } },
  });
  const batches = new Map((await inBatches([...new Set(lines.map((l) => l.batchId))], (part) => db.batch.findMany({ where: { id: { in: part } }, select: { id: true, code: true } }))).map((b) => [b.id, b.code]));
  return {
    ...take,
    others: open.filter((t) => t.id !== take.id),
    lines: lines
      .map((l) => ({
        id: l.id, name: l.variant.product.name, variant: l.variant.name, sku: l.variant.sku, barcode: l.variant.barcode,
        batch: batches.get(l.batchId) ?? null, counted: l.countedQty, expected: take.blind ? null : l.expectedQty,
      }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.variant.localeCompare(b.variant)),
  };
}
