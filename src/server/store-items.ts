// A new stock item added by a store, from the till's opening count or a back-office stock take. Without `confirm` it
// answers with the tidied item and what is wrong with it; with `confirm` it checks everything again, then saves it,
// with its deal if one was given, and puts it on the store's list.
import { db, prismaCode } from "./db";
import { audit, type Actor } from "./audit";
import { background } from "./background";
import { assignProductCodes } from "./product-codes";
import { getSettings } from "./settings";
import { pushToStaff } from "./staff-push";
import { generateProductPhoto, standInPhoto } from "./shop/images";
import { asList } from "@/lib/json-list";
import { DEFAULT_LEGAL_BASIS, type RegClass } from "@/lib/compliance";
import { slugify } from "@/lib/format";
import { exVat, zar } from "@/lib/money";
import { CATEGORY_RULES, checkNewItem, classFor, draftDescription, gramsOf, tobaccoRelatedFor, usageFor, type KnownItem, type NewItemInput } from "@/lib/new-item";

export class ItemError extends Error {
  constructor(message: string, public status = 400, public code?: string) {
    super(message);
  }
}
type By = { storeId: string; actor: Actor; byName: string; source: string };
/** `dealQty` for `dealCents` is "5 for R100": the units bought together and what they cost together. Optional. */
export type StoreItem = NewItemInput & { dealQty?: number | null; dealCents?: number | null };

const usable = (k: KnownItem) => k.active && k.productStatus === "ACTIVE";
const switchedOff = (label: string) => new ItemError(`${label} is in the catalogue but switched off. Ask HQ to switch it on`, 409, "ASK_HQ");

async function load() {
  const [products, categories] = await Promise.all([
    db.product.findMany({
      select: { id: true, slug: true, name: true, status: true, category: { select: { slug: true } }, variants: { select: { id: true, sku: true, name: true, priceCents: true, active: true } } },
    }),
    db.category.findMany({ select: { id: true, slug: true, name: true } }),
  ]);
  return {
    known: products.flatMap((p) =>
      p.variants.map((v): KnownItem => ({ productId: p.id, variantId: v.id, name: p.name, variant: v.name, category: p.category.slug, priceCents: v.priceCents, productStatus: p.status, active: v.active })),
    ),
    skus: new Set(products.flatMap((p) => p.variants.map((v) => v.sku))),
    bySlug: new Map(products.map((p) => [p.slug, p])),
    categoryId: new Map(categories.map((c) => [c.slug, c.id])),
    categoryNames: Object.fromEntries(categories.map((c) => [c.slug, c.name])),
  };
}

/** The till hides a class the store holds no licence for, so an item it could never see is refused here. */
async function checkLicence(storeId: string, regClass: RegClass) {
  const [store, settings] = await Promise.all([db.store.findUniqueOrThrow({ where: { id: storeId }, select: { licences: true } }), getSettings()]);
  if (settings.compliance.licensedOnly.includes(regClass) && !asList<RegClass>(store.licences).includes(regClass))
    throw new ItemError("This store's licence does not cover this kind of product", 422, "NOT_LICENSED");
}

/** Two tills can pick the same next code; the one that loses the race looks again and only fills what is still missing. */
const assignCodes = () => assignProductCodes().catch((e) => (prismaCode(e) === "P2002" ? assignProductCodes() : Promise.reject(e)));

/** Puts an existing item on this store's list. Safe to repeat. */
export async function useExistingItem(a: By, variantId: string) {
  const storeId = a.storeId;
  const v = await db.variant.findUnique({ where: { id: variantId }, select: { id: true, sku: true, name: true, active: true, product: { select: { name: true, status: true, regClass: true } } } });
  if (!v) throw new ItemError("That item is no longer in the catalogue", 404);
  if (!v.active || v.product.status !== "ACTIVE") throw switchedOff(`${v.product.name}, ${v.name}`);
  await checkLicence(storeId, v.product.regClass);
  const key = { storeId_variantId: { storeId, variantId } };
  if (!(await db.storeVariant.findUnique({ where: key }))) {
    await db.storeVariant.upsert({ where: key, update: {}, create: { storeId, variantId } });
    await audit(db, a.actor, "variant.range", { storeId, entity: "Variant", entityId: variantId, data: { sku: v.sku, ranged: 1, source: a.source } });
  }
  await assignCodes(); // also finishes an earlier try that stopped after the item was saved
  return { variantId, created: false as const };
}


export async function addStoreItem(a: By & { item: StoreItem; confirm?: boolean }) {
  const storeId = a.storeId;
  const input: NewItemInput = { name: a.item.name, variant: a.item.variant, category: a.item.category, priceCents: a.item.priceCents };
  // A second tap or another till can save the same item between the check and the write. The unique SKU and slug stop
  // the duplicate, and the next round finds the saved item as an exact match.
  for (let tries = 0; ; tries++) {
    const { known, skus, bySlug, categoryId, categoryNames } = await load();
    const check = checkNewItem(input, known, skus, categoryNames);
    const { name, variant, sku, warnings, exact, sameProduct } = check;
    const errors = [...check.errors];
    if (CATEGORY_RULES[input.category] && !categoryId.has(input.category)) errors.push("Choose a category from the list");
    // A product HQ is still busy with has no sizes yet, so the checks above cannot see it.
    const base = slugify(name);
    const unfinished = bySlug.get(base);
    if (sameProduct ? sameProduct.productStatus !== "ACTIVE" : !exact && unfinished && !unfinished.variants.length)
      errors.push(`${name} is in the catalogue but switched off or not finished. Ask HQ to switch it on`);

    // A deal has to save money, and it belongs to the whole product: a new size of a product we have keeps HQ's deal.
    const deal = a.item.dealQty && a.item.dealCents ? { qty: a.item.dealQty, cents: a.item.dealCents } : null;
    if (!!a.item.dealQty !== !!a.item.dealCents) errors.push("A deal needs both how many and the price for them together");
    else if (deal && deal.cents >= deal.qty * input.priceCents) errors.push(`${deal.qty} at the shelf price is ${zar(deal.qty * input.priceCents)}: the deal must cost less than that`);
    else if (deal && sameProduct) errors.push(`${name} is already in the catalogue: ask HQ to change its deal`);

    if (!a.confirm) {
      const on = new Set(known.filter(usable).map((k) => k.variantId));
      return {
        name, variant, sku, errors, warnings,
        similar: check.similar.filter((s) => on.has(s.variantId)),
        exact: exact && { variantId: exact.variantId, label: `${exact.name}, ${exact.variant}`, priceCents: exact.priceCents, usable: usable(exact) },
        newSize: !!sameProduct,
      };
    }
    if (exact) return useExistingItem(a, exact.variantId);
    if (errors.length) throw new ItemError(errors[0], 422, "CHECK_ITEM");

    const regClass = classFor(name, input.category);
    await checkLicence(storeId, regClass);
    let slug = base;
    for (let n = 2; bySlug.has(slug); n++) slug = `${base}-${n}`;
    const productId = sameProduct?.productId ?? crypto.randomUUID();
    const variantId = crypto.randomUUID();
    const promoId = crypto.randomUUID();
    const costCents = Math.round(input.priceCents * CATEGORY_RULES[input.category].costRate);
    // HQ confirms both later. Until then the trade price sits halfway between that cost and the shelf price without VAT,
    // so a trade buyer never pays less than cost.
    const wholesaleCents = Math.round((costCents + exVat(input.priceCents)) / 2);
    const by = a.actor;
    const source = a.source;
    const photo = sameProduct ? null : await standInPhoto(categoryId.get(input.category)!, input.category);
    try {
      // One batch, so the item, its size, this store's list and the audit rows are saved together or not at all.
      await db.$transaction([
        ...(sameProduct
          ? []
          : [
              db.product.create({
                data: {
                  id: productId, slug, name, categoryId: categoryId.get(input.category)!, regClass, legalBasis: DEFAULT_LEGAL_BASIS[regClass], status: "ACTIVE",
                  description: draftDescription(name, variant, input.category), usage: usageFor(name, input.category).join("\n"), tobaccoRelated: tobaccoRelatedFor(name, input.category),
                },
              }),
              audit(db, by, "product.create", { storeId, entity: "Product", entityId: productId, data: { name, regClass, status: "ACTIVE", source } }),
              ...(photo ? [db.productImage.create({ data: { productId, uploadId: photo, alt: name } })] : []),
            ]),
        db.variant.create({ data: { id: variantId, productId, sku, name: variant, grams: gramsOf(variant, input.category), priceCents: input.priceCents, wholesaleCents, costCents } }),
        audit(db, by, "variant.create", { storeId, entity: "Variant", entityId: variantId, data: { sku, priceCents: input.priceCents, ranged: 1, source } }),
        db.storeVariant.create({ data: { storeId, variantId } }),
        ...(deal
          ? [
              db.promotion.create({
                data: {
                  id: promoId, name: `${name}: ${deal.qty} for ${zar(deal.cents)}`, description: `${deal.qty} of ${name} for ${zar(deal.cents)}.`, kind: "MULTIBUY", value: deal.cents, buyQty: deal.qty,
                  productIds: [productId], channels: ["POS", "ONLINE"], startsAt: new Date(), endsAt: new Date("2099-12-31T21:59:00.000Z"),
                },
              }),
              audit(db, by, "promotion.create", { storeId, entity: "Promotion", entityId: promoId, data: { name, buyQty: deal.qty, value: deal.cents, source } }),
            ]
          : []),
      ]);
    } catch (e) {
      if (prismaCode(e) === "P2002" && tries < 3) continue;
      throw e;
    }
    await assignCodes();
    if (!sameProduct) background("New item photo", generateProductPhoto(productId, name, input.category));
    background("New item notice to HQ", tellHq(storeId, `${name}, ${variant}`, productId, a.byName));
    return { variantId, created: true as const };
  }
}

async function tellHq(storeId: string, label: string, productId: string, by: string) {
  const [store, hq] = await Promise.all([
    db.store.findUniqueOrThrow({ where: { id: storeId }, select: { name: true } }),
    db.user.findMany({ where: { role: { in: ["HQ_ADMIN", "HQ_STAFF"] }, active: true }, select: { id: true } }),
  ]);
  await pushToStaff(hq.map((u) => u.id), { title: `New item to check · ${store.name}`, body: `${by} added ${label}. Check the spelling, price, deal and photo`, url: `/hq/catalogue/${productId}` });
}
