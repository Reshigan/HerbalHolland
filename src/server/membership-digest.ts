// The one morning email (job `morning`, 05:00 SAST) to MEMBERSHIP_DIGEST_TO (comma-separated addresses): yesterday's
// sales, app use, stock and membership, led by what the numbers say (src/lib/daily-report.ts).
// Once a day per recipient: each address is marked sent (a push-event key) only after its email goes, so a re-run after a
// failure sends to whoever is still owed and never twice to anyone (the cron route runs one job at a time).
import { db } from "./db";
import { emailLayout, esc, sendEmail } from "./email";
import { claimEvents } from "./staff-push";
import { addDays, dayKey, fmtDate, fmtDateTime, startOfDaySA } from "@/lib/format";
import { dailyReportText, type StoreDay } from "@/lib/daily-report";

const LIST = 50;

export async function sendMembershipDigest(now = new Date()) {
  const to = (process.env.MEMBERSHIP_DIGEST_TO ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const key = (address: string) => `membership-digest:${dayKey(now)}:${address}`;
  const done = new Set((await db.staffPushEvent.findMany({ where: { key: { in: to.map(key) } }, select: { key: true } })).map((e) => e.key));
  const owed = to.filter((a) => !done.has(key(a)));
  if (!owed.length) return { sent: 0 };
  const since = new Date(now.getTime() - 24 * 60 * 60_000);
  const [total, verified, newCount, joined, sources] = await Promise.all([
    db.customer.count(),
    db.customer.count({ where: { ageVerifiedAt: { not: null } } }),
    db.customer.count({ where: { createdAt: { gte: since } } }),
    db.customer.findMany({ where: { createdAt: { gte: since } }, orderBy: { createdAt: "asc" }, take: LIST, select: { memberNo: true, firstName: true, lastName: true, joinedVia: true, createdAt: true } }),
    db.customer.groupBy({ by: ["joinedVia"], _count: { _all: true } }),
  ]);
  const members = {
    day: fmtDate(now),
    total,
    verified,
    newCount,
    joined: joined.map((c) => ({ memberNo: c.memberNo, name: `${c.firstName} ${(c.lastName ?? "").slice(0, 1)}.`.trim(), joinedVia: c.joinedVia, at: fmtDateTime(c.createdAt) })),
    bySource: sources.map((s) => ({ source: s.joinedVia ?? "", members: s._count._all })).sort((a, b) => b.members - a.members),
  };
  const { subject, points, text } = dailyReportText({ ...(await trading(now)), members });
  const list = points.length ? `<ul style="margin:0 0 20px;padding-left:20px;font:15px/1.5 system-ui,sans-serif">${points.map((p) => `<li style="margin:0 0 8px">${esc(p)}</li>`).join("")}</ul>` : "";
  const html = emailLayout({ preheader: points[0] ?? subject, eyebrow: "Daily report", heading: subject, body: `${list}<pre style="margin:0 0 16px;font:14px/1.5 ui-monospace,monospace;white-space:pre-wrap">${esc(text)}</pre>`, footerHtml: "You get this because your address is on the daily report list." });
  for (const address of owed) {
    await sendEmail({ to: address, subject, text, html });
    await claimEvents([key(address)]);
  }
  return { sent: owed.length, members: total, new: newCount };
}

/** Yesterday (the SAST day before `now`) at every shop with a till: sales, the till itself, stock, and the app. */
async function trading(now: Date) {
  const to = startOfDaySA(now);
  const from = addDays(to, -1);
  const day = { gte: from, lt: to };
  const lastWeek = { gte: addDays(from, -7), lt: addDays(to, -7) };
  const stores = await db.store.findMany({ where: { kind: "RETAIL", devices: { some: { active: true } } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const ids = stores.map((s) => s.id);
  const [sales, memberSales, before, seen, shifts, stock, lines, app, orders, ordersWaiting] = await Promise.all([
    db.sale.groupBy({ by: ["storeId", "kind"], where: { storeId: { in: ids }, createdAt: day }, _count: { _all: true }, _sum: { totalCents: true } }),
    db.sale.groupBy({ by: ["storeId"], where: { storeId: { in: ids }, createdAt: day, kind: "SALE", customerId: { not: null } }, _count: { _all: true } }),
    db.sale.groupBy({ by: ["storeId"], where: { storeId: { in: ids }, createdAt: lastWeek }, _sum: { totalCents: true } }),
    db.device.groupBy({ by: ["storeId"], where: { storeId: { in: ids }, lastSeenAt: { gte: from } }, _count: { _all: true } }),
    db.shift.findMany({ where: { storeId: { in: ids }, closedAt: null, openedAt: { lt: from } }, orderBy: { openedAt: "asc" }, select: { storeId: true, openedAt: true } }),
    db.$queryRaw<{ storeId: string; ranged: number; empty: number }[]>`
      SELECT sv."storeId", COUNT(*) AS ranged,
        SUM(CASE WHEN COALESCE((SELECT SUM(sl."onHand") FROM "StockLevel" sl WHERE sl."storeId" = sv."storeId" AND sl."variantId" = sv."variantId"), 0) <= 0 THEN 1 ELSE 0 END) AS empty
      FROM "StoreVariant" sv JOIN "Variant" v ON v.id = sv."variantId" JOIN "Product" p ON p.id = v."productId"
      WHERE v.active AND v."podSku" IS NULL AND p.status = 'ACTIVE'
      GROUP BY sv."storeId"`,
    db.saleLine.groupBy({ by: ["variantId"], where: { sale: { storeId: { in: ids }, createdAt: day, kind: "SALE" } }, _sum: { qty: true, totalCents: true }, orderBy: { _sum: { totalCents: "desc" } }, take: 5 }),
    db.session.findMany({ where: { customerId: { not: null }, lastSeenAt: day }, distinct: ["customerId"], select: { customerId: true } }),
    db.order.count({ where: { createdAt: day, status: { notIn: ["PENDING_PAYMENT", "CANCELLED"] } } }),
    db.order.count({ where: { status: { in: ["PLACED", "PICKING", "READY"] }, fulfilment: "COLLECT" } }),
  ]);
  const names = new Map((await db.variant.findMany({ where: { id: { in: lines.map((l) => l.variantId) } }, select: { id: true, name: true, product: { select: { name: true } } } })).map((v) => [v.id, `${v.product.name}, ${v.name}`]));
  const of = (id: string, kind: string) => sales.find((s) => s.storeId === id && s.kind === kind);
  return {
    day: fmtDate(from),
    stores: stores.map((s): StoreDay => {
      const open = shifts.find((x) => x.storeId === s.id);
      const st = stock.find((x) => x.storeId === s.id);
      return {
        name: s.name,
        sales: of(s.id, "SALE")?._count._all ?? 0,
        totalCents: sales.filter((x) => x.storeId === s.id).reduce((n, x) => n + (x._sum.totalCents ?? 0), 0),
        memberSales: memberSales.find((x) => x.storeId === s.id)?._count._all ?? 0,
        refunds: of(s.id, "REFUND")?._count._all ?? 0,
        lastWeekCents: before.find((x) => x.storeId === s.id)?._sum.totalCents ?? 0,
        tillSeen: seen.some((x) => x.storeId === s.id),
        shiftOpenSince: open ? fmtDate(open.openedAt) : null,
        outOfStock: Number(st?.empty ?? 0),
        ranged: Number(st?.ranged ?? 0),
      };
    }),
    top: lines.map((l) => ({ name: names.get(l.variantId) ?? "Item", qty: l._sum.qty ?? 0, totalCents: l._sum.totalCents ?? 0 })),
    appMembers: app.length,
    orders,
    ordersWaiting,
  };
}
