// Pure promotion engine.
//
// Order of play (predictable, no double-dipping):
//   1. Unit deals (MULTIBUY bundles and BUY_X_GET_Y bonus buys) claim the units they use.
//   2. Line deals: the single best PERCENT / targeted FIXED discount on each remaining unit.
//   3. Basket deal: the best untargeted FIXED amount, spread across lines so VAT per line stays right.
//   4. Points multiplier: the highest applicable.
// Deals that are close but not yet triggered come back as `suggestions` ("add 1 more pre-roll…")
// so tills and the web shop can prompt the complementary item.
import { allocateProportionally } from "./money";
import { POINT_VALUE_CENTS } from "./loyalty-rules";

export type PromoKind = "PERCENT" | "FIXED" | "MULTIPLIER" | "BUY_X_GET_Y" | "MULTIBUY";

export type PromoInput = {
  id: string;
  name: string;
  code?: string | null;
  kind: PromoKind;
  value: number;
  categoryIds: string[];
  productIds: string[];
  minSpendCents: number;
  buyQty?: number | null;
  getQty?: number | null;
  rewardPercent?: number | null;
  rewardCategoryIds?: string[];
  rewardProductIds?: string[];
};

export type PricedLine = { key: string; productId: string; categoryId: string; qty: number; unitPriceCents: number; noPromo?: boolean };

export type Suggestion = { promoId: string; name: string; message: string; productIds: string[]; categoryIds: string[] };

export type PromoResult = {
  lines: { key: string; grossCents: number; discountCents: number; totalCents: number; promoId?: string; byPromo: Record<string, number>; deal?: boolean }[];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  pointsMultiplier: number;
  applied: { id: string; name: string; discountCents: number }[];
  suggestions: Suggestion[];
  codeError?: string;
};

const targets = (ids: { productIds: string[]; categoryIds: string[] }, l: { productId: string; categoryId: string }) =>
  (!ids.productIds.length && !ids.categoryIds.length) || ids.productIds.includes(l.productId) || ids.categoryIds.includes(l.categoryId);

const rewardTargets = (p: PromoInput) =>
  p.rewardProductIds?.length || p.rewardCategoryIds?.length
    ? { productIds: p.rewardProductIds ?? [], categoryIds: p.rewardCategoryIds ?? [] }
    : { productIds: p.productIds, categoryIds: p.categoryIds };

const sameTargets = (p: PromoInput) => !(p.rewardProductIds?.length || p.rewardCategoryIds?.length);

type Unit = { line: number; price: number; discount: number; claimed: boolean; promoId?: string };

/**
 * How many times each named-product bundle applies per variant for the lowest total: with 4g R100, 5g R120 and 10g R220
 * on one strain, 8g is two 4g deals (R200), not one 5g deal and three single grams. Keyed `promoId:lineKey`.
 */
function planBundles(deals: PromoInput[], lines: PricedLine[], units: Unit[]) {
  const plan = new Map<string, number>();
  const pools = new Map<string, Unit[]>();
  for (const u of units) if (!u.claimed) pools.set(lines[u.line].key, [...(pools.get(lines[u.line].key) ?? []), u]);
  for (const [key, pool] of pools) {
    const own = deals.filter((p) => targets(p, lines[pool[0].line]));
    if (!own.length) continue;
    const best = [0]; // best[q]: the lowest total for q units; pick[q]: the bundle that ends it, null = a single unit
    const pick: (PromoInput | null)[] = [null];
    for (let q = 1; q <= pool.length; q++) {
      best[q] = best[q - 1] + pool[q - 1].price;
      pick[q] = null;
      for (const p of own) if (p.buyQty! <= q && best[q - p.buyQty!] + p.value < best[q]) (best[q] = best[q - p.buyQty!] + p.value), (pick[q] = p);
    }
    for (let q = pool.length; q > 0; q -= pick[q]?.buyQty ?? 1) if (pick[q]) plan.set(`${pick[q]!.id}:${key}`, (plan.get(`${pick[q]!.id}:${key}`) ?? 0) + 1);
  }
  return plan;
}

export function applyPromotions(lines: PricedLine[], promos: PromoInput[], code?: string | null): PromoResult {
  const fullSubtotal = lines.reduce((s, l) => s + l.qty * l.unitPriceCents, 0);
  // Lines excluded from incentives (e.g. medicines under s18A) neither get nor unlock deals.
  const subtotal = lines.filter((l) => !l.noPromo).reduce((s, l) => s + l.qty * l.unitPriceCents, 0);
  const wanted = code?.trim().toUpperCase() || null;
  let codeError: string | undefined;
  const codePromo = wanted ? promos.find((p) => p.code?.toUpperCase() === wanted) : undefined;
  if (wanted && !codePromo) codeError = "That code isn't valid right now";
  else if (codePromo && subtotal < codePromo.minSpendCents) codeError = `Spend R${codePromo.minSpendCents / 100} to use ${codePromo.code}`;

  const live = promos.filter((p) => !p.code || p === codePromo);
  const eligible = live.filter((p) => subtotal >= p.minSpendCents);
  const applied = new Map<string, { id: string; name: string; discountCents: number }>();
  const credit = (p: PromoInput, amt: number) => {
    const a = applied.get(p.id) ?? { id: p.id, name: p.name, discountCents: 0 };
    a.discountCents += amt;
    applied.set(p.id, a);
  };
  const suggestions: Suggestion[] = [];
  const suggest = (p: PromoInput, message: string, t = rewardTargets(p)) =>
    suggestions.push({ promoId: p.id, name: p.name, message, productIds: t.productIds, categoryIds: t.categoryIds });

  // Expand to units, most expensive first (customers get the cheapest item as the reward).
  const units: Unit[] = lines
    .flatMap((l, i) => Array.from({ length: l.qty }, () => ({ line: i, price: l.unitPriceCents, discount: 0, claimed: !!l.noPromo })))
    .sort((a, b) => b.price - a.price);
  const free = (t: { productIds: string[]; categoryIds: string[] }) => units.filter((u) => !u.claimed && targets(t, lines[u.line]));

  // 1a. Multi-buys: any N qualifying items for a fixed price.
  // Cheapest per item first: with "5g for R125" and "10g for R175" on one strain, 10g must cost R175, not two 5g deals.
  // Bundles on named products follow the cheapest combination (planBundles); category-wide ones take what is left.
  const multi = eligible.filter((x) => x.kind === "MULTIBUY" && (x.buyQty ?? 0) > 1).sort((a, b) => a.value / a.buyQty! - b.value / b.buyQty!);
  const plan = planBundles(multi.filter((p) => p.productIds.length), lines, units);
  for (const p of multi) {
    const n = p.buyQty!;
    // A deal on named products is one strain, one size: units group per variant. A category-wide deal mixes freely.
    const all = free(p);
    const pools = p.productIds.length ? [...new Set(all.map((u) => lines[u.line].key))].map((k) => all.filter((u) => lines[u.line].key === k)) : [all];
    let left = 0, any = false;
    for (const pool of pools) {
      const fit = Math.floor(pool.length / n);
      const groups = p.productIds.length && pool.length ? Math.min(fit, plan.get(`${p.id}:${lines[pool[0].line].key}`) ?? 0) : fit;
      for (let g = 0; g < groups; g++) {
        const group = pool.slice(g * n, g * n + n);
        const total = group.reduce((s, u) => s + u.price, 0);
        if (total <= p.value) continue;
        const parts = allocateProportionally(total - p.value, group.map((u) => u.price));
        group.forEach((u, i) => Object.assign(u, { discount: parts[i], claimed: true, promoId: p.id }));
        credit(p, total - p.value);
      }
      any ||= pool.length > 0;
      left = Math.max(left, pool.length % n);
    }
    if (any && left > 0) suggest(p, `Add ${n - left} more to get ${n} for R${p.value / 100}`, p);
  }

  // 1b. Bonus buys: buy X (or spend Y) and get Z at a discount / free.
  for (const p of live.filter((x) => x.kind === "BUY_X_GET_Y" && (x.getQty ?? 0) > 0)) {
    const pct = Math.min(100, p.rewardPercent ?? 100);
    const get = p.getQty!;
    const reward = rewardTargets(p);
    // "Spend R600, get the grinder free": the grinder itself does not count towards the R600.
    const spend = sameTargets(p) ? subtotal : subtotal - free(reward).sort((a, b) => a.price - b.price).slice(0, get).reduce((s, u) => s + u.price, 0);
    if (spend < p.minSpendCents) {
      if (spend >= p.minSpendCents * 0.7) suggest(p, `Spend R${Math.ceil((p.minSpendCents - spend) / 100)} more to unlock: ${p.name}`);
      continue;
    }
    let entitled: number;
    if (sameTargets(p) && p.buyQty) {
      // Same pool (e.g. buy 2 get 1): walk groups of buy+get, rewarding the cheapest in each group.
      const pool = free(p);
      const size = p.buyQty + get;
      entitled = 0;
      for (let g = 0; g + size <= pool.length; g += size) {
        for (const u of pool.slice(g + p.buyQty, g + size)) {
          u.discount = Math.round((u.price * pct) / 100);
          u.claimed = true;
          u.promoId = p.id;
          credit(p, u.discount);
        }
        for (const u of pool.slice(g, g + p.buyQty)) u.claimed = true;
        entitled += get;
      }
      const rem = pool.length % size;
      if (rem >= p.buyQty) suggest(p, `Add ${size - rem} more and ${pct === 100 ? "it's free" : `get ${pct}% off`} (${p.name})`, p);
      else if (entitled === 0 && pool.length > 0) suggest(p, `Add ${p.buyQty - rem} more to unlock ${p.name}`, p);
      continue;
    }
    const triggers = p.buyQty ? Math.floor(free(p).filter((u) => !targets(reward, lines[u.line]) || !sameTargets(p)).length / p.buyQty) : 1;
    entitled = triggers * get;
    const used = p.buyQty ? free(p).slice(0, triggers * p.buyQty).filter((u) => !targets(reward, lines[u.line])) : [];
    const rewards = free(reward).filter((u) => !used.includes(u)).sort((a, b) => a.price - b.price).slice(0, entitled);
    // Only triggers that actually earned a reward are used up; the rest keep their line deals.
    for (const u of used.slice(0, Math.ceil(rewards.length / get) * (p.buyQty ?? 0))) u.claimed = true;
    for (const u of rewards) {
      u.discount = Math.round((u.price * pct) / 100);
      u.claimed = true;
      u.promoId = p.id;
      credit(p, u.discount);
    }
    if (entitled > rewards.length)
      suggest(p, `${pct === 100 ? "Free" : `${pct}% off`} with your basket. Add it: ${p.name}`);
  }

  // 2. Best line-level discount on unclaimed units.
  for (const u of units.filter((x) => !x.claimed)) {
    const l = lines[u.line];
    let best = 0;
    let bestPromo: PromoInput | undefined;
    for (const p of eligible) {
      if (!targets(p, l) || !(p.productIds.length || p.categoryIds.length || p.kind === "PERCENT")) continue;
      const d = p.kind === "PERCENT" ? Math.round((u.price * p.value) / 100) : p.kind === "FIXED" ? Math.min(u.price, p.value) : 0;
      if (d > best) (best = d), (bestPromo = p);
    }
    if (bestPromo) {
      u.discount = best;
      u.promoId = bestPromo.id;
      credit(bestPromo, best);
    }
  }

  const out = lines.map((l, i) => {
    const mine = units.filter((u) => u.line === i);
    const discount = mine.reduce((s, u) => s + u.discount, 0);
    const gross = l.qty * l.unitPriceCents;
    const promoId = mine.find((u) => u.promoId)?.promoId;
    const byPromo: Record<string, number> = {}; // unit-level discount per promotion (funding attribution)
    for (const u of mine) if (u.promoId) byPromo[u.promoId] = (byPromo[u.promoId] ?? 0) + u.discount;
    // `deal`: a unit deal used this line, paid units included (the two you pay for in "buy 2 get 1 free", the trigger in "buy A get B").
    return { key: l.key, grossCents: gross, discountCents: discount, totalCents: gross - discount, promoId, byPromo, deal: !l.noPromo && mine.some((u) => u.claimed) };
  });

  // 3. Basket-level fixed amount ("R50 off orders over R500").
  const cartFixed = eligible
    .filter((p) => p.kind === "FIXED" && !p.productIds.length && !p.categoryIds.length)
    .sort((a, b) => b.value - a.value)[0];
  if (cartFixed) {
    const weights = out.map((l, i) => (lines[i].noPromo ? 0 : l.totalCents));
    const remaining = weights.reduce((s, w) => s + w, 0);
    const amt = Math.min(cartFixed.value, remaining);
    const parts = allocateProportionally(amt, weights);
    out.forEach((l, i) => {
      l.discountCents += parts[i];
      l.totalCents -= parts[i];
    });
    credit(cartFixed, amt);
  }

  // 4. Points multiplier.
  const multipliers = eligible.filter((p) => p.kind === "MULTIPLIER");
  const multiplier = Math.max(1, ...multipliers.map((p) => p.value / 100));
  for (const p of multipliers) if (p.value / 100 === multiplier && multiplier > 1) credit(p, 0);

  const discount = out.reduce((s, l) => s + l.discountCents, 0);
  return {
    lines: out,
    subtotalCents: fullSubtotal,
    discountCents: discount,
    totalCents: fullSubtotal - discount,
    pointsMultiplier: multiplier,
    applied: [...applied.values()],
    suggestions,
    codeError,
  };
}

/** Plain-English description of a deal for shelf talkers, receipts and the web shop. */
export function describePromo(p: PromoInput) {
  switch (p.kind) {
    case "PERCENT":
      return `${p.value}% off`;
    case "FIXED":
      return `R${p.value / 100} off${p.productIds.length || p.categoryIds.length ? " each" : ""}${p.minSpendCents ? ` when you spend R${p.minSpendCents / 100}` : ""}`;
    case "MULTIPLIER":
      return `${p.value / 100}× points`;
    case "MULTIBUY":
      return `Any ${p.buyQty} for R${p.value / 100}`;
    case "BUY_X_GET_Y": {
      const reward = (p.rewardPercent ?? 100) >= 100 ? "free" : `${p.rewardPercent}% off`;
      if (!p.buyQty) return `Spend R${p.minSpendCents / 100}, get ${p.getQty} ${reward}`;
      return `Buy ${p.buyQty}, get ${p.getQty} ${reward}`;
    }
  }
}

/** Lowest VAT-inclusive unit price that keeps `floorPct` margin on a VAT-exclusive cost (0 when there's no floor or no cost). */
export const floorUnitCents = (costExclCents: number, floorPct: number) =>
  costExclCents > 0 && floorPct > 0 && floorPct < 100 ? Math.ceil((costExclCents * 1.15) / (1 - floorPct / 100)) : 0;

export type GuardedLine = PricedLine & {
  altUnitCents: number; // the walk-in price (no tier saving)
  floorCents?: number; // floorUnitCents for this line; 0 = no floor
  qtyBreak?: boolean; // priced by a quantity-break price list ("5g for R100" as a list)
  onSale?: boolean; // priced by a dated sale price list below the usual price
};

/** On a multi-buy or bonus buy, a product has no member price at any quantity while rewards don't stack (the walk-in price is charged). */
export const onMultiDeal = (promos: PromoInput[], l: { productId: string; categoryId: string }) =>
  promos.some((p) => !p.code && (p.kind === "MULTIBUY" || p.kind === "BUY_X_GET_Y") && (p.productIds.length > 0 || p.categoryIds.length > 0) && targets(p, l));

/**
 * Rewards never stack on a deal, and never sell below the margin floor.
 * - Tier saving stops at the floor (never above the walk-in price).
 * - With `noStack`, a product on a multi-buy or bonus buy is the walk-in price at any quantity, and a line a deal touched (multibuy, buy-x-get-y, a line promo, a My Deal, a quantity break) is repriced
 *   at the walk-in price and earns no points: the deal price is the reward.
 * - A line that would end below the floor once its points are paid (earnPer100 points per R100, 1 point = POINT_VALUE_CENTS) earns none.
 * `fixed` keeps the units given (offline till sales, priced on the till) and only decides earn.
 */
export function applyGuarded(lines: GuardedLine[], promos: PromoInput[], code: string | null | undefined, opts: { noStack: boolean; earnPer100: number; fixed?: boolean }) {
  const clamp = (l: GuardedLine) => (opts.fixed || l.unitPriceCents >= l.altUnitCents ? l.unitPriceCents : Math.max(l.unitPriceCents, Math.min(l.altUnitCents, l.floorCents ?? 0)));
  // A product on a multi-buy or bonus buy is a promotion item whatever the quantity: 3g of a "5g for R125" strain is the
  // walk-in price, with no tier saving. It still earns points until a deal prices it.
  const onDeal = (l: GuardedLine) => opts.noStack && !opts.fixed && !l.noPromo && onMultiDeal(promos, l);
  let units = lines.map((l) => (onDeal(l) ? Math.max(clamp(l), l.altUnitCents) : clamp(l)));
  const run = () => applyPromotions(lines.map((l, i) => ({ ...l, unitPriceCents: units[i] })), promos, code);
  let r = run();
  const special = lines.map((l, i) => opts.noStack && !l.noPromo && (!!l.qtyBreak || !!l.onSale || r.lines[i].deal || Object.values(r.lines[i].byPromo).some((c) => c > 0)));
  if (!opts.fixed && special.some((s, i) => s && units[i] < lines[i].altUnitCents)) {
    const member = units;
    units = units.map((u, i) => (special[i] ? Math.max(u, lines[i].altUnitCents) : u));
    r = run();
    // A deal must never cost a member more than their own price without it (a 5% promotion against a 10% tier):
    // when it does, the basket is priced without the deals, at the member's prices, and earns points as usual.
    if (!code) {
      const own = lines.map((l) => opts.noStack && !l.noPromo && (!!l.qtyBreak || !!l.onSale));
      const plainUnits = member.map((u, i) => (own[i] ? Math.max(u, lines[i].altUnitCents) : u));
      const plain = applyPromotions(lines.map((l, i) => ({ ...l, unitPriceCents: plainUnits[i] })), [], null);
      if (plain.totalCents < r.totalCents) {
        units = plainUnits;
        r = plain;
        own.forEach((s, i) => (special[i] = s));
      }
    }
  }
  const reason = lines.map((l, i): "special" | "floor" | undefined => {
    if (l.noPromo) return undefined;
    if (special[i]) return "special";
    const floor = l.floorCents ?? 0;
    return floor && r.lines[i].totalCents * (1 - (opts.earnPer100 * POINT_VALUE_CENTS) / 10_000) < floor * l.qty ? "floor" : undefined;
  });
  return { r, units, reason };
}
