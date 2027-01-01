// The one morning email (job `morning`, 05:00 SAST) to MEMBERSHIP_DIGEST_TO (comma-separated addresses): yesterday's
// sales, app use, stock and membership, led by what the numbers say (src/lib/daily-report.ts).
// Once a day per recipient: each address is marked sent (a push-event key) only after its email goes, so a re-run after a
// failure sends to whoever is still owed and never twice to anyone (the cron route runs one job at a time).
import { db, Prisma } from "./db";
import { emailLayout, sendEmail } from "./email";
import { browserAvailable, withPage } from "./pdf";
import { sastHour } from "./sql";
import { rand, scopeOf, shiftDay, tradingDays, type StatRow, type Scope } from "@/lib/daily-analytics";
import { reportEmailBody, reportHtml, type ReportDoc } from "@/lib/daily-report-html";
import { claimEvents } from "./staff-push";
import { addDays, dayKey, fmtDate, startOfDaySA } from "@/lib/format";
import { dailyReportText, type StoreDay } from "@/lib/daily-report";
import { zar } from "@/lib/money";
import { chunk } from "@/lib/json-list";
import { ageing, openInvoices } from "@/lib/trade";
import { LOW_COVER_DAYS, attentionInsights, insightLine, leadInsights, movers, storeInsights, type AlertGroup, type Insight, type Facts, type ProductStat, type StockRisk, type StoreExceptions, type StoreStock } from "@/lib/daily-insights";
import { costInsight, runningCosts, storeCostInsights, type CashRow, type CostRow } from "@/lib/running-costs";
import { RULE_GROUPS } from "@/components/loss/rules";

const STORE_PAGES = 12; // a page each for the largest stores; the rest are in the total
const SHARED_STORES = 9; // stores with little trading yet share pages, three to a page
const CHART_CID = "hh-daily-charts";

/** `again`: send to every address even if today's already went (HQ → Bots → "Send it now"). */
export async function sendMembershipDigest(now = new Date(), { again = false } = {}) {
  const to = (process.env.MEMBERSHIP_DIGEST_TO ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const key = (address: string) => `membership-digest:${dayKey(now)}:${address}`;
  const done = new Set((await db.staffPushEvent.findMany({ where: { key: { in: to.map(key) } }, select: { key: true } })).map((e) => e.key));
  const owed = again ? to : to.filter((a) => !done.has(key(a)));
  if (!owed.length) return { sent: 0 };
  const r = await buildDailyReport(now);
  const printed = await printReport(r.reportHtml);
  const html = r.emailHtml(printed.chart ? CHART_CID : null);
  const attachments = [
    ...(printed.pdf ? [{ filename: r.filename, content: printed.pdf }] : []),
    ...(printed.chart ? [{ filename: "charts.png", content: printed.chart, cid: CHART_CID, contentType: "image/png" }] : []),
  ];
  const { subject, text } = r;
  for (const address of owed) {
    await sendEmail({ to: address, subject, text, html, attachments });
    await claimEvents([key(address)]);
  }
  return { sent: owed.length, members: r.members.total, new: r.members.newCount, pdf: !!printed.pdf };
}

/** The report for the SAST day before `now`: the email's subject, text and HTML, and the printable document. Sends nothing. */
export async function buildDailyReport(now = new Date()) {
  // The report covers the SAST day before `now`, members included: the same day the subject, text and pages count.
  const dayEnd = startOfDaySA(now), dayStart = addDays(dayEnd, -1);
  const [total, verified, newCount, sources] = await Promise.all([
    db.customer.count(),
    db.customer.count({ where: { ageVerifiedAt: { not: null } } }),
    db.customer.count({ where: { createdAt: { gte: dayStart, lt: dayEnd } } }),
    db.customer.groupBy({ by: ["joinedVia"], _count: { _all: true } }),
  ]);
  const members = {
    day: fmtDate(dayStart),
    total,
    verified,
    newCount,
    joined: [] as { memberNo: string; name: string; joinedVia: string | null; at: string }[], // counts only: the report goes to people outside the company too, and names are in HQ → Members
    bySource: sources.map((s) => ({ source: s.joinedVia ?? "", members: s._count._all })).sort((a, b) => b.members - a.members),
  };
  const day = await trading(now);
  const base = dailyReportText({ ...day, members });
  const doc = await analytics(now, { attention: base.points, members: { total, verified, appMembers: day.appMembers, bySource: members.bySource } });
  const trend = doc.all.periods.filter((p) => p.key === "day" || p.cur.sales || p.prev.sales).map((p) => `  ${p.label}: ${zar(p.cur.cents)}${p.changePct === null ? "" : ` (${p.changePct >= 0 ? "+" : ""}${p.changePct}% on ${p.against})`}`);
  const text = [
    `Daily report for ${base.day}`,
    "",
    "What changed and why:",
    ...doc.lead.map((p) => `  - ${insightLine(p)}`),
    "",
    "Needs attention:",
    ...(doc.attention.length ? doc.attention.map((p) => `  - ${insightLine(p)}`) : ["  Nothing needs attention today."]),
    "",
    base.text.slice(base.text.indexOf("Sales at the till:")),
    "",
    "Trends, all stores:",
    ...trend,
    "",
    ...(doc.costs ? ["Fixed costs a month (covered by cash so far; sales a day that cover them, sales a day now):", ...[...doc.costs.stores.slice(0, 12), doc.costs.total].map((s) => `  ${s.name}: ${zar(s.monthlyCents)} (${s.starts ? `from ${s.starts}` : `${s.cash.coveredPct}%`}; ${s.needCents === null ? "no margin yet" : zar(s.needCents)}, ${zar(s.dayCents)})`), ...storeCostInsights(doc.costs, doc.day).slice(0, 12).map((p) => `  - ${insightLine(p)}`), ""] : []),
    "The attached PDF has the full report: the network, items, the stores, stock, exceptions and members.",
  ].join("\n");
  const d = doc.all.periods[0];
  const subject = `Herbal Holland daily report, ${base.day}: ${d.cur.sales ? `retail ${rand(d.cur.cents)} in ${d.cur.sales.toLocaleString("en-US")} ${d.cur.sales === 1 ? "sale" : "sales"}${d.changePct === null ? "" : ` (${d.changePct >= 0 ? "+" : "−"}${Math.abs(d.changePct)}% on last week)`}` : "no retail sales recorded"}, ${doc.facts.members.newDay ? `+${doc.facts.members.newDay}` : "no new"} ${doc.facts.members.newDay === 1 ? "member" : "members"}`;
  return {
    subject, text, doc, members,
    reportHtml: reportHtml(doc),
    emailHtml: (chartCid: string | null) => emailLayout({ preheader: doc.lead[0] ? insightLine(doc.lead[0]) : subject, eyebrow: "Shareholders' daily report", heading: d.cur.sales ? `${rand(d.cur.cents)} in retail sales on ${base.day}` : `No retail sales on ${base.day}`, body: reportEmailBody(doc, chartCid), footerHtml: "The Herbal Holland shareholders' daily report. It holds the company's trading figures: please keep it to yourself." }),
    filename: `herbal-holland-daily-report-${dayKey(addDays(startOfDaySA(now), -1))}.pdf`,
  };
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
 * store and together, with busy hours, wholesale by agent, and the facts (items, stock, click and collect, wholesale
 * money, exceptions, members) with what they say. `now`'s yesterday is the day.
 */
export async function analytics(now: Date, extra: { attention: Insight[]; members: { total: number; verified: number; appMembers: number; bySource: { source: string; members: number }[] } }): Promise<ReportDoc> {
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
  // A page each for the largest stores with two weeks of trading behind them; stores newer or quieter than that share
  // pages; a store with no sale in 35 days is only named.
  const trading = stores.filter((s) => s.daily.some((d) => d.cents > 0));
  const established = (s: (typeof trading)[number]) => tradingDays(s, day) >= 14 && s.periods[1].cur.sales >= 20;
  const own = trading.filter(established).slice(0, STORE_PAGES);
  const shared = trading.filter((s) => !established(s)).slice(0, SHARED_STORES);
  const shown = [...own, ...shared];
  const shownIds = shown.map((s) => s.id);
  const idle = stores.filter((s) => !trading.includes(s)).map((s) => ({ name: s.name, ever: !!s.first }));
  const [hours, joined] = await Promise.all([
    // Raw sales, bounded: the stores shown and 28 days.
    shownIds.length
      ? db.$queryRaw<{ storeId: string; wd: number; hr: number; n: number }[]>`
          SELECT s."storeId", cast(strftime('%w', s."createdAt", '+2 hours') as integer) AS wd, ${sastHour('s."createdAt"')} AS hr, COUNT(*) AS n
          FROM "Sale" s WHERE s."storeId" IN (${Prisma.join(shownIds)}) AND s."createdAt" >= ${addDays(end, -28)} AND s."createdAt" < ${end} AND s.kind = 'SALE' AND s.channel <> 'WHOLESALE'
          GROUP BY 1, 2, 3`
      : [],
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
  const join = new Map(joined.map((j) => [j.day, Number(j.n)]));
  const joinedSeries = Array.from({ length: 35 }, (_, i) => ({ day: shiftDay(day, i - 34), n: join.get(shiftDay(day, i - 34)) ?? 0 }));
  const facts = await gatherFacts(end, day, shownIds, rows, joinedSeries, extra.members);
  const wholesale = scopeOf("wholesale", "Wholesale", tradeRows, day);
  const lead = leadInsights({ day, all, stores, wholesale, facts });
  const costs = await storeCosts(day, end, stores, all);
  if (costs) lead.splice(2, 0, costInsight(costs, day)); // after the day and the month
  return {
    day, dayLabel: fmtDate(addDays(end, -1)),
    all, stores: own, shared, idle, moreStores: trading.length - shown.length, heat,
    wholesale, agents: agents.filter((a) => a.daily.some((d) => d.cents) || a.periods.some((p) => p.cur.cents || p.prev.cents)), together: scopeOf("together", "Together", [...rows, ...tradeRows], day),
    lead, costs,
    attention: attentionInsights(facts, extra.attention),
    storeNotes: Object.fromEntries(shown.map((s) => [s.id, storeInsights({ day, store: s, all, stores: trading.length, products: facts.storeProducts[s.id] ?? [], risks: facts.storeRisks[s.id], exceptions: facts.exceptions.find((x) => x.storeId === s.id), online: facts.online.byStore[s.id] })])),
    facts,
    fontBase: process.env.APP_URL ? `${process.env.APP_URL.replace(/\/$/, "")}/fonts/studio` : null,
  };
}

/** What the open stores cost to run: their monthly bills, and the month's other expenses, against what they earn. */
async function storeCosts(day: string, end: Date, scopes: Scope[], all: Scope) {
  const [stores, expenses, taken] = await Promise.all([
    db.store.findMany({ where: { kind: "RETAIL", status: { not: "CLOSED" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.expense.findMany({
      where: { store: { kind: "RETAIL", status: { not: "CLOSED" } }, OR: [{ repeats: true }, { date: { gte: new Date(`${day.slice(0, 7)}-01T00:00:00+02:00`), lt: end } }] },
      select: { id: true, storeId: true, date: true, category: true, amountCents: true, vatCents: true, repeats: true },
    }),
    // Money in: points redeemed and sales on account are not cash.
    db.dailyStoreStat.findMany({
      where: { date: { gte: new Date(`${day.slice(0, 7)}-01T00:00:00Z`), lte: new Date(`${day}T00:00:00Z`) }, channel: { not: "WHOLESALE" }, store: { kind: "RETAIL" } },
      select: { storeId: true, date: true, cardCents: true, cashCents: true, payshapCents: true, eftCents: true, onlineCents: true, costCents: true },
    }),
  ]);
  const rows: CostRow[] = expenses.map((e) => ({ id: e.id, storeId: e.storeId, day: dayKey(e.date), category: e.category, netCents: e.amountCents - e.vatCents, repeats: e.repeats }));
  const cash: CashRow[] = taken.map((s) => ({ storeId: s.storeId, day: s.date.toISOString().slice(0, 10), inCents: s.cardCents + s.cashCents + s.payshapCents + s.eftCents + s.onlineCents, stockCents: s.costCents }));
  return runningCosts({ day, rows, cash, stores, scopes, all });
}

/** Yesterday (the SAST day before `now`) at every shop with a till: sales, the till itself, stock, and the app. */
async function trading(now: Date) {
  const to = startOfDaySA(now);
  const from = addDays(to, -1);
  const day = { gte: from, lt: to };
  const lastWeek = { gte: addDays(from, -7), lt: addDays(to, -7) };
  const stores = await db.store.findMany({ where: { kind: "RETAIL", devices: { some: { active: true, kind: "TILL" } } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const ids = stores.map((s) => s.id);
  const retailOnly = { not: "WHOLESALE" } as const; // trade invoices have their own section
  const [sales, memberSales, before, seen, shifts, stock, lines, app, orders, ordersWaiting] = await Promise.all([
    db.sale.groupBy({ by: ["storeId", "kind"], where: { storeId: { in: ids }, createdAt: day, channel: retailOnly }, _count: { _all: true }, _sum: { totalCents: true } }),
    db.sale.groupBy({ by: ["storeId"], where: { storeId: { in: ids }, createdAt: day, channel: retailOnly, kind: "SALE", customerId: { not: null } }, _count: { _all: true } }),
    db.sale.groupBy({ by: ["storeId"], where: { storeId: { in: ids }, createdAt: lastWeek, channel: retailOnly }, _sum: { totalCents: true } }),
    db.device.groupBy({ by: ["storeId"], where: { storeId: { in: ids }, kind: "TILL", lastSeenAt: { gte: from } }, _count: { _all: true } }),
    db.shift.findMany({ where: { storeId: { in: ids }, closedAt: null, openedAt: { lt: from } }, orderBy: { openedAt: "asc" }, select: { storeId: true, openedAt: true } }),
    db.$queryRaw<{ storeId: string; ranged: number; empty: number }[]>`
      SELECT sv."storeId", COUNT(*) AS ranged,
        SUM(CASE WHEN COALESCE((SELECT SUM(sl."onHand") FROM "StockLevel" sl WHERE sl."storeId" = sv."storeId" AND sl."variantId" = sv."variantId"), 0) <= 0 THEN 1 ELSE 0 END) AS empty
      FROM "StoreVariant" sv JOIN "Variant" v ON v.id = sv."variantId" JOIN "Product" p ON p.id = v."productId"
      WHERE v.active AND v."podSku" IS NULL AND p.status = 'ACTIVE'
      GROUP BY sv."storeId"`,
    db.saleLine.groupBy({ by: ["variantId"], where: { sale: { storeId: { in: ids }, createdAt: day, channel: retailOnly, kind: "SALE" } }, _sum: { qty: true, totalCents: true }, orderBy: { _sum: { totalCents: "desc" } }, take: 5 }),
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

type ProdRow = { id: string; sid?: string; u: number; c: number; k: number; pu: number; pc: number; du: number; dc: number; lu: number; lc: number };
const num = (v: unknown) => Number(v ?? 0);

/**
 * Everything the report says beyond the sales rollups: items (rollups), stock (current levels and batches), click and
 * collect, wholesale and its money, DC transfers, exceptions and members. `day` is the day reported on (YYYY-MM-DD),
 * `end` the SAST midnight after it; `shown` the stores that get a page of their own.
 */
async function gatherFacts(end: Date, day: string, shown: string[], rows: StatRow[], joined: { day: string; n: number }[], memberTotals: { total: number; verified: number; appMembers: number; bySource: { source: string; members: number }[] }): Promise<Facts> {
  const from = addDays(end, -1);
  const date = (k: string) => new Date(`${k}T00:00:00Z`);
  const dDay = date(day), d7 = date(shiftDay(day, -6)), d14 = date(shiftDay(day, -13)), dLw = date(shiftDay(day, -7)), dLw1 = date(shiftDay(day, -6));
  const d30 = date(shiftDay(day, -29)), d60 = date(shiftDay(day, -59));
  // Retail only (the trade share of each rollup row is taken off): the last 7 days, the 7 before, the day and its weekday a week earlier.
  const prodSql = (perStore: boolean) => Prisma.sql`
    SELECT d."variantId" AS id${perStore ? Prisma.sql`, d."storeId" AS sid` : Prisma.empty},
      SUM(CASE WHEN d.date >= ${d7} THEN d.units - d."tradeUnits" ELSE 0 END) AS u,
      SUM(CASE WHEN d.date >= ${d7} THEN d."netCents" - d."tradeNetCents" ELSE 0 END) AS c,
      SUM(CASE WHEN d.date >= ${d7} THEN d."costCents" - d."tradeCostCents" ELSE 0 END) AS k,
      SUM(CASE WHEN d.date < ${d7} THEN d.units - d."tradeUnits" ELSE 0 END) AS pu,
      SUM(CASE WHEN d.date < ${d7} THEN d."netCents" - d."tradeNetCents" ELSE 0 END) AS pc,
      SUM(CASE WHEN d.date >= ${dDay} THEN d.units - d."tradeUnits" ELSE 0 END) AS du,
      SUM(CASE WHEN d.date >= ${dDay} THEN d."netCents" - d."tradeNetCents" ELSE 0 END) AS dc,
      SUM(CASE WHEN d.date >= ${dLw} AND d.date < ${dLw1} THEN d.units - d."tradeUnits" ELSE 0 END) AS lu,
      SUM(CASE WHEN d.date >= ${dLw} AND d.date < ${dLw1} THEN d."netCents" - d."tradeNetCents" ELSE 0 END) AS lc
    FROM "DailyVariantStat" d
    WHERE d.date >= ${d14} AND d.date <= ${dDay}${perStore ? Prisma.sql` AND d."storeId" IN (${Prisma.join(shown)})` : Prisma.empty}
    GROUP BY 1${perStore ? Prisma.sql`, 2` : Prisma.empty}`;
  const storeRows = await db.store.findMany({ where: { kind: { in: ["RETAIL", "WAREHOUSE"] } }, select: { id: true, name: true, kind: true } }); // ponytail: every store's id and name once a day; page it past a few thousand
  const storeName = new Map(storeRows.map((s) => [s.id, s.name]));
  const retail = new Set(storeRows.filter((s) => s.kind === "RETAIL").map((s) => s.id));
  const waiting = ["PLACED", "PICKING", "READY"] as const;
  const d35 = date(shiftDay(day, -34));
  const [prod, prodByStore, cats, catDays, risk, value, expiring, placed, collected, ccWaiting, ccLate, delivering, tOrders, tWaiting, tUnpaid, balances, transfers, received, refunds, shifts, alertsNew, alertsOpen] = await Promise.all([
    db.$queryRaw<ProdRow[]>(prodSql(false)),
    shown.length ? db.$queryRaw<ProdRow[]>(prodSql(true)) : [],
    db.$queryRaw<{ name: string; cur: number; cost: number; prev: number }[]>`
      SELECT c.name, SUM(CASE WHEN d.date >= ${d30} THEN d."netCents" - d."tradeNetCents" ELSE 0 END) AS cur, SUM(CASE WHEN d.date >= ${d30} THEN d."costCents" - d."tradeCostCents" ELSE 0 END) AS cost,
        SUM(CASE WHEN d.date < ${d30} THEN d."netCents" - d."tradeNetCents" ELSE 0 END) AS prev
      FROM "DailyVariantStat" d JOIN "Variant" v ON v.id = d."variantId" JOIN "Product" p ON p.id = v."productId" JOIN "Category" c ON c.id = p."categoryId"
      WHERE d.date >= ${d60} AND d.date <= ${dDay} GROUP BY c.name ORDER BY cur DESC LIMIT 12`,
    db.$queryRaw<{ name: string; day: unknown; cents: number }[]>`
      SELECT c.name, d.date AS day, SUM(d."netCents" - d."tradeNetCents") AS cents
      FROM "DailyVariantStat" d JOIN "Variant" v ON v.id = d."variantId" JOIN "Product" p ON p.id = v."productId" JOIN "Category" c ON c.id = p."categoryId"
      WHERE d.date >= ${d35} AND d.date <= ${dDay} GROUP BY 1, 2`,
    // Items that sold at a store in the last 14 days and have under LOW_COVER_DAYS of stock left at that rate (none at all included).
    db.$queryRaw<{ sid: string; vid: string; oh: number; sold: number }[]>`
      WITH r AS (
        SELECT d."storeId" AS sid, d."variantId" AS vid, SUM(d.units - d."tradeUnits") AS sold FROM "DailyVariantStat" d
        WHERE d.date >= ${d14} AND d.date <= ${dDay} GROUP BY 1, 2 HAVING SUM(d.units - d."tradeUnits") > 0),
      s AS (SELECT sl."storeId" AS sid, sl."variantId" AS vid, SUM(sl."onHand") AS oh FROM "StockLevel" sl WHERE sl."onHand" > 0 GROUP BY 1, 2)
      SELECT r.sid, r.vid, COALESCE(s.oh, 0) AS oh, r.sold FROM r
        JOIN "Variant" v ON v.id = r.vid AND v.active AND v."podSku" IS NULL JOIN "Product" p ON p.id = v."productId" AND p.status = 'ACTIVE'
        LEFT JOIN s ON s.sid = r.sid AND s.vid = r.vid
      WHERE COALESCE(s.oh, 0) * 14 < r.sold * ${LOW_COVER_DAYS}
      ORDER BY r.sold DESC`,
    db.$queryRaw<{ sid: string; val: number }[]>`SELECT sl."storeId" AS sid, SUM(sl."onHand" * sl."unitCostCents") AS val FROM "StockLevel" sl WHERE sl."onHand" > 0 GROUP BY 1`,
    db.$queryRaw<{ sid: string; vid: string; u: number; val: number; exp: string; expired: number }[]>`
      SELECT sl."storeId" AS sid, sl."variantId" AS vid, SUM(sl."onHand") AS u, SUM(sl."onHand" * sl."unitCostCents") AS val, MIN(b."expiresAt") AS exp, CASE WHEN b."expiresAt" < ${end} THEN 1 ELSE 0 END AS expired
      FROM "StockLevel" sl JOIN "Batch" b ON b.id = sl."batchId"
      WHERE sl."onHand" > 0 AND b."expiresAt" IS NOT NULL AND b."expiresAt" < ${addDays(end, 60)}
      GROUP BY 1, 2, 6 ORDER BY val DESC`,
    db.order.aggregate({ where: { createdAt: { gte: from, lt: end }, status: { notIn: ["PENDING_PAYMENT", "CANCELLED"] } }, _count: { _all: true }, _sum: { totalCents: true } }),
    db.order.count({ where: { fulfilment: "COLLECT", status: "COMPLETED", completedAt: { gte: from, lt: end } } }),
    db.order.groupBy({ by: ["storeId"], where: { fulfilment: "COLLECT", status: { in: [...waiting] } }, _count: { _all: true } }),
    // Late: past the pick-up time the member chose, or a day old without one.
    db.order.groupBy({ by: ["storeId"], where: { fulfilment: "COLLECT", status: { in: [...waiting] }, OR: [{ pickupAt: { lt: end } }, { pickupAt: null, createdAt: { lt: from } }] }, _count: { _all: true } }),
    db.order.count({ where: { fulfilment: { not: "COLLECT" }, status: { in: [...waiting, "OUT_FOR_DELIVERY"] } } }),
    db.tradeOrder.aggregate({ where: { createdAt: { gte: from, lt: end }, status: { not: "CANCELLED" } }, _count: { _all: true }, _sum: { totalCents: true } }),
    db.tradeOrder.aggregate({ where: { status: { in: [...waiting] } }, _count: { _all: true }, _sum: { totalCents: true } }),
    db.tradeOrder.aggregate({ where: { status: "PENDING_PAYMENT" }, _count: { _all: true }, _sum: { totalCents: true } }),
    db.tradeLedgerEntry.groupBy({ by: ["tradeAccountId"], _sum: { cents: true } }),
    db.stockOrder.groupBy({ by: ["status"], where: { kind: "WHOLESALE", seller: { kind: "WAREHOUSE" }, status: { in: ["SUBMITTED", "APPROVED", "SHIPPED"] } }, _count: { _all: true }, _sum: { totalCents: true } }),
    db.stockOrder.count({ where: { kind: "WHOLESALE", seller: { kind: "WAREHOUSE" }, receivedAt: { gte: from, lt: end } } }),
    db.sale.groupBy({ by: ["storeId"], where: { createdAt: { gte: from, lt: end }, kind: "REFUND", channel: { not: "WHOLESALE" } }, _count: { _all: true }, _sum: { totalCents: true } }),
    db.shift.findMany({ where: { closedAt: { gte: from, lt: end }, countedCashCents: { not: null }, expectedCashCents: { not: null } }, select: { storeId: true, countedCashCents: true, expectedCashCents: true } }),
    db.alert.groupBy({ by: ["storeId", "rule"], where: { createdAt: { gte: from, lt: end } }, _count: { _all: true } }),
    db.alert.groupBy({ by: ["storeId", "rule"], where: { status: { in: ["OPEN", "INVESTIGATING"] } }, _count: { _all: true }, _sum: { amountCents: true } }),
  ]);

  // Money owed on account: the age of each account's open invoices (only accounts with a balance are read).
  const owing = balances.filter((b) => (b._sum.cents ?? 0) > 0).map((b) => b.tradeAccountId);
  const entries = (await Promise.all(chunk(owing).map((ids) => db.tradeLedgerEntry.findMany({ where: { tradeAccountId: { in: ids } }, select: { tradeAccountId: true, kind: true, cents: true, createdAt: true, dueAt: true, tradeOrderId: true, saleId: true } })))).flat();
  const trade = { owedCents: 0, overdueCents: 0, overdue60Cents: 0, overdueAccounts: 0, dueSoonCents: 0 };
  for (const id of owing) {
    const mine = entries.filter((e) => e.tradeAccountId === id);
    const a = ageing(mine, end);
    trade.owedCents += a.total;
    trade.overdueCents += a.overdue;
    trade.overdue60Cents += a.d60 + a.d90plus;
    if (a.overdue > 0) trade.overdueAccounts++;
    trade.dueSoonCents += openInvoices(mine).open.filter((d) => d.dueAt >= end && d.dueAt < addDays(end, 7)).reduce((n, d) => n + d.openCents, 0);
  }

  // Names for the items that will be printed: the top sellers, the movers and each store's own.
  const toStat = (r: ProdRow): Omit<ProductStat, "name" | "category"> => ({ id: r.id, units: num(r.u), cents: num(r.c), costCents: num(r.k), prevUnits: num(r.pu), prevCents: num(r.pc), dayUnits: num(r.du), dayCents: num(r.dc), lwUnits: num(r.lu), lwCents: num(r.lc) });
  const pick = (xs: ReturnType<typeof toStat>[], top: number) => {
    const byWeek = [...xs].sort((a, b) => b.cents - a.cents);
    const mv = movers(xs, 6), day = movers(xs.map((x) => ({ ...x, cents: x.dayCents, prevCents: x.lwCents })), 2);
    const ids = new Set([...byWeek.slice(0, top), ...mv.up, ...mv.down, ...day.up, ...day.down].map((x) => x.id));
    return byWeek.filter((x) => ids.has(x.id));
  };
  const network = pick(prod.map(toStat), 15);
  const perStore = new Map<string, ReturnType<typeof toStat>[]>();
  for (const r of prodByStore) (perStore.get(r.sid!) ?? perStore.set(r.sid!, []).get(r.sid!)!).push(toStat(r));
  const storePicked = new Map([...perStore].map(([sid, xs]) => [sid, pick(xs, 8)]));
  const lowAll = risk.map((r) => ({ storeId: r.sid, vid: r.vid, onHand: num(r.oh), sold14: num(r.sold) })).filter((r) => retail.has(r.storeId));
  const low = lowAll.filter((r) => r.onHand > 0), out = lowAll.filter((r) => r.onHand <= 0);
  const printedRisk = [...low.slice(0, 12), ...out.slice(0, 12), ...shown.flatMap((sid) => [...low.filter((r) => r.storeId === sid).slice(0, 6), ...out.filter((r) => r.storeId === sid).slice(0, 6)])];
  const exp = expiring.map((e) => ({ storeId: e.sid, vid: e.vid, units: num(e.u), valueCents: num(e.val), expires: dayKey(new Date(e.exp)), expired: !!num(e.expired) }));
  const ids = [...new Set([...network, ...[...storePicked.values()].flat()].map((x) => x.id).concat(printedRisk.map((r) => r.vid), exp.slice(0, 10).map((e) => e.vid)))];
  const vs = (await Promise.all(chunk(ids).map((c) => db.variant.findMany({ where: { id: { in: c } }, select: { id: true, name: true, product: { select: { name: true, category: { select: { name: true } } } } } })))).flat();
  const vmap = new Map(vs.map((v) => [v.id, { name: `${v.product.name}, ${v.name}`, category: v.product.category?.name ?? "" }]));
  const named = (x: ReturnType<typeof toStat>): ProductStat => ({ ...x, name: vmap.get(x.id)?.name ?? "Item", category: vmap.get(x.id)?.category ?? "" });
  const asRisk = (r: (typeof lowAll)[number]): StockRisk => ({ storeId: r.storeId, store: storeName.get(r.storeId) ?? "", name: vmap.get(r.vid)?.name ?? "Item", onHand: r.onHand, sold14: r.sold14 });

  const byStore = new Map<string, StoreStock>();
  const st = (sid: string) => byStore.get(sid) ?? byStore.set(sid, { storeId: sid, valueCents: 0, lowCover: 0, out: 0, expiringCents: 0 }).get(sid)!;
  for (const v of value) if (retail.has(v.sid)) st(v.sid).valueCents = num(v.val);
  for (const r of low) st(r.storeId).lowCover++;
  for (const r of out) st(r.storeId).out++;
  for (const e of exp) if (retail.has(e.storeId)) st(e.storeId).expiringCents += e.valueCents;

  const waitBy = new Map(ccWaiting.map((w) => [w.storeId, w._count._all])), lateBy = new Map(ccLate.map((w) => [w.storeId, w._count._all]));
  const groupOf = (rule: string) => RULE_GROUPS.find((g) => (g.rules as string[]).includes(rule))?.title ?? "Other";
  const alertGroups = new Map<string, AlertGroup>();
  const ag = (rule: string) => { const k = groupOf(rule); return alertGroups.get(k) ?? alertGroups.set(k, { label: k, newDay: 0, open: 0, cents: 0 }).get(k)!; };
  for (const a of alertsNew) ag(a.rule).newDay += a._count._all;
  for (const a of alertsOpen) { const g = ag(a.rule); g.open += a._count._all; g.cents += a._sum.amountCents ?? 0; }
  const ex = new Map<string, StoreExceptions>();
  const e = (sid: string) => ex.get(sid) ?? ex.set(sid, { storeId: sid, store: storeName.get(sid) ?? "", refunds: 0, refundCents: 0, discountCents: 0, salesCents: 0, cashVarianceCents: 0, shifts: 0, shortShifts: 0, alertsNew: 0, alertsOpen: 0, alertCents: 0 }).get(sid)!;
  for (const r of rows) if (r.day === day && (r.discountCents || r.grossCents)) { e(r.storeId).discountCents += r.discountCents; e(r.storeId).salesCents += r.grossCents; }
  for (const r of refunds) { e(r.storeId).refunds += r._count._all; e(r.storeId).refundCents += r._sum.totalCents ?? 0; }
  for (const s of shifts) { const v = (s.countedCashCents ?? 0) - (s.expectedCashCents ?? 0); const x = e(s.storeId); x.shifts++; x.cashVarianceCents += v; if (v < 0) x.shortShifts++; }
  for (const a of alertsNew) e(a.storeId).alertsNew += a._count._all;
  for (const a of alertsOpen) { e(a.storeId).alertsOpen += a._count._all; e(a.storeId).alertCents += a._sum.amountCents ?? 0; }
  const tr = (s: string) => transfers.find((t) => t.status === s);
  const new7 = joined.slice(-7).reduce((n, j) => n + j.n, 0), newPrev7 = joined.slice(-14, -7).reduce((n, j) => n + j.n, 0);
  return {
    products: network.map(named),
    storeProducts: Object.fromEntries([...storePicked].map(([sid, xs]) => [sid, xs.map(named)])),
    categoryDaily: (() => {
      const by = new Map<string, Record<string, number>>();
      for (const r of catDays) { const k = new Date(r.day as string).toISOString().slice(0, 10); const m = by.get(r.name) ?? by.set(r.name, {}).get(r.name)!; m[k] = (m[k] ?? 0) + num(r.cents); }
      return [...by].map(([name, days]) => ({ name, days, t: Object.values(days).reduce((n, x) => n + x, 0) })).sort((a, b) => b.t - a.t).slice(0, 6).map(({ name, days }) => ({ name, days }));
    })(),
    categories: cats.map((c) => ({ name: c.name, cents: num(c.cur), costCents: num(c.cost), prevCents: num(c.prev) })).filter((c) => c.cents > 0 || c.prevCents > 0),
    stock: {
      retailValueCents: value.filter((v) => retail.has(v.sid)).reduce((n, v) => n + num(v.val), 0),
      dcValueCents: value.filter((v) => !retail.has(v.sid) && storeName.has(v.sid)).reduce((n, v) => n + num(v.val), 0),
      lowCover: low.slice(0, 12).map(asRisk), lowCoverCount: low.length,
      out: out.slice(0, 12).map(asRisk), outCount: out.length,
      expiring: exp.filter((x) => retail.has(x.storeId) || storeName.has(x.storeId)).slice(0, 10).map((x) => ({ store: storeName.get(x.storeId) ?? "", name: vmap.get(x.vid)?.name ?? "Item", units: x.units, valueCents: x.valueCents, expires: x.expires, expired: x.expired })),
      expiringCents: exp.filter((x) => !x.expired).reduce((n, x) => n + x.valueCents, 0),
      expiredCents: exp.filter((x) => x.expired).reduce((n, x) => n + x.valueCents, 0),
      byStore: [...byStore.values()],
    },
    storeRisks: Object.fromEntries(shown.map((sid) => [sid, { low: low.filter((r) => r.storeId === sid).slice(0, 6).map(asRisk), out: out.filter((r) => r.storeId === sid).slice(0, 6).map(asRisk) }])),
    online: {
      placed: placed._count._all, placedCents: placed._sum.totalCents ?? 0, collected,
      waiting: [...waitBy.values()].reduce((n, x) => n + x, 0), late: [...lateBy.values()].reduce((n, x) => n + x, 0), delivering,
      byStore: Object.fromEntries([...waitBy].map(([sid, n]) => [sid, { waiting: n, late: lateBy.get(sid) ?? 0 }])),
    },
    trade: {
      orders: tOrders._count._all, ordersCents: tOrders._sum.totalCents ?? 0,
      waiting: tWaiting._count._all, waitingCents: tWaiting._sum.totalCents ?? 0, unpaid: tUnpaid._count._all, unpaidCents: tUnpaid._sum.totalCents ?? 0,
      ...trade,
      transfersOpen: (tr("SUBMITTED")?._count._all ?? 0) + (tr("APPROVED")?._count._all ?? 0), transfersOpenCents: (tr("SUBMITTED")?._sum.totalCents ?? 0) + (tr("APPROVED")?._sum.totalCents ?? 0),
      inTransit: tr("SHIPPED")?._count._all ?? 0, inTransitCents: tr("SHIPPED")?._sum.totalCents ?? 0, received,
    },
    exceptions: [...ex.values()].filter((x) => retail.has(x.storeId)),
    alerts: [...alertGroups.values()].sort((a, b) => b.open - a.open),
    members: { ...memberTotals, newDay: joined.at(-1)?.n ?? 0, new7, newPrev7, joined },
  };
}
