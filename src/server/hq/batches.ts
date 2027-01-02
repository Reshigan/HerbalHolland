// Batch traceability. Sale lines record which batch lots they drew from
// (allocations JSON); lookups are bounded by the batch's variant (indexed), so a recall query stays cheap on millions
// of lines. Not by the date it was packed: an item sold before its opening count has an OPEN-… batch made after the sale.
import { db } from "@/server/db";
import { Prisma } from "@/generated/prisma/client";

type Batch = { id: string; variantId: string };

// The line drew from the batch: one of its allocations ([{ batchId, qty, … }]) names it.
const fromBatch = (b: Batch) => Prisma.sql`EXISTS (SELECT 1 FROM json_each(l.allocations) a WHERE json_extract(a.value, '$.batchId') = ${b.id})`;
// Units the line took from the batch.
const unitsFrom = (b: Batch) => Prisma.sql`(SELECT COALESCE(SUM(json_extract(a.value, '$.qty')), 0) FROM json_each(l.allocations) a WHERE json_extract(a.value, '$.batchId') = ${b.id})`;
const storeFilter = (storeIds: string[] | null) => (storeIds ? Prisma.sql`AND s."storeId" IN (SELECT value FROM json_each(${JSON.stringify(storeIds)}))` : Prisma.empty);

/** Totals for everyone who bought from the batch (units net of refunds). */
export async function traceSummary(b: Batch, storeIds: string[] | null) {
  const [r] = await db.$queryRaw<{ sales: number; customers: number; anonymous: number; units: number; stores: number }[]>`
    SELECT COUNT(DISTINCT s.id) AS sales,
           COUNT(DISTINCT s."customerId") AS customers,
           COUNT(DISTINCT CASE WHEN s."customerId" IS NULL THEN s.id END) AS anonymous,
           COALESCE(SUM(${unitsFrom(b)} * CASE WHEN s.kind = 'REFUND' THEN -1 ELSE 1 END), 0) AS units,
           COUNT(DISTINCT s."storeId") AS stores
    FROM "SaleLine" l JOIN "Sale" s ON s.id = l."saleId"
    WHERE l."variantId" = ${b.variantId} AND ${fromBatch(b)} ${storeFilter(storeIds)}`;
  return r ?? { sales: 0, customers: 0, anonymous: 0, units: 0, stores: 0 };
}

export type TraceRow = { saleId: string; number: string; createdAt: Date; kind: string; qty: number; storeCode: string; storeName: string; customerId: string | null; memberNo: string | null; firstName: string | null; lastName: string | null; guestName: string | null; guestPhone: string | null };

/** Sales that drew from the batch, newest first (paged). */
export async function traceSales(b: Batch, storeIds: string[] | null, page: number, pageSize: number) {
  return db.$queryRaw<TraceRow[]>`
    SELECT s.id AS "saleId", s.number, s."createdAt", s.kind AS kind,
           ${unitsFrom(b)} AS qty,
           st.code AS "storeCode", st.name AS "storeName", c.id AS "customerId", c."memberNo", c."firstName", c."lastName", s."guestName", s."guestPhone"
    FROM "SaleLine" l JOIN "Sale" s ON s.id = l."saleId" JOIN "Store" st ON st.id = s."storeId" LEFT JOIN "Customer" c ON c.id = s."customerId"
    WHERE l."variantId" = ${b.variantId} AND ${fromBatch(b)} ${storeFilter(storeIds)}
    ORDER BY s."createdAt" DESC
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
}

/** Mobile numbers of customers who bought from the batch without joining: they get the recall notice too. */
export async function affectedGuests(b: Batch) {
  const rows = await db.$queryRaw<{ phone: string }[]>`
    SELECT DISTINCT s."guestPhone" AS phone
    FROM "SaleLine" l JOIN "Sale" s ON s.id = l."saleId"
    WHERE l."variantId" = ${b.variantId} AND s.kind = 'SALE' AND s."guestPhone" LIKE '+27%' AND ${fromBatch(b)}`;
  return rows.map((r) => r.phone);
}

/** Distinct members (with a phone) who bought from the batch: the recall notification list. */
export async function affectedCustomers(b: Batch) {
  return db.$queryRaw<{ id: string; phone: string; firstName: string }[]>`
    SELECT DISTINCT c.id, c.phone, c."firstName"
    FROM "SaleLine" l JOIN "Sale" s ON s.id = l."saleId" JOIN "Customer" c ON c.id = s."customerId"
    WHERE l."variantId" = ${b.variantId} AND s.kind = 'SALE' AND ${fromBatch(b)}`;
}
