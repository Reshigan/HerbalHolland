// Product photos. They arrive through the catalogue import's image_urls column (HQ → Catalogue → Import): each
// address is fetched once the import has committed, checked by its bytes (JPG, PNG or WebP, 5 MB at most), kept in
// storage (@/server/storage) and served to everyone at /media/[id]. A photo already on the product (same bytes) is
// skipped, so importing a file twice never doubles the gallery. Products without photos keep the generated art.
import { createHash, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { cache } from "react";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { db } from "@/server/db";
import { deleteObject, putObject } from "@/server/storage";
import { extFor, sniffType, type UploadType } from "@/lib/files";
import { IMPORT_MAX_IMAGES } from "@/lib/catalogue-import";
import { isPublicIp } from "@/lib/net";
import { inBatches } from "@/lib/json-list";

export const PRODUCT_IMAGE_TYPES: UploadType[] = ["image/jpeg", "image/png", "image/webp"];
export const PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

export type ProductPhoto = { id: string; alt: string };
export const productImageUrl = (id: string) => `/media/${id}`;

/** A product's photos in order; the first is the main picture. */
export const productImages = cache(async (productId: string): Promise<ProductPhoto[]> =>
  (await db.productImage.findMany({ where: { productId }, orderBy: { sortOrder: "asc" }, select: { uploadId: true, alt: true } })).map((r) => ({ id: r.uploadId, alt: r.alt })),
);

/** The main photo of each product that has one (for cards and grids). */
export async function mainImages(productIds: string[]): Promise<Map<string, ProductPhoto>> {
  const out = new Map<string, ProductPhoto>();
  if (!productIds.length) return out;
  const rows = await inBatches(productIds, (part) => db.productImage.findMany({ where: { productId: { in: part } }, orderBy: [{ productId: "asc" }, { sortOrder: "asc" }], select: { productId: true, uploadId: true, alt: true } }));
  for (const r of rows) if (!out.has(r.productId)) out.set(r.productId, { id: r.uploadId, alt: r.alt });
  return out;
}

/** Is this upload a product photo? (The media route serves those publicly.) */
export const isProductImage = async (uploadId: string) => !!(await db.productImage.findFirst({ where: { uploadId }, select: { id: true } }));

export type ImageImportResult = { fetched: number; skipped: number; failed: { url: string; reason: string }[] };

const isPrivateHost = (host: string) => !host.includes(".") || /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || /^\[/.test(host) || /(^|\.)(localhost|local|internal)$/i.test(host);

async function fetchImage(url: string) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("not a web address");
  }
  if (u.protocol !== "https:" || isPrivateHost(u.hostname)) throw new Error("only public https:// addresses");
  // The name must lead to public addresses only (no internal service behind a public-looking name), and a redirect is
  // never followed (it could point anywhere): the photo's own address, please.
  const addresses = await lookup(u.hostname, { all: true }).catch(() => []);
  if (!addresses.length) throw new Error("that address doesn't resolve");
  if (addresses.some((a) => !isPublicIp(a.address))) throw new Error("only public https:// addresses");
  const res = await fetch(u, { signal: AbortSignal.timeout(15_000), redirect: "manual", headers: { accept: "image/*" } });
  if (res.status >= 300 && res.status < 400) throw new Error("it redirects, so use the photo's own address");
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > PRODUCT_IMAGE_MAX_BYTES) throw new Error("over 5 MB");
  // At most 5 MB is read, whatever length the server gives (or doesn't).
  const reader = res.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let r = reader && (await reader.read()); r && !r.done; r = await reader!.read()) {
    size += r.value.length;
    if (size > PRODUCT_IMAGE_MAX_BYTES) {
      await reader!.cancel();
      throw new Error("over 5 MB");
    }
    chunks.push(r.value);
  }
  if (!size) throw new Error("empty file");
  const bytes = new Uint8Array(size);
  chunks.reduce((at, c) => (bytes.set(c, at), at + c.length), 0);
  return bytes;
}

type Gallery = { known: Set<string>; next: number; count: number };

/** What the product already holds: its photos' fingerprints, the next free position and how many there are. */
async function galleryOf(productId: string): Promise<Gallery> {
  const existing = await db.productImage.findMany({ where: { productId }, select: { uploadId: true, sortOrder: true } });
  const known = new Set(existing.length ? (await db.upload.findMany({ where: { id: { in: existing.map((e) => e.uploadId) } }, select: { sha256: true } })).map((u) => u.sha256) : []);
  return { known, next: existing.reduce((m, e) => Math.max(m, e.sortOrder + 1), 0), count: existing.length };
}

/** Keeps one photo for a product. False when the product already has these exact bytes; throws when it isn't a photo. */
async function keepImage(productId: string, bytes: Uint8Array<ArrayBuffer>, fileName: string, g: Gallery, opts: { uploadedById?: string | null; alt: string }) {
  if (bytes.length > PRODUCT_IMAGE_MAX_BYTES) throw new Error("over 5 MB");
  const type = sniffType(bytes);
  if (!type || !PRODUCT_IMAGE_TYPES.includes(type)) throw new Error("not a JPG, PNG or WebP image");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (g.known.has(sha256)) return false;
  const key = `products/${productId}/${randomUUID()}.${extFor(type)}`;
  await putObject(key, bytes, type);
  const upload = await db.upload.create({ data: { key, fileName: fileName.slice(0, 120) || `photo.${extFor(type)}`, contentType: type, sizeBytes: bytes.length, sha256, uploadedById: opts.uploadedById ?? null } });
  await db.productImage.create({ data: { productId, uploadId: upload.id, alt: opts.alt.slice(0, 160), sortOrder: g.next++ } });
  g.known.add(sha256);
  g.count++;
  return true;
}

/** Fetches and keeps up to six photos for a product, after the import committed. Never throws: failures are listed. */
export async function importProductImages(productId: string, urls: string[], opts: { uploadedById?: string | null; alt: string }): Promise<ImageImportResult> {
  const result: ImageImportResult = { fetched: 0, skipped: 0, failed: [] };
  const g = await galleryOf(productId);
  for (const url of urls.slice(0, IMPORT_MAX_IMAGES)) {
    try {
      const bytes = await fetchImage(url);
      let fileName = "";
      try {
        fileName = decodeURIComponent(url.split("/").pop()?.split("?")[0] ?? "");
      } catch {}
      if (await keepImage(productId, bytes, fileName, g, opts)) result.fetched++;
      else result.skipped++;
    } catch (e) {
      result.failed.push({ url, reason: (e as Error).message });
    }
  }
  return result;
}

export type PhotoUploadResult = { added: number; skipped: number; failed: { name: string; reason: string }[] };

/** Photos chosen on the HQ product page. A product holds six at most; the same file twice is kept once. */
export async function uploadProductImages(productId: string, files: File[], opts: { uploadedById?: string | null; alt: string }): Promise<PhotoUploadResult> {
  const result: PhotoUploadResult = { added: 0, skipped: 0, failed: [] };
  const g = await galleryOf(productId);
  for (const f of files) {
    if (g.count >= IMPORT_MAX_IMAGES) {
      result.failed.push({ name: f.name, reason: `a product holds ${IMPORT_MAX_IMAGES} photos at most` });
      continue;
    }
    try {
      if (f.size > PRODUCT_IMAGE_MAX_BYTES) throw new Error("over 5 MB");
      if (await keepImage(productId, new Uint8Array(await f.arrayBuffer()), f.name, g, opts)) result.added++;
      else result.skipped++;
    } catch (e) {
      result.failed.push({ name: f.name, reason: (e as Error).message });
    }
  }
  return result;
}

/** Takes a photo off a product and deletes the stored file. False when the product has no such photo. */
export async function removeProductImage(productId: string, uploadId: string) {
  const row = await db.productImage.findUnique({ where: { productId_uploadId: { productId, uploadId } }, select: { id: true } });
  if (!row) return false;
  // A stand-in photo is shared by several products (see standInPhoto): the file goes only with its last product.
  const shared = (await db.productImage.count({ where: { uploadId } })) > 1;
  const upload = shared ? null : await db.upload.findUnique({ where: { id: uploadId }, select: { key: true } });
  await db.$transaction([db.productImage.delete({ where: { id: row.id } }), ...(upload ? [db.upload.delete({ where: { id: uploadId } })] : [])]);
  if (upload) await deleteObject(upload.key).catch((e) => console.error("[images] delete failed", upload.key, e));
  return true;
}

/** Puts a product's photos in the given order (the first is the main picture). Ids not on the product are ignored. */
export async function orderProductImages(productId: string, uploadIds: string[]) {
  const rows = await db.productImage.findMany({ where: { productId }, orderBy: { sortOrder: "asc" }, select: { id: true, uploadId: true } });
  const rank = (u: string) => (uploadIds.includes(u) ? uploadIds.indexOf(u) : uploadIds.length);
  const ordered = [...rows].sort((a, b) => rank(a.uploadId) - rank(b.uploadId));
  await db.$transaction(ordered.map((r, i) => db.productImage.update({ where: { id: r.id }, data: { sortOrder: i } })));
}

/** Categories whose products look alike enough to borrow a photo: a bud for a bud, a pre-roll for a pre-roll. */
const STAND_IN = ["flower", "pre-rolls"];

/** A photo for a flower or pre-roll added at the till, borrowed from the newest product with one in the same category,
 *  so the member app never shows an empty frame. Null for other categories (a borrowed photo there would show the wrong
 *  thing) and when the category has no photo yet. */
export async function standInPhoto(categoryId: string, categorySlug: string) {
  if (!STAND_IN.includes(categorySlug)) return null;
  const ids = (await db.product.findMany({ where: { categoryId, status: "ACTIVE" }, select: { id: true } })).map((p) => p.id);
  const from = await db.productImage.findFirst({ where: { productId: { in: ids } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: { uploadId: true } });
  return from?.uploadId ?? null;
}

const PHOTO_MODEL = "@cf/leonardo/lucid-origin";
const budPrompt = (strain: string) =>
  `Studio product photograph of a single dried cannabis flower bud, ${strain} strain, true to how that strain looks. Resting on a plain seamless warm cream backdrop, flat even soft daylight, gentle natural shadow under the bud, sharp macro detail, photorealistic, centred, no light streaks, no text, no props, no hands, no leaves.`;

const HIGGSFIELD = "https://api.higgsfield.ai";

/** Higgsfield (Muse Image 2.0), when HIGGSFIELD_KEY_ID and HIGGSFIELD_KEY_SECRET are set: null without them. */
async function drawWithHiggsfield(prompt: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const id = process.env.HIGGSFIELD_KEY_ID;
  const secret = process.env.HIGGSFIELD_KEY_SECRET;
  if (!id || !secret) return null;
  const headers = { Authorization: `Key ${id}:${secret}`, "Content-Type": "application/json" };
  const sent = await fetch(`${HIGGSFIELD}/meta/muse-image-2.0/text-to-image`, { method: "POST", headers, body: JSON.stringify({ prompt, resolution: "1k", aspect_ratio: "1:1" }) });
  if (!sent.ok) throw new Error(`submit ${sent.status}`);
  const { status_url } = (await sent.json()) as { status_url?: string };
  if (!status_url?.startsWith(`${HIGGSFIELD}/`)) throw new Error("no status address"); // the key goes nowhere else
  // ponytail: waits in the request's background time, so 25 seconds at most; a slower picture leaves the borrowed
  // photo in place. Move to their webhook if that happens often.
  for (let wait = 2000, spent = 0; spent < 25_000; spent += wait, wait = Math.min(wait * 1.5, 6000)) {
    await new Promise((r) => setTimeout(r, wait));
    const now = (await (await fetch(status_url, { headers })).json()) as { status?: string; images?: { url: string }[] };
    if (now.status === "completed" && now.images?.[0]) return new Uint8Array(await (await fetch(now.images[0].url)).arrayBuffer());
    if (["failed", "nsfw", "canceled"].includes(now.status ?? "")) throw new Error(now.status);
  }
  throw new Error("timed out");
}

/** Cloudflare Workers AI, the fallback: null where the AI binding is missing (local development). */
async function drawWithWorkersAi(prompt: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const ai = (getCloudflareContext().env as { AI?: { run: (model: string, input: object) => Promise<unknown> } }).AI;
  const out = ai && ((await ai.run(PHOTO_MODEL, { prompt, width: 1024, height: 1024 })) as { image?: string });
  return out?.image ? new Uint8Array(Buffer.from(out.image, "base64")) : null;
}

/**
 * Draws a flower strain's own photo in the catalogue's studio style and makes it the product's photo, in place of the
 * borrowed one. Flower only: pre-rolls look alike, and a drawing of a branded product would be a guess. Never throws;
 * false leaves the product as it was. Higgsfield first, then Workers AI; with neither (local development) it does nothing.
 */
export async function generateProductPhoto(productId: string, name: string, categorySlug: string) {
  if (categorySlug !== "flower") return false;
  try {
    const prompt = budPrompt(name);
    const bytes =
      (await drawWithHiggsfield(prompt).catch((e) => (console.error("[images] Higgsfield", productId, e), null))) ?? (await drawWithWorkersAi(prompt));
    if (!bytes) return false;
    await db.productImage.deleteMany({ where: { productId } }); // the borrowed photo: its file stays with its own product
    return await keepImage(productId, bytes, `${name}.jpg`, await galleryOf(productId), { alt: name });
  } catch (e) {
    console.error("[images] photo not drawn", productId, e);
    return false;
  }
}
