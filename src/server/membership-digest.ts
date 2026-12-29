// The one morning email (job `morning`, 05:00 SAST) to MEMBERSHIP_DIGEST_TO (comma-separated addresses): yesterday's
// sales, app use, stock and membership, led by what the numbers say (src/lib/daily-report.ts).
// Once a day per recipient: each address is marked sent (a push-event key) only after its email goes, so a re-run after a
// failure sends to whoever is still owed and never twice to anyone (the cron route runs one job at a time).
import { db, Prisma } from "./db";
import { emailLayout, sendEmail } from "./email";
import { browserAvailable, withPage } from "./pdf";
import { sastHour } from "./sql";
import { scopeOf, shiftDay, trendInsights, type StatRow } from "@/lib/daily-analytics";
import { reportEmailBody, reportHtml, type ReportDoc } from "@/lib/daily-report-html";
import { claimEvents } from "./staff-push";
import { addDays, dayKey, fmtDate, startOfDaySA } from "@/lib/format";
import { dailyReportText, type StoreDay } from "@/lib/daily-report";
import { zar } from "@/lib/money";

const STORE_PAGES = 12; // a page each for the largest stores; the rest are in the total
const CHART_CID = "hh-daily-charts";

/** `again`: send to every address even if today's already went (HQ → Bots → "Send it now"). */
export async function sendMembershipDigest(now = new Date(), { again = false } = {}) {
  const to = (process.env.MEMBERSHIP_DIGEST_TO ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const key = (address: string) => `membership-digest:${dayKey(now)}:${address}`;
  const done = new Set((await db.staffPushEvent.findMany({ where: { key: { in: to.map(key) } }, select: { key: true } })).map((e) => e.key));
  const owed = again ? to : to.filter((a) => !done.has(key(a)));
  if (!owed.length) return { sent: 0 };
  const since = new Date(now.getTime() - 24 * 60 * 60_000);
  const [total, verified, newCount, sources] = await Promise.all([
    db.customer.count(),
    db.customer.count({ where: { ageVerifiedAt: { not: null } } }),
    db.customer.count({ where: { createdAt: { gte: since } } }),
    db.customer.groupBy({ by: ["joinedVia"], _count: { _all: true } }),
  ]);
  const members = {
    day: fmtDate(now),
    total,
    verified,
    newCount,
    joined: [] as { memberNo: string; name: string; joinedVia: string | null; at: string }[], // counts only: the report goes to people outside the company too, and names are in HQ → Members
    bySource: sources.map((s) => ({ source: s.joinedVia ?? "", members: s._count._all })).sort((a, b) => b.members - a.members),
  };
  const day = await trading(now);
  const base = dailyReportText({ ...day, members });
  const doc = await analytics(now, { insights: base.points, members: { total, verified, appMembers: day.appMembers, orders: day.orders, ordersWaiting: day.ordersWaiting } });
  const points = [...base.points, ...doc.insights.slice(base.points.length)];
  const trend = doc.all.periods.map((p) => `  ${p.label}: ${zar(p.cur.cents)}${p.changePct === null ? "" : ` (${p.changePct >= 0 ? "+" : ""}${p.changePct}% on ${p.against})`}`);
  const text = `${base.text}\n\nTrends, all stores:\n${trend.join("\n")}\n\nThe attached PDF has the charts and a page for every store.`;
  const { subject } = base;
  const printed = await printReport(reportHtml(doc));
  const html = emailLayout({ preheader: points[0] ?? subject, eyebrow: "Daily report", heading: subject, body: reportEmailBody(doc, printed.chart ? CHART_CID : null), footerHtml: "You get this because your address is on the Herbal Holland daily report list." });
  const attachments = [
    ...(printed.pdf ? [{ filename: `herbal-holland-daily-report-${dayKey(addDays(startOfDaySA(now), -1))}.pdf`, content: printed.pdf }] : []),
    ...(printed.chart ? [{ filename: "charts.png", content: printed.chart, cid: CHART_CID, contentType: "image/png" }] : []),
  ];
  for (const address of owed) {
    await sendEmail({ to: address, subject, text, html, attachments });
    await claimEvents([key(address)]);
  }
  return { sent: owed.length, members: total, new: newCount, pdf: !!printed.pdf };
}

/** The report printed to a PDF, with its chart block as a picture for the email. Without a browser the email goes as it is. */
async function printReport(html: string): Promise<{ pdf: Buffer | null; chart: Buffer | null }> {
  if (!browserAvailable()) return { pdf: null, chart: null };
  try {
    return await withPage(async (page) => {
      await page.setViewport({ width: 900, height: 1200, deviceScaleFactor: 2 });
      await page.setContent(html, { waitUntil: "networkidle0" });
      const el = await page.$("#mail");
      const chart = el ? Buffer.from(await el.screenshot({ type: "png" })) : null;
      await page.emulateMediaType("print");
      return { pdf: Buffer.from(await page.pdf({ format: "a4", printBackground: true, preferCSSPageSize: true })), chart };
    });
  } catch (e) {
    console.error("[daily report] couldn't print; sending without the PDF", e instanceof Error ? e.message : e);
    return { pdf: null, chart: null };
  }
}

/**
 * The report's figures: retail sales (till and online; trade is left out) from the daily rollups for every store, per
 * store and together, with busy hours, best sellers, categories and members joining. `now`'s yesterday is the day.
 */
export async function analytics(now: Date, extra: { insights: string[]; members: { total: number; verified: number; appMembers: number; orders: number; ordersWaiting: number } }): Promise<ReportDoc> {
  const end = startOfDaySA(now);
  const day = dayKey(addDays(end, -1));
  const date = (k: string) => new Date(`${k}T00:00:00Z`);
  const stats = await db.dailyStoreStat.findMany({ where: { date: { gte: date(shiftDay(day, -215)), lte: date(day) }, channel: { not: "WHOLESALE" }, store: { kind: "RETAIL" } } });
  const rows: StatRow[] = stats.map((s) => ({
    storeId: s.storeId, day: s.date.toISOString().slice(0, 10), sales: s.sales, refunds: s.refunds, units: s.units, grossCents: s.grossCents, vatCents: s.vatCents, costCents: s.costCents,
    discountCents: s.discountCents, members: s.members, cardCents: s.cardCents, cashCents: s.cashCents, otherCents: s.payshapCents + s.eftCents + s.loyaltyCents + s.onlineCents + s.accountCents,
  }));
  const ids = [...new Set(rows.map((r) => r.storeId))];
  const names = new Map((await db.store.findMany({ where: { OR: [{ id: { in: ids.slice(0, 90) } }, { kind: "RETAIL", devices: { some: { active: true, kind: "TILL" } } }] }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
  const all = scopeOf("all", "All stores", rows, day);
  const stores = [...names].map(([id, name]) => scopeOf(id, name, rows.filter((r) => r.storeId === id), day)).sort((a, b) => b.periods[2].cur.cents + b.periods[3].cur.cents - a.periods[2].cur.cents - a.periods[3].cur.cents || a.name.localeCompare(b.name));
  const shown = stores.slice(0, STORE_PAGES);
  const shownIds = shown.map((s) => s.id);
  const d7 = date(shiftDay(day, -6)), d14 = date(shiftDay(day, -13)), d30 = date(shiftDay(day, -29)), d60 = date(shiftDay(day, -59));
  const [hours, variants, cats, joined] = await Promise.all([
    // Raw sales, bounded: the stores shown and 28 days.
    shownIds.length
      ? db.$queryRaw<{ storeId: string; wd: number; hr: number; n: number }[]>`
          SELECT s."storeId", cast(strftime('%w', s."createdAt", '+2 hours') as integer) AS wd, ${sastHour('s."createdAt"')} AS hr, COUNT(*) AS n
          FROM "Sale" s WHERE s."storeId" IN (${Prisma.join(shownIds)}) AND s."createdAt" >= ${addDays(end, -28)} AND s."createdAt" < ${end} AND s.kind = 'SALE' AND s.channel <> 'WHOLESALE'
          GROUP BY 1, 2, 3`
      : [],
    db.dailyVariantStat.groupBy({ by: ["variantId"], where: { date: { gte: d7, lte: date(day) } }, _sum: { units: true, netCents: true, tradeUnits: true, tradeNetCents: true }, orderBy: { _sum: { netCents: "desc" } }, take: 12 }),
    db.$queryRaw<{ name: string; cur: number; prev: number }[]>`
      SELECT c.name, SUM(CASE WHEN d.date >= ${d30} THEN d."netCents" - d."tradeNetCents" ELSE 0 END) AS cur, SUM(CASE WHEN d.date < ${d30} THEN d."netCents" - d."tradeNetCents" ELSE 0 END) AS prev
      FROM "DailyVariantStat" d JOIN "Variant" v ON v.id = d."variantId" JOIN "Product" p ON p.id = v."productId" JOIN "Category" c ON c.id = p."categoryId"
      WHERE d.date >= ${d60} AND d.date <= ${date(day)} GROUP BY c.name ORDER BY cur DESC LIMIT 10`,
    db.$queryRaw<{ day: string; n: number }[]>`SELECT date("createdAt", '+2 hours') AS day, COUNT(*) AS n FROM "Customer" WHERE "createdAt" >= ${addDays(end, -35)} AND "createdAt" < ${end} GROUP BY 1`,
  ]);
  // Wholesale: the trade channel's tax invoices and credit notes, by the agent who looks after the account.
  // ponytail: an account moved to another agent takes its past invoices with it; store the agent on the sale if that matters.
  const trade = await db.$queryRaw<{ rep: string; day: string; n: number; refunds: number; gross: number; vat: number; cost: number }[]>`
    SELECT COALESCE(a."repId", '') AS rep, date(s."createdAt", '+2 hours') AS day, SUM(CASE WHEN s.kind = 'SALE' THEN 1 ELSE 0 END) AS n, SUM(CASE WHEN s.kind = 'REFUND' THEN 1 ELSE 0 END) AS refunds,
      SUM(s."totalCents") AS gross, SUM(s."vatCents") AS vat, SUM(s."costCents") AS cost
    FROM "Sale" s LEFT JOIN "TradeAccount" a ON a.id = s."tradeAccountId"
    WHERE s.channel = 'WHOLESALE' AND s."createdAt" >= ${addDays(end, -215)} AND s."createdAt" < ${end} GROUP BY 1, 2`;
  const tradeRows: StatRow[] = trade.map((t) => ({ storeId: t.rep, day: t.day, sales: Number(t.n), refunds: Number(t.refunds), units: 0, grossCents: Number(t.gross), vatCents: Number(t.vat), costCents: Number(t.cost), discountCents: 0, members: 0, cardCents: 0, cashCents: 0, otherCents: 0 }));
  const reps = await db.user.findMany({ where: { role: "TRADE_REP", OR: [{ active: true }, { id: { in: [...new Set(tradeRows.map((r) => r.storeId))].filter(Boolean).slice(0, 90) } }] }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const agents = reps.map((r) => scopeOf(r.id, r.name, tradeRows.filter((x) => x.storeId === r.id), day));
  if (tradeRows.some((r) => !r.storeId)) agents.push(scopeOf("", "Direct (no agent)", tradeRows.filter((x) => !x.storeId), day));
  const heat: ReportDoc["heat"] = {};
  const grid = (id: string) => (heat[id] ??= Array.from({ length: 7 }, () => Array<number>(24).fill(0)));
  for (const h of hours) {
    const wd = (Number(h.wd) + 6) % 7, n = Number(h.n);
    grid(h.storeId)[wd][Number(h.hr)] += n;
    grid("all")[wd][Number(h.hr)] += n;
  }
  const top = variants.map((v) => ({ id: v.variantId, units: (v._sum.units ?? 0) - (v._sum.tradeUnits ?? 0), cents: (v._sum.netCents ?? 0) - (v._sum.tradeNetCents ?? 0) })).filter((v) => v.cents > 0).slice(0, 10);
  const [before, vnames] = await Promise.all([
    db.dailyVariantStat.groupBy({ by: ["variantId"], where: { variantId: { in: top.map((t) => t.id) }, date: { gte: d14, lt: d7 } }, _sum: { netCents: true, tradeNetCents: true } }),
    db.variant.findMany({ where: { id: { in: top.map((t) => t.id) } }, select: { id: true, name: true, product: { select: { name: true } } } }),
  ]);
  const join = new Map(joined.map((j) => [j.day, Number(j.n)]));
  return {
    dayLabel: fmtDate(addDays(end, -1)),
    all, stores: shown, moreStores: stores.length - shown.length, heat,
    wholesale: scopeOf("wholesale", "Wholesale", tradeRows, day), agents, together: scopeOf("together", "Together", [...rows, ...tradeRows], day),
    insights: [...extra.insights, ...trendInsights(all, shown)],
    products: top.map((t) => {
      const v = vnames.find((x) => x.id === t.id), b = before.find((x) => x.variantId === t.id);
      return { name: v ? `${v.product.name}, ${v.name}` : "Item", units: t.units, cents: t.cents, prevCents: (b?._sum.netCents ?? 0) - (b?._sum.tradeNetCents ?? 0) };
    }),
    categories: cats.map((c) => ({ name: c.name, cents: Number(c.cur), prevCents: Number(c.prev) })).filter((c) => c.cents > 0 || c.prevCents > 0),
    members: { ...extra.members, joined: Array.from({ length: 35 }, (_, i) => ({ day: shiftDay(day, i - 34), n: join.get(shiftDay(day, i - 34)) ?? 0 })) },
    fontBase: process.env.APP_URL ? `${process.env.APP_URL.replace(/\/$/, "")}/fonts/studio` : null,
  };
}

/** Yesterday (the SAST day before `now`) at every shop with a till: sales, the till itself, stock, and the app. */
async function trading(now: Date) {
  const to = startOfDaySA(now);
  const from = addDays(to, -1);
  const day = { gte: from, lt: to };
  const lastWeek = { gte: addDays(from, -7), lt: addDays(to, -7) };
  const stores = await db.store.findMany({ where: { kind: "RETAIL", devices: { some: { active: true, kind: "TILL" } } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const ids = stores.map((s) => s.id);
  const [sales, memberSales, before, seen, shifts, stock, lines, app, orders, ordersWaiting] = await Promise.all([
    db.sale.groupBy({ by: ["storeId", "kind"], where: { storeId: { in: ids }, createdAt: day }, _count: { _all: true }, _sum: { totalCents: true } }),
    db.sale.groupBy({ by: ["storeId"], where: { storeId: { in: ids }, createdAt: day, kind: "SALE", customerId: { not: null } }, _count: { _all: true } }),
    db.sale.groupBy({ by: ["storeId"], where: { storeId: { in: ids }, createdAt: lastWeek }, _sum: { totalCents: true } }),
    db.device.groupBy({ by: ["storeId"], where: { storeId: { in: ids }, kind: "TILL", lastSeenAt: { gte: from } }, _count: { _all: true } }),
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
