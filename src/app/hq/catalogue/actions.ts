"use server";
import { revalidatePath } from "next/cache";
import { vatOnExcl, zar } from "@/lib/money";
import { redirect } from "next/navigation";
import { db, tx } from "@/server/db";
import { audit } from "@/server/audit";
import { assignProductCodes } from "@/server/product-codes";
import { guard, DENIED, fail, done, type ActionState } from "@/server/hq/guard";
import { announced, announceProducts } from "@/server/studio";
import { str, opt, bool, list, parseNum, parseRand, parseInt10, splitList, slugify } from "@/server/hq/form";
import { PRODUCT_STATUSES, REG_CLASSES } from "@/server/hq/catalogue";
import { ALLERGENS, PRODUCT_FACTS, REG_CLASS_LABEL, CBD_CLASSES, complianceChange, screenCopy, validateProduct } from "@/lib/compliance";
import { filesIn } from "@/server/uploads";
import { orderProductImages, removeProductImage, uploadProductImages } from "@/server/shop/images";
import { plural } from "@/lib/plural";
import { PRODUCT_LINES } from "@/lib/catalogue-import";
import { asList } from "@/lib/json-list";
import type { Prisma, ProductStatus, RegClass, StoreFormat, StrainType } from "@/generated/prisma/client";

const STRAINS: StrainType[] = ["INDICA", "SATIVA", "HYBRID", "CBD"];

export async function saveProduct(productId: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  const fields: Record<string, string> = {};
  const name = str(fd, "name");
  if (!name) fields.name = "Product name is required";
  else if (name.length > 120) fields.name = "Keep the name under 120 characters";
  const slug = slugify(str(fd, "slug") || name);
  if (!slug) fields.slug = "Slug is required";
  else if (await db.product.count({ where: { slug, ...(productId && { id: { not: productId } }) } })) fields.slug = "Another product already uses this URL";
  const description = str(fd, "description");
  const usage = str(fd, "usage").split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join("\n");
  if (description.length < 20) fields.description = "Write at least a sentence. It appears on the product page.";
  const categoryId = str(fd, "categoryId");
  if (!(await db.category.count({ where: { id: categoryId } }))) fields.categoryId = "Choose a category";
  const regClass = str(fd, "regClass") as RegClass;
  if (!REG_CLASSES.includes(regClass)) fields.regClass = "Choose a regulatory class";
  const status = str(fd, "status") as ProductStatus;
  if (!PRODUCT_STATUSES.includes(status)) fields.status = "Choose a status";
  // One of the known lines, none, or the value the product already has (an older line is kept, never rewritten).
  const line = opt(fd, "line");
  if (line && !(PRODUCT_LINES as readonly string[]).includes(line) && !(productId && (await db.product.count({ where: { id: productId, line } })))) fields.line = "Choose a line";
  const strainRaw = str(fd, "strain");
  const strain = STRAINS.includes(strainRaw as StrainType) ? (strainRaw as StrainType) : null;

  const range = (k: string) => {
    const v = parseNum(str(fd, k));
    if (v != null && (v < 0 || v > 100)) fields[k] = "0–100%";
    return v;
  };
  const thcMin = range("thcMin"), thcMax = range("thcMax"), cbdMin = range("cbdMin"), cbdMax = range("cbdMax");
  if (thcMin != null && thcMax != null && thcMin > thcMax) fields.thcMax = "Max must be at least the min";
  if (cbdMin != null && cbdMax != null && cbdMin > cbdMax) fields.cbdMax = "Max must be at least the min";

  const terpNames = fd.getAll("terpName").map((v) => String(v).trim());
  const terpPcts = fd.getAll("terpPct").map((v) => parseNum(String(v)));
  const terpenes = terpNames.map((n, i) => ({ name: n, pct: terpPcts[i] })).filter((t) => t.name);
  if (terpenes.some((t) => t.pct == null || t.pct < 0 || t.pct > 10)) fields.terpenes = "Each terpene needs a % between 0 and 10";

  const cbdPackRaw = str(fd, "cbdMgPerPack");
  const cbdMgPerPack = parseInt10(cbdPackRaw);
  if (cbdPackRaw && cbdMgPerPack == null) fields.cbdMgPerPack = "Whole milligrams";
  const cbdMgPerDay = parseNum(str(fd, "cbdMgPerDay"));
  const claims = fd.getAll("claim").map((v) => String(v).trim()).filter(Boolean);
  for (const c of claims) {
    const flags = screenCopy(c);
    if (flags.length) fields.claims = `"${c}": ${flags[0].reason}`;
  }

  // Product facts (food, supplements, skin care, CBD supplements): stored only for the classes that carry them.
  const facts = PRODUCT_FACTS[regClass] ?? [];
  const netRaw = str(fd, "netContent");
  const netContent = parseNum(netRaw);
  if (netRaw && (netContent == null || netContent <= 0 || netContent > 100_000)) fields.netContent = "A number above 0, e.g. 250";
  const netUnit = ["g", "ml"].includes(str(fd, "netUnit")) ? str(fd, "netUnit") : null;
  const ingredients = opt(fd, "ingredients");
  if (ingredients && ingredients.length > 2_000) fields.ingredients = "Keep it under 2,000 characters";
  const allergens = list(fd, "allergens");
  const naturalCbd = bool(fd, "naturalCbd");

  const issues = validateProduct({ regClass, cbdMgPerPack, cbdMgPerDay, thcMax, claims, netContent, netUnit, ingredients, allergens, naturalCbd });
  if (issues.length) fields.compliance = issues.join(" · ");
  const copy = [name, str(fd, "tagline"), description].join(" ");
  const copyFlags = screenCopy(copy);
  if (copyFlags.length) fields.description = `"${copyFlags[0].term}": ${copyFlags[0].reason}`;
  const usageFlags = screenCopy(usage);
  if (usageFlags.length) fields.usage = `"${usageFlags[0].term}": ${usageFlags[0].reason}`;
  if (Object.keys(fields).length)
    return fail(
      !fields.compliance ? "Check the highlighted fields." : regClass === "CBD" ? "This product doesn't meet Schedule 0 CBD rules. Fix it before saving." : `This product doesn't meet the rules for ${REG_CLASS_LABEL[regClass]}. Fix it before saving.`,
      fields,
    );

  const data = {
    name, slug, description, usage: usage || null, categoryId, regClass, status, strain, thcMin, thcMax, cbdMin, cbdMax,
    tagline: opt(fd, "tagline"),
    brand: str(fd, "brand") || "Herbal Holland",
    line,
    terpenes: terpenes.length ? (terpenes as Prisma.InputJsonValue) : undefined,
    effects: splitList(str(fd, "effects")).map((s) => s.toLowerCase()),
    flavours: splitList(str(fd, "flavours")),
    lineage: opt(fd, "lineage"),
    origin: opt(fd, "origin"),
    heritage: bool(fd, "heritage"),
    featured: bool(fd, "featured"),
    legalBasis: opt(fd, "legalBasis"),
    cbdMgPerPack: CBD_CLASSES.includes(regClass) ? cbdMgPerPack : null,
    cbdMgPerDay: regClass === "CBD" ? cbdMgPerDay : null,
    claims,
    tobaccoRelated: bool(fd, "tobaccoRelated"),
    netContent: facts.includes("netContent") ? netContent : null,
    netUnit: facts.includes("netContent") && netContent != null ? netUnit : null,
    ingredients: facts.includes("ingredients") ? ingredients : null,
    allergens: facts.includes("allergens") ? allergens.filter((a) => a in ALLERGENS) : [],
    naturalCbd: regClass === "CBD_FOOD" && naturalCbd,
  };

  // Going live (new as Active, or out of draft) with "Announce it" ticked: its "New online" campaign, as drafts.
  const launch = async (id: string) => (bool(fd, "announce") && status === "ACTIVE" ? announced(await announceProducts({ productIds: [id], by: g.user.name, actor: g.actor })) : "");
  if (!productId) {
    const p = await db.product.create({ data });
    await audit(db, g.actor, "product.create", { entity: "Product", entityId: p.id, data: { name, regClass, status } });
    const m = await launch(p.id);
    revalidatePath("/hq/catalogue");
    redirect(`/hq/catalogue/${p.id}?created=1${m ? `&m=${encodeURIComponent(m)}` : ""}`);
  }
  const before = await db.product.findUniqueOrThrow({ where: { id: productId } });
  const seen = str(fd, "v");
  if (seen && seen !== before.updatedAt.toISOString()) return fail("Someone else changed this product while you had it open. Copy what you typed, reload the page, then make your change again.");
  await db.product.update({ where: { id: productId }, data: { ...data, terpenes: terpenes.length ? (terpenes as Prisma.InputJsonValue) : [] } });
  const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(data[k] ?? null));
  const compliance = complianceChange(changed, regClass);
  await audit(db, g.actor, compliance ? "compliance.product" : "product.update", {
    entity: "Product", entityId: productId, data: { changed },
  });
  const m = before.status === "DRAFT" ? await launch(productId) : "";
  revalidatePath(`/hq/catalogue/${productId}`);
  revalidatePath("/hq/catalogue");
  return done(changed.length ? `Product saved.${m && ` ${m}`}` : "No changes to save.");
}

export async function saveVariant(productId: string, variantId: string | null, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  const fields: Record<string, string> = {};
  const sku = str(fd, "sku").toUpperCase();
  if (!/^[A-Z0-9-]{3,32}$/.test(sku)) fields.sku = "Letters, digits and dashes";
  else if (await db.variant.count({ where: { sku, ...(variantId && { id: { not: variantId } }) } })) fields.sku = "SKU already in use";
  const barcode = str(fd, "barcode").replace(/\s/g, "") || null;
  if (barcode && !/^\d{8,14}$/.test(barcode)) fields.barcode = "8–14 digits (EAN/UPC)";
  else if (barcode && (await db.variant.count({ where: { barcode, ...(variantId && { id: { not: variantId } }) } }))) fields.barcode = "Barcode already in use";
  const podSku = str(fd, "podSku").trim() || null; // made to order by the merch partner
  if (podSku && !/^[A-Za-z0-9._\/-]{2,64}$/.test(podSku)) fields.podSku = "The partner's code: letters, digits, dots, dashes";
  const name = str(fd, "name");
  if (!name) fields.name = "Required";
  const grams = parseNum(str(fd, "grams"));
  if (grams != null && (grams < 0 || grams > 1000)) fields.grams = "0–1000 g";
  const priceCents = parseRand(str(fd, "price"));
  const wholesaleCents = parseRand(str(fd, "wholesale"));
  const costCents = parseRand(str(fd, "cost"));
  if (!priceCents || priceCents <= 0) fields.price = "RRP incl. VAT";
  if (wholesaleCents == null || wholesaleCents < 0) fields.wholesale = "Ex VAT";
  if (costCents == null || costCents < 0) fields.cost = "Ex VAT";
  const caseQty = parseInt10(str(fd, "caseQty") || "1");
  if (caseQty == null || caseQty < 1 || caseQty > 1000) fields.caseQty = "1–1000 units per case";
  if (Object.keys(fields).length) return fail("Check the highlighted fields.", fields);
  const data = { sku, barcode, podSku, name, grams, priceCents: priceCents!, wholesaleCents: wholesaleCents!, costCents: costCents!, active: bool(fd, "active"), caseQty: caseQty! };
  // A price is live at every store the moment it is saved: one that looks like a slip needs a second, deliberate yes.
  const before = variantId ? await db.variant.findUniqueOrThrow({ where: { id: variantId } }) : null;
  if (before && before.productId !== productId) return DENIED;
  const doubt = priceDoubt(data, before);
  if (doubt && !bool(fd, "priceOk")) return fail(`${doubt} Tick "Yes, this price is right" to save it.`, { priceOk: "Confirm the price" });

  if (!variantId || !before) {
    const v = await tx(async (t) => {
      const count = await t.variant.count({ where: { productId } });
      const v = await t.variant.create({ data: { ...data, productId, sortOrder: count, active: true } });
      let ranged = 0;
      if (bool(fd, "rangeWithProduct")) {
        const stores = await t.storeVariant.findMany({ where: { variant: { productId } }, distinct: ["storeId"], select: { storeId: true } });
        ranged = (await t.storeVariant.createMany({ data: stores.map((s) => ({ storeId: s.storeId, variantId: v.id })) })).count;
      }
      await audit(t, g.actor, "variant.create", { entity: "Variant", entityId: v.id, data: { sku, priceCents: data.priceCents, ranged } });
      return v;
    });
    await assignProductCodes();
    revalidatePath(`/hq/catalogue/${productId}`);
    return done(`${v.name} added.`);
  }
  await db.variant.update({ where: { id: variantId }, data });
  const priceChange = before.priceCents !== data.priceCents || before.wholesaleCents !== data.wholesaleCents || before.costCents !== data.costCents;
  await audit(db, g.actor, priceChange ? "variant.price" : "variant.update", {
    entity: "Variant", entityId: variantId,
    data: { sku, ...(priceChange && { before: { rrp: before.priceCents, wholesale: before.wholesaleCents, cost: before.costCents }, after: { rrp: data.priceCents, wholesale: data.wholesaleCents, cost: data.costCents } }), active: data.active, ...(before.caseQty !== data.caseQty && { caseQty: { before: before.caseQty, after: data.caseQty } }) },
  });
  revalidatePath(`/hq/catalogue/${productId}`);
  return done(`${sku} saved.${before.priceCents !== data.priceCents ? await dealsToCheck(productId) : ""}`);
}

/** Why a variant's prices look like a typing slip, or null: an RRP under wholesale plus VAT, or one moved more than 3× either way. */
function priceDoubt(now: { priceCents: number; wholesaleCents: number }, before: { priceCents: number; wholesaleCents: number } | null) {
  const floor = now.wholesaleCents + vatOnExcl(now.wholesaleCents);
  const moved = !before || before.priceCents !== now.priceCents || before.wholesaleCents !== now.wholesaleCents;
  if (moved && now.priceCents < floor) return `The RRP ${zar(now.priceCents)} is under wholesale plus VAT (${zar(floor)}), so stores would sell at a loss.`;
  if (before && before.priceCents > 0 && (now.priceCents > before.priceCents * 3 || now.priceCents * 3 < before.priceCents)) return `The RRP goes from ${zar(before.priceCents)} to ${zar(now.priceCents)}, more than three times ${now.priceCents > before.priceCents ? "up" : "down"}.`;
  return null;
}

/**
 * A rand-off deal is stored as an amount off the RRP and a multibuy as a bundle price against it, so a new RRP changes
 * what the customer pays or saves. Names the live deals on this product (by product or by category) for the save message.
 */
async function dealsToCheck(productId: string) {
  const [product, promos] = await Promise.all([
    db.product.findUnique({ where: { id: productId }, select: { categoryId: true } }),
    db.promotion.findMany({ where: { active: true, kind: { in: ["FIXED", "MULTIBUY"] }, endsAt: { gt: new Date() } }, select: { name: true, kind: true, productIds: true, categoryIds: true }, orderBy: { name: "asc" } }),
  ]);
  const hit = promos.filter((p) => asList(p.productIds).includes(productId) || (!!product && asList(p.categoryIds).includes(product.categoryId)));
  if (!hit.length) return "";
  const names = hit.slice(0, 3).map((p) => `“${p.name}” (${p.kind === "FIXED" ? "rand off" : "multibuy"})`).join(", ") + (hit.length > 3 ? ` and ${hit.length - 3} more` : "");
  return ` This product is in ${hit.length === 1 ? "the deal" : "the deals"} ${names}. A rand-off deal moves with the RRP and a multibuy saving changes with it, so check ${hit.length === 1 ? "it" : "them"} under Promotions.`;
}

/** One variant's recommended retail price, from the catalogue list. Audited as a price change like the full editor. */
export async function saveVariantPrice(variantId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  const priceCents = parseRand(str(fd, "price"));
  if (!priceCents || priceCents <= 0) return fail("Enter the RRP incl. VAT, like 249.00", { price: "RRP incl. VAT" });
  if (priceCents > 1_000_000_00) return fail("That's more than R1,000,000. Check the amount.", { price: "Too high" });
  const before = await db.variant.findUnique({ where: { id: variantId }, select: { id: true, sku: true, productId: true, priceCents: true, wholesaleCents: true, costCents: true } });
  if (!before) return fail("That variant no longer exists.");
  if (before.priceCents === priceCents) return done(`${before.sku} is already ${zar(priceCents)}.`);
  const doubt = priceDoubt({ priceCents, wholesaleCents: before.wholesaleCents }, before);
  if (doubt) return fail(`${doubt} If it is right, open the product and save it there.`, { price: "Check the price" });
  await db.variant.update({ where: { id: variantId }, data: { priceCents } });
  await audit(db, g.actor, "variant.price", {
    entity: "Variant", entityId: variantId,
    data: { sku: before.sku, before: { rrp: before.priceCents, wholesale: before.wholesaleCents, cost: before.costCents }, after: { rrp: priceCents, wholesale: before.wholesaleCents, cost: before.costCents } },
  });
  revalidatePath("/hq/catalogue");
  revalidatePath(`/hq/catalogue/${before.productId}`);
  return done(`${before.sku}: RRP ${zar(priceCents)} saved.${await dealsToCheck(before.productId)}`);
}

/** Range or unrange a variant at every matching store (by format and/or region). */
export async function rangeVariant(productId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  const variantId = str(fd, "variantId");
  const variant = await db.variant.findFirst({ where: { id: variantId, productId }, select: { id: true, sku: true, active: true } });
  if (!variant) return fail("Choose a variant.", { variantId: "Choose a variant" });
  const mode = str(fd, "mode");
  const format = str(fd, "format") as StoreFormat | "";
  const regionId = str(fd, "regionId");
  const stores = await db.store.findMany({
    where: { kind: "RETAIL", status: { not: "CLOSED" }, ...(format && { format }), ...(regionId && { regionId }) },
    select: { id: true },
  });
  const storeIds = stores.map((s) => s.id);
  if (!storeIds.length) return fail("No stores match that format and region.");
  let n = 0;
  let holding = 0;
  if (mode === "range") {
    if (!variant.active) return fail("Activate the variant before ranging it.");
    const already = new Set((await db.storeVariant.findMany({ where: { variantId, storeId: { in: storeIds } }, select: { storeId: true } })).map((s) => s.storeId));
    const missing = storeIds.filter((id) => !already.has(id));
    n = missing.length ? (await db.storeVariant.createMany({ data: missing.map((storeId) => ({ storeId, variantId })) })).count : 0;
  } else if (mode === "unrange") {
    n = (await db.storeVariant.deleteMany({ where: { variantId, storeId: { in: storeIds } } })).count;
    holding = (await db.stockLevel.groupBy({ by: ["storeId"], where: { variantId, storeId: { in: storeIds }, onHand: { gt: 0 } } })).length;
  } else return fail("Choose range or unrange.");
  await audit(db, g.actor, `ranging.${mode}`, { entity: "Variant", entityId: variantId, data: { sku: variant.sku, format: format || "ALL", regionId: regionId || "ALL", stores: n } });
  revalidatePath(`/hq/catalogue/${productId}`);
  if (mode === "range") return done(n ? `${variant.sku} ranged at ${n} more store${n === 1 ? "" : "s"}.` : `${variant.sku} was already ranged at all ${storeIds.length} matching stores.`);
  return done(`${variant.sku} unranged at ${n} store${n === 1 ? "" : "s"}.${holding ? ` ${holding} still hold stock, which they can sell through or return.` : ""}`);
}

/** Setup shortcut: range every active variant at every open retail store that doesn't stock it yet. Never unranges. */
export async function rangeAllActive(_: ActionState, _fd: FormData): Promise<ActionState> {
  const g = await guard("network");
  if (!g) return DENIED;
  const [stores, variants] = await Promise.all([
    db.store.findMany({ where: { kind: "RETAIL", status: { not: "CLOSED" } }, select: { id: true } }),
    db.variant.findMany({ where: { active: true, product: { status: { not: "ARCHIVED" } } }, select: { id: true } }),
  ]);
  if (!stores.length || !variants.length) return fail("Add stores and active products first.");
  const have = new Set((await db.storeVariant.findMany({ select: { storeId: true, variantId: true } })).map((r) => `${r.storeId}|${r.variantId}`));
  const data = stores.flatMap((s) => variants.filter((v) => !have.has(`${s.id}|${v.id}`)).map((v) => ({ storeId: s.id, variantId: v.id })));
  let n = 0;
  // D1 caps bound parameters per statement: insert in chunks.
  for (let i = 0; i < data.length; i += 100) n += (await db.storeVariant.createMany({ data: data.slice(i, i + 100) })).count;
  await audit(db, g.actor, "ranging.range_all", { entity: "Variant", data: { stores: stores.length, variants: variants.length, added: n } });
  revalidatePath("/hq");
  revalidatePath("/hq/catalogue");
  return done(n ? `Ranged ${plural(variants.length, "product")} at ${plural(stores.length, "store")} (${n} new).` : "Everything active is already ranged at every open store.");
}

// Product photos (shop gallery; the first is the main picture on cards and the product page).
async function photoProduct(productId: string) {
  const g = await guard("network");
  const product = g && (await db.product.findUnique({ where: { id: productId }, select: { id: true, slug: true, name: true } }));
  return g && product ? { g, product } : null;
}

function photosChanged(p: { id: string; slug: string }) {
  revalidatePath(`/hq/catalogue/${p.id}`);
  revalidatePath(`/p/${p.slug}`);
  revalidatePath("/shop");
}

export async function addProductPhotos(productId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await photoProduct(productId);
  if (!ctx) return DENIED;
  const files = filesIn(fd, "photos");
  if (!files.length) return fail("Choose at least one photo.", { photos: "JPG, PNG or WebP, 5 MB at most" });
  const r = await uploadProductImages(productId, files, { uploadedById: ctx.g.user.id, alt: ctx.product.name });
  if (r.added) await audit(db, ctx.g.actor, "product.photos.add", { entity: "Product", entityId: productId, data: { added: r.added, skipped: r.skipped } });
  if (r.added || r.skipped) photosChanged(ctx.product);
  const why = r.failed.map((f) => `${f.name}: ${f.reason}`).join(" · ");
  if (!r.added && r.failed.length) return fail(`No photo added. ${why}`);
  const parts = [r.added && `${plural(r.added, "photo")} added`, r.skipped && `${plural(r.skipped, "photo")} already on the product`].filter(Boolean).join(", ");
  return r.failed.length ? fail(`${parts}. Not added: ${why}`) : done(`${parts}.`);
}

export async function removeProductPhoto(productId: string, uploadId: string, _: ActionState, _fd: FormData): Promise<ActionState> {
  const ctx = await photoProduct(productId);
  if (!ctx) return DENIED;
  if (!(await removeProductImage(productId, uploadId))) return fail("That photo is no longer on the product.");
  await audit(db, ctx.g.actor, "product.photos.remove", { entity: "Product", entityId: productId, data: { uploadId } });
  photosChanged(ctx.product);
  return done("Photo removed.");
}

export async function orderProductPhotos(productId: string, order: string[], _: ActionState, _fd: FormData): Promise<ActionState> {
  const ctx = await photoProduct(productId);
  if (!ctx) return DENIED;
  await orderProductImages(productId, order);
  await audit(db, ctx.g.actor, "product.photos.order", { entity: "Product", entityId: productId, data: { order } });
  photosChanged(ctx.product);
  return done("Photo order saved.");
}
