// Server side of the compliance engine: builds the customer context (age, patient
// authorisation headroom, grams bought) and evaluates a basket for a channel.
import { db, Prisma } from "./db";
import { getSettings } from "./settings";
import { OPEN_ORDER_STATUSES } from "./inventory";
import { checkCompliance, evaluateTradeBasket, type ComplianceItem, type RegClass, type SellChannel, type TradeComplianceItem } from "@/lib/compliance";
import { ageOn } from "@/lib/sa";
import { addDays, startOfDaySA } from "@/lib/format";
import type { Guest } from "@/lib/guest";

/**
 * Grams of the given classes bought since `since` (posted sales + open online orders). Every open order counts,
 * whenever it was placed: it is still to be handed over, so it is part of the limit on the day it is collected.
 */
export async function gramsSince(customerId: string, classes: string[], since: Date) {
  if (!classes.length) return 0;
  const [r] = await db.$queryRaw<{ g: number }[]>`
    SELECT COALESCE(SUM(x.g), 0) * 1.0 AS g FROM (
      SELECT l.qty * COALESCE(v.grams, 0) AS g FROM "SaleLine" l
        JOIN "Sale" s ON s.id = l."saleId" JOIN "Variant" v ON v.id = l."variantId" JOIN "Product" p ON p.id = v."productId"
        WHERE s."customerId" = ${customerId} AND s."createdAt" >= ${since} AND p."regClass" IN (${Prisma.join(classes)})
      UNION ALL
      SELECT l.qty * COALESCE(v.grams, 0) FROM "OrderLine" l
        JOIN "Order" o ON o.id = l."orderId" JOIN "Variant" v ON v.id = l."variantId" JOIN "Product" p ON p.id = v."productId"
        WHERE o."customerId" = ${customerId} AND o.status IN (${Prisma.join([...OPEN_ORDER_STATUSES])}) AND p."regClass" IN (${Prisma.join(classes)})
    ) x`;
  return Number(r?.g ?? 0);
}

/** Licensed grams a phone number bought today, as a guest or as a member: a guest has no record to hold the daily limit against. */
async function gramsTodayByPhone(phone: string, classes: string[], at: Date) {
  if (!classes.length) return 0;
  const [r] = await db.$queryRaw<{ g: number }[]>`
    SELECT COALESCE(SUM(l.qty * COALESCE(v.grams, 0)), 0) * 1.0 AS g FROM "Sale" s
      JOIN "SaleLine" l ON l."saleId" = s.id JOIN "Variant" v ON v.id = l."variantId" JOIN "Product" p ON p.id = v."productId"
      LEFT JOIN "Customer" c ON c.id = s."customerId"
      WHERE s."createdAt" >= ${startOfDaySA(at)} AND (s."guestPhone" = ${phone} OR c.phone = ${phone}) AND p."regClass" IN (${Prisma.join(classes)})`;
  return Number(r?.g ?? 0);
}

export async function activeAuthorisation(customerId: string, at = new Date()) {
  return db.patientAuth.findFirst({
    where: { customerId, status: "ACTIVE", validFrom: { lte: at }, validTo: { gte: at } },
    orderBy: { validTo: "desc" },
  });
}

export async function customerContext(customerId: string | null | undefined, at = new Date()) {
  if (!customerId) return { record: null, customer: null, gramsToday: 0 };
  const settings = await getSettings();
  const record = await db.customer.findUnique({ where: { id: customerId } });
  if (!record) return { record: null, customer: null, gramsToday: 0 };
  const classes = settings.compliance.licensedOnly;
  const auth = await activeAuthorisation(customerId, at);
  const [today, month] = await Promise.all([
    gramsSince(customerId, classes, startOfDaySA(at)),
    auth ? gramsSince(customerId, classes, addDays(at, -30)) : Promise.resolve(0),
  ]);
  return {
    record,
    auth,
    customer: {
      ageVerified: !!record.ageVerifiedAt,
      age: record.dob ? ageOn(record.dob, at) : null,
      patient: auth ? { active: true, remainingGrams: Math.max(0, auth.monthlyLimitGrams - month), authNumber: auth.authNumber } : null,
    },
    gramsToday: today,
  };
}

/**
 * The trade (wholesale) basket rule with HQ's settings: each line's class in the account's allow-list and, where a
 * class needs a licence (`licensedOnly`), held by the selling store; live products only; THC never. No member or
 * age rules: the buyer is a business whose buyers attested they're adults.
 */
export async function checkTradeBasket(a: { items: TradeComplianceItem[]; accountClasses: readonly string[]; storeLicences: readonly string[] }) {
  const settings = await getSettings();
  const categoryIds = await tradeCategoryIds(settings.trade.categories);
  return { ...evaluateTradeBasket({ items: a.items, accountClasses: a.accountClasses, sellerLicences: a.storeLicences, settings: settings.compliance, categoryIds, exclude: settings.trade.exclude }), settings };
}

/** The ids of the categories HQ sells wholesale (`trade.categories`, by slug), or null when every category is. */
export async function tradeCategoryIds(slugs: readonly string[] | undefined): Promise<string[] | null> {
  if (!slugs?.length) return null;
  return (await db.category.findMany({ where: { slug: { in: [...slugs] } }, select: { id: true } })).map((c) => c.id);
}

export async function evaluateBasket(a: {
  items: ComplianceItem[];
  channel: SellChannel;
  customerId?: string | null;
  storeLicences?: RegClass[];
  ageCheckedAtCounter?: boolean;
  staffCanDispense?: boolean;
  memberScanned?: boolean;
  guest?: Guest | null; // till: a customer who didn't join
}) {
  const settings = await getSettings();
  const ctx = await customerContext(a.customerId);
  const guest = a.customerId ? null : (a.guest ?? null);
  const licensed = settings.compliance.licensedOnly;
  if (guest?.phone && a.items.some((i) => licensed.includes(i.regClass))) ctx.gramsToday = await gramsTodayByPhone(guest.phone, licensed, new Date());
  const result = checkCompliance({
    items: a.items,
    channel: a.channel,
    customer: ctx.customer,
    guest: !!guest,
    storeLicences: a.storeLicences,
    gramsToday: ctx.gramsToday,
    ageCheckedAtCounter: a.ageCheckedAtCounter,
    staffCanDispense: a.staffCanDispense,
    memberScanned: a.memberScanned,
    settings: settings.compliance,
  });
  return { ...result, ctx, settings };
}
