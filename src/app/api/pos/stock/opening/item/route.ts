// A new stock item from the till, during the store's opening count only. Without `confirm` it answers with the tidied
// item and what is wrong with it; with `confirm` it checks everything again, then loads it. `{ variantId }` puts an item
// the catalogue already has on this store's list.
import { z } from "zod";
import { db, prismaCode } from "@/server/db";
import { audit } from "@/server/audit";
import { background } from "@/server/background";
import { openingCountOpen } from "@/server/inventory";
import { actorOf, json, PosError, readBody, withStaff, type PosStaff } from "@/server/pos/http";
import { assignProductCodes } from "@/server/product-codes";
import { getSettings } from "@/server/settings";
import { pushToStaff } from "@/server/staff-push";
import { generateProductPhoto, standInPhoto } from "@/server/shop/images";
import { asList } from "@/lib/json-list";
import { DEFAULT_LEGAL_BASIS, type RegClass } from "@/lib/compliance";
import { slugify } from "@/lib/format";
import { exVat } from "@/lib/money";
import { CATEGORY_RULES, checkNewItem, classFor, draftDescription, gramsOf, tobaccoRelatedFor, usageFor, type KnownItem, type NewItemInput } from "@/lib/new-item";

const Item = z.object({
  name: z.string().max(200),
  variant: z.string().max(100),
  category: z.string().max(60),
  priceCents: z.number().int().max(100_000_000),
  confirm: z.boolean().optional(),
});
const Body = z.union([z.object({ variantId: z.string().min(1).max(60) }), Item]);

const usable = (k: KnownItem) => k.active && k.productStatus === "ACTIVE";
const switchedOff = (label: string) => new PosError(`${label} is in the catalogue but switched off. Ask HQ to switch it on`, 409, "ASK_HQ");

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
    throw new PosError("This store's licence does not cover this kind of product", 422, "NOT_LICENSED");
}

/** Two tills can pick the same next code; the one that loses the race looks again and only fills what is still missing. */
const assignCodes = () => assignProductCodes().catch((e) => (prismaCode(e) === "P2002" ? assignProductCodes() : Promise.reject(e)));

/** Puts an existing item on this store's list. Safe to repeat. */
async function useExisting(pos: PosStaff, variantId: string) {
  const storeId = pos.device.storeId;
  const v = await db.variant.findUnique({ where: { id: variantId }, select: { id: true, sku: true, name: true, active: true, product: { select: { name: true, status: true, regClass: true } } } });
  if (!v) throw new PosError("That item is no longer in the catalogue", 404);
  if (!v.active || v.product.status !== "ACTIVE") throw switchedOff(`${v.product.name}, ${v.name}`);
  await checkLicence(storeId, v.product.regClass);
  const key = { storeId_variantId: { storeId, variantId } };
  if (!(await db.storeVariant.findUnique({ where: key }))) {
    await db.storeVariant.upsert({ where: key, update: {}, create: { storeId, variantId } });
    await audit(db, actorOf(pos), "variant.range", { storeId, entity: "Variant", entityId: variantId, data: { sku: v.sku, ranged: 1, source: "opening count" } });
  }
  await assignCodes(); // also finishes an earlier try that stopped after the item was saved
  return json({ variantId, created: false });
}

export const POST = withStaff(async (req, pos) => {
  const storeId = pos.device.storeId;
  const body = await readBody(req, Body);
  if (!(await openingCountOpen(storeId))) throw new PosError("The opening count is closed: ask HQ to add new products", 409, "OPENING_CLOSED");
  if ("variantId" in body) return useExisting(pos, body.variantId);

  const input: NewItemInput = { name: body.name, variant: body.variant, category: body.category, priceCents: body.priceCents };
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

    if (!body.confirm) {
      const on = new Set(known.filter(usable).map((k) => k.variantId));
      return json({
        name, variant, sku, errors, warnings,
        similar: check.similar.filter((s) => on.has(s.variantId)),
        exact: exact && { variantId: exact.variantId, label: `${exact.name}, ${exact.variant}`, priceCents: exact.priceCents, usable: usable(exact) },
        newSize: !!sameProduct,
      });
    }
    if (exact) return useExisting(pos, exact.variantId);
    if (errors.length) throw new PosError(errors[0], 422, "CHECK_ITEM");

    const regClass = classFor(name, input.category);
    await checkLicence(storeId, regClass);
    let slug = base;
    for (let n = 2; bySlug.has(slug); n++) slug = `${base}-${n}`;
    const productId = sameProduct?.productId ?? crypto.randomUUID();
    const variantId = crypto.randomUUID();
    const costCents = Math.round(input.priceCents * CATEGORY_RULES[input.category].costRate);
    // HQ confirms both later. Until then the trade price sits halfway between that cost and the shelf price without VAT,
    // so a trade buyer never pays less than cost.
    const wholesaleCents = Math.round((costCents + exVat(input.priceCents)) / 2);
    const by = actorOf(pos);
    const source = "opening count";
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
      ]);
    } catch (e) {
      if (prismaCode(e) === "P2002" && tries < 3) continue;
      throw e;
    }
    await assignCodes();
    if (!sameProduct) background("New item photo", generateProductPhoto(productId, name, input.category));
    background("New item notice to HQ", tellHq(storeId, `${name}, ${variant}`, productId, pos.user.name));
    return json({ variantId, created: true });
  }
});

async function tellHq(storeId: string, label: string, productId: string, by: string) {
  const [store, hq] = await Promise.all([
    db.store.findUniqueOrThrow({ where: { id: storeId }, select: { name: true } }),
    db.user.findMany({ where: { role: { in: ["HQ_ADMIN", "HQ_STAFF"] }, active: true }, select: { id: true } }),
  ]);
  await pushToStaff(hq.map((u) => u.id), { title: `New item to check · ${store.name}`, body: `${by} added ${label} at the till. Check the spelling, price and photo`, url: `/hq/catalogue/${productId}` });
}
