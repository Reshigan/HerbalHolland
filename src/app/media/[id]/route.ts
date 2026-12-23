// Photos served through the app (never a storage link). A product photo (catalogue import) and a photo on a
// published review and a store's own photos are public (cached); a photo on a return request or a support message is shown only to the member
// it belongs to and to the staff who may see that record (HQ, or the fulfilling store's team). Anything else is a
// 404, so ids can't be guessed into.
import { getCustomer, getStaff, isHq } from "@/server/auth";
import { scopeOf, scopedStoreIds } from "@/server/scope";
import { db } from "@/server/db";
import { getObject } from "@/server/storage";
import { PHOTO_TYPES } from "@/server/uploads";
import { isProductImage, PRODUCT_IMAGE_TYPES } from "@/server/shop/images";
import { extFor } from "@/lib/files";

const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "private, no-store" } });

// HQ admin and HQ staff see the whole network; an area manager sees their region's stores (scopedStoreIds) only.
const networkWide = (u: { role: string }) => u.role === "HQ_ADMIN" || u.role === "HQ_STAFF";

/** "product" for a product photo; "public" for a live review's photo; "private" when the viewer may see the record it belongs to; null otherwise. */
async function access(uploadId: string): Promise<"product" | "public" | "private" | null> {
  if (await isProductImage(uploadId)) return "product";
  // photoUploadIds is a JSON list (D1): membership through json_each, bounded to the one id
  const [review] = await db.$queryRaw<{ hidden: number | boolean; customerId: string }[]>`
    SELECT "hidden", "customerId" FROM "Review" WHERE EXISTS (SELECT 1 FROM json_each("photoUploadIds") WHERE value = ${uploadId}) LIMIT 1`;
  if (review && !review.hidden) return "public";
  const [storePhoto] = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Store" WHERE EXISTS (SELECT 1 FROM json_each("photoUploadIds") WHERE value = ${uploadId}) LIMIT 1`;
  if (storePhoto) return "public";
  const [customer, staff] = await Promise.all([getCustomer(), getStaff()]);
  if (review) return (customer && customer.id === review.customerId) || (staff && isHq(staff)) ? "private" : null;
  const [ret] = await db.$queryRaw<{ customerId: string; storeId: string }[]>`
    SELECT "customerId", "storeId" FROM "ReturnRequest" WHERE EXISTS (SELECT 1 FROM json_each("photoUploadIds") WHERE value = ${uploadId}) LIMIT 1`;
  if (ret) {
    if (customer && customer.id === ret.customerId) return "private";
    if (staff && (networkWide(staff) || (await scopedStoreIds(scopeOf(staff))).includes(ret.storeId))) return "private";
    return null;
  }
  const msg = await db.supportMessage.findFirst({ where: { attachmentUploadId: uploadId }, select: { ticket: { select: { customerId: true, storeId: true } } } });
  if (msg) {
    if (customer && customer.id === msg.ticket.customerId) return "private";
    if (staff && (networkWide(staff) || (msg.ticket.storeId && (await scopedStoreIds(scopeOf(staff))).includes(msg.ticket.storeId)))) return "private";
  }
  return null;
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{10,40}$/i.test(id)) return notFound();
  const u = await db.upload.findUnique({ where: { id }, select: { id: true, key: true, contentType: true } });
  if (!u) return notFound();
  const level = await access(id);
  if (!level) return notFound();
  const type = (level === "product" ? PRODUCT_IMAGE_TYPES : PHOTO_TYPES).find((t) => t === u.contentType);
  if (!type) return notFound();
  let bytes: Uint8Array;
  try {
    bytes = await getObject(u.key);
  } catch (e) {
    console.error("[media] read failed", u.id, e);
    return notFound();
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      "content-type": type,
      "content-length": String(bytes.byteLength),
      "content-disposition": `inline; filename="photo-${u.id.slice(-8)}.${extFor(type)}"`,
      "cache-control": level === "product" ? "public, max-age=604800, stale-while-revalidate=86400" : level === "public" ? "public, max-age=86400" : "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
